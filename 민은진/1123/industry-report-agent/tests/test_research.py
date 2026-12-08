import asyncio

import pytest

from app.agents.base import AgentError
from app.agents.research import ResearchAgent
from app.llm import LLMError, LLMResult
from tests.conftest import load_fixture

CASES = load_fixture("research_cases.json")


class FakeResearchLLM:
    """Answers search/extract calls by finding which query appears in the prompt."""

    def __init__(self, search: dict, extract: dict, fail: set[str] = frozenset()):
        self.search, self.extract, self.fail = search, extract, set(fail)
        self.search_calls: list[str] = []
        self.extract_prompts: list[str] = []

    def _query(self, prompt: str) -> str:
        return next(q for q in self.search if q in prompt)

    async def generate_with_search(self, user_prompt, temperature, system_prompt=None):
        q = self._query(user_prompt)
        self.search_calls.append(q)
        if q in self.fail:
            raise LLMError("429 RESOURCE_EXHAUSTED")
        s = self.search[q]
        return LLMResult(text=s["text"], cited_text=s["cited_text"], sources=s["sources"],
                         input_tokens=1, output_tokens=2, duration_ms=3)

    async def generate_json(self, user_prompt, schema, temperature, system_prompt=None):
        q = self._query(user_prompt)
        self.extract_prompts.append(user_prompt)
        return LLMResult(text="", data=self.extract[q], input_tokens=1, output_tokens=2, duration_ms=3)


def _run_with_scope(cfg, storage, queries):
    run_id = storage.create_run({"industry": "화장품"}, cfg.agents.keys())
    scope = load_fixture("orchestrator_scope.json")
    scope["research_queries"] = queries
    storage.write_json(run_id, cfg.agents["orchestrator"].output, scope)
    return run_id


def test_research_merges_queries(cfg, storage):
    llm = FakeResearchLLM(CASES["search"], CASES["extract"])
    run_id = _run_with_scope(cfg, storage, CASES["scope_queries"])

    data = asyncio.run(ResearchAgent(cfg, llm, storage).run(run_id))

    # sources de-duplicated by URL across queries: mfds, kcii, kita
    assert [s["url"] for s in data["sources"]] == [
        "https://example.org/mfds", "https://example.org/kcii", "https://example.org/kita"]
    assert data["sources"][0]["publisher"] == "식품의약품안전처"
    assert data["sources"][1]["publisher"] == "kcii.re.kr"  # falls back to title
    assert all(s["accessed_at"] for s in data["sources"])

    # local source numbers are mapped to global ids; bad ref [9] fact is dropped
    assert [(f["id"], f["source_ids"]) for f in data["facts"]] == [
        ("F1", ["S1"]), ("F2", ["S2"]), ("F3", ["S3"])]  # query 2's [2] is kita -> S3
    assert data["facts"][0]["value"] == 17 and data["facts"][0]["year"] == 2024
    assert "value" not in data["facts"][1]
    assert data["dropped_facts"] == 1

    statuses = {q["query"]: q["status"] for q in data["queries"]}
    assert statuses == {"시장 규모": "done", "수출 동향": "done", "규제 변화": "no_sources"}
    assert any("규제 변화" in g for g in data["data_gaps"])

    # no extract call for a query without sources; cited text reaches the extract prompt
    assert len(llm.extract_prompts) == 2
    assert any("17조 원이다.[1]" in p for p in llm.extract_prompts)

    assert storage.read_json(run_id, cfg.agents["orchestrator"].output)  # untouched
    raw = storage.read_json(run_id, cfg.agents["research"].extra["raw_output"])
    assert len(raw) == 3
    assert storage.load_state(run_id)["steps"]["research"]["status"] == "done"


def test_failed_query_does_not_stop_others(cfg, storage):
    llm = FakeResearchLLM(CASES["search"], CASES["extract"], fail={"수출 동향"})
    run_id = _run_with_scope(cfg, storage, ["시장 규모", "수출 동향"])

    data = asyncio.run(ResearchAgent(cfg, llm, storage).run(run_id))

    failed = [q for q in data["queries"] if q["status"] == "failed"]
    assert len(failed) == 1 and "429" in failed[0]["error"]
    assert len(data["facts"]) == 2


def test_all_queries_failing_marks_step_failed(cfg, storage):
    llm = FakeResearchLLM(CASES["search"], CASES["extract"], fail={"시장 규모", "수출 동향"})
    run_id = _run_with_scope(cfg, storage, ["시장 규모", "수출 동향"])

    with pytest.raises(AgentError, match="하나도"):
        asyncio.run(ResearchAgent(cfg, llm, storage).run(run_id))

    assert storage.load_state(run_id)["steps"]["research"]["status"] == "failed"
    assert not storage.exists(run_id, cfg.agents["research"].output)


def test_concurrency_limit_respected(cfg, storage):
    active = {"now": 0, "max": 0}

    class SlowLLM(FakeResearchLLM):
        async def generate_with_search(self, user_prompt, temperature, system_prompt=None):
            active["now"] += 1
            active["max"] = max(active["max"], active["now"])
            await asyncio.sleep(0.01)
            active["now"] -= 1
            return await super().generate_with_search(user_prompt, temperature)

    queries = ["시장 규모", "수출 동향"] * 4
    llm = SlowLLM(CASES["search"], CASES["extract"])
    run_id = _run_with_scope(cfg, storage, queries)
    asyncio.run(ResearchAgent(cfg, llm, storage).run(run_id))
    assert active["max"] <= cfg.settings["pipeline"]["research_concurrency"]
