"""Runs the agents in order and keeps state.json's overall status current.

Steps whose output file already exists are skipped, so a failed run can be resumed.
With [pipeline] continue_on_error = true, a failing step is recorded and the pipeline
keeps going so a report is always produced ("completed_with_issues").
Scope approval (web UI) and the review loop arrive in M6/M7; here approval is automatic.
"""

from __future__ import annotations

from typing import Any, Awaitable, Callable

from app.agents.analysis import run_analysis
from app.agents.base import AgentError
from app.agents.orchestrator import OrchestratorAgent
from app.agents.research import ResearchAgent
from app.agents.writer import WriterAgent
from app.config import Config
from app.llm import LLMClient
from app.storage import RunStorage

Notify = Callable[[str], None]


class Pipeline:
    def __init__(self, cfg: Config, llm: LLMClient, storage: RunStorage, notify: Notify | None = None):
        self.cfg, self.llm, self.storage = cfg, llm, storage
        self.notify = notify or (lambda msg: None)
        self.lenient = bool(cfg.settings["pipeline"].get("continue_on_error", False))

    def _status(self, run_id: str, status: str, error: str | None = None) -> None:
        state = self.storage.load_state(run_id)
        state["status"] = status
        state["error"] = error
        self.storage.save_state(run_id, state)
        self.notify(f"[{status}]" + (f" {error}" if error else ""))

    def _done(self, run_id: str, agent: str) -> bool:
        return self.storage.exists(run_id, self.cfg.agents[agent].output)

    async def _step(self, run_id: str, status: str, work: Callable[[], Awaitable[Any]], errors: list[str]) -> None:
        self._status(run_id, status)
        try:
            await work()
        except AgentError as exc:
            if not self.lenient:
                raise
            errors.append(f"{status}: {exc}")
            self.notify(f"  ↳ 문제 발생, 계속 진행: {str(exc)[:200]}")

    async def run_to_report(self, run_id: str) -> dict[str, Any]:
        errors: list[str] = []
        try:
            if not self._done(run_id, "orchestrator"):
                await self._step(run_id, "scoping",
                                 lambda: OrchestratorAgent(self.cfg, self.llm, self.storage).run(run_id), errors)
            if not self._done(run_id, "research"):
                await self._step(run_id, "researching",
                                 lambda: ResearchAgent(self.cfg, self.llm, self.storage).run(run_id), errors)
            pending = [n for n in self.cfg.settings["pipeline"]["analysis_agents"] if not self._done(run_id, n)]
            if pending:
                await self._step(run_id, "analyzing",
                                 lambda: run_analysis(self.cfg, self.llm, self.storage, run_id, only=pending), errors)
            await self._step(run_id, "writing",
                             lambda: WriterAgent(self.cfg, self.llm, self.storage).run(run_id), errors)
        except AgentError as exc:
            self._status(run_id, "failed", str(exc))
            raise

        steps = self.storage.load_state(run_id)["steps"]
        degraded = [n for n, s in steps.items() if s.get("status") in ("degraded", "failed")]
        if errors or degraded:
            self._status(run_id, "completed_with_issues", "; ".join(errors + [f"{n}: 불완전" for n in degraded])[:1000])
        else:
            self._status(run_id, "completed")
        return self.storage.load_state(run_id)
