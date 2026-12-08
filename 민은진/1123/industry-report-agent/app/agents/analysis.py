"""Analysis agents (steps 3~5): market, environment, competition.

They share one flow: read scope + research, ask the LLM for an analysis that cites fact ids,
then check those ids in code. Unknown fact ids are removed; items left with no valid fact are
listed under validation.unsupported so the writer and reviewer can treat them with care.
Numbers (series, CAGR, market shares) are filled in by code from the research facts.
"""

from __future__ import annotations

import asyncio
from typing import Any

from app.agents.base import AgentError, BaseAgent
from app.calc import build_series, share_total


def _check_fact_refs(node: Any, known: set[str], path: str, report: dict[str, Any]) -> None:
    """Walk the output; filter every fact_ids list to known ids."""
    if isinstance(node, dict):
        if "fact_ids" in node and isinstance(node["fact_ids"], list):
            valid = [f for f in node["fact_ids"] if f in known]
            report["invalid_fact_refs"] += len(node["fact_ids"]) - len(valid)
            node["fact_ids"] = list(dict.fromkeys(valid))
            if not valid:
                report["unsupported"].append(path or "(root)")
        for key, value in node.items():
            if key != "fact_ids":
                _check_fact_refs(value, known, f"{path}/{key}" if path else key, report)
    elif isinstance(node, list):
        for i, item in enumerate(node):
            _check_fact_refs(item, known, f"{path}/{i}", report)


class AnalysisAgent(BaseAgent):
    def build_context(self, run_id: str, **_: Any) -> dict[str, Any]:
        scope = self.storage.read_json(run_id, self.cfg.agents["orchestrator"].output)
        research = self.storage.read_json(run_id, self.cfg.agents["research"].output)
        return {
            "scope": scope,
            "facts": research["facts"],
            "facts_by_id": {f["id"]: f for f in research["facts"]},
            "report": self.cfg.settings["report"],
            "pipeline": self.cfg.settings["pipeline"],
        }

    def postprocess(self, data: dict[str, Any], context: dict[str, Any]) -> dict[str, Any]:
        report: dict[str, Any] = {"invalid_fact_refs": 0, "unsupported": [], "warnings": []}
        _check_fact_refs(data, set(context["facts_by_id"]), "", report)
        self.compute(data, context, report)
        data["validation"] = report
        return data

    def compute(self, data: dict[str, Any], context: dict[str, Any], report: dict[str, Any]) -> None:
        """Agent-specific numbers computed in code."""


class MarketAgent(AnalysisAgent):
    name = "market"

    def compute(self, data, context, report):
        for s in data["size_series"]:
            s.update(build_series(s["fact_ids"], context["facts_by_id"]))
            if s["skipped_fact_ids"]:
                report["warnings"].append(
                    f"시리즈 '{s['name']}'에서 제외된 fact (수치·연도 없음, 단위 불일치, 연도 중복): "
                    + ", ".join(s["skipped_fact_ids"])
                )


class EnvironmentAgent(AnalysisAgent):
    name = "environment"


class CompetitionAgent(AnalysisAgent):
    name = "competition"

    def compute(self, data, context, report):
        facts = context["facts_by_id"]
        unit = context["pipeline"]["share_unit"]
        tolerance = float(context["pipeline"]["share_total_tolerance"])
        shares = []
        for p in data["players"]:
            fid = p.pop("share_fact_id", None)
            if not fid:
                continue
            f = facts.get(fid)
            if f and "value" in f and f.get("unit") == unit:
                p["share_percent"] = f["value"]
                p["share_fact_id"] = fid
                p["share_year"] = f.get("year")
                shares.append(f["value"])
            else:
                report["warnings"].append(f"{p['name']}: 점유율 fact {fid}가 없거나 단위가 {unit}가 아님")
        if shares:
            total = share_total(shares)
            data["share_total_percent"] = total
            if total > 100 + tolerance:
                report["warnings"].append(
                    f"점유율 합계가 {total}%로 100%를 넘습니다 (기준 연도나 시장 정의가 섞였을 수 있음)"
                )


ANALYSIS_AGENTS: dict[str, type[AnalysisAgent]] = {
    cls.name: cls for cls in (MarketAgent, EnvironmentAgent, CompetitionAgent)
}


async def run_analysis(cfg, llm, storage, run_id: str, only: list[str] | None = None) -> dict[str, Any]:
    """Run the analysis agents listed in settings (in parallel if enabled).

    only: run just these names (used to re-run failed or rejected agents).
    Every agent runs even if another fails; failures are raised together at the end.
    """
    names = list(only or cfg.settings["pipeline"]["analysis_agents"])
    unknown = [n for n in names if n not in ANALYSIS_AGENTS]
    if unknown:
        raise AgentError(f"알 수 없는 분석 에이전트: {', '.join(unknown)}")
    agents = [ANALYSIS_AGENTS[n](cfg, llm, storage) for n in names]

    if cfg.settings["pipeline"]["parallel_analysis"]:
        outcomes = await asyncio.gather(*(a.run(run_id) for a in agents), return_exceptions=True)
    else:
        outcomes = []
        for a in agents:
            try:
                outcomes.append(await a.run(run_id))
            except AgentError as exc:
                outcomes.append(exc)

    results, errors = {}, []
    for name, outcome in zip(names, outcomes):
        if isinstance(outcome, BaseException):
            if not isinstance(outcome, AgentError):
                raise outcome
            errors.append(f"{name}: {outcome}")
        else:
            results[name] = outcome
    if errors:
        raise AgentError("분석 에이전트 실패 — " + " | ".join(errors))
    return results
