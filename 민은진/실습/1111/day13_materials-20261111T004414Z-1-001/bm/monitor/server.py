"""레드팀 모니터링 서버 (표준 라이브러리만 사용).

- 화면:  http://localhost:8765/
- 화면이 쓰는 API
    GET  /api/state      상태 · 로그 · 결정 항목
    POST /api/run        레드팀 실행 요청 (requests/run_*.json 생성 → Claude 세션이 감지)
    POST /api/decision   {"id", "decision": 수용|수정|반려|null, "text"}
    POST /api/apply      캔버스 반영 요청 (requests/apply_*.json 생성)
- Claude 세션이 쓰는 API
    POST /api/agent      {"team", "status": running|done|error, "note"}
    POST /api/complete   bm/redteam/*.md 를 읽어 결정 항목 · bm/redteam_log.md 생성
    POST /api/applied    {"note"} 캔버스 반영 완료 기록

결정 값 대응 (CLAUDE.md 2-3): 수용 → 반영, 수정 → 반영(수정 내용으로), 반려 → 반박
"""

import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
BM = os.path.dirname(HERE)
REDTEAM_DIR = os.path.join(BM, "redteam")
LOG_MD = os.path.join(BM, "redteam_log.md")
STATE = os.path.join(HERE, "state.json")
ITEMS = os.path.join(HERE, "items.json")
RUN_LOG = os.path.join(HERE, "run_log.md")
REQ_DIR = os.path.join(HERE, "requests")
HTML = os.path.join(HERE, "monitor.html")

TEAMS = ["investor", "customer", "competitor"]
TEAM_LABEL = {"investor": "투자자", "customer": "고객", "competitor": "경쟁사"}
DECISION_MAP = {"수용": "반영", "수정": "반영", "반려": "반박"}

LOCK = threading.Lock()


def now():
    return time.strftime("%Y-%m-%d %H:%M:%S")


def load(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def save(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def default_state():
    return {
        "run_id": None,
        "status": "idle",  # idle | requested | running | done | error
        "teams": {t: {"status": "idle", "started": None, "finished": None, "note": ""} for t in TEAMS},
        "events": [],
        "apply": {"status": "idle", "requested": None, "finished": None},
    }


def add_event(state, msg):
    ev = {"t": now(), "msg": msg}
    state["events"].append(ev)
    with open(RUN_LOG, "a", encoding="utf-8") as f:
        f.write(f"- {ev['t']} · {msg}\n")


def write_request(kind, payload):
    os.makedirs(REQ_DIR, exist_ok=True)
    name = f"{kind}_{time.strftime('%Y%m%d_%H%M%S')}.json"
    with open(os.path.join(REQ_DIR, name), "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False)
    return name


def parse_table(text):
    """레드팀 원문에서 마크다운 표의 행을 뽑는다. 머리글로 열을 찾는다."""
    rows, header = [], None
    for line in text.splitlines():
        s = line.strip()
        if not s.startswith("|"):
            if header and rows:
                break
            continue
        cells = [c.strip() for c in s.strip("|").split("|")]
        if all(set(c) <= set("-: ") for c in cells):
            continue
        if header is None:
            header = cells
            continue
        rows.append(cells)
    if not header:
        return []

    def col(*names):
        for i, h in enumerate(header):
            if any(n in h for n in names):
                return i
        return None

    i_no, i_cell, i_text, i_src = col("번호"), col("대상"), col("지적"), col("근거")
    out = []
    for r in rows:
        get = lambda i: r[i] if i is not None and i < len(r) else ""
        if not get(i_text):
            continue
        out.append({"no": get(i_no), "cell": get(i_cell), "text": get(i_text), "src": get(i_src)})
    return out


def esc(s):
    return (s or "").replace("|", "\\|").replace("\n", " ")


def write_log_md(items, run_id):
    lines = [
        "# 레드팀 로그",
        "",
        f"- 실행: {run_id}",
        "- 원문: `bm/redteam/investor.md` · `bm/redteam/customer.md` · `bm/redteam/competitor.md`",
        "- 결정 값: 수용 → 반영 · 수정 → 반영(수정 내용으로) · 반려 → 반박. 결정은 사람이 모니터링 화면에서 한다.",
        "- 캔버스는 결정이 `반영`인 줄만 고친다.",
        "",
        "| 번호 | 레드팀 | 대상 칸 | 지적 내용 | 근거 | 결정 | 비고 |",
        "|---|---|---|---|---|---|---|",
    ]
    for n, it in enumerate(items, 1):
        d = it.get("decision")
        result = DECISION_MAP.get(d, "")
        note = ""
        if d == "수용":
            note = "수용"
        elif d == "수정":
            note = "수정: " + esc(it.get("edited_text"))
        elif d == "반려":
            note = "반려"
        lines.append(
            f"| {n} | {it['team']}-{esc(it['no'])} | {esc(it['cell'])} | {esc(it['text'])} | {esc(it['src'])} | {result} | {note} |"
        )
    empty = sum(1 for it in items if not it.get("decision"))
    lines += ["", f"결정 빈칸: {empty}개 / 전체 {len(items)}개", ""]
    with open(LOG_MD, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body, ctype="application/json; charset=utf-8"):
        data = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if not n:
            return {}
        try:
            return json.loads(self.rfile.read(n).decode("utf-8"))
        except ValueError:
            return {}

    def do_GET(self):
        if self.path in ("/", "/index.html", "/monitor.html"):
            with open(HTML, "rb") as f:
                return self.send(200, f.read(), "text/html; charset=utf-8")
        if self.path.startswith("/api/state"):
            with LOCK:
                return self.send(200, {"state": load(STATE, default_state()), "items": load(ITEMS, [])})
        self.send(404, {"error": "not found"})

    def do_POST(self):
        b = self.body()
        with LOCK:
            st = load(STATE, default_state())
            items = load(ITEMS, [])

            if self.path == "/api/run":
                if st["status"] in ("requested", "running"):
                    return self.send(409, {"error": "이미 실행 중입니다."})
                run_id = time.strftime("%Y%m%d-%H%M%S")
                st["run_id"] = run_id
                st["status"] = "requested"
                for t in TEAMS:
                    st["teams"][t] = {"status": "waiting", "started": None, "finished": None, "note": ""}
                st["apply"] = {"status": "idle", "requested": None, "finished": None}
                name = write_request("run", {"run_id": run_id})
                add_event(st, f"[{run_id}] 실행 요청 · Claude 세션 대기 ({name})")
                save(STATE, st)
                return self.send(200, {"ok": True, "run_id": run_id})

            if self.path == "/api/agent":
                t, s = b.get("team"), b.get("status")
                if t not in TEAMS or s not in ("running", "done", "error"):
                    return self.send(400, {"error": "team/status 확인"})
                tm = st["teams"][t]
                tm["status"] = s
                tm["note"] = b.get("note", "")
                if s == "running":
                    tm["started"] = now()
                    st["status"] = "running"
                    add_event(st, f"redteam-{t}({TEAM_LABEL[t]}) 실행 시작")
                else:
                    tm["finished"] = now()
                    word = "검토 완료" if s == "done" else "오류"
                    add_event(st, f"redteam-{t}({TEAM_LABEL[t]}) {word}" + (f" · {tm['note']}" if tm["note"] else ""))
                save(STATE, st)
                return self.send(200, {"ok": True})

            if self.path == "/api/complete":
                new = []
                for t in TEAMS:
                    p = os.path.join(REDTEAM_DIR, f"{t}.md")
                    try:
                        with open(p, encoding="utf-8") as f:
                            rows = parse_table(f.read())
                    except OSError:
                        rows = []
                    for r in rows:
                        r.update({"id": f"{t}-{r['no'] or len(new) + 1}", "team": t,
                                  "decision": None, "edited_text": "", "decided_at": None})
                        new.append(r)
                if items and st.get("run_id"):
                    save(os.path.join(HERE, f"items_before_{st['run_id']}.json"), items)
                save(ITEMS, new)
                write_log_md(new, st.get("run_id"))
                st["status"] = "done"
                add_event(st, f"[{st.get('run_id')}] 레드팀 3개 검토 완료 · 결정 필요 항목 {len(new)}개 · redteam_log.md 생성")
                save(STATE, st)
                return self.send(200, {"ok": True, "count": len(new)})

            if self.path == "/api/decision":
                d = b.get("decision")
                if d not in ("수용", "수정", "반려", None):
                    return self.send(400, {"error": "decision 확인"})
                for it in items:
                    if it["id"] == b.get("id"):
                        if d == "수정" and not (b.get("text") or "").strip():
                            return self.send(400, {"error": "수정 내용을 입력하세요."})
                        it["decision"] = d
                        it["edited_text"] = (b.get("text") or "").strip() if d == "수정" else ""
                        it["decided_at"] = now() if d else None
                        save(ITEMS, items)
                        write_log_md(items, st.get("run_id"))
                        label = d or "결정 취소"
                        add_event(st, f"결정 · {it['id']} → {label}" + (f" ({DECISION_MAP[d]})" if d else ""))
                        save(STATE, st)
                        return self.send(200, {"ok": True})
                return self.send(404, {"error": "항목 없음"})

            if self.path == "/api/apply":
                if not items or any(not it.get("decision") for it in items):
                    return self.send(409, {"error": "결정 빈칸이 남아 있습니다."})
                if st["apply"]["status"] == "requested":
                    return self.send(409, {"error": "이미 반영 요청 중입니다."})
                st["apply"] = {"status": "requested", "requested": now(), "finished": None}
                name = write_request("apply", {"run_id": st.get("run_id")})
                n = sum(1 for it in items if it["decision"] in ("수용", "수정"))
                add_event(st, f"캔버스 반영 요청 · 반영 {n}건 · Claude 세션 대기 ({name})")
                save(STATE, st)
                return self.send(200, {"ok": True})

            if self.path == "/api/applied":
                st["apply"]["status"] = "done"
                st["apply"]["finished"] = now()
                add_event(st, "캔버스 반영 완료" + (f" · {b.get('note')}" if b.get("note") else ""))
                save(STATE, st)
                return self.send(200, {"ok": True})

        self.send(404, {"error": "not found"})


if __name__ == "__main__":
    os.makedirs(REQ_DIR, exist_ok=True)
    os.makedirs(REDTEAM_DIR, exist_ok=True)
    if not os.path.exists(STATE):
        save(STATE, default_state())
    port = int(os.environ.get("PORT", "8765"))
    print(f"레드팀 모니터: http://localhost:{port}/", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()
