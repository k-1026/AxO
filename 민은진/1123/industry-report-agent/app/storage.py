"""File storage for runs: data/runs/{run_id}/...

All run data (state, agent outputs, report, logs) is stored as files here.
"""

from __future__ import annotations

import json
import os
import re
import secrets
import string
import tempfile
from datetime import datetime
from pathlib import Path
from typing import Any, Iterable

RUN_ID_PATTERN = re.compile(r"^\d{8}-\d{6}-[a-z0-9]{4}$")
FILENAME_PATTERN = re.compile(r"^[A-Za-z0-9_.-]+$")
STATE_FILE = "state.json"
LOG_FILE = "logs.jsonl"
_SUFFIX_CHARS = string.ascii_lowercase + string.digits


class StorageError(Exception):
    """Raised for invalid run ids, file names, or missing runs."""


def _now() -> datetime:
    return datetime.now().astimezone()


def _atomic_write(path: Path, text: str) -> None:
    """Write to a temp file in the same folder, then rename over the target."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


class RunStorage:
    def __init__(self, runs_dir: Path):
        self.runs_dir = Path(runs_dir)
        self.runs_dir.mkdir(parents=True, exist_ok=True)

    # ---- ids & paths -------------------------------------------------
    @staticmethod
    def new_run_id(now: datetime | None = None) -> str:
        now = now or _now()
        suffix = "".join(secrets.choice(_SUFFIX_CHARS) for _ in range(4))
        return f"{now:%Y%m%d-%H%M%S}-{suffix}"

    @staticmethod
    def validate_run_id(run_id: str) -> str:
        if not isinstance(run_id, str) or not RUN_ID_PATTERN.match(run_id):
            raise StorageError(f"잘못된 run_id 형식입니다: {run_id!r}")
        return run_id

    def run_dir(self, run_id: str) -> Path:
        path = self.runs_dir / self.validate_run_id(run_id)
        if not path.is_dir():
            raise StorageError(f"존재하지 않는 실행입니다: {run_id}")
        return path

    def _file(self, run_id: str, filename: str) -> Path:
        if not FILENAME_PATTERN.match(filename) or filename.startswith("."):
            raise StorageError(f"잘못된 파일명입니다: {filename!r}")
        return self.run_dir(run_id) / filename

    # ---- run lifecycle -----------------------------------------------
    def create_run(self, user_input: dict[str, Any], agent_names: Iterable[str]) -> str:
        """Create data/runs/{run_id}/ with an initial state.json and return run_id."""
        while True:
            run_id = self.new_run_id()
            path = self.runs_dir / run_id
            try:
                path.mkdir()
                break
            except FileExistsError:
                continue
        ts = _now().isoformat(timespec="seconds")
        state = {
            "run_id": run_id,
            "status": "created",
            "created_at": ts,
            "updated_at": ts,
            "input": user_input,
            "steps": {name: {"status": "pending"} for name in agent_names},
            "error": None,
        }
        _atomic_write(path / STATE_FILE, json.dumps(state, ensure_ascii=False, indent=2))
        return run_id

    def load_state(self, run_id: str) -> dict[str, Any]:
        return self.read_json(run_id, STATE_FILE)

    def save_state(self, run_id: str, state: dict[str, Any]) -> None:
        state["updated_at"] = _now().isoformat(timespec="seconds")
        self.write_json(run_id, STATE_FILE, state)

    def list_runs(self) -> list[dict[str, Any]]:
        """Summaries of all runs, newest first. Broken folders are skipped."""
        runs = []
        for path in self.runs_dir.iterdir():
            if not (path.is_dir() and RUN_ID_PATTERN.match(path.name)):
                continue
            try:
                state = json.loads((path / STATE_FILE).read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            runs.append({
                "run_id": state.get("run_id", path.name),
                "status": state.get("status"),
                "created_at": state.get("created_at"),
                "updated_at": state.get("updated_at"),
                "input": state.get("input", {}),
            })
        runs.sort(key=lambda r: r["run_id"], reverse=True)
        return runs

    # ---- files -------------------------------------------------------
    def exists(self, run_id: str, filename: str) -> bool:
        return self._file(run_id, filename).is_file()

    def write_json(self, run_id: str, filename: str, data: Any) -> Path:
        path = self._file(run_id, filename)
        _atomic_write(path, json.dumps(data, ensure_ascii=False, indent=2))
        return path

    def read_json(self, run_id: str, filename: str) -> Any:
        path = self._file(run_id, filename)
        if not path.is_file():
            raise StorageError(f"파일이 없습니다: {run_id}/{filename}")
        return json.loads(path.read_text(encoding="utf-8"))

    def write_text(self, run_id: str, filename: str, text: str) -> Path:
        path = self._file(run_id, filename)
        _atomic_write(path, text)
        return path

    def read_text(self, run_id: str, filename: str) -> str:
        path = self._file(run_id, filename)
        if not path.is_file():
            raise StorageError(f"파일이 없습니다: {run_id}/{filename}")
        return path.read_text(encoding="utf-8")

    def append_log(self, run_id: str, record: dict[str, Any]) -> None:
        record = {"ts": _now().isoformat(timespec="milliseconds"), **record}
        with self._file(run_id, LOG_FILE).open("a", encoding="utf-8", newline="\n") as f:
            f.write(json.dumps(record, ensure_ascii=False) + "\n")
