// UI text for statuses and agents lives here (web layer), not in Python code.
const STATUS = {
  created: ["대기", "run"], scoping: ["범위 정의 중", "run"], awaiting_approval: ["승인 대기", "warn"],
  researching: ["자료 수집 중", "run"], analyzing: ["분석 중", "run"], writing: ["작성 중", "run"],
  reviewing: ["검토 중", "run"], completed: ["완료", "ok"], completed_with_issues: ["완료(일부 부족)", "warn"],
  failed: ["실패", "bad"],
};
const STEP_STATUS = {
  pending: ["대기", ""], running: ["실행 중", "run"], done: ["완료", "ok"], degraded: ["부족", "warn"], failed: ["실패", "bad"],
};
const AGENTS = {
  orchestrator: "① 범위 정의", research: "② 자료 수집", market: "③ 시장", environment: "④ 외부 환경",
  competition: "⑤ 경쟁", writer: "⑥ 작성", reviewer: "⑦ 검토",
};
const POLL_MS = 2000;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const badge = (map, key) => { const [t, cls] = map[key] || [key || "-", ""]; return `<span class="badge ${cls}">${esc(t)}</span>`; };

async function api(path, opts) {
  const res = await fetch(path, opts);
  if (!res.ok) {
    let msg = res.statusText;
    try { const j = await res.json(); msg = j.detail?.[0]?.msg || j.detail || msg; } catch {}
    throw new Error(msg);
  }
  return res.json();
}

// ---------- index ----------
async function loadRuns() {
  const body = $("runs");
  try {
    const runs = await api("/api/runs");
    body.innerHTML = runs.length ? runs.map((r) => `
      <tr>
        <td><a href="/run.html?id=${encodeURIComponent(r.run_id)}">${esc(r.input?.industry || r.run_id)}</a></td>
        <td class="hide-sm">${esc((r.input?.purpose || "").slice(0, 60))}</td>
        <td>${esc((r.created_at || "").replace("T", " ").slice(0, 16))}</td>
        <td>${badge(STATUS, r.status)}</td>
      </tr>`).join("") : `<tr><td colspan="4" class="empty">아직 리포트가 없습니다</td></tr>`;
  } catch (e) {
    body.innerHTML = `<tr><td colspan="4" class="empty">목록을 불러오지 못했습니다: ${esc(e.message)}</td></tr>`;
  }
}

function initIndex() {
  loadRuns();
  $("run-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const btn = $("submit"), err = $("form-error");
    btn.disabled = true; err.hidden = true;
    const data = Object.fromEntries(new FormData(ev.target).entries());
    try {
      const { run_id } = await api("/api/runs", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
      });
      location.href = `/run.html?id=${encodeURIComponent(run_id)}`;
    } catch (e) {
      err.textContent = `요청 실패: ${e.message}`; err.hidden = false; btn.disabled = false;
    }
  });
}

// ---------- run ----------
function initRun() {
  const id = new URLSearchParams(location.search).get("id");
  if (!id) { location.href = "/index.html"; return; }
  const base = `/api/runs/${encodeURIComponent(id)}`;
  let shownReport = false;

  $("btn-resume").addEventListener("click", async () => {
    $("btn-resume").disabled = true;
    try { await api(`${base}/resume`, { method: "POST" }); shownReport = false; poll(); }
    catch (e) { alert(e.message); }
    $("btn-resume").disabled = false;
  });

  async function poll() {
    let s;
    try { s = await api(base); } catch (e) { $("title").textContent = `불러오지 못했습니다: ${e.message}`; return; }
    $("title").textContent = s.input?.industry || id;
    $("subtitle").textContent = s.input?.purpose || "";
    $("status").outerHTML = `<span id="status">${badge(STATUS, s.status)}</span>`;

    $("steps").innerHTML = Object.entries(s.steps || {}).map(([name, st]) =>
      `<li><b>${esc(AGENTS[name] || name)}</b>${badge(STEP_STATUS, st.status)}</li>`).join("");

    const issues = Object.entries(s.steps || {}).flatMap(([n, st]) => (st.issues || []).map((i) => `${AGENTS[n] || n}: ${i}`));
    if (s.status === "failed" && s.error) issues.push(s.error);
    $("issues").hidden = !issues.length;
    $("issues").innerHTML = `<b>문제 기록</b><ul>${issues.map((i) => `<li>${esc(i.slice(0, 300))}</li>`).join("")}</ul>`;

    const f = s.files || {};
    $("btn-html").hidden = !f.html_output; $("btn-html").href = `${base}/report`;
    $("btn-pdf").hidden = !f.pdf_output; $("btn-pdf").href = `${base}/report.pdf`;
    $("btn-md").hidden = !f.report_output; $("btn-md").href = `${base}/report.md`;
    $("btn-resume").hidden = s.running || s.status !== "failed";

    if (f.html_output && !s.running && !shownReport) {
      $("viewer").src = `${base}/report?t=${Date.now()}`;
      $("report-wrap").hidden = false; shownReport = true;
    }
    if (s.running || !["completed", "completed_with_issues", "failed"].includes(s.status)) setTimeout(poll, POLL_MS);
  }
  poll();
}
