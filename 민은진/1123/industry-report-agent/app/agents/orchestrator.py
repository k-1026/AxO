"""Orchestrator agent: turns the user's request into an approved-ready scope (step 1)."""

from __future__ import annotations

from typing import Any

from app.agents.base import BaseAgent


class OrchestratorAgent(BaseAgent):
    name = "orchestrator"

    def build_context(
        self,
        run_id: str,
        user_input: dict[str, Any] | None = None,
        feedback: str | None = None,
        previous_scope: dict[str, Any] | None = None,
        **_: Any,
    ) -> dict[str, Any]:
        if user_input is None:
            user_input = self.storage.load_state(run_id)["input"]
        return {
            "user_input": user_input,
            "feedback": (feedback or "").strip(),
            "previous_scope": previous_scope,
            "report": self.cfg.settings["report"],
            "pipeline": self.cfg.settings["pipeline"],
        }

    def fallback(self, context: dict[str, Any]) -> dict[str, Any]:
        """Scope built straight from the user's request when the LLM gives nothing."""
        user = context.get("user_input")
        if user is None and context.get("run_id"):
            user = self.storage.load_state(context["run_id"])["input"]
        user = user or {}
        industry = str(user.get("industry", "")).strip()
        templates = self.cfg.settings["pipeline"]["fallback_research_queries"]
        return {
            "industry_definition": {"name": industry, "description": "", "included": [], "excluded": []},
            "region": str(user.get("region", "")),
            "period": str(user.get("period", "")),
            "horizon_years": int(self.cfg.settings["report"]["default_horizon_years"]),
            "target_reader": str(user.get("target_reader", "")),
            "decision_purpose": str(user.get("purpose", "")),
            "key_questions": [],
            "research_queries": [t.format(industry=industry, region=user.get("region", "")) for t in templates],
            "assumptions": ["범위 정의 단계가 실패해 사용자 입력값으로 범위를 대신함"],
        }

    def postprocess(self, data: dict[str, Any], context: dict[str, Any]) -> dict[str, Any]:
        limit = int(context["pipeline"]["max_research_queries"])
        data["research_queries"] = data["research_queries"][:limit]
        return data

    async def revise(self, run_id: str, feedback: str) -> dict[str, Any]:
        """Re-run with the user's feedback on the previous scope."""
        previous = self.storage.read_json(run_id, self.output_filename())
        return await self.run(run_id, feedback=feedback, previous_scope=previous)
