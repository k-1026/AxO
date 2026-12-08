import asyncio

from app.agents.analysis import run_analysis
from app.agents.writer import WriterAgent
from app.llm import LLMError, LLMResult
from app.pipeline import Pipeline
from tests.conftest import load_fixture
from tests.test_analysis import CASES, FakeAnalysisLLM

SOURCES = [
    {"id": "S1", "title": "t1", "url": "https://example.org/1", "publisher": "식약처", "accessed_at": "2026-11-23T10:00:00+09:00"},
    {"id": "S2", "title": "t2", "url": "https://example.org/2", "publisher": "협회", "accessed_at": "2026-11-23T10:00:00+09:00"},
    {"id": "S3", "title": "unused", "url": "https://example.org/3", "publisher": "x", "accessed_at": "2026-11-23T10:00:00+09:00"},
]


class FakeWriterLLM:
    async def generate_json(self, user_prompt, schema, temperature, system_prompt=None):
        self.prompt = user_prompt
        return LLMResult(text="", data=load_fixture("writer_synthesis.json"))


class FailingLLM:
    async def generate_json(self, *a, **k):
        raise LLMError("504 DEADLINE_EXCEEDED")

    async def generate_with_search(self, *a, **k):
        raise LLMError("429 RESOURCE_EXHAUSTED")


def test_writer_renders_report(cfg, storage):
    run_id = storage.create_run({"industry": "화장품"}, cfg.agents.keys())
    storage.write_json(run_id, cfg.agents["orchestrator"].output, load_fixture("orchestrator_scope.json"))
    storage.write_json(run_id, cfg.agents["research"].output, {**CASES["research"], "sources": SOURCES})
    asyncio.run(run_analysis(cfg, FakeAnalysisLLM(CASES["llm"]), storage, run_id))

    llm = FakeWriterLLM()
    synthesis = asyncio.run(WriterAgent(cfg, llm, storage).run(run_id))

    w = cfg.agents["writer"].extra
    md = storage.read_text(run_id, w["report_output"])
    page = storage.read_text(run_id, w["html_output"])
    assert "사이드 노트" in llm.prompt                      # writing rules from 디자인시스템.md
    assert "성장했다 [S1]." in md                            # [F1][F2] -> both from S1
    assert "[F" not in md and "[F" not in page
    assert "CAGR 19.4% (2021~2024)" in page                  # chart note, computed in code
    assert "--color-primary: #B5152B;" in page               # design tokens -> CSS variables
    assert 'class="bubble k1">수출 성장' in page              # cover keywords
    assert "unused" not in page                              # only cited sources listed
    assert synthesis["citations"]["unknown_fact_refs"] == ["F99"]
    assert "<script>alert" not in page and "&lt;script&gt;" in page


def test_lenient_pipeline_still_produces_report(cfg, storage):
    cfg.settings["pipeline"]["continue_on_error"] = True
    cfg.settings["pipeline"]["research_mode"] = "single"
    run_id = storage.create_run({"industry": "화장품", "purpose": "진입 검토", "region": "한국"}, cfg.agents.keys())

    state = asyncio.run(Pipeline(cfg, FailingLLM(), storage).run_to_report(run_id))

    assert state["status"] == "completed_with_issues"
    w = cfg.agents["writer"].extra
    page = storage.read_text(run_id, w["html_output"])
    assert "화장품" in page and "생성 과정 문제" in page
    scope = storage.read_json(run_id, cfg.agents["orchestrator"].output)
    assert scope["industry_definition"]["name"] == "화장품"   # fallback scope from user input
    raw = storage.read_json(run_id, cfg.agents["research"].extra["raw_output"])
    assert len(raw) == 0                                      # one combined search call, failed
    research = storage.read_json(run_id, cfg.agents["research"].output)
    assert len(research["queries"]) == 1
