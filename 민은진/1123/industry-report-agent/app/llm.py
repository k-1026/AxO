"""Thin wrapper around the Google Gen AI SDK (Gemini).

- generate_json: structured JSON output following a JSON Schema loaded from schemas/
- generate_with_search: free text answer grounded with Google Search, plus sources
Retries 429/5xx/timeouts with exponential backoff. Model and limits come from Config.
"""

from __future__ import annotations

import asyncio
import json
import time
from dataclasses import dataclass, field
from typing import Any

from google import genai
from google.genai import errors, types


class LLMError(Exception):
    """Raised when the LLM call fails after retries or returns unusable output."""


@dataclass
class LLMResult:
    text: str
    data: Any = None
    cited_text: str = ""  # search answer with [n] markers pointing at sources[n-1]
    sources: list[dict[str, str]] = field(default_factory=list)
    input_tokens: int = 0
    output_tokens: int = 0
    duration_ms: int = 0
    attempts: int = 1


def _is_retryable(exc: BaseException) -> bool:
    if isinstance(exc, (asyncio.TimeoutError, TimeoutError)):
        return True
    if isinstance(exc, errors.APIError):
        return exc.code == 429 or (exc.code or 0) >= 500
    return False


def _grounding(response: Any) -> Any:
    cands = getattr(response, "candidates", None) or []
    return getattr(cands[0], "grounding_metadata", None) if cands else None


def _extract_sources(response: Any) -> tuple[list[dict[str, str]], dict[int, int]]:
    """Unique web sources, plus a map: grounding chunk index -> 1-based source number."""
    sources: list[dict[str, str]] = []
    by_url: dict[str, int] = {}
    chunk_to_num: dict[int, int] = {}
    for i, chunk in enumerate(getattr(_grounding(response), "grounding_chunks", None) or []):
        web = getattr(chunk, "web", None)
        uri = getattr(web, "uri", None)
        if not uri:
            continue
        if uri not in by_url:
            sources.append({"title": getattr(web, "title", "") or "", "url": uri})
            by_url[uri] = len(sources)
        chunk_to_num[i] = by_url[uri]
    return sources, chunk_to_num


def add_citations(text: str, supports: list[Any], chunk_to_num: dict[int, int]) -> str:
    """Insert [n] markers after each grounded segment.

    The API reports segment offsets; depending on the backend they are UTF-8 byte offsets
    or character offsets. Byte offsets are used when they reproduce segment.text.
    """
    raw = text.encode("utf-8")
    inserts: list[tuple[int, str]] = []
    use_bytes = True
    for s in supports:
        seg = getattr(s, "segment", None)
        end = getattr(seg, "end_index", None)
        nums = sorted({chunk_to_num[i] for i in (getattr(s, "grounding_chunk_indices", None) or [])
                       if i in chunk_to_num})
        if end is None or not nums:
            continue
        start = getattr(seg, "start_index", None) or 0
        seg_text = getattr(seg, "text", None)
        if seg_text and use_bytes:
            try:
                use_bytes = raw[start:end].decode("utf-8") == seg_text
            except UnicodeDecodeError:
                use_bytes = False
        inserts.append((end, "".join(f"[{n}]" for n in nums)))
    if not inserts:
        return text
    if use_bytes:
        out = raw
        for end, marker in sorted(inserts, reverse=True):
            out = out[:end] + marker.encode("utf-8") + out[end:]
        return out.decode("utf-8", errors="replace")
    out_s = text
    for end, marker in sorted(inserts, reverse=True):
        out_s = out_s[:end] + marker + out_s[end:]
    return out_s


class LLMClient:
    def __init__(self, api_key: str, model: str, llm_settings: dict[str, Any], client: Any = None):
        self.model = model
        self.max_retries = int(llm_settings["max_retries"])
        self.backoff = float(llm_settings["retry_backoff_sec"])
        self.timeout = float(llm_settings["timeout_sec"])
        self._client = client or genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(timeout=int(self.timeout * 1000)),
        )

    @classmethod
    def from_config(cls, cfg: Any) -> "LLMClient":
        return cls(cfg.gemini_api_key, cfg.gemini_model, cfg.settings["llm"])

    async def _call(self, contents: str, config: types.GenerateContentConfig) -> tuple[Any, int]:
        attempt = 0
        while True:
            attempt += 1
            try:
                response = await asyncio.wait_for(
                    self._client.aio.models.generate_content(
                        model=self.model, contents=contents, config=config
                    ),
                    timeout=self.timeout,
                )
                return response, attempt
            except Exception as exc:  # noqa: BLE001 - re-raised below
                if attempt > self.max_retries or not _is_retryable(exc):
                    raise LLMError(f"LLM 호출 실패 ({attempt}회 시도): {type(exc).__name__}: {exc}") from exc
                await asyncio.sleep(self.backoff * (2 ** (attempt - 1)))

    @staticmethod
    def _usage(response: Any) -> tuple[int, int]:
        usage = getattr(response, "usage_metadata", None)
        return (
            int(getattr(usage, "prompt_token_count", 0) or 0),
            int(getattr(usage, "candidates_token_count", 0) or 0),
        )

    async def generate_json(
        self,
        user_prompt: str,
        schema: dict[str, Any],
        temperature: float,
        system_prompt: str | None = None,
    ) -> LLMResult:
        config = types.GenerateContentConfig(
            system_instruction=system_prompt,
            temperature=temperature,
            response_mime_type="application/json",
            response_json_schema=schema,
        )
        start = time.perf_counter()
        response, attempts = await self._call(user_prompt, config)
        text = response.text or ""
        try:
            data = json.loads(text)
        except json.JSONDecodeError as exc:
            raise LLMError(f"LLM 응답이 JSON이 아닙니다: {text[:200]!r}") from exc
        tin, tout = self._usage(response)
        return LLMResult(text=text, data=data, input_tokens=tin, output_tokens=tout,
                         duration_ms=int((time.perf_counter() - start) * 1000), attempts=attempts)

    async def generate_with_search(
        self,
        user_prompt: str,
        temperature: float,
        system_prompt: str | None = None,
    ) -> LLMResult:
        config = types.GenerateContentConfig(
            system_instruction=system_prompt,
            temperature=temperature,
            tools=[types.Tool(google_search=types.GoogleSearch())],
        )
        start = time.perf_counter()
        response, attempts = await self._call(user_prompt, config)
        tin, tout = self._usage(response)
        text = response.text or ""
        sources, chunk_to_num = _extract_sources(response)
        supports = getattr(_grounding(response), "grounding_supports", None) or []
        return LLMResult(text=text, cited_text=add_citations(text, supports, chunk_to_num),
                         sources=sources, input_tokens=tin, output_tokens=tout,
                         duration_ms=int((time.perf_counter() - start) * 1000), attempts=attempts)
