#!/usr/bin/env python3
"""Claude Code 훅 이벤트 기록기.

Claude Code가 stdin으로 넘겨주는 JSON을 읽어, 초 단위 시각(ts)을 붙여
<프로젝트 루트>/.claude/logs/events.jsonl 에 한 줄씩 추가한다.

- 프로젝트 루트: 환경변수 AX_PROJECT_ROOT (없으면 CLAUDE_PROJECT_DIR, 그것도 없으면 payload의 cwd)
- tool_response: 내용이 길 수 있어 앞 600자만 남긴다.
- 어떤 오류가 나도 Claude Code 작업을 막지 않도록 항상 종료 코드 0으로 끝난다.
"""
import json
import os
import sys
import time
from pathlib import Path

ENV_ROOT = "AX_PROJECT_ROOT"
MAX_RESPONSE_CHARS = 600


def project_root(payload):
    root = (
        os.environ.get(ENV_ROOT)
        or os.environ.get("CLAUDE_PROJECT_DIR")
        or payload.get("cwd")
        or os.getcwd()
    )
    return Path(root)


def truncate_response(value):
    if value is None:
        return None
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    return text[:MAX_RESPONSE_CHARS]


def main():
    raw = sys.stdin.buffer.read().decode("utf-8", errors="replace")
    payload = json.loads(raw) if raw.strip() else {}
    if not isinstance(payload, dict):
        payload = {"payload": payload}

    record = {"ts": int(time.time())}
    record.update(payload)
    if "tool_response" in payload:
        record["tool_response"] = truncate_response(payload["tool_response"])

    log_dir = project_root(payload) / ".claude" / "logs"
    log_dir.mkdir(parents=True, exist_ok=True)
    with open(log_dir / "events.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(record, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:  # 훅 실패가 작업을 막지 않게 한다
        try:
            sys.stderr.write(f"log_event.py error: {exc}\n")
        except Exception:
            pass
    sys.exit(0)
