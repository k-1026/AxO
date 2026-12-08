import json
from datetime import datetime

import pytest

from app.storage import RUN_ID_PATTERN, RunStorage, StorageError

AGENTS = ["orchestrator", "research", "writer"]


@pytest.fixture
def storage(tmp_path):
    return RunStorage(tmp_path / "runs")


def test_run_id_format():
    run_id = RunStorage.new_run_id(datetime(2026, 11, 23, 15, 30, 12))
    assert run_id.startswith("20261123-153012-")
    assert RUN_ID_PATTERN.match(run_id)


def test_create_run_writes_initial_state(storage):
    run_id = storage.create_run({"industry": "화장품"}, AGENTS)
    state = storage.load_state(run_id)
    assert state["status"] == "created"
    assert state["input"] == {"industry": "화장품"}
    assert set(state["steps"]) == set(AGENTS)
    assert all(s["status"] == "pending" for s in state["steps"].values())
    # Korean is stored as-is, not \u-escaped
    raw = (storage.runs_dir / run_id / "state.json").read_text(encoding="utf-8")
    assert "화장품" in raw


def test_save_state_updates_timestamp(storage):
    run_id = storage.create_run({}, AGENTS)
    state = storage.load_state(run_id)
    state["status"] = "scoping"
    state["updated_at"] = "old"
    storage.save_state(run_id, state)
    reloaded = storage.load_state(run_id)
    assert reloaded["status"] == "scoping"
    assert reloaded["updated_at"] != "old"


def test_json_and_text_roundtrip(storage):
    run_id = storage.create_run({}, AGENTS)
    storage.write_json(run_id, "01_scope.json", {"a": [1, 2]})
    assert storage.exists(run_id, "01_scope.json")
    assert storage.read_json(run_id, "01_scope.json") == {"a": [1, 2]}
    storage.write_text(run_id, "report.md", "# 제목\n")
    assert storage.read_text(run_id, "report.md") == "# 제목\n"


def test_atomic_write_leaves_no_temp_files(storage):
    run_id = storage.create_run({}, AGENTS)
    storage.write_json(run_id, "x.json", {"k": 1})
    names = [p.name for p in (storage.runs_dir / run_id).iterdir()]
    assert not any(n.endswith(".tmp") for n in names)


def test_append_log(storage):
    run_id = storage.create_run({}, AGENTS)
    storage.append_log(run_id, {"agent": "research", "event": "start"})
    storage.append_log(run_id, {"agent": "research", "event": "done"})
    lines = (storage.runs_dir / run_id / "logs.jsonl").read_text(encoding="utf-8").splitlines()
    assert [json.loads(l)["event"] for l in lines] == ["start", "done"]
    assert "ts" in json.loads(lines[0])


def test_list_runs_newest_first_and_skips_broken(storage):
    older = "20261101-000000-aaaa"
    newer = "20261120-000000-bbbb"
    for rid in (older, newer):
        (storage.runs_dir / rid).mkdir()
        (storage.runs_dir / rid / "state.json").write_text(
            json.dumps({"run_id": rid, "status": "completed"}), encoding="utf-8"
        )
    (storage.runs_dir / "20261121-000000-cccc").mkdir()  # no state.json
    (storage.runs_dir / "not-a-run").mkdir()
    assert [r["run_id"] for r in storage.list_runs()] == [newer, older]


@pytest.mark.parametrize("bad", ["../etc", "20261123-153012-ABCD", "x", "20261123-153012-ab/c"])
def test_invalid_run_id_rejected(storage, bad):
    with pytest.raises(StorageError):
        storage.load_state(bad)


def test_unknown_run_rejected(storage):
    with pytest.raises(StorageError, match="존재하지 않는"):
        storage.load_state("20261123-153012-zzzz")


@pytest.mark.parametrize("bad", ["../state.json", "a/b.json", ".hidden", "a\\b.json"])
def test_invalid_filename_rejected(storage, bad):
    run_id = storage.create_run({}, AGENTS)
    with pytest.raises(StorageError):
        storage.write_json(run_id, bad, {})
