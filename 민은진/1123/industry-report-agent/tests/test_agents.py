import asyncio
import json

import pytest

from app.agents.base import AgentError
from app.agents.orchestrator import OrchestratorAgent
from tests.conftest import load_fixture

USER_INPUT = {"industry": "화장품", "purpose": "신규 브랜드 진입 검토", "region": "한국"}


def _new_run(cfg, storage):
    return storage.create_run(USER_INPUT, cfg.agents.keys())


def test_orchestrator_writes_scope(cfg, storage, fake_llm_factory):
    llm = fake_llm_factory([load_fixture("orchestrator_scope.json")])
    run_id = _new_run(cfg, storage)
    agent = OrchestratorAgent(cfg, llm, storage)

    scope = asyncio.run(agent.run(run_id))

    saved = storage.read_json(run_id, cfg.agents["orchestrator"].output)
    assert saved == scope
    assert saved["industry_definition"]["name"] == "국내 화장품 산업"
    step = storage.load_state(run_id)["steps"]["orchestrator"]
    assert step["status"] == "done" and step["file"] == cfg.agents["orchestrator"].output
    events = [json.loads(l)["event"] for l in
              (storage.runs_dir / run_id / "logs.jsonl").read_text(encoding="utf-8").splitlines()]
    assert events == ["start", "done"]
    # user input from state.json is rendered into the prompt
    assert "신규 브랜드 진입 검토" in llm.prompts[0]


def test_research_queries_limited_by_settings(cfg, storage, fake_llm_factory):
    llm = fake_llm_factory([load_fixture("orchestrator_scope.json")])
    run_id = _new_run(cfg, storage)
    scope = asyncio.run(OrchestratorAgent(cfg, llm, storage).run(run_id))
    assert len(scope["research_queries"]) == cfg.settings["pipeline"]["max_research_queries"]


def test_invalid_response_retried_once(cfg, storage, fake_llm_factory):
    bad = load_fixture("orchestrator_scope.json")
    del bad["key_questions"]
    llm = fake_llm_factory([bad, load_fixture("orchestrator_scope.json")])
    run_id = _new_run(cfg, storage)

    asyncio.run(OrchestratorAgent(cfg, llm, storage).run(run_id))

    assert len(llm.prompts) == 2
    assert "key_questions" in llm.prompts[1]  # the validation error is sent back


def test_invalid_twice_fails_and_marks_state(cfg, storage, fake_llm_factory):
    bad = load_fixture("orchestrator_scope.json")
    bad["horizon_years"] = "five"
    llm = fake_llm_factory([bad, bad])
    run_id = _new_run(cfg, storage)

    with pytest.raises(AgentError):
        asyncio.run(OrchestratorAgent(cfg, llm, storage).run(run_id))

    step = storage.load_state(run_id)["steps"]["orchestrator"]
    assert step["status"] == "failed" and "horizon_years" in step["error"]
    assert not storage.exists(run_id, cfg.agents["orchestrator"].output)


def test_revise_sends_feedback_and_previous_scope(cfg, storage, fake_llm_factory):
    first = load_fixture("orchestrator_scope.json")
    second = load_fixture("orchestrator_scope.json")
    second["region"] = "아시아"
    llm = fake_llm_factory([first, second])
    run_id = _new_run(cfg, storage)
    agent = OrchestratorAgent(cfg, llm, storage)

    asyncio.run(agent.run(run_id))
    revised = asyncio.run(agent.revise(run_id, "지역을 아시아로 넓혀줘"))

    assert revised["region"] == "아시아"
    assert "지역을 아시아로 넓혀줘" in llm.prompts[1]
    assert "국내 화장품 산업" in llm.prompts[1]  # previous scope included
    assert "사용자 수정 요청" not in llm.prompts[0]


def test_missing_prompt_file_raises(cfg, storage, fake_llm_factory):
    (cfg.prompts_dir / cfg.agents["orchestrator"].prompt).unlink()
    with pytest.raises(AgentError, match="파일이 없습니다"):
        OrchestratorAgent(cfg, fake_llm_factory([]), storage)
