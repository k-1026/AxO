"""Research agent (step 2).

For every research query in the scope, two LLM calls are made:
  1. search  : Google Search grounding -> answer text with [n] citation markers + sources
  2. extract : structure that answer into facts that point at source numbers
The code then merges all queries: sources are de-duplicated by URL and given global ids (S1..),
facts get ids (F1..), and any fact without a valid source is dropped.
"""

from __future__ import annotations

import asyncio
from datetime import datetime
from typing import Any

from app.agents.base import AgentError, BaseAgent, conform, load_template, load_validator
from app.llm import LLMError, LLMResult

FACT_FIELDS = ("value", "unit", "year")


class ResearchAgent(BaseAgent):
    name = "research"

    def __init__(self, cfg, llm, storage):
        super().__init__(cfg, llm, storage)
        self.search_template = load_template(cfg.prompts_dir / self.agent_cfg.require("search_prompt"))
        self.final_validator = load_validator(cfg.schemas_dir / self.agent_cfg.require("final_schema"))
        self.raw_output = self.agent_cfg.require("raw_output")

    # ---- one query -----------------------------------------------------
    async def _research_query(self, query: str, scope: dict, sem: asyncio.Semaphore) -> dict[str, Any]:
        ctx = {"query": query, "scope": scope, "report": self.cfg.settings["report"]}
        async with sem:
            try:
                search = await self.llm.generate_with_search(
                    self.search_template.render(**ctx), self.agent_cfg.temperature
                )
                if not search.sources:
                    return {"query": query, "status": "no_sources", "search": search, "usage": [search]}
                ext_ctx = {**ctx, "cited_text": search.cited_text or search.text, "sources": search.sources}
                extract, ext_result = await self.generate(self.render(ext_ctx), ext_ctx)
                return {"query": query, "status": "done", "search": search, "extract": extract,
                        "usage": [search, ext_result]}
            except (LLMError, AgentError) as exc:
                return {"query": query, "status": "failed", "error": str(exc), "usage": []}

    # ---- merge ---------------------------------------------------------
    def merge(self, results: list[dict[str, Any]], accessed_at: str) -> tuple[dict, list]:
        sources: list[dict[str, Any]] = []
        sid_by_url: dict[str, str] = {}
        facts: list[dict[str, Any]] = []
        queries: list[dict[str, Any]] = []
        gaps: list[str] = []
        raw: list[dict[str, Any]] = []
        dropped = 0

        for r in results:
            q = r["query"]
            if r["status"] == "failed":
                queries.append({"query": q, "status": "failed", "fact_ids": [], "error": r["error"]})
                gaps.append(f"검색 실패: {q}")
                continue
            search = r["search"]
            raw.append({"query": q, "text": search.text, "cited_text": search.cited_text,
                        "sources": search.sources})
            if r["status"] == "no_sources":
                queries.append({"query": q, "status": "no_sources", "fact_ids": []})
                gaps.append(f"출처를 찾지 못함: {q}")
                continue

            extract = r["extract"]
            publishers = {p["source_ref"]: p["publisher"] for p in extract.get("publishers", [])}
            local_to_sid: dict[int, str] = {}
            for n, s in enumerate(search.sources, start=1):
                if s["url"] not in sid_by_url:
                    sid = f"S{len(sources) + 1}"
                    sid_by_url[s["url"]] = sid
                    sources.append({
                        "id": sid,
                        "title": s["title"],
                        "url": s["url"],
                        "publisher": publishers.get(n) or s["title"],
                        "accessed_at": accessed_at,
                    })
                local_to_sid[n] = sid_by_url[s["url"]]

            fact_ids = []
            for f in extract["facts"]:
                sids = sorted({local_to_sid[n] for n in f["source_refs"] if n in local_to_sid},
                              key=lambda s: int(s[1:]))
                if not sids:
                    dropped += 1
                    continue
                fact = {"id": f"F{len(facts) + 1}", "statement": f["statement"], "query": q,
                        "source_ids": sids}
                fact.update({k: f[k] for k in FACT_FIELDS if k in f})
                facts.append(fact)
                fact_ids.append(fact["id"])
            gaps.extend(extract["data_gaps"])
            queries.append({"query": q, "status": "done", "fact_ids": fact_ids})

        data = {"facts": facts, "sources": sources, "queries": queries,
                "data_gaps": gaps, "dropped_facts": dropped}
        return data, raw

    # ---- agent entry -----------------------------------------------------
    def fallback(self, context: dict[str, Any]) -> dict[str, Any]:
        if "query" in context:  # the extract step of one query
            return conform(self.schema, {})
        return conform(self.final_validator.schema, {})

    def plan_queries(self, scope: dict[str, Any]) -> list[str]:
        """single mode: all research queries go into one search call."""
        queries = [q for q in scope.get("research_queries", []) if q.strip()]
        if not queries:
            name = scope.get("industry_definition", {}).get("name", "")
            queries = [t.format(industry=name, region=scope.get("region", ""))
                       for t in self.cfg.settings["pipeline"]["fallback_research_queries"]]
        if self.cfg.settings["pipeline"].get("research_mode", "per_query") == "single":
            return ["\n".join(f"- {q}" for q in queries)]
        return queries

    async def produce(self, run_id: str, **_: Any) -> tuple[dict[str, Any], LLMResult]:
        scope = self.storage.read_json(run_id, self.cfg.agents["orchestrator"].output)
        sem = asyncio.Semaphore(int(self.cfg.settings["pipeline"]["research_concurrency"]))
        results = await asyncio.gather(
            *(self._research_query(q, scope, sem) for q in self.plan_queries(scope))
        )
        for r in results:
            self._log(run_id, f"query_{r['status']}", query=r["query"], error=r.get("error"))

        data, raw = self.merge(results, datetime.now().astimezone().isoformat(timespec="seconds"))
        self.storage.write_json(run_id, self.raw_output, raw)

        errs = [e.message for e in self.final_validator.iter_errors(data)]
        if errs:
            raise AgentError(f"리서치 결과 형식 오류: {'; '.join(errs[:5])}")
        for q in data["queries"]:
            if q["status"] != "done" and self.lenient:
                self.note_issue(f"검색 {q['status']}: {q.get('error', '')[:200]}")
        if not data["facts"]:
            reasons = "; ".join(f"{q['query'][:60]}: {q.get('error', q['status'])}" for q in data["queries"])
            message = f"출처가 있는 사실을 하나도 수집하지 못했습니다 ({reasons[:500]})"
            if not self.lenient:
                raise AgentError(message)
            self.note_issue(message)

        usage = [u for r in results for u in r["usage"]]
        total = LLMResult(
            text="",
            input_tokens=sum(u.input_tokens for u in usage),
            output_tokens=sum(u.output_tokens for u in usage),
            duration_ms=sum(u.duration_ms for u in usage),
            attempts=sum(u.attempts for u in usage),
        )
        return data, total
