import asyncio
from types import SimpleNamespace

import pytest
from google.genai import errors

from app.llm import LLMClient, LLMError, add_citations

SETTINGS = {"max_retries": 2, "retry_backoff_sec": 0, "timeout_sec": 5}


def _response(text, chunks=None):
    meta = SimpleNamespace(grounding_chunks=chunks) if chunks is not None else None
    return SimpleNamespace(
        text=text,
        candidates=[SimpleNamespace(grounding_metadata=meta)],
        usage_metadata=SimpleNamespace(prompt_token_count=11, candidates_token_count=22),
    )


class FakeModels:
    def __init__(self, outcomes):
        self.outcomes = list(outcomes)
        self.calls = []

    async def generate_content(self, model, contents, config):
        self.calls.append((model, contents, config))
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, BaseException):
            raise outcome
        return outcome


def _client(outcomes):
    models = FakeModels(outcomes)
    fake = SimpleNamespace(aio=SimpleNamespace(models=models))
    return LLMClient("k", "test-model", SETTINGS, client=fake), models


def test_generate_json_parses_and_reports_usage():
    llm, models = _client([_response('{"a": 1}')])
    result = asyncio.run(llm.generate_json("p", {"type": "object"}, 0.1))
    assert result.data == {"a": 1}
    assert (result.input_tokens, result.output_tokens) == (11, 22)
    model, contents, config = models.calls[0]
    assert model == "test-model" and contents == "p"
    assert config.response_mime_type == "application/json"
    assert config.response_json_schema == {"type": "object"}


def test_retries_server_errors_then_succeeds():
    llm, models = _client([errors.ServerError(503, {}), errors.ClientError(429, {}), _response("{}")])
    result = asyncio.run(llm.generate_json("p", {}, 0.1))
    assert result.attempts == 3 and len(models.calls) == 3


def test_gives_up_after_max_retries():
    llm, models = _client([errors.ServerError(500, {})] * 3)
    with pytest.raises(LLMError, match="3회"):
        asyncio.run(llm.generate_json("p", {}, 0.1))


def test_client_error_not_retried():
    llm, models = _client([errors.ClientError(400, {})])
    with pytest.raises(LLMError):
        asyncio.run(llm.generate_json("p", {}, 0.1))
    assert len(models.calls) == 1


def test_non_json_response_raises():
    llm, _ = _client([_response("not json")])
    with pytest.raises(LLMError, match="JSON"):
        asyncio.run(llm.generate_json("p", {}, 0.1))


def _support(start, end, idx, text=None):
    return SimpleNamespace(segment=SimpleNamespace(start_index=start, end_index=end, text=text),
                           grounding_chunk_indices=idx)


def test_add_citations_with_byte_offsets_korean():
    text = "시장은 17조 원이다. 수출이 늘었다."
    first = "시장은 17조 원이다."
    end1 = len(first.encode("utf-8"))
    end2 = len(text.encode("utf-8"))
    out = add_citations(text, [_support(0, end1, [0], first), _support(end1 + 1, end2, [1, 0])],
                        {0: 1, 1: 2})
    assert out == "시장은 17조 원이다.[1] 수출이 늘었다.[1][2]"


def test_add_citations_with_char_offsets():
    text = "시장은 17조 원이다. 수출이 늘었다."
    first = "시장은 17조 원이다."
    out = add_citations(text, [_support(0, len(first), [0], first)], {0: 1})
    assert out == "시장은 17조 원이다.[1] 수출이 늘었다."


def test_search_extracts_unique_sources():
    web = lambda t, u: SimpleNamespace(web=SimpleNamespace(title=t, uri=u))
    chunks = [web("A", "https://a"), web("B", "https://b"), web("A2", "https://a")]
    llm, models = _client([_response("answer", chunks)])
    result = asyncio.run(llm.generate_with_search("p", 0.1))
    assert result.text == "answer"
    assert result.sources == [{"title": "A", "url": "https://a"}, {"title": "B", "url": "https://b"}]
    assert models.calls[0][2].tools
