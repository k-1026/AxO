"""Command-line runner (until the web UI in M7).

New report from a request file:   python -m app.cli --input requests/sample_cosmetics.json
Resume a failed run:              python -m app.cli --resume 20261123-153012-a1b2
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path

from app.agents.base import AgentError
from app.config import ConfigError, load_config
from app.llm import LLMClient
from app.pipeline import Pipeline
from app.storage import RunStorage


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="산업분석 리포트 생성")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--input", type=Path, help="리포트 요청 JSON 파일")
    group.add_argument("--resume", help="이어서 실행할 run_id")
    args = parser.parse_args()

    try:
        cfg = load_config()
    except ConfigError as e:
        print(f"설정 오류: {e}", file=sys.stderr)
        return 2
    storage = RunStorage(cfg.runs_dir)
    pipeline = Pipeline(cfg, LLMClient.from_config(cfg), storage, notify=lambda m: print(m, flush=True))

    if args.input:
        request = json.loads(args.input.read_text(encoding="utf-8"))
        run_id = storage.create_run(request, cfg.agents.keys())
    else:
        run_id = RunStorage.validate_run_id(args.resume)
    print(f"run_id: {run_id}", flush=True)

    try:
        asyncio.run(pipeline.run_to_report(run_id))
    except AgentError as e:
        print(f"실패: {e}\n이어서 실행: python -m app.cli --resume {run_id}", file=sys.stderr)
        return 1
    out = cfg.runs_dir / run_id
    w = cfg.agents["writer"].extra
    print("결과 파일:")
    for key in ("html_output", "pdf_output", "report_output"):
        path = out / w[key]
        print(f"  {path}" + ("" if path.exists() else "  (생성 안 됨)"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
