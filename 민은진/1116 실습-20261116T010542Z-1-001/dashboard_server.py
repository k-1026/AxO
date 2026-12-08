"""에이전트 대시보드 로컬 서버.

실행:  python dashboard_server.py   →  http://localhost:8765
- GET  /                 dashboard.html
- GET  /api/state        실행 상태, 에이전트별 상태, 실시간 활동
- GET  /api/log          run_log.jsonl (데모 모드면 run_log.demo.jsonl)
- GET  /api/results      엑셀 '손익' 시트의 시나리오별 월 손익·손익분기
- POST /api/run          {"prompt": "...", "demo": true|false}
- POST /api/stop

실제 실행은 Claude Code CLI(`claude -p`)를 이 폴더에서 띄우고,
stream-json 출력에서 서브에이전트 호출(Agent/Task 도구)을 읽어 상태를 표시한다.
"""
import glob
import json
import os
import shutil
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
LOG_FILE = os.path.join(ROOT, "run_log.jsonl")
DEMO_LOG_FILE = os.path.join(ROOT, "run_log.demo.jsonl")
XLSX = os.path.join(ROOT, "1116 실습", "market_model_case_student.xlsx")
HTML = os.path.join(ROOT, "dashboard.html")
PORT = int(os.environ.get("DASHBOARD_PORT", "8765"))
KST = timezone(timedelta(hours=9))

AGENTS = ["main", "researcher", "competitor-analyzer", "model-simulater", "reviewer"]

DEFAULT_PROMPT = (
    "playbook.md 절차와 CLAUDE.md 규칙에 따라 현재 엑셀 모델(1116 실습/market_model_case_student.xlsx)을 점검하라. "
    "엑셀 파일은 수정하지 않는다. 다음 순서로 서브에이전트를 실행하라: "
    "1) researcher: ② 자료 시트 값의 최신성·출처 점검, "
    "2) competitor-analyzer: ③ 경쟁비교·④ 포지셔닝 점검, "
    "3) model-simulater: ⑤~⑪ 계산 구조와 결과 점검(엑셀 수정 금지, 결과 보고만), "
    "4) reviewer: 전체 규칙 준수 점검과 가/부/조건부 시행 심사 의견. "
    "각 에이전트가 끝날 때마다 CLAUDE.md 실행 로그 규칙대로 run_log.jsonl에 한 줄씩 추가하라."
)

ALLOWED_TOOLS = "Read,Write,Edit,Glob,Grep,Bash,PowerShell,WebSearch,WebFetch,Agent,Task"

lock = threading.Lock()


def now_iso():
    return datetime.now(KST).isoformat(timespec="seconds")


def fresh_agents():
    return {a: {"status": "idle", "since": None, "activity": []} for a in AGENTS}


state = {
    "running": False,
    "mode": None,          # "real" | "demo"
    "started": None,
    "finished": None,
    "exit": None,          # "완료" | "중지" | "오류: ..."
    "pid": None,
    "agents": fresh_agents(),
    "events": [],
}
proc = None
stop_flag = threading.Event()


# ---------- 공통 ----------
def find_claude():
    env = os.environ.get("CLAUDE_BIN")
    if env and os.path.exists(env):
        return env
    w = shutil.which("claude")
    if w:
        return w
    pats = [
        os.path.expandvars(r"%LOCALAPPDATA%\Claude-Data\*\claude-code\*\*\claude.exe"),
        os.path.expanduser("~/.local/bin/claude*"),
    ]
    found = []
    for p in pats:
        found += glob.glob(p)
    found = [f for f in found if os.path.isfile(f)]
    return max(found, key=os.path.getmtime) if found else None


def event(agent, text):
    with lock:
        state["events"].append({"t": now_iso(), "agent": agent, "text": text[:300]})
        state["events"] = state["events"][-300:]
        a = state["agents"].get(agent)
        if a is not None:
            a["activity"] = (a["activity"] + [{"t": now_iso(), "text": text[:200]}])[-6:]


def set_status(agent, status):
    with lock:
        a = state["agents"].get(agent)
        if a is not None and a["status"] != status:
            a["status"] = status
            a["since"] = now_iso()


def finish(result):
    with lock:
        state["running"] = False
        state["finished"] = now_iso()
        state["exit"] = result
        state["pid"] = None
        for a in state["agents"].values():
            if a["status"] == "working":
                a["status"] = "stopped" if result == "중지" else ("done" if result == "완료" else "error")
                a["since"] = now_iso()


# ---------- 실제 실행 ----------
def short_input(name, inp):
    if not isinstance(inp, dict):
        return ""
    for k in ("description", "query", "file_path", "command", "pattern", "url", "prompt"):
        if k in inp and inp[k]:
            v = str(inp[k]).replace("\n", " ")
            return v[:120]
    return ""


def run_real(prompt):
    global proc
    exe = find_claude()
    if not exe:
        event("main", "Claude Code CLI를 찾지 못했습니다. CLAUDE_BIN 환경변수에 claude 실행 파일 경로를 지정하세요.")
        finish("오류: CLI 없음")
        return
    cmd = [exe, "-p", "--output-format", "stream-json", "--verbose",
           "--permission-mode", "acceptEdits", "--allowedTools", ALLOWED_TOOLS]
    flags = subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0
    try:
        proc = subprocess.Popen(cmd, cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, creationflags=flags)
    except Exception as e:  # noqa: BLE001
        event("main", f"실행 실패: {e}")
        finish("오류: 실행 실패")
        return
    with lock:
        state["pid"] = proc.pid
    proc.stdin.write(prompt.encode("utf-8"))
    proc.stdin.close()
    set_status("main", "working")
    event("main", f"Claude Code 실행 (PID {proc.pid})")

    tool_to_agent = {}   # Agent 도구 호출 id → 서브에이전트 이름
    for raw in proc.stdout:
        line = raw.decode("utf-8", "replace").strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            event("main", line[:200])
            continue
        mtype = msg.get("type")
        parent = msg.get("parent_tool_use_id")
        who = tool_to_agent.get(parent, "main") if parent else "main"
        content = (msg.get("message") or {}).get("content") or []
        if mtype == "assistant":
            for c in content if isinstance(content, list) else []:
                if c.get("type") == "tool_use":
                    name, inp = c.get("name"), c.get("input") or {}
                    if name in ("Agent", "Task"):
                        sub = inp.get("subagent_type") or "general-purpose"
                        tool_to_agent[c.get("id")] = sub
                        if sub not in state["agents"]:
                            with lock:
                                state["agents"][sub] = {"status": "idle", "since": None, "activity": []}
                        set_status(sub, "working")
                        event(sub, f"시작: {inp.get('description', '')}")
                    else:
                        event(who, f"{name} {short_input(name, inp)}")
                elif c.get("type") == "text" and c.get("text", "").strip():
                    event(who, c["text"].strip().replace("\n", " ")[:200])
        elif mtype == "user":
            for c in content if isinstance(content, list) else []:
                if c.get("type") == "tool_result" and c.get("tool_use_id") in tool_to_agent:
                    sub = tool_to_agent[c["tool_use_id"]]
                    set_status(sub, "error" if c.get("is_error") else "done")
                    event(sub, "완료" if not c.get("is_error") else "오류로 종료")
        elif mtype == "result":
            event("main", f"종료: {msg.get('subtype', '')} · {msg.get('num_turns', '?')}턴 · ${msg.get('total_cost_usd', 0):.2f}")
        if stop_flag.is_set():
            break
    proc.wait()
    if stop_flag.is_set():
        finish("중지")
    elif proc.returncode == 0:
        set_status("main", "done")
        finish("완료")
    else:
        set_status("main", "error")
        finish(f"오류: 종료 코드 {proc.returncode}")


def kill_proc():
    p = proc
    if p and p.poll() is None:
        if os.name == "nt":
            subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
        else:
            p.terminate()


# ---------- 데모 실행 (CLI 없이 화면 동작 확인용, run_log.demo.jsonl 사용) ----------
def demo_records():
    res = read_results()
    kr = []
    if res.get("ok"):
        for col in res["columns"]:
            kr.append({"label": "월 영업손익", "cell": col["cell"], "scenario": col["scenario"],
                       "option": col["option"], "value": col["profit"]})
    base = {"record_type": "run", "inputs": [], "changes": [], "sources": [], "assumptions_used": [],
            "key_results": [], "validation": [], "open_issues": [], "status": "완료",
            "user_approval": None, "backup": None, "corrects": None}
    return [
        ("researcher", ["자료 시트 읽기", "WebSearch 최저임금 2027", "WebSearch 대구 상가 임대료"], {
            **base, "step": "② 자료 수집", "agent": "researcher", "request": "[데모] 자료 시트 값 최신성 점검",
            "inputs": ["자료!B4:B19"], "actions": ["자료 시트 12개 참조 셀 점검"],
            "validation": [{"check": "시점 대조", "result": "주의", "note": "B17 임대료 1분기 값"}],
            "open_issues": ["자료!B17 3분기 금액 [확인필요]"], "next_step": "③ 경쟁 비교"}),
        ("competitor-analyzer", ["경쟁비교 시트 읽기", "포지셔닝 점수표 검토"], {
            **base, "step": "③ 경쟁 비교 · ④ 포지셔닝", "agent": "competitor-analyzer",
            "request": "[데모] 경쟁비교·포지셔닝 점검", "inputs": ["경쟁비교!A3:H10", "포지셔닝!A5:H21"],
            "validation": [{"check": "현상 유지·대체재 포함", "result": "통과", "note": ""}],
            "open_issues": ["쿠팡이츠 대구 신선 구색 [U]"], "next_step": "⑤ 가정 설계"}),
        ("model-simulater", ["가정 시트 하드코딩 탐지", "손익 시트 결과 읽기"], {
            **base, "step": "⑤~⑪ 계산 점검", "agent": "model-simulater", "request": "[데모] 수익모델 점검(수정 없음)",
            "inputs": ["가정!C5:E49", "손익!B4:G16"], "key_results": kr,
            "validation": [{"check": "하드코딩 없음", "result": "미통과", "note": "가정!D14·E14, E6"}],
            "next_step": "⑬ 심사"}),
        ("reviewer", ["run_log 대조", "규칙 1~14 점검"], {
            **base, "step": "⑬ 결론·심사", "agent": "reviewer", "request": "[데모] 전체 규칙 점검·심사",
            "validation": [
                {"check": "규칙 8 수식 사용", "result": "미통과", "note": "가정!D14·E14 배달대행료가 자료!B18과 연결되지 않음"},
                {"check": "규칙 8 수식 사용", "result": "미통과", "note": "가정!E6 낙관 이용률 0.32 직접 입력"},
                {"check": "playbook ⑩ 램프업", "result": "주의", "note": "램프업·투자 회수 시트 없음"},
                {"check": "playbook ⑫ 검증 계획", "result": "주의", "note": "검증계획 시트 없음"},
                {"check": "규칙 4 불리한 결과 포함", "result": "통과", "note": "세 시나리오 × 두 안 모두 계산됨"},
            ],
            "open_issues": ["판정 기준(① 단계) 미확정"], "next_step": "심사 의견: 조건부 시행(데모)"}),
    ]


def run_demo():
    open(DEMO_LOG_FILE, "w", encoding="utf-8").close()
    set_status("main", "working")
    event("main", "데모 실행 시작 (실제 에이전트는 실행되지 않음)")
    n = 0
    for agent, acts, rec in demo_records():
        if stop_flag.is_set():
            break
        set_status(agent, "working")
        event(agent, "시작")
        for a in acts:
            for _ in range(15):
                if stop_flag.is_set():
                    break
                time.sleep(0.1)
            if stop_flag.is_set():
                break
            event(agent, a)
        if stop_flag.is_set():
            break
        n += 1
        rec = {**rec, "run_id": f"D-{n:04d}", "timestamp": now_iso()}
        with open(DEMO_LOG_FILE, "a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        set_status(agent, "done")
        event(agent, "완료 · run_log 기록")
    if stop_flag.is_set():
        finish("중지")
    else:
        set_status("main", "done")
        finish("완료")


# ---------- 데이터 읽기 ----------
def read_log(path):
    records, bad = [], []
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            for i, line in enumerate(f, 1):
                if not line.strip():
                    continue
                try:
                    records.append(json.loads(line))
                except json.JSONDecodeError:
                    bad.append(i)
    return {"file": os.path.basename(path), "records": records, "bad_lines": bad}


_res_cache = {"mtime": None, "data": None}


def read_results():
    try:
        mtime = os.path.getmtime(XLSX)
    except OSError:
        return {"ok": False, "error": "엑셀 파일 없음"}
    if _res_cache["mtime"] == mtime and _res_cache["data"]:
        return _res_cache["data"]
    try:
        import openpyxl
        ws = openpyxl.load_workbook(XLSX, data_only=True, read_only=True)["손익"]
        cols = []
        for col in "BCDEFG":
            head = ws[f"{col}3"].value or ""
            opt, scn = (head.split(" ") + [""])[:2]
            cols.append({"cell": f"손익!{col}12", "option": opt, "scenario": scn,
                         "profit": ws[f"{col}12"].value, "breakeven": ws[f"{col}15"].value,
                         "daily_orders": ws[f"{col}5"].value})
        data = {"ok": True, "columns": cols,
                "updated": datetime.fromtimestamp(mtime, KST).isoformat(timespec="seconds")}
        _res_cache.update(mtime=mtime, data=data)
        return data
    except Exception as e:  # noqa: BLE001  (Excel이 파일을 잠근 경우 등)
        return _res_cache["data"] or {"ok": False, "error": f"엑셀 읽기 실패: {e}"}


# ---------- HTTP ----------
class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send_json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path in ("/", "/dashboard.html"):
            with open(HTML, "rb") as f:
                body = f.read()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
        elif path == "/api/state":
            with lock:
                s = json.loads(json.dumps(state, ensure_ascii=False))
            s["cli"] = find_claude()
            s["default_prompt"] = DEFAULT_PROMPT
            self.send_json(s)
        elif path == "/api/log":
            demo = "demo=1" in self.path if "demo=" in self.path else state["mode"] == "demo"
            self.send_json(read_log(DEMO_LOG_FILE if demo else LOG_FILE))
        elif path == "/api/results":
            self.send_json(read_results())
        else:
            self.send_json({"error": "not found"}, 404)

    def do_POST(self):
        global proc
        length = int(self.headers.get("Content-Length") or 0)
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
        except json.JSONDecodeError:
            body = {}
        path = self.path.split("?")[0]
        if path == "/api/run":
            with lock:
                if state["running"]:
                    return self.send_json({"ok": False, "error": "이미 실행 중"}, 409)
                demo = bool(body.get("demo"))
                state.update(running=True, mode="demo" if demo else "real", started=now_iso(),
                             finished=None, exit=None, pid=None, agents=fresh_agents(), events=[])
            stop_flag.clear()
            prompt = (body.get("prompt") or DEFAULT_PROMPT).strip()
            threading.Thread(target=run_demo if demo else run_real, args=() if demo else (prompt,),
                             daemon=True).start()
            self.send_json({"ok": True})
        elif path == "/api/stop":
            if not state["running"]:
                return self.send_json({"ok": False, "error": "실행 중이 아님"}, 409)
            stop_flag.set()
            kill_proc()
            event("main", "사용자가 중지함")
            self.send_json({"ok": True})
        else:
            self.send_json({"error": "not found"}, 404)


if __name__ == "__main__":
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    sys.stdout.write(f"dashboard: http://localhost:{PORT}\n")
    sys.stdout.flush()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        kill_proc()
