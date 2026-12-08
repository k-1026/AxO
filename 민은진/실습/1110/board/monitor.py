#!/usr/bin/env python3
"""VOC 분류 파이프라인 관제 서버.

실행:  python board/monitor.py            (실제 에이전트 실행)
       python board/monitor.py --demo     (에이전트 없이 화면 동작만 시뮬레이션)
접속:  http://127.0.0.1:8765

단계 (화면의 불 5개)
  1 준비·무결성   voc_id 누락/중복 확인 (이 프로그램이 직접 수행)
  2 분류          review-tagger x 3묶음 (동시 실행)
  3 채점          review-grader
  4 재작업        세 묶음 중 80점 미만이면 해당 part만 다시 분류 -> 3단계로 복귀
  5 사람 대조·승인  사용자가 직접 (10건 중 9건 이상 동의)

표준 라이브러리만 사용한다. 127.0.0.1 에만 열린다.
"""
import csv
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

# ----------------------------------------------------------------- 설정
HOST, PORT = "127.0.0.1", 8765
BOARD = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("AX_PROJECT_ROOT") or BOARD.parent)
PARTS_DIR = ROOT / "ax" / "demo" / "parts"
SCORE_MD = ROOT / "ax" / "demo" / "score.md"
EVENTS = ROOT / ".claude" / "logs" / "events.jsonl"
RUN_LOGS = BOARD / "run_logs"

PART_NUMBERS = (1, 2, 3)
ROWS_PER_PART = 100
PASS_SCORE = 80
MAX_REWORK_ROUNDS = 2
ALLOWED_TAGS = ["P1", "P2", "P3", "H1", "H2", "해당없음", "검토"]
STAGES = ["준비·무결성", "분류", "채점", "재작업", "사람 대조·승인"]

# claude 헤드리스 실행 옵션. 환경에 맞게 여기만 고치면 된다.
CLAUDE_ARGS = ["-p", "--permission-mode", "acceptEdits", "--allowedTools", "Read,Glob,Grep,Write,Bash"]


def find_dir(pattern, fallback):
    hits = sorted(glob.glob(str(ROOT / pattern)))
    return Path(hits[0]) if hits else ROOT / fallback


ARCHIVE = find_dir("1110/archive*/archive", "archive")
PAINPOINT_DEF = next(iter(glob.glob(str(ROOT / "1110" / "painpoint*" / "painpoint" / "painpoint_def.md"))), "painpoint_def.md")


def find_claude():
    cands = [os.environ.get("AX_CLAUDE_BIN"), shutil.which("claude")]
    home = Path.home()
    cands += [home / ".local" / "bin" / "claude.exe", Path(os.environ.get("APPDATA", "")) / "npm" / "claude.cmd"]
    for c in cands:
        if c and Path(c).exists():
            return str(c)
    return None


# ----------------------------------------------------------------- 상태
LOCK = threading.Lock()
STOP = threading.Event()
PROCS = []
THREAD = None
DEMO = "--demo" in sys.argv or os.environ.get("AX_MONITOR_DEMO") == "1"


def fresh_state():
    return {
        "status": "idle",  # idle / running / stopped / done / error
        "mode": "demo" if DEMO else "real",
        "stages": ["idle"] * 5,  # idle / active / done / fail / skip
        "message": "대기 중입니다. 우측 상단의 실행 버튼을 누르세요.",
        "rework_round": 0,
        "integrity": None,
        "scores": None,  # {"범위":n,"근거":n,"형식":n}
        "demo_rows": None,
        "demo_review": None,
        "started_at": None,
        "finished_at": None,
    }


STATE = fresh_state()


def upd(**kw):
    with LOCK:
        STATE.update(kw)


def set_stage(i, status):
    with LOCK:
        STATE["stages"][i] = status


def say(msg):
    upd(message=msg)


# ----------------------------------------------------------------- 파일에서 읽기
def read_parts():
    rows, review = {}, 0
    for n in PART_NUMBERS:
        p = PARTS_DIR / f"part_{n}.csv"
        cnt = 0
        if p.exists():
            try:
                with open(p, encoding="utf-8-sig", newline="") as f:
                    r = list(csv.reader(f))
                data = [x for x in r[1:] if x]
                cnt = len(data)
                review += sum(1 for x in data if len(x) > 1 and x[1] == "검토")
            except OSError:
                pass
        rows[str(n)] = cnt
    return rows, review


def tail_events(limit=12):
    if not EVENTS.exists():
        return []
    try:
        with open(EVENTS, "rb") as f:
            f.seek(0, 2)
            size = f.tell()
            f.seek(max(0, size - 60000))
            lines = f.read().decode("utf-8", errors="replace").splitlines()[-limit:]
    except OSError:
        return []
    out = []
    for ln in lines:
        try:
            e = json.loads(ln)
        except ValueError:
            continue
        out.append({"ts": e.get("ts"), "event": e.get("hook_event_name", "?"), "tool": e.get("tool_name", "")})
    return out


def parse_score_md():
    if not SCORE_MD.exists():
        return None, None
    text = SCORE_MD.read_text(encoding="utf-8", errors="replace")
    m = re.search(r"SCORES:\s*범위\s*=\s*(\d+)\s*근거\s*=\s*(\d+)\s*형식\s*=\s*(\d+)", text)
    scores = {"범위": int(m.group(1)), "근거": int(m.group(2)), "형식": int(m.group(3))} if m else None
    rw = re.search(r"REWORK:\s*([0-9,\s]+|없음)", text)
    parts = []
    if rw and rw.group(1).strip() != "없음":
        parts = [int(x) for x in re.findall(r"\d+", rw.group(1)) if int(x) in PART_NUMBERS]
    return scores, parts


def snapshot():
    with LOCK:
        s = json.loads(json.dumps(STATE))
    if s["mode"] == "demo" and s["demo_rows"] is not None:
        rows, review = s["demo_rows"], s["demo_review"] or 0
    else:
        rows, review = read_parts()
    total = sum(rows.values())
    s["parts"] = {k: {"rows": v, "target": ROWS_PER_PART} for k, v in rows.items()}
    s["review"] = {"count": review, "total": total, "ratio": round(review / total * 100, 1) if total else 0.0, "limit": 5}
    s["stage_names"] = STAGES
    s["pass_score"] = PASS_SCORE
    s["events"] = tail_events()
    s["now"] = int(time.time())
    s["claude_found"] = bool(find_claude()) or DEMO
    return s


# ----------------------------------------------------------------- 파이프라인
def check_stopped():
    if STOP.is_set():
        raise InterruptedError


def sleep_s(sec):
    end = time.time() + sec
    while time.time() < end:
        check_stopped()
        time.sleep(0.1)


def integrity_check():
    expected = set()
    meta = ARCHIVE / "metadata.csv"
    if meta.exists():
        with open(meta, encoding="utf-8-sig", newline="") as f:
            expected = {r["voc_id"] for r in csv.DictReader(f)}
    seen, dup = {}, []
    for p in sorted(glob.glob(str(ARCHIVE / "batch*" / "r_*.md"))):
        text = Path(p).read_text(encoding="utf-8", errors="replace")
        m = re.search(r"voc_id:\s*(\S+)", text)
        vid = m.group(1) if m else Path(p).stem
        if vid in seen:
            dup.append(vid)
        seen[vid] = p
    missing = sorted(expected - set(seen)) if expected else []
    return {"files": len(seen), "duplicate": dup, "missing": missing, "ok": not dup and not missing and len(seen) > 0}


def run_claude(agent, prompt, tag):
    exe = find_claude()
    if not exe:
        raise RuntimeError("claude 명령을 찾을 수 없습니다. PATH에 추가하거나 환경변수 AX_CLAUDE_BIN에 경로를 지정하세요.")
    RUN_LOGS.mkdir(exist_ok=True)
    log = open(RUN_LOGS / f"{tag}.log", "wb")
    flags = subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0
    proc = subprocess.Popen(
        [exe, *CLAUDE_ARGS, "--agent", agent],
        cwd=str(ROOT), stdin=subprocess.PIPE, stdout=log, stderr=subprocess.STDOUT, creationflags=flags,
    )
    PROCS.append(proc)
    proc.stdin.write(prompt.encode("utf-8"))
    proc.stdin.close()
    return proc


def wait_all(procs):
    while any(p.poll() is None for p in procs):
        check_stopped()
        time.sleep(0.5)
    return [p.returncode for p in procs]


def backup_part(n):
    p = PARTS_DIR / f"part_{n}.csv"
    if p.exists():
        p.rename(PARTS_DIR / f"part_{n}.csv.bak-{int(time.time())}")


def tagger_prompt(n):
    return (
        f"묶음 폴더: {ARCHIVE / f'batch{n}'}\n묶음 번호 N: {n}\n"
        f"분류 기준 문서: {PAINPOINT_DEF}\n저장 위치: {PARTS_DIR / f'part_{n}.csv'}\n"
        "review-tagger 지침대로 10건씩 읽고 읽을 때마다 즉시 저장하세요. 다른 파일은 건드리지 마세요."
    )


def grader_prompt():
    return (
        f"분류 결과: {PARTS_DIR}\\part_1.csv, part_2.csv, part_3.csv\n원문: {ARCHIVE}\n분류 기준: {PAINPOINT_DEF}\n"
        f"review-grader 지침대로 채점하고 점수표를 {SCORE_MD} 에 쓰세요.\n"
        "점수표 맨 위 두 줄은 반드시 다음 형식으로 쓰세요.\n"
        "SCORES: 범위=NN 근거=NN 형식=NN\n"
        "REWORK: 1,3   (80점 미만 때문에 다시 해야 하는 part 번호. 없으면 REWORK: 없음)"
    )


def classify(parts):
    set_stage(1, "active")
    say(f"분류 중: part {', '.join(map(str, parts))} (review-tagger {len(parts)}개 동시 실행)")
    if DEMO:
        classify_demo(parts)
    else:
        PARTS_DIR.mkdir(parents=True, exist_ok=True)
        procs = []
        for n in parts:
            backup_part(n)
            procs.append(run_claude("review-tagger", tagger_prompt(n), f"tagger_{n}_{int(time.time())}"))
        codes = wait_all(procs)
        if any(c != 0 for c in codes):
            raise RuntimeError(f"review-tagger 종료 코드 {codes} (board/run_logs 확인)")
    set_stage(1, "done")


def grade():
    set_stage(2, "active")
    say("채점 중 (review-grader)")
    if DEMO:
        return grade_demo()
    SCORE_MD.parent.mkdir(parents=True, exist_ok=True)
    code = wait_all([run_claude("review-grader", grader_prompt(), f"grader_{int(time.time())}")])[0]
    if code != 0:
        raise RuntimeError(f"review-grader 종료 코드 {code} (board/run_logs 확인)")
    scores, parts = parse_score_md()
    if not scores:
        raise RuntimeError("score.md에서 SCORES 줄을 찾지 못했습니다.")
    return scores, parts


def pipeline():
    try:
        upd(status="running", started_at=int(time.time()), finished_at=None, scores=None, rework_round=0, integrity=None)
        set_stage(0, "active")
        say("voc_id 누락·중복 확인 중")
        sleep_s(1.5) if DEMO else None
        info = integrity_check()
        upd(integrity=info)
        if not info["ok"]:
            set_stage(0, "fail")
            raise RuntimeError(f"voc_id 문제: 중복 {info['duplicate'][:5]} 누락 {info['missing'][:5]}")
        set_stage(0, "done")

        classify(list(PART_NUMBERS))
        rnd = 0
        while True:
            scores, redo = grade()
            upd(scores=scores)
            set_stage(2, "done")
            if all(v >= PASS_SCORE for v in scores.values()):
                if rnd == 0:
                    set_stage(3, "skip")
                break
            rnd += 1
            upd(rework_round=rnd)
            if rnd > MAX_REWORK_ROUNDS:
                set_stage(3, "fail")
                raise RuntimeError(f"재작업 {MAX_REWORK_ROUNDS}회 후에도 80점 미만입니다. 점수표를 확인하세요.")
            set_stage(3, "active")
            classify(redo or list(PART_NUMBERS))
            set_stage(1, "done")
            set_stage(3, "done")
        set_stage(4, "active")
        upd(status="done", finished_at=int(time.time()),
            message="자동 단계 완료. 사용자 차례입니다: 10건 대조(9건 이상 동의) 후 승인해 주세요.")
    except InterruptedError:
        upd(status="stopped", finished_at=int(time.time()), message="중지되었습니다.")
        with LOCK:
            STATE["stages"] = [("idle" if s == "active" else s) for s in STATE["stages"]]
    except Exception as exc:  # noqa: BLE001
        with LOCK:
            STATE["stages"] = [("fail" if s == "active" else s) for s in STATE["stages"]]
        upd(status="error", finished_at=int(time.time()), message=f"오류: {exc}")
    finally:
        kill_all()


# ----------------------------------------------------------------- 데모(시뮬레이션)
def classify_demo(parts):
    with LOCK:
        cur = STATE["demo_rows"] or {str(n): 0 for n in PART_NUMBERS}
        for n in parts:
            cur[str(n)] = 0
        STATE["demo_rows"] = cur
        STATE["demo_review"] = 0
    for _ in range(10):
        sleep_s(0.7)
        with LOCK:
            for n in parts:
                STATE["demo_rows"][str(n)] += 10
            STATE["demo_review"] = sum(STATE["demo_rows"].values()) // 100


def grade_demo():
    sleep_s(2.5)
    if STATE["rework_round"] == 0:
        return {"범위": 100, "근거": 72, "형식": 90}, [2]
    return {"범위": 100, "근거": 91, "형식": 94}, []


# ----------------------------------------------------------------- 프로세스 제어
def kill_all():
    for p in PROCS:
        if p.poll() is None:
            try:
                if os.name == "nt":
                    subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
                else:
                    p.kill()
            except OSError:
                pass
    PROCS.clear()


def start_run():
    global THREAD
    with LOCK:
        if STATE["status"] == "running":
            return False, "이미 실행 중입니다."
    if not DEMO and not find_claude():
        return False, "claude 명령을 찾을 수 없습니다. PATH에 추가하거나 환경변수 AX_CLAUDE_BIN에 경로를 지정하세요."
    STOP.clear()
    with LOCK:
        STATE.update(fresh_state())
    THREAD = threading.Thread(target=pipeline, daemon=True)
    THREAD.start()
    return True, "시작했습니다."


def stop_run():
    with LOCK:
        running = STATE["status"] == "running"
    if not running:
        return False, "실행 중이 아닙니다."
    STOP.set()
    kill_all()
    return True, "중지를 요청했습니다."


# ----------------------------------------------------------------- HTTP
class Handler(BaseHTTPRequestHandler):
    server_version = "AxMonitor"

    def log_message(self, *a):  # 콘솔 조용히
        pass

    def _send(self, code, body, ctype="application/json; charset=utf-8"):
        data = body if isinstance(body, bytes) else body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _local_only(self):
        host = (self.headers.get("Host") or "").split(":")[0]
        origin = self.headers.get("Origin")
        ok_host = host in ("127.0.0.1", "localhost")
        ok_origin = origin is None or origin in (f"http://127.0.0.1:{PORT}", f"http://localhost:{PORT}")
        return ok_host and ok_origin

    def do_GET(self):
        if not self._local_only():
            return self._send(403, '{"error":"forbidden"}')
        if self.path.split("?")[0] in ("/", "/index.html"):
            return self._send(200, (BOARD / "index.html").read_bytes(), "text/html; charset=utf-8")
        if self.path.startswith("/api/state"):
            return self._send(200, json.dumps(snapshot(), ensure_ascii=False))
        self._send(404, '{"error":"not found"}')

    def do_POST(self):
        if not self._local_only():
            return self._send(403, '{"error":"forbidden"}')
        if self.path == "/api/run":
            ok, msg = start_run()
        elif self.path == "/api/stop":
            ok, msg = stop_run()
        else:
            return self._send(404, '{"error":"not found"}')
        self._send(200 if ok else 409, json.dumps({"ok": ok, "message": msg}, ensure_ascii=False))


def main():
    srv = ThreadingHTTPServer((HOST, PORT), Handler)
    mode = "시뮬레이션(--demo)" if DEMO else "실제 실행"
    print(f"관제 화면: http://{HOST}:{PORT}   모드: {mode}\n프로젝트 루트: {ROOT}")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        STOP.set()
        kill_all()


if __name__ == "__main__":
    main()
