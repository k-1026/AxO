"""Local web server: python -m app.main  (binds to APP_HOST/APP_PORT from .env, local only)."""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path
from typing import Any

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, PlainTextResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.agents.base import AgentError
from app.config import PROJECT_ROOT, ConfigError, load_config
from app.design import load_design_system
from app.llm import LLMClient
from app.pipeline import Pipeline
from app.storage import RunStorage, StorageError

WEB_DIR = PROJECT_ROOT / "web"

cfg = load_config()
storage = RunStorage(cfg.runs_dir)
llm = LLMClient.from_config(cfg)
_tasks: dict[str, asyncio.Task] = {}

app = FastAPI(title="산업분석 리포트", docs_url=None, redoc_url=None)


class RunRequest(BaseModel):
    industry: str = Field(min_length=1, max_length=100)
    purpose: str = Field(min_length=1, max_length=500)
    region: str = Field(default="", max_length=100)
    period: str = Field(default="", max_length=50)
    target_reader: str = Field(default="", max_length=100)


def _start(run_id: str) -> None:
    async def job() -> None:
        try:
            await Pipeline(cfg, llm, storage).run_to_report(run_id)
        except AgentError:
            pass  # status "failed" is already in state.json
        finally:
            _tasks.pop(run_id, None)
    _tasks[run_id] = asyncio.create_task(job())


def _state(run_id: str) -> dict[str, Any]:
    try:
        return storage.load_state(run_id)
    except StorageError as e:
        raise HTTPException(404, str(e)) from e


def _output(run_id: str, key: str) -> Path:
    _state(run_id)
    path = cfg.runs_dir / run_id / cfg.agents["writer"].extra[key]
    if not path.is_file():
        raise HTTPException(404, "아직 생성되지 않았습니다.")
    return path


@app.post("/api/runs")
async def create_run(req: RunRequest) -> dict[str, str]:
    run_id = storage.create_run(req.model_dump(), cfg.agents.keys())
    _start(run_id)
    return {"run_id": run_id}


@app.get("/api/runs")
async def list_runs() -> list[dict[str, Any]]:
    return storage.list_runs()


@app.get("/api/runs/{run_id}")
async def get_run(run_id: str) -> dict[str, Any]:
    state = _state(run_id)
    state["running"] = run_id in _tasks
    w = cfg.agents["writer"].extra
    state["files"] = {k: (cfg.runs_dir / run_id / w[k]).is_file() for k in ("html_output", "pdf_output", "report_output")}
    return state


@app.post("/api/runs/{run_id}/resume")
async def resume_run(run_id: str) -> dict[str, str]:
    _state(run_id)
    if run_id in _tasks:
        raise HTTPException(409, "이미 실행 중입니다.")
    _start(run_id)
    return {"run_id": run_id}


@app.get("/api/runs/{run_id}/report")
async def report_html(run_id: str) -> FileResponse:
    return FileResponse(_output(run_id, "html_output"), media_type="text/html; charset=utf-8")


@app.get("/api/runs/{run_id}/report.pdf")
async def report_pdf(run_id: str) -> FileResponse:
    return FileResponse(_output(run_id, "pdf_output"), media_type="application/pdf",
                        filename=f"report-{run_id}.pdf")


@app.get("/api/runs/{run_id}/report.md")
async def report_md(run_id: str) -> FileResponse:
    return FileResponse(_output(run_id, "report_output"), media_type="text/markdown; charset=utf-8",
                        filename=f"report-{run_id}.md")


@app.get("/design.css")
async def design_css() -> PlainTextResponse:
    """Design tokens from 디자인시스템.md as CSS variables, shared by the web pages."""
    design = load_design_system(cfg.config_dir.parent / cfg.settings["report"]["design_system"])
    css = f"@import url('{design.tokens['fonts']['stylesheet']}');\n:root {{\n{design.css_variables()}\n}}\n"
    return PlainTextResponse(css, media_type="text/css")


@app.get("/")
async def index() -> RedirectResponse:
    return RedirectResponse("/index.html")


app.mount("/", StaticFiles(directory=WEB_DIR), name="web")


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    print(f"http://{cfg.app_host}:{cfg.app_port}", flush=True)
    uvicorn.run(app, host=cfg.app_host, port=cfg.app_port, log_level=cfg.log_level.lower())
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except ConfigError as e:
        print(f"설정 오류: {e}", file=sys.stderr)
        sys.exit(2)
