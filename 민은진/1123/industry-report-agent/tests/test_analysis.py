import asyncio
import copy

import pytest

from app.agents.analysis import CompetitionAgent, MarketAgent, run_analysis
from app.agents.base import AgentError
from app.llm import LLMError, LLMResult
from tests.conftest import load_fixture

CASES = load_fixture("analysis_cases.json")


class FakeAnalysisLLM:
    """Picks the response whose marker text appears in the prompt."""

    def __init__(self, responses: dict, fail: set[str] = frozenset()):
        self.responses = copy.deepcopy(responses)
        self.fail = set(fail)
        self.calls: list[str] = []

    async def generate_json(self, user_prompt, schema, temperature, system_prompt=None):
        marker = next(m for m in self.responses if m in user_prompt)
        self.calls.append(marker)
        if marker in self.fail:
            raise LLMError("503 UNAVAILABLE")
        await asyncio.sleep(0)
        return LLMResult(text="", data=copy.deepcopy(self.responses[marker]))


@pytest.fixture
def run_id(cfg, storage):
    rid = storage.create_run({"industry": "화장품"}, cfg.agents.keys())
    storage.write_json(rid, cfg.agents["orchestrator"].output, load_fixture("orchestrator_scope.json"))
    storage.write_json(rid, cfg.agents["research"].output, CASES["research"])
    return rid


def test_market_series_and_fact_checks(cfg, storage, run_id):
    data = asyncio.run(MarketAgent(cfg, FakeAnalysisLLM(CASES["llm"]), storage).run(run_id))

    series = data["size_series"][0]
    assert series["fact_ids"] == ["F2", "F1", "F3"]  # unknown F99 removed
    assert [p["value"] for p in series["points"]] == [10, 17]  # values from facts, sorted
    assert series["cagr"] == pytest.approx(0.1935, abs=1e-4)
    assert series["skipped_fact_ids"] == ["F3"]  # different unit

    v = data["validation"]
    assert v["invalid_fact_refs"] == 2  # F99 twice
    assert "segments/1" in v["unsupported"] and "value_chain/0" in v["unsupported"]
    assert any("F3" in w for w in v["warnings"])
    assert storage.read_json(run_id, cfg.agents["market"].output) == data


def test_competition_shares_from_facts(cfg, storage, run_id):
    data = asyncio.run(CompetitionAgent(cfg, FakeAnalysisLLM(CASES["llm"]), storage).run(run_id))

    a, b, c = data["players"]
    assert a["share_percent"] == 30 and a["share_year"] == 2024
    assert "share_percent" not in c and "share_fact_id" not in c  # F1 is not a % fact
    assert data["share_total_percent"] == 110
    warnings = " ".join(data["validation"]["warnings"])
    assert "110" in warnings and "C사" in warnings


def test_run_analysis_creates_all_files(cfg, storage, run_id):
    llm = FakeAnalysisLLM(CASES["llm"])
    results = asyncio.run(run_analysis(cfg, llm, storage, run_id))

    assert set(results) == set(cfg.settings["pipeline"]["analysis_agents"])
    steps = storage.load_state(run_id)["steps"]
    for name in results:
        assert storage.exists(run_id, cfg.agents[name].output)
        assert steps[name]["status"] == "done"


def test_one_failure_keeps_other_results(cfg, storage, run_id):
    llm = FakeAnalysisLLM(CASES["llm"], fail={"외부 환경을"})

    with pytest.raises(AgentError, match="environment"):
        asyncio.run(run_analysis(cfg, llm, storage, run_id))

    steps = storage.load_state(run_id)["steps"]
    assert steps["environment"]["status"] == "failed"
    assert steps["market"]["status"] == "done" and steps["competition"]["status"] == "done"
    assert storage.exists(run_id, cfg.agents["market"].output)


def test_run_only_selected(cfg, storage, run_id):
    llm = FakeAnalysisLLM(CASES["llm"])
    results = asyncio.run(run_analysis(cfg, llm, storage, run_id, only=["market"]))
    assert list(results) == ["market"] and llm.calls == ["시장을 분석하는"]


def test_unknown_agent_rejected(cfg, storage, run_id):
    with pytest.raises(AgentError, match="알 수 없는"):
        asyncio.run(run_analysis(cfg, FakeAnalysisLLM({}), storage, run_id, only=["nope"]))
