/* 마이 기획실: 내 기획안 목록 → 기획안 보기(버전 선택, 제품 샘플·패키징·팝업 이미지 3장(스토리 비주얼, 기획안을 만들면 자동으로 차례로 생성 · 다시 만들기는 버튼)과 디자인 설명, 오른쪽 수정 챗봇).
   예전 기획안(광고 시나리오 1개 + 이미지 3장, 시나리오 3개 + 이미지 각 1장)도 그대로 보여 줘요. */
import { callApi, AuthRequired } from "./api.js";
import { mountEditChat } from "../chat/chat.js";
import { hasSupabase, supabase } from "../lib/supabase.js";
import { esc, splitPoints, breakStrength, balanceBreaks } from "../utils/text.js";
import { productVisual, evidenceChartFor } from "../app.js";
import { researchFactsHtml } from "../core/evidence.js";
import { LOADING_IMAGES } from "../config/assets.js";
import { qty, unitOf, BANNED_PHRASES } from "../config/rules.js";
import { splitCautions, baseIngredientCautions } from "./cautions.js";
import { savePlanPdf, pdfFileName } from "./pdf.js";
import { savePlanHtml } from "./html.js";

const root = () => document.querySelector("#view-my .page");
let notice = [];       // 보기 화면 위에 보여 줄 안내 (예: 기획안 만들기 직후 이미지 만드는 중)
let seq = 0;           // 늦게 도착한 응답이 화면을 덮어쓰지 않게 해요
let chat = null;       // 지금 기획안의 수정 챗봇 { planId, el } — 버전을 바꿔 다시 그려도 대화가 이어져요
let needLogin = false; // 로그인 안내를 띄운 상태인지 (로그인하면 바로 목록을 다시 불러와요)

const money = n => (Number.isFinite(n) ? `${n.toLocaleString("ko-KR")}원` : "-");
/* 단위당 가격: 마스크·패드는 매당, 나머지는 ml당 */
const perUnit = (type, price, n) => (Number.isFinite(price) && Number.isFinite(n) && n > 0 ? `${unitOf(type)}당 ${Math.round(price / n).toLocaleString("ko-KR")}원` : "-");
const ymd = s => { const d = new Date(s); return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`; };
const list = arr => (arr?.length ? `<ul>${arr.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : `<p class="my-none">없어요.</p>`);

function cautionsHtml(arr, herbName, types) {
  const split = splitCautions(arr), claim = split.claim;
  // 예전 기획안처럼 원료 항목이 없으면 기본 원료 안내를 보여 줘요 (화장품엔 원료가 꼭 들어가니까요)
  const herb = split.herb.length ? split.herb : baseIngredientCautions(herbName, types);
  return `<div class="my-cautions">
      <div class="my-caution"><h4>원료 주의사항</h4>${list(herb)}</div>
      <div class="my-caution"><h4>금지 표현 주의사항</h4>${list(claim)}
        <p class="my-ban-h">쓰지 않는 표현</p><div class="my-bans">${BANNED_PHRASES.map(b => `<span>${esc(b)}</span>`).join("")}</div></div>
    </div>`;
}

/* 챗봇 방향 수정으로 만든 버전: 바뀐 출시 방향과 항목별 변경·유지 이유 (MEJ 2026-11-30) */
const basisBadge = b => (b ? `<span class="rd-basis rd-${b === "자료" ? "fact" : b === "확인 필요" ? "check" : "idea"}">${esc(b)}</span>` : "");
function redesignSection(r) {
  if (!r || (!r.direction && !(r.items || []).length)) return "";
  const rows = (r.items || []).map(i => `<tr class="${i.decision === "변경" ? "rd-changed" : ""}"><td>${esc(i.part)}</td><td>${esc(i.decision)}</td><td>${esc(i.why)}</td><td>${basisBadge(i.basis)}</td></tr>`).join("");
  const nums = (r.numbers || []).map(n => `<li><b>${esc(n.item)}</b> · ${esc(n.status)}${n.why ? ` — ${esc(n.why)}` : ""}</li>`).join("");
  return `<section class="my-sec my-redesign">
    <h3>출시 방향 (이번 수정)</h3>
    ${r.direction ? `<p class="rd-dir">${esc(r.direction)}</p>` : ""}
    ${r.customer?.pain ? `<div class="rd-cust"><p><b>고객 불편</b> ${esc(r.customer.pain)}</p><p><b>사용 목적</b> ${esc(r.customer.purpose)} ${basisBadge(r.customer.basis)}</p></div>` : ""}
    ${rows ? `<div class="my-table"><table><thead><tr><th>항목</th><th>결정</th><th>새 타깃에게 왜</th><th>근거</th></tr></thead><tbody>${rows}</tbody></table></div>` : ""}
    ${nums ? `<h4>지금 수치가 새 타깃에도 맞는지</h4><ul class="rd-nums">${nums}</ul>` : ""}
    <p class="rd-legend">${basisBadge("자료")} 후보 자료에 있는 사실 · ${basisBadge("기획 가설")} 기획 판단 · ${basisBadge("확인 필요")} 조사해야 알 수 있음</p>
  </section>`;
}

/* 리서치 에이전트가 기획안을 만들 때 웹에서 찾은 자료 (주제별, 출처 등급·링크) */
function researchSection(r) {
  if (!r) return "";
  const topics = [...new Set((r.findings || []).map(f => f.topic))];
  const when = r.searchedAt ? ymd(r.searchedAt) : "";
  return `<section class="my-sec my-research"><h3>리서치 에이전트가 찾은 자료</h3>
    <p class="rs-meta">기획안을 만들 때 웹에서 찾은 자료예요${when ? ` (${esc(when)})` : ""}. 블로그·카페·SNS는 빼고, 주제마다 가장 공신력 있는 출처만 남겼어요.</p>
    ${topics.length ? topics.map(t => `<div class="rs-topic"><h4>${esc(t)}</h4>${researchFactsHtml(r.findings.filter(f => f.topic === t))}</div>`).join("") : `<p class="my-none">공신력 있는 출처에서 찾은 자료가 없어요.</p>`}
    ${(r.missing || []).length ? `<p class="rs-missing">찾지 못한 주제: ${esc(r.missing.join(", "))} · 추측해서 채우지 않았어요</p>` : ""}
  </section>`;
}

function message(html) { root().innerHTML = `<div class="my-msg">${html}</div>`; }
const showLoginNeeded = () => message(`<p>로그인하면 마이 기획실을 볼 수 있어요.</p>`);
const myOpen = () => !document.getElementById("view-my")?.hidden;
/* 불러오는 동안 로딩 캐릭터(두 장면이 번갈아 나와요)와 문구를 보여 줘요 */
const loading = text => message(`<div class="loading-char" aria-hidden="true">${LOADING_IMAGES.map(src => `<img src="${src}" alt="">`).join("")}</div><p>${esc(text)}</p>`);

async function guard(fn) {
  if (!hasSupabase) return message("<p>로그인 기능이 아직 연결되지 않았어요. 관리자에게 문의해 주세요.</p>");
  needLogin = false;
  try { await fn(); }
  catch (e) {
    if (e instanceof AuthRequired) { needLogin = true; showLoginNeeded(); }
    else message(`<p>${esc(e.message || "불러오지 못했어요.")}</p><button class="btn-line" type="button" data-my-list>목록으로</button>`);
  }
}

/* ── 목록 ── */
/* 콘셉트·타깃처럼 여러 문장이 이어진 글은 문장마다 한 줄씩 왼쪽 정렬로 보여 줘요 (MEJ 2026-12-01) */
/* 문장은 낱말 단위로 그려 두고, 화면 폭을 잰 뒤 줄 길이가 고르게(위 줄 ≥ 아래 줄) 뜻이 끊기는 자리에서 줄을 나눠요 (layoutLines) */
const phrased = s => `<span class="bal">${String(s ?? "").trim().split(/\s+/).filter(Boolean).map(w => `<span class="w" data-b="${breakStrength(w)}">${esc(w)}</span>`).join(" ")}</span>`;
/** .bal 문장마다 줄바꿈(<br>)을 다시 넣어요. 한 줄 최대 폭 = 제목 줄의 '버전' 칸 앞까지. 폭은 화면에 그려진 낱말을 직접 재요 */
export function layoutLines(scope) {
  if (typeof document === "undefined" || !scope) return;
  const head = scope.querySelector(".my-head"), ver = scope.querySelector(".my-ver");
  const vr = ver && ver.getBoundingClientRect(), hr = head && head.getBoundingClientRect();
  const verLeft = vr && hr && vr.top - hr.top < 60 ? vr.left - 16 : Infinity;
  for (const el of scope.querySelectorAll(".my-sec .bal")) {
    el.classList.remove("laid");
    el.querySelectorAll("br").forEach(x => x.remove());
    const words = [...el.querySelectorAll(".w")];
    if (!words.length || window.innerWidth < 640) continue; // 휴대폰은 보통 줄바꿈
    const holder = el.closest("li, p") || el.parentElement;
    const hb = holder.getBoundingClientRect(), pad = parseFloat(getComputedStyle(holder).paddingLeft) || 0;
    const left = hb.left + pad;
    const max = Math.max(160, Math.min(verLeft, Math.max(hb.right, left + 160)) - left);
    el.style.whiteSpace = "nowrap"; // 한 줄로 펴서 낱말 폭을 재요
    const rects = words.map(w => w.getBoundingClientRect());
    const widths = rects.map(r => r.width);
    const space = words.length > 1 ? Math.max(0, rects[1].left - rects[0].right) : 4;
    el.style.whiteSpace = "";
    const breaks = balanceBreaks(widths, space, words.map(w => +w.dataset.b), max);
    breaks.slice(0, -1).forEach(i => words[i].after(document.createElement("br")));
    el.classList.add("laid");
  }
}
const sentenceList = text => { const ps = splitPoints(text); return ps.length ? `<ul class="my-lines">${ps.map(x => `<li>${phrased(x)}</li>`).join("")}</ul>` : ""; };

export function showList() {
  const my = ++seq;
  notice = [];
  chat = null;
  return guard(async () => {
    loading("불러오는 중이에요…");
    const { plans } = await callApi("/api/plan-get", {});
    if (my !== seq) return;
    if (!plans.length) return message(`<p>아직 만든 기획안이 없어요.</p><p class="my-sub">출시 기획실에서 후보를 골라 [기획안 만들기]를 눌러 보세요.</p>`);
    root().innerHTML = `<h2 class="my-h">마이 기획실</h2><ul class="my-list">${plans.map(p => `
      <li><button type="button" class="my-card" data-plan="${esc(p.id)}">
        <b>${esc(p.season)} · ${esc(p.herb)}</b><span>${esc(p.purpose)}</span>
        <small>최신 v${esc(p.latest_version ?? 1)} · 수정 ${esc(ymd(p.updated_at))}</small>
      </button></li>`).join("")}</ul>`;
  });
}

/* ── 보기 ── */
const DESIGN_KINDS = ["제품 패키징", "오프라인 팝업 디자인"]; // server/agents/designer.js 와 같은 순서 (이미지 0·1)
const SHOT_KINDS = ["제품 대표 컷", "원료·질감 컷", "사용 장면 컷"]; // 예전 형식: 광고 시나리오 1개 + 이미지 3장
/* 지금 보는 버전의 형식: design(지금) / one(시나리오 1개 + 이미지 3장) / legacy(시나리오 3개 + 이미지 각 1장) */
let mode = "design";
const modeOf = c => (Array.isArray(c?.designs) && c.designs.length ? "design" : (c?.scenarios || []).length > 1 ? "legacy" : "one");
const kindsOf = m => (m === "design" ? DESIGN_KINDS : m === "one" ? SHOT_KINDS : [1, 2, 3].map(n => `시나리오 ${n}`));

const imgLabel = i => kindsOf(mode)[i] || `이미지 ${i + 1}`;

/* 예전 형식 이미지: 저장된 이미지는 그대로 보여 주고, 없으면 '이미지 준비 중'으로 둬요. */
function slotHtml(i, url) {
  if (url) return `<img src="${esc(url)}" alt="${esc(imgLabel(i))} 이미지" loading="lazy">`;
  return `<div class="my-empty"><p>이미지 준비 중이에요.</p></div>`;
}

/* 스토리 비주얼 이미지 (HSJ 2026-12-02): 0 제품 샘플 · 1 제품 패키징 · 2 브랜드 팝업.
   기획안을 만들면 자동으로 차례로 만들고(autoVisuals), 비어 있거나 멈춘 칸은 버튼으로 만들어요. 관리자 설정이 꺼져 있으면(visual_on=false) 버튼 없이 저장된 이미지만 보여요.
   하루 예산이 다 차서 대기열에 들어간 이미지는 '대기 중'으로 보여요. 예산이 초기화된 뒤(오전 9시) 자동으로 만들어요 (HSJ 12/3).
   패키징·팝업은 제품 샘플의 제품을 그대로 쓰니까 제품 샘플이 있어야 만들 수 있어요. */
const STORY_KINDS = ["제품 샘플", "제품 패키징", "브랜드 팝업"];
let vis = { plan: null, version: null, on: false, story: false, latest: false, urls: [], queued: [], stopped: {} };
const QUEUED_NOTE = "대기 중이에요. 내일 오전 9시 이후 자동으로 이미지가 만들어져요.";
const AUTO_WAIT = i => `${STORY_KINDS[i - 1]} 이미지 다음에 자동으로 만들어요.`;
function storySlot(i) {
  const url = vis.urls[i], can = vis.on && vis.latest;
  /* 자동 생성 중 (HSJ 12/4): 버튼 대신 지금 만드는 칸은 '만드는 중', 차례를 기다리는 칸은 '다음에 자동으로' 문구 */
  if (can && auto && auto.planId === vis.plan && auto.versionNo === vis.version && !vis.queued.includes(i)) {
    if (url) return `<img src="${esc(url)}" alt="${esc(STORY_KINDS[i])} 이미지" loading="lazy">`;
    if (i === auto.idx) return `<div class="my-empty"><span class="my-spin" aria-hidden="true"></span><p>${esc(STORY_KINDS[i])} 이미지를 만드는 중이에요 (30초~1분)…</p></div>`;
    if (!vis.stopped[i]) return `<div class="my-empty"><p>${esc(AUTO_WAIT(i))}</p></div>`;
  }
  if (can && vis.queued.includes(i)) return url
    ? `<img src="${esc(url)}" alt="${esc(STORY_KINDS[i])} 이미지" loading="lazy"><p class="my-queued">${esc(QUEUED_NOTE)}</p>`
    : `<div class="my-empty"><p>${esc(QUEUED_NOTE)}</p></div>`;
  if (url) return `<img src="${esc(url)}" alt="${esc(STORY_KINDS[i])} 이미지" loading="lazy">${can ? `<button class="my-regen" type="button" data-visual="${i}" data-regen="1">다시 만들기</button>` : ""}`;
  if (!can) return `<div class="my-empty"><p>이미지 준비 중이에요.</p></div>`;
  if (i > 0 && !vis.urls[0]) return `<div class="my-empty"><p>제품 샘플 이미지를 먼저 만들어 주세요.</p></div>`;
  /* 마지막 시도가 멈췄으면(쓸 수 없음·실패 등) 이유와 [다시 만들기] — [이미지 만들기]는 같은 시도라 다시 만들지 않아요 (HSJ 12/3) */
  if (vis.stopped[i]) return `<div class="my-empty"><p>${esc(vis.stopped[i])} [다시 만들기]를 누르면 새로 만들어요.</p><button class="btn-line" type="button" data-visual="${i}" data-regen="1">다시 만들기</button></div>`;
  return `<div class="my-empty"><p>${esc(STORY_KINDS[i])} 이미지가 아직 없어요.</p><button class="btn-line" type="button" data-visual="${i}">이미지 만들기</button></div>`;
}
/* 이미지 자동 생성 (HSJ 12/4): 기획안 글을 다 쓰면 버튼 없이 제품 샘플 → 패키징 → 팝업을 차례로 만들어요.
   - 이미지가 없는 칸만 만들고, 한 장이 끝날 때마다 그 칸에만 이미지가 나타나요.
     기획안을 읽는 중이니까 화면 전체를 다시 불러오지 않아요('불러오는 중' 화면·스크롤 이동 없음, HSJ 12/4).
   - 대기열에 들어갔거나(하루 예산) 멈췄거나 실패하면 거기서 멈추고, 칸에 지금처럼 이유와 [다시 만들기]가 보여요.
   - 다른 기획안·버전으로 옮기면 멈춰요. 관리자 설정이 꺼져 있거나 최신 버전이 아니면 아무것도 하지 않아요.
   - 브라우저가 차례로 부르는 방식이라 탭을 닫으면 남은 이미지는 만들지 않아요 (다시 열면 [이미지 만들기] 버튼). */
let auto = null; // 자동 생성 중이면 { planId, versionNo, idx(지금 만드는 이미지 번호) }
export async function autoVisuals(planId) {
  if (auto || root().dataset.plan !== planId || !vis.on || !vis.story || !vis.latest) return;
  const versionNo = Number(root().dataset.version);
  const here = () => root().dataset.plan === planId && root().dataset.version === String(versionNo);
  auto = { planId, versionNo, idx: null };
  try {
    for (const idx of [0, 1, 2]) {
      if (!here()) return;
      if (vis.urls[idx]) continue;
      if (vis.queued.includes(idx) || vis.stopped[idx]) return;
      auto.idx = idx;
      refreshStorySlots();
      let r;
      try {
        r = await callApi("/api/plan-visual", { plan_id: planId, version_no: versionNo, idx, regenerate: false });
      } catch (e) {
        const why = e instanceof AuthRequired ? "로그인이 만료됐어요. 다시 로그인해 주세요." : (e.message || "이미지를 만들지 못했어요. 잠시 후 다시 시도해 주세요.");
        auto = null;
        if (!here()) return;
        showNotice(why);
        await refreshVis(planId, versionNo, here); // 대기열·멈춤 상태를 받아 칸에 보여 줘요
        return;
      }
      if (!here()) return;
      if (r?.url) { vis.urls[idx] = r.url; delete vis.stopped[idx]; }
      else await refreshVis(planId, versionNo, here);
    }
  } finally {
    if (auto?.planId === planId) auto = null;
    if (here()) refreshStorySlots(); // 멈춘 뒤 기다리던 칸은 원래 모습([이미지 만들기] 등)으로
  }
}
/* 이미지 상태(주소·대기열·멈춤)만 조용히 다시 받아요. 화면 전체는 다시 그리지 않아요. 못 받아도 그대로 둬요. */
async function refreshVis(planId, versionNo, here) {
  try {
    const d = await callApi("/api/plan-get", { plan_id: planId, version_no: versionNo });
    if (!here()) return;
    if (d.image_layout === "story") vis.urls = d.image_urls || [];
    vis.queued = Array.isArray(d.image_queued) ? d.image_queued : [];
    vis.stopped = d.image_stopped && typeof d.image_stopped === "object" ? d.image_stopped : {};
  } catch { /* 칸은 지금 상태 그대로 */ }
}
/* 기획안 위 안내 칸에 문구를 보여 줘요 (없으면 [← 목록] 바로 아래에 만들어요) */
function showNotice(text) {
  const main = root().querySelector(".my-main");
  if (!main) return;
  let box = main.querySelector(".my-notice");
  if (!box) { main.querySelector(".my-back")?.insertAdjacentHTML("afterend", `<div class="my-notice" role="status"></div>`); box = main.querySelector(".my-notice"); }
  if (box) box.innerHTML = `<p>${esc(text)}</p>`;
}
/* 이미지 칸 3개만 지금 상태로 다시 그려요 (기획안 전체를 다시 불러오지 않아요) */
function refreshStorySlots() {
  root().querySelectorAll("[data-story]").forEach(el => { el.innerHTML = storySlot(Number(el.dataset.story)); });
}

async function makeVisual(btn, idx, regenerate) {
  if (auto) return; // 자동 생성 중에는 버튼으로 따로 만들지 않아요
  if (regenerate && idx === 0 && (vis.urls[1] || vis.urls[2]) && !window.confirm("제품 샘플을 다시 만들면 지금 패키징·팝업 이미지는 숨겨지고, 새 제품 샘플로 다시 만들어야 해요. 다시 만들까요?")) return;
  const planId = root().dataset.plan, versionNo = Number(root().dataset.version);
  const slot = btn.closest("[data-slot]");
  root().querySelectorAll("[data-visual]").forEach(b => { b.disabled = true; });
  slot.innerHTML = `<div class="my-empty"><span class="my-spin" aria-hidden="true"></span><p>이미지를 만드는 중이에요 (30초~1분)…</p></div>`;
  /* 끝나면 화면 전체를 다시 불러오지 않고 이미지 칸만 바꿔요 ('불러오는 중' 화면·스크롤 이동 없음, HSJ 12/4) */
  const here = () => root().dataset.plan === planId && root().dataset.version === String(versionNo);
  try {
    const r = await callApi("/api/plan-visual", { plan_id: planId, version_no: versionNo, idx, regenerate });
    if (!here()) return;
    if (r?.url) { vis.urls[idx] = r.url; delete vis.stopped[idx]; }
    if (regenerate && idx === 0) vis.urls = [vis.urls[0]]; // 새 제품 샘플이면 지금 패키징·팝업은 숨겨져요
  } catch (e) {
    const why = e instanceof AuthRequired ? "로그인이 만료됐어요. 다시 로그인해 주세요." : (e.message || "이미지를 만들지 못했어요. 잠시 후 다시 시도해 주세요.");
    if (!here()) return;
    showNotice(why);
  }
  await refreshVis(planId, versionNo, here); // 서버 기준 이미지·대기열·멈춤 상태로 맞춰요
  if (here()) refreshStorySlots();
}

const scenarioBody = s => `<div class="my-scn-body">
      <h4>${esc(s.title)}</h4>
      <p class="my-meta">채널 ${esc(s.channel)} · 타깃 ${esc(s.target)}</p>
      <p>${esc(s.concept)}</p>
      <ol class="my-cuts">${(s.cuts || []).map(c => `<li><span>${esc(c.scene)}</span><q>${esc(c.copy)}</q></li>`).join("")}</ol>
    </div>`;

/* 예전 형식: 시나리오마다 이미지 1장 */
function legacyScenarioHtml(s, i, url) {
  return `<article class="my-scn"><div class="my-img" data-slot>${slotHtml(i, url)}</div>${scenarioBody(s)}</article>`;
}

/* 지금 형식: 제품 패키징 · 오프라인 팝업 디자인, 이미지 1장씩 + 간단한 설명 */
function designSection(designs, urls) {
  return DESIGN_KINDS.map((k, i) => {
    const d = designs[i] || {};
    return `<section class="my-sec"><h3>${esc(vis.story ? STORY_KINDS[i + 1] : k)}</h3><figure class="my-design">
      <div class="my-img${vis.story ? ` my-story" data-story="${i + 1}` : ""}" data-slot>${vis.story ? storySlot(i + 1) : slotHtml(i, urls[i])}</div>
      <figcaption>${d.title && d.title !== k ? `<b>${esc(d.title)}</b>` : ""}<p>${esc(d.description ?? "")}</p></figcaption>
    </figure></section>`;
  }).join("");
}

/* 예전 형식: 광고 시나리오 1개 + 이미지 3장 / 시나리오 3개 + 이미지 각 1장 */
function scenarioSection(scenarios, urls) {
  if (mode === "legacy") return `<section class="my-sec"><h3>시나리오</h3><div class="my-scns">${scenarios.slice(0, 3).map((s, i) => legacyScenarioHtml(s, i, urls[i])).join("")}</div></section>`;
  const s = scenarios[0];
  return `<section class="my-sec"><h3>광고 시나리오</h3>${s ? `<article class="my-scn my-scn-one">${scenarioBody(s)}</article>` : `<p class="my-none">없어요.</p>`}</section>
    <section class="my-sec"><h3>광고 이미지</h3><div class="my-shots">${SHOT_KINDS.map((k, i) => `<figure class="my-shot"><div class="my-img" data-slot>${slotHtml(i, urls[i])}</div><figcaption>${esc(k)}</figcaption></figure>`).join("")}</div></section>`;
}

function render(d) {
  const c = d.version.content, p = c.plan ?? {}, isLatest = d.version.version_no === d.latest_version_no;
  const scenarios = c.scenarios || [];
  mode = modeOf(c);
  /* 스토리 이미지 형식: 저장된 스토리 이미지가 있거나, 이미지 만들기가 켜져 있으면 (그때는 예전 형식 이미지는 보이지 않아요) */
  const story = d.image_layout === "story" || !!d.visual_on;
  vis = { plan: d.plan.id, version: d.version.version_no, on: !!d.visual_on, story, latest: isLatest, urls: d.image_layout === "story" ? (d.image_urls || []) : [], queued: Array.isArray(d.image_queued) ? d.image_queued : [], stopped: d.image_stopped && typeof d.image_stopped === "object" ? d.image_stopped : {} };
  const rows = (p.products || []).map(x => `<tr><td>${esc(x.name)}</td><td>${x.ml ? esc(qty(x.type, x.ml)) : "-"}</td><td>${money(x.price)}</td><td>${perUnit(x.type, x.price, x.ml)}</td><td>${esc(x.role ?? "")}</td><td>${esc(x.status ?? "")}</td></tr>`).join("");
  root().innerHTML = `<div class="my-layout"><div class="my-main">
    <button class="btn-line my-back" type="button" data-my-list>← 목록</button>
    ${notice.length ? `<div class="my-notice" role="status">${notice.map(n => `<p>${esc(n)}</p>`).join("")}</div>` : ""}
    <div class="my-head">
      <div><div class="herb">${esc(d.plan.season)} · ${esc(d.plan.herb)} · ${esc(d.plan.purpose)}</div><h2>${esc(p.concept_name ?? "")}</h2></div>
      <div class="my-tools">
        <label class="my-ver">버전 <select id="my-ver">${d.versions.map(n => `<option value="${n}"${n === d.version.version_no ? " selected" : ""}>v${n}${n === d.latest_version_no ? " (최신)" : ""}</option>`).join("")}</select></label>
        <div class="my-save">
          <button class="btn-line" type="button" data-my-save aria-haspopup="menu" aria-expanded="false">저장</button>
          <div class="my-save-menu" role="menu" hidden>
            <button type="button" role="menuitem" data-my-pdf><b>PDF로 저장</b><small>인쇄 창에서 'PDF로 저장' 선택</small></button>
            <button type="button" role="menuitem" data-my-html><b>HTML로 저장</b><small>이미지까지 담긴 웹페이지 파일</small></button>
          </div>
        </div>
      </div>
    </div>
    <p class="my-print-meta">HerbHub 출시 기획실 · 버전 v${esc(d.version.version_no)}${isLatest ? " (최신)" : ""} · ${esc(ymd(new Date()))} 저장</p>
    ${isLatest ? "" : `<p class="my-old">지난 버전이에요.</p>`}
    ${redesignSection(c.redesign)}
    <section class="my-sec"><h3>콘셉트</h3>${sentenceList(p.concept)}</section>
    <section class="my-sec"><h3>타깃</h3>${sentenceList(p.target)}</section>
    <section class="my-sec"><h3>핵심 문구</h3>${(p.key_claims || []).length ? `<ul class="my-lines">${p.key_claims.map(x => `<li>${phrased(x)}</li>`).join("")}</ul>` : ""}</section>
    ${(v => v ? `<section class="my-sec my-evidence"><h3>수치로 보는 근거</h3>${v}</section>` : "")(evidenceChartFor(d.plan.herb, d.plan.season, c.research, d.plan.purpose, c.demand || (c.demandNote ? { note: c.demandNote } : null)))}
    ${researchSection(c.research)}
    <section class="my-sec"><h3>제품 구성 예시</h3><div class="my-table"><table><thead><tr><th>이름</th><th>용량</th><th>정가</th><th>단위당 가격</th><th>역할</th><th>구분</th></tr></thead><tbody>${rows}</tbody></table></div></section>
    <section class="my-sec"><h3>주의사항</h3>${cautionsHtml(p.cautions, d.plan.herb, (p.products || []).map(x => x.type))}</section>
    ${story ? `<section class="my-sec"><h3>제품 이미지</h3><div class="my-product"><div class="my-img my-story" data-slot data-story="0">${storySlot(0)}</div></div></section>`
      : (v => v ? `<section class="my-sec"><h3>제품 이미지</h3><div class="my-product">${v}</div></section>` : "")(productVisual(d.plan.season, d.plan.herb, d.plan.purpose, p.products))}
    ${mode === "design" ? designSection(c.designs, d.image_urls || []) : scenarioSection(scenarios, d.image_urls || [])}
    </div><aside class="my-side" aria-label="기획안 수정"></aside></div>`;
  /* 글꼴을 다 불러온 뒤, 그리고 창 크기가 바뀔 때마다 줄을 다시 나눠요 */
  const relayout = () => layoutLines(root().querySelector(".my-main"));
  relayout();
  document.fonts?.ready?.then(relayout);
  if (!window.__myLinesResize) { window.__myLinesResize = true; let t; window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(() => layoutLines(root().querySelector(".my-main")), 150); }); }
  root().dataset.plan = d.plan.id;
  root().dataset.version = d.version.version_no;
  checkDownloaded(d.plan.id, d.version.version_no);
  root().dataset.latest = isLatest ? "1" : "0";
  root().dataset.pdfName = pdfFileName({ season: d.plan.season, herb: d.plan.herb, purpose: d.plan.purpose, conceptName: p.concept_name, versionNo: d.version.version_no });
  attachChat(d.plan.id, isLatest);
}

/* 저장 메뉴: [저장]을 누르면 PDF·HTML 중에서 골라요. 바깥을 누르거나 Esc 를 누르면 닫혀요. */
function closeSaveMenu() {
  const menu = root()?.querySelector(".my-save-menu");
  if (!menu || menu.hidden) return;
  menu.hidden = true;
  root().querySelector("[data-my-save]")?.setAttribute("aria-expanded", "false");
}
function toggleSaveMenu(btn) {
  const menu = btn.parentElement.querySelector(".my-save-menu");
  const open = menu.hidden;
  menu.hidden = !open;
  btn.setAttribute("aria-expanded", String(open));
  if (open) menu.querySelector("button")?.focus();
}
async function saveHtml() {
  const btn = root().querySelector("[data-my-save]");
  btn.disabled = true;
  btn.textContent = "저장 중…";
  try { await savePlanHtml(root().querySelector(".my-main"), root().dataset.pdfName || "HerbHub 기획안"); }
  catch { alert("HTML 파일을 만들지 못했어요. 잠시 후 다시 시도해 주세요."); }
  finally { if (btn.isConnected && btn.textContent === "저장 중…") { markDownloaded(); } }
}
/* 저장(PDF·HTML)은 버전마다 한 번만 (MEJ 결정 2026-12-02). Supabase plan_downloads 표에 (기획안, 버전) 한 줄만 들어가요.
   표가 아직 없으면(SQL 실행 전) 막지 않고 저장해요. */
const DOWNLOADED_MSG = "이 버전은 이미 저장했어요. 저장은 버전마다 한 번이에요. 기획안을 수정해 새 버전이 생기면 다시 저장할 수 있어요.";
const tableMissing = err => /42P01|PGRST205|plan_downloads/.test(`${err?.code || ""} ${err?.message || ""}`) && !/23505/.test(err?.code || "");
function markDownloaded() {
  const btn = root()?.querySelector("[data-my-save]");
  if (!btn) return;
  btn.disabled = true; btn.textContent = "저장함"; btn.title = DOWNLOADED_MSG;
}
async function checkDownloaded(planId, versionNo) {
  if (!hasSupabase || !planId) return;
  const { data, error } = await supabase.from("plan_downloads").select("kind").eq("plan_id", planId).eq("version_no", Number(versionNo)).maybeSingle();
  if (!error && data && root().dataset.plan === planId && root().dataset.version === String(versionNo)) markDownloaded();
}
async function claimDownload(kind) {
  const planId = root().dataset.plan, versionNo = Number(root().dataset.version);
  if (!hasSupabase || !planId) return true;
  if (!window.confirm(`이 버전(v${versionNo})은 한 번만 저장할 수 있어요.${kind === "pdf" ? " 인쇄 창이 열리면 대상을 'PDF로 저장'으로 꼭 골라 주세요." : ""} 저장할까요?`)) return false;
  const { data: u } = await supabase.auth.getUser();
  const { error } = await supabase.from("plan_downloads").insert({ plan_id: planId, version_no: versionNo, user_id: u?.user?.id, kind });
  if (!error) { markDownloaded(); return true; }
  if (error.code === "23505") { markDownloaded(); alert(DOWNLOADED_MSG); return false; }
  if (tableMissing(error)) return true;
  alert("저장 기록을 남기지 못했어요. 잠시 후 다시 시도해 주세요.");
  return false;
}
document.addEventListener("click", e => { if (!e.target.closest?.(".my-save")) closeSaveMenu(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeSaveMenu(); });

/* 최신 버전에서만 수정 챗봇을 붙여요. 같은 기획안이면 만들어 둔 패널을 옮겨 붙여서 대화가 이어져요. */
function attachChat(planId, isLatest) {
  const side = root().querySelector(".my-side");
  if (!isLatest) {
    side.innerHTML = `<div class="my-side-note"><p>수정은 최신 버전에서 할 수 있어요.</p><button class="btn-line" type="button" data-go-latest>최신 버전 보기</button></div>`;
    return;
  }
  if (chat?.planId === planId) { side.appendChild(chat.el); return; }
  chat = { planId, el: mountEditChat(side, {
    planId,
    getVersionNo: () => Number(root().dataset.version),
    getImageKinds: () => kindsOf(mode),
    onApplied: versionNo => afterEdit(planId, versionNo),
    onStale: () => openPlan(planId)
  }) };
}

/* 수정을 적용하면 새 버전을 열어요 (이미지는 만들지 않아요). */
async function afterEdit(planId, versionNo) {
  await openPlan(planId, versionNo);
}

export function openPlan(planId, versionNo, notes) {
  const my = ++seq;
  notice = notes ?? [];
  return guard(async () => {
    loading("불러오는 중이에요…");
    const d = await callApi("/api/plan-get", versionNo ? { plan_id: planId, version_no: versionNo } : { plan_id: planId });
    if (my !== seq) return;
    render(d);
  });
}

export function initMy() {
  document.querySelector('.menu [data-view="my"]')?.addEventListener("click", showList);
  /* 로그인·로그아웃하면 새로고침 없이 마이 기획실을 바로 바꿔요.
     Supabase 는 로그인이 유지된 상태에서도 탭으로 돌아올 때 세션을 다시 확인하고 SIGNED_IN 알림을 한 번 더 보내요.
     (다시 로그인하는 게 아니라 "아직 로그인돼 있어요"라는 알림) 그래서 로그인 안내를 띄운 때만 목록을 다시 불러와요. */
  supabase?.auth.onAuthStateChange(event => {
    if (event === "SIGNED_IN" && needLogin && myOpen()) showList();
    if (event === "SIGNED_OUT") {
      ++seq; chat = null; needLogin = true;
      if (myOpen()) showLoginNeeded(); else root().innerHTML = "";
    }
  });
  root()?.addEventListener("click", e => {
    const t = e.target.closest("button");
    if (!t) return;
    if (t.dataset.visual != null) makeVisual(t, Number(t.dataset.visual), t.dataset.regen === "1");
    else if (t.dataset.plan) openPlan(t.dataset.plan);
    else if ("myList" in t.dataset) showList();
    else if ("goLatest" in t.dataset) openPlan(root().dataset.plan);
    else if ("mySave" in t.dataset) toggleSaveMenu(t);
    else if ("myPdf" in t.dataset) { closeSaveMenu(); claimDownload("pdf").then(ok => ok && savePlanPdf(root().querySelector(".my-main"), root().dataset.pdfName || "HerbHub 기획안")); }
    else if ("myHtml" in t.dataset) { closeSaveMenu(); claimDownload("html").then(ok => ok && saveHtml()); }
  });
  root()?.addEventListener("change", e => {
    if (e.target.id === "my-ver") openPlan(root().dataset.plan, Number(e.target.value));
  });
}
