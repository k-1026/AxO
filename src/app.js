import { SEASON_PICKER } from "./config/season-picker.js";
import { candidateCardsHtml } from "./candidate-cards.js";
import { statNote, CONCERN_NOTE } from "./config/evidence-notes.js";
import { climateHypothesis } from "./core/climate-hypothesis.js";
import { colorTrendHtml, colorsFromSnapshot } from "./core/color-trend.js";
import { planPoints, planPointsHtml } from "./core/plan-points.js";
import { COLOR_OF_YEAR, SEASON_COLORS } from "./config/color-trends.js";
import { seasonKeywords, seasonKeywordsHtml } from "./core/season-keywords.js";
import { TREND_SOURCE_LIST, TREND_SOURCE_TIERS } from "./config/trend-sources.js";
import {
  COMBO_KW, qty, unitOf, productOptions
} from "./config/rules.js";
import { evidenceChartHtml } from "./core/evidence.js";
import { TREND_EASY, TREND_WHY } from "./config/trend-easy.js";
import { matchesSeason } from "./core/trend-season.js";
import { lineKey, buildCandidates, rankLines } from "./core/candidates.js";
import { scoreLine, scoreChartHtml } from "./core/score.js";
import { eulReul, josa, dots, chips, won, esc } from "./utils/text.js";
import { fetchLatestBeautyTrends } from "./data/repository.js";
import { loadSeen, addSeen } from "./data/seen.js";

/* Supabase(또는 기본 데이터)에서 받아 startApp()에서 채워요. */
let SEASONS, HERBS, DESIGN, TREND, BEAUTY_TRENDS, TREND_SOURCES, TREND_TIERS;
let beautyFetchNote = "";


let season = null;

/* 후보 계산은 core 모듈을 써요. 화면이 가진 데이터를 묶어서 넘겨요. */
const coreData = () => ({ SEASONS, HERBS, DESIGN, HERB_TREND: TREND });

/* 제품 샘플 이미지: 예전에는 단지형 샘플 사진에 원료색을 입혀 그렸지만, 새 디자인 에이전트(기획안 콘셉트·타깃으로 제품 샘플 생성)로
   바꾸며 지웠어요 (HSJ 2026-12-02). 새 에이전트가 붙을 때까지 마이 기획실 '제품 이미지' 칸은 '준비 중'으로 보여요. */
export function productVisual() {
  return `<div class="my-empty"><p>제품 이미지 준비 중이에요.</p></div>`;
}

/* ════════ 화면 ════════ */
function renderSeasons() {
  const el = document.getElementById("seasons");
  el.innerHTML = Object.keys(SEASONS).map(s => `<button class="season" role="tab" type="button" aria-selected="${s === season}" data-s="${s}" style="--season-icon-color:${SEASON_PICKER.icons[s].color};--season-icon-tint:${SEASON_PICKER.icons[s].tint}"><span class="season-icon" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">${SEASON_PICKER.icons[s].paths}</svg></span><span>${s}</span></button>`).join("");
  el.querySelectorAll(".season").forEach(b => b.onclick = () => selectSeason(b.dataset.s));
}
function renderSeasonInfo() {
  document.getElementById("title").textContent = `${season} 시즌, 우선 런칭할 라인업은?`;
}
/* 트렌드 박스 아래 계절별 피부 키워드 (트렌드 묶음을 새로 불러오면 같이 바뀌어요) */
function renderSeasonKeywords() {
  const kw = seasonKeywords(season, SEASONS, BEAUTY_TRENDS);
  /* 키워드 아래: 트렌드·컬러·키워드를 묶은 종합 기획 포인트 (컬러는 트렌드 박스와 같은 자료) */
  const found = colorsFromSnapshot(BEAUTY_TRENDS && BEAUTY_TRENDS.colors);
  const color = { coy: found ? found.coy : COLOR_OF_YEAR, sc: (found ? found.bySeason : SEASON_COLORS)[season] };
  const first = hotTrends(season)[0] || null;
  document.getElementById("season-keywords").innerHTML = seasonKeywordsHtml(season, kw);
  document.getElementById("plan-points").innerHTML = planPointsHtml(season, planPoints(season, kw, color, first));
}
async function selectSeason(s) {
  season = s;
  document.body.dataset.season = s;
  renderSeasons(); renderSeasonInfo(); renderTrendComment();
  const info = document.getElementById("season-info");
  info.hidden = false;
  if (!SHOWN[season]) await nextRecommendation();
  else renderResults();
  info.scrollIntoView({ behavior: "smooth", block: "start" });
}

function trendComment(s, data, now = Date.now()) {
  const hyp = climateHypothesis(s, coreData().SEASONS || {}) || { line: "", source: "" };
  const note = { tip: "" };
  const age = data && (now - Date.parse(data.collectedAt)) / 864e5;
  const fresh = data && Number.isFinite(age) && age >= 0 && age <= 30;
  const available = new Set(buildCandidates(coreData(), s).map(l => l.herb));
  const rows = fresh && data.herbs ? Object.entries(data.herbs).filter(([herb, r]) =>
    available.has(herb) && r && Number.isFinite(r.change) && r.change >= 0).map(([herb,r]) => ({herb,...r})) : [];
  const up = rows.filter(r => r.signal === "상승" && r.change >= 1.2).sort((a,b) => b.change-a.change).slice(0,2);
  if (up.length) return {
    status: "수집 데이터 기반 · 검색 관심",
    line: `이번 ${s} 후보 중 ${up.map(r => r.herb + ' 화장품').join('·')}의 검색 관심이 이전 기간보다 높아졌어요. 관련 라인의 기획 우선순위를 검토해 보세요.`,
    tip: note.tip,
    source: `네이버 데이터랩 · ${data.collectedAt} 수집 · 최근 4주 / 이전 12주 비교: ${up.map(r => r.herb + ' ' + r.change.toFixed(2) + '배').join(', ')} · 판매량·구매 선호와는 달라요.`
  };
  if (rows.length) return {
    status: "수집 데이터 기반 · 상승 신호 없음",
    line: `수집된 ${s} 후보에서는 뚜렷한 검색 관심 상승이 아직 확인되지 않았어요. 계절 고민과 제형 적합성을 함께 살펴보세요.`,
    tip: note.tip,
    source: `네이버 데이터랩 · ${data.collectedAt} 수집 · 최근 4주 / 이전 12주 · 비교 기준 1.2배 이상 상승`
  };
  /* 기사도 검색 자료도 없을 때: 기후 통계로 세운 가설이라고 솔직하게 (MEJ 2026-12-04) */
  return { status: "기사 없음 · 기후 통계 기반 가설", line: hyp.line, tip: note.tip, head: hyp.head, source: hyp.source };
}
document.addEventListener("click", e => { if (e.target && e.target.id === "beauty-refresh") refreshBeautyTrends(); });
async function refreshBeautyTrends() {
  const button = document.getElementById("beauty-refresh");
  button.disabled = true; button.textContent = "↻ 새로고침 중…";
  try {
    const next = await fetchLatestBeautyTrends();
    if (!next || next.version !== 1 || !Array.isArray(next.items) || !next.insights || !Number.isFinite(Date.parse(next.updatedAt))) throw new Error("invalid snapshot");
    BEAUTY_TRENDS = next; beautyFetchNote = "방금 새로고침 " + new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
  } catch (_) { beautyFetchNote = "최신 수집본 조회 실패 · 저장된 근거 표시"; }
  button.disabled = false; button.textContent = "↻ 새로고침";
  renderTrendComment();
}

function beautyComment(s, data, now = Date.now()) {
  const insight = data && data.insights && data.insights[s];
  const checked = data && Date.parse(data.updatedAt);
  if (!insight || typeof insight.line !== "string" || typeof insight.tip !== "string" || !Number.isFinite(checked) || checked > now + 300000 || !Array.isArray(insight.evidenceIds) || !insight.evidenceIds.length) return null;
  const hosts = ["corp.oliveyoung.com","www.oliveyoung.co.kr","m.oliveyoung.co.kr","www.jangup.com","m.jangup.com","jangup.com","www.thebk.co.kr","thebk.co.kr","trends.google.com","support.google.com","www.spate.nyc","spate.nyc","www.mintel.com","mintel.com","store.mintel.com","www.gnpd.com","gnpd.com","nielseniq.com","www.nielseniq.com","investors.nielseniq.com","shop.nielseniq.com","www.mckinsey.com","mckinsey.com","www.cosmeticsbusiness.com","cosmeticsbusiness.com","lp.cosmoprof.com","www.cosmoprof.com","cosmoprof.com","cosmoprofnorthamerica.com","www.cosmoprofnorthamerica.com","www.beautystreams.com","beautystreams.com","business.pinterest.com","newsroom.pinterest.com","trends.pinterest.com","s.cosme.net","www.cosme.net","cosme.net"];
  const valid = (data.items || []).filter(item => {
    const age = (now - Date.parse(item.publishedAt)) / 864e5;
    try { const url = new URL(item.url); return url.protocol === "https:" && hosts.includes(url.hostname) && age >= 0 && age <= (item.evidenceRole === "background" ? 400 : 90) && typeof item.title === "string" && typeof item.source === "string"; } catch (_) { return false; }
  });
  const evidence = insight.evidenceIds.map(id => valid.find(item => item.id === id));
  // 근거가 모두 이 계절 자료여야 해요. (예: 가을 기사·8월 행사 기사로 겨울 기획 포인트를 만들면 안 돼요)
  if (evidence.some(item => !item || !matchesSeason(item, s, TREND_EASY[item.id] || ""))) return null;
  const stale = now - checked > (data.intervalMinutes >= 1440 ? 26 * 60 : 150) * 60000; // 매일 수집이면 하루+2시간, 매시간이면 2시간 반 넘으면 오래된 자료
  const checkedAt = new Date(checked).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  return { status: stale ? "갱신 확인 필요 · 저장된 근거" : "공식 콘텐츠·기사 기반", line: insight.line, tip: insight.tip,
    source: (data.intervalMinutes >= 1440 ? "매일 확인" : "매시간 확인") + " · 마지막 확인 " + checkedAt + " (한국시간) · " + (evidence.some(item => item.evidenceRole === "background") ? "시장 전망·기획 배경 포함" : "최근 90일 자료의 기획 해석") + (beautyFetchNote ? " · " + beautyFetchNote : ""), evidence };
}
/* ════════ 실시간 트렌드 박스 ════════
   역할을 나눠요 (MEJ 2026-12-03, 겹치는 내용 없이):
   - 트렌드 박스: '지금 무슨 일이 있나'만. 가장 최근(핫한) 뷰티 트렌드 기사를 쉬운 말로 한 장씩 넘겨 보여 줘요 (글 길이에 맞춰 읽을 시간을 둬요).
   - 따로 두던 '기획 포인트' 줄은 뺐어요 (MEJ 2026-12-03).
   - 계절 피부 키워드(그 아래): 키워드는 여기에서만 칩으로 보여 줘요 (트렌드 박스에는 # 칩을 두지 않아요). */
/* 한 장을 보여 주는 시간: 글자가 길면 충분히 읽을 수 있게 늘려요.
   한국어를 편하게 읽는 속도(1초에 약 8글자)에 1.5초 여유를 더하고, 최소 4초·최대 15초로 둬요 */
const READ_MIN_MS = 4000, READ_MAX_MS = 22000, READ_MS_PER_CHAR = 125, READ_EXTRA_MS = 1500;
const readMs = sl => Math.min(READ_MAX_MS, Math.max(READ_MIN_MS, READ_EXTRA_MS + String((sl && ((sl.title || "") + (sl.easy || sl.line || "") + (sl.why || ""))) || "").length * READ_MS_PER_CHAR));
let tickTimer = null, tickSlides = [], tickAt = 0, tickPaused = false;

/* 출시할 계절에 맞는 트렌드만 골라요. (시즌 방향·제안 슬라이드는 넣지 않아요)
   - 그 계절 기사(계절이 적힌 자료)를 먼저, 그다음 계절과 상관없는 최근 트렌드를 보여 줘요. 다른 계절 기사는 빼요.
   - 그 계절 기사가 없으면 그 계절 기후 통계(폭염 일수·습도 등)를 대신 보여 줘요. */
const SEASON_ICON = { "봄": "🌸", "여름": "☀️", "가을": "🍂", "겨울": "❄️" };
function hotTrends(s) {
  const items = ((BEAUTY_TRENDS && BEAUTY_TRENDS.items) || []).filter(i => i && i.title);
  const extra = i => TREND_EASY[i.id] || "";
  const bySeason = items.filter(i => matchesSeason(i, s, extra(i)));
  const general = items.filter(i => Array.isArray(i.seasons) && !i.seasons.length);
  const byDate = (a, b) => String(b.publishedAt || "").localeCompare(String(a.publishedAt || ""));
  const slide = (i, head) => ({ head, src: `${i.source || "뷰티 트렌드"}${i.kind ? " " + i.kind : ""}${i.publishedAt ? " · " + i.publishedAt : ""}`,
    meta: [i.source, i.kind, i.publishedAt && String(i.publishedAt).replace(/-/g, ".")].filter(Boolean).join(" · "),
    title: String(i.title || "").trim(), url: i.url || "", easy: trendBrief(i), why: trendWhy(i) });
  const seasonSlides = bySeason.sort(byDate).slice(0, 5).map(i => slide(i, `🔥 ${s} 시즌 트렌드`));
  const generalSlides = general.sort(byDate).slice(0, Math.max(0, 5 - seasonSlides.length)).map(i => slide(i, "🔥 뷰티 업계 트렌드"));
  const picked = [...seasonSlides, ...generalSlides].filter(x => x.easy);
  if (picked.length) return picked;
  /* 그 계절 기사도, 계절과 상관없는 기사도 없으면 다른 계절로 분류된 기사라도 최신순으로 보여 줘요 (링크·출처 그대로) */
  return items.sort(byDate).slice(0, 3).map(i => slide(i, `🔥 최신 업계 기사 · ${s} 관련 기사 없음`)).filter(x => x.easy);
}

/* 트렌드 박스는 보도처럼 사실을 그대로 전해요 (MEJ 2026-12-04): 기사 제목 + 브리핑 1~2문장.
   브리핑 순서: 수집기가 쓴 보도체 브리핑(style "brief") → 고정 브리핑(trend-easy.js) → 기사 요약 앞 두 문장(원문 그대로) → 예전 쉬운 말 설명 */
const CAVEAT = /(아니다|않는다|해석하지|사용하지 않|입증하는 자료)/;
/* 시사점: 수집기가 쓴 why → 고정 시사점(trend-easy.js TREND_WHY). 없으면 줄을 안 보여요 */
const trendWhy = i => (typeof i.why === "string" && i.why.trim()) || TREND_WHY[i.id] || "";
export function trendBrief(i) {
  const text = v => (typeof v === "string" ? v.trim() : "");
  if (i.style === "brief" && text(i.easy)) return text(i.easy);
  if (TREND_EASY[i.id]) return TREND_EASY[i.id];
  const lede = splitSentences(text(i.summary)).filter(x => !CAVEAT.test(x)).slice(0, 2).join(" ");
  if (lede) return lede.length > 160 ? lede.slice(0, 158).replace(/\s+\S*$/, "") + "…" : lede;
  return text(i.easy);
}

/* 문장 단위로 나눠요 ("…해요. …했어요." → 두 문장) */
const splitSentences = t => String(t).split(/(?<=[.!?])\s+/).map(x => x.trim()).filter(Boolean);

function showTrendSlide(i) {
  const lineEl = document.getElementById("trend-line"), sl = tickSlides[i];
  if (!sl || !lineEl) return;
  tickAt = i;
  /* 긴 글도 한눈에: 문장마다 줄을 바꿔 왼쪽에 가지런히 놓아요. 키워드 칩은 아래 '피부 키워드'에서만 보여 줘요 */
  const sentences = splitSentences(sl.easy || sl.line || "");
  /* 제목·브리핑 문장을 누르면 그 기사 원문이 새 탭으로 열려요 (MEJ 2026-12-04) */
  const link = text => sl.url
    ? `<a class="trend-link" href="${esc(sl.url)}" target="_blank" rel="noopener noreferrer" title="${esc(sl.meta || "원문")} 기사 원문 보기">${esc(text)}</a>`
    : esc(text);
  lineEl.innerHTML = `<span class="trend-kind">${esc(sl.head || "뷰티 업계 트렌드")}${sl.meta ? `<span class="trend-meta-src">${esc(sl.meta)}</span>` : ""}</span>`
    + (sl.title ? `<strong class="trend-headline">${link(sl.title)}</strong>` : "")
    + sentences.map(t => `<span class="trend-main">${link(t)}</span>`).join("")
    + (sl.why ? `<span class="trend-why"><b>시사점</b>${esc(sl.why)}</span>` : "");
  /* 출처·가설 설명은 꼭 필요한 정보가 아니라서 [근거 보기]를 펼쳤을 때만 보여요 */
  const fromEl = document.getElementById("trend-slide-from");
  if (fromEl) fromEl.textContent = sl.easy ? (sl.from ? `지금 보는 트렌드: ${sl.from}` : `지금 보는 트렌드 출처: ${sl.src}`) : "";
  lineEl.classList.remove("trend-in"); void lineEl.offsetWidth; lineEl.classList.add("trend-in");
}

/* 지금 장의 글 길이만큼 기다렸다가 다음 장으로 넘겨요. 마우스를 올려 둔 동안은 기다려요 */
function scheduleNext() {
  clearTimeout(tickTimer);
  if (tickSlides.length < 2) return;
  tickTimer = setTimeout(function tick() {
    if (tickPaused) { tickTimer = setTimeout(tick, 500); return; }
    showTrendSlide((tickAt + 1) % tickSlides.length);
    scheduleNext();
  }, readMs(tickSlides[tickAt]));
}
function startTrendTicker(slides) {
  tickSlides = slides;
  showTrendSlide(0);
  scheduleNext();
}

/* 마우스를 올리면 읽을 수 있게 멈춰요 */
document.addEventListener("mouseover", e => { if (e.target.closest && e.target.closest(".trend-bubble")) tickPaused = true; });
document.addEventListener("mouseout", e => { const b = e.target.closest && e.target.closest(".trend-bubble"); if (b && !b.contains(e.relatedTarget)) tickPaused = false; });

function renderTrendComment() {
  const hot = hotTrends(season);
  const comment = beautyComment(season, BEAUTY_TRENDS) || trendComment(season, TREND);
  /* 박스에 기사를 보여 주고 있으면 근거도 그 기사로 말해요 — '기사 없음 · 가설'은 기사가 하나도 없을 때만 (MEJ 2026-12-04) */
  if (hot.length && /^기사 없음/.test(comment.status)) {
    comment.status = hot[0].head.replace(/^🔥\s*/, "");
    comment.source = `근거: 위 기사 원문 (제목·브리핑을 누르면 열려요).${/최신 업계 기사/.test(hot[0].head) ? ` ${season} 관련 기사가 아직 모이지 않아 가장 최근 업계 기사를 보여 줘요.` : ""}`;
  }
  document.getElementById("trend-status").textContent = comment.status;
  const line = comment.line.replace(/올리브영의\s*|장업신문의\s*/g, "").replace(/올리브영은\s*/g, "관련 콘텐츠에서는 ").replace(/장업신문은\s*/g, "관련 기사에서는 ");
  startTrendTicker(hot.length ? hot : [{ line, head: comment.head }]);
  const colorEl = document.getElementById("color-trend");
  const found = colorsFromSnapshot(BEAUTY_TRENDS && BEAUTY_TRENDS.colors);
  if (colorEl) colorEl.innerHTML = found ? colorTrendHtml(season, found.coy, found.bySeason) : colorTrendHtml(season);
  renderSeasonKeywords();
  document.getElementById("trend-source").textContent = comment.source;
  const evHtml = (comment.evidence || []).map(item => `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" title="${esc(item.title)}">${esc(item.source)} · ${esc(item.publishedAt)} · ${esc(item.kind || "자료")}</a>`).join("");
  /* 출처 목록: 에이전트가 실제로 읽는 곳만 (src/config/trend-sources.js). 자동 접근이 막힌 곳은 넣지 않아요 */
  const checksNow = (BEAUTY_TRENDS && BEAUTY_TRENDS.sourceChecks) || [];
  const reports = (BEAUTY_TRENDS && BEAUTY_TRENDS.reports) || {};
  const day = iso => (iso ? String(iso).slice(5, 10).replace("-", ".") : "");
  const srcItem = s => {
    // v: 2 = 지금 수집기가 실제로 읽은 기록. 예전 기록(페이지가 열리는지만 본 것)은 '확인'으로 보여 주지 않아요
    const c = checksNow.find(x => x.id === s.id && x.v === 2);
    const st = !c ? ["wait", "다음 수집부터"] : c.status === "checked" ? ["ok", `${day(c.checkedAt)} 확인${Number.isFinite(c.count) && s.tier === "daily" ? ` · ${c.count}건` : ""}`] : ["wait", "이번엔 못 받음 · 다음에 다시"];
    const pts = (reports[s.id]?.points || []).map(p => `<li>${esc(p)}</li>`).join("");
    return `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.name)}</a><span class="src-type">${esc(s.type)}</span><span class="src-st ${st[0]}">${esc(st[1])}</span>${pts ? `<ul class="src-points">${pts}</ul>` : ""}</li>`;
  };
  // 키를 연결해야 읽는 출처(optional)는 실제로 받은 기록이 있을 때만 보여요
  const shown = TREND_SOURCE_LIST.filter(s => !s.optional || checksNow.some(c => c.id === s.id && c.v === 2 && c.status === "checked"));
  const tierHtml = Object.keys(TREND_SOURCE_TIERS).map(k => {
    const t = TREND_SOURCE_TIERS[k], rows = shown.filter(s => s.tier === k);
    return `<div class="tier"><div class="tier-h"><b>${esc(t.name)}</b> · ${esc(t.cadence)} · ${rows.length}곳<span>${esc(t.rule)}</span></div><ul class="src-list">${rows.map(srcItem).join("")}</ul></div>`;
  }).join("");
  document.getElementById("trend-evidence").innerHTML = (evHtml ? `<div class="ev-h">이번 한마디의 근거</div><div class="ev-links">${evHtml}</div>` : "")
    + `<div class="ev-h">트렌드 에이전트가 읽는 출처 ${shown.length}곳</div>${tierHtml}`;
}

/* ════════ 추천 후보 3개 · 재추천 ════════
   고정 기준 점수순으로 줄 세운 뒤 3개씩 골라요.
   - 이 계절에서 이미 보여 준 라인은 다시 보여 주지 않아요.
   - 다른 계절에서 이미 본 라인은 빼지 않고 뒤로 미뤄요 (안 본 라인 먼저). */
const PICK = 3;
const SHOWN = {};      // 계절별로 지금 화면에 보여 주는 후보
const ROUND_NOTE = {}; // 계절별: 한 바퀴를 다 돌아 처음부터 다시 보여 줄 때 안내
let RES = [];
function ranked(s) {
  return rankLines(coreData(), s, Date.now());
}
async function nextRecommendation() {
  const s = season, seen = await loadSeen();
  const here = seen[s] || new Set();
  const elsewhere = new Set(Object.entries(seen).filter(([k]) => k !== s).flatMap(([, v]) => [...v]));
  const list = ranked(s), keyOf = r => lineKey(r.l);
  const left = list.filter(r => !here.has(keyOf(r)));
  let pick = [...left.filter(r => !elsewhere.has(keyOf(r))), ...left.filter(r => elsewhere.has(keyOf(r)))].slice(0, PICK);
  /* 이 계절 후보를 한 바퀴 다 봤으면 막히지 않고 처음 순서부터 다시 돌아요 (MEJ 2026-12-01).
     지금 화면의 후보 다음 순서부터 이어서, 지금 보이는 후보는 빼고 채워요. */
  ROUND_NOTE[s] = "";
  if (pick.length < PICK && list.length) {
    const now = SHOWN[s] || [], last = now[now.length - 1];
    let start = 0;
    if (!pick.length && last) start = (list.findIndex(r => keyOf(r) === keyOf(last)) + 1) % list.length;
    for (let i = 0; pick.length < PICK && i < list.length; i++) {
      const r = list[(start + i) % list.length];
      if (!pick.some(o => keyOf(o) === keyOf(r)) && !now.some(o => keyOf(o) === keyOf(r))) pick.push(r);
    }
    ROUND_NOTE[s] = `${s} 시즌 후보 ${list.length}개 검토 완료. 1순위부터 다시 제안합니다.`;
  }
  SHOWN[s] = pick;
  if (s === season) renderResults();
  await addSeen(s, pick.map(r => lineKey(r.l)));
}
function renderResults() {
  RES = SHOWN[season] || [];
  const el = document.getElementById("results");
  if (!RES.length) { el.innerHTML = `<div class="empty">추가로 제안할 라인업 후보가 없습니다.</div>`; return; }
  el.innerHTML = `${ROUND_NOTE[season] ? `<p class="round-note">${esc(ROUND_NOTE[season])}</p>` : ""}${candidateCardsHtml(RES)}`;
  el.querySelectorAll(".candidate-card__media img").forEach(image => {
    const showFallback = () => {
      image.hidden = true;
      image.nextElementSibling.hidden = true;
    };
    image.addEventListener("error", showFallback, { once: true });
    if (image.complete && !image.naturalWidth) showFallback();
  });
  el.querySelectorAll("[data-k]").forEach(b => b.onclick = () => openDetail(RES.find(r => lineKey(r.l) === b.dataset.k)));
}
async function reroll() {
  if (!season) return;
  const d = document.getElementById("detail");
  if (d.open) d.close();
  await nextRecommendation();
  document.getElementById("results").scrollIntoView({ behavior: "smooth", block: "start" });
}
document.addEventListener("click", e => { if (e.target.closest && e.target.closest('[data-action="reroll"]')) reroll(); });

/* 상세 창에 열려 있는 후보: [기획안 만들기]가 읽어 가요. products = 체크한 제품 이름 */
let currentLine = null;
const pickBoxes = () => [...document.querySelectorAll("#d-lineup input[data-pick]")];
export const getCurrentLine = () => (currentLine
  ? { season, herb: currentLine.herb, purpose: currentLine.purpose, products: pickBoxes().filter(b => b.checked).map(b => b.dataset.pick) }
  : null);

/* 체크한 제품이 기획안을 만들 수 있는 조합인지 봐요. 안 되면 이유 문구, 되면 "" */
export function pickError() {
  const on = pickBoxes().filter(b => b.checked);
  if (!on.length) return "제품을 1개 이상 선택하세요.";
  if (!on.some(b => b.dataset.priced === "1")) return "용량·정가가 정해진 제품을 1개 이상 선택하세요.";
  return "";
}

/* 체크가 바뀔 때마다 줄 흐리게·전체 선택·개수·버튼 문구를 맞춰요 */
function syncPicks() {
  const boxes = pickBoxes(), n = boxes.filter(b => b.checked).length;
  boxes.forEach(b => b.closest("tr").classList.toggle("off", !b.checked));
  const all = document.getElementById("d-pick-all");
  all.checked = n === boxes.length; all.indeterminate = n > 0 && n < boxes.length;
  document.getElementById("d-pick-count").textContent = `${n}개 선택`;
  document.getElementById("d-create").textContent = "기획안 생성";
  if (!pickError()) document.getElementById("d-pick-err").textContent = "";
}
document.getElementById("d-lineup").addEventListener("change", syncPicks);
document.getElementById("d-pick-all").addEventListener("change", e => { pickBoxes().forEach(b => { b.checked = e.target.checked; }); syncPicks(); });

function openDetail(r) {
  const l = r.l;
  currentLine = l;
  document.getElementById("d-rank").textContent = season;
  document.getElementById("d-name").textContent = l.name;
  document.getElementById("d-facts").innerHTML = `
    <dt>구분</dt><dd>${l.functional ? "기능성 보고 필요" : "일반 화장품"}</dd>
    <dt>주원료</dt><dd>${esc(l.herb)}${l.hanja ? `(${l.hanja})` : ""}</dd>
    <dt>광고 가능 표현</dt><dd>${esc(l.words)}</dd>`;
  document.getElementById("d-why-combo").innerHTML = `<dt>핵심 효능</dt><dd>${chips([l.purpose])}</dd><dt>제품 구성</dt><dd>${chips([l.lineup.map(([, k]) => k).join(" → ")])}</dd><dt>기획 포인트</dt><dd>${chips(String(COMBO_KW[l.purpose] || "").split(" · "))}</dd>`;
  /* 추천 구성과 함께 낼 수 있는 제품을 한 표에. 추천 구성은 처음부터 골라 둬요 */
  document.getElementById("d-lineup").innerHTML = productOptions(l).map((o, i) => `<tr>
    <td class="pick-col"><input type="checkbox" id="d-pick-${i}" data-pick="${esc(o.name)}" data-priced="${o.price != null ? 1 : 0}"${o.base ? " checked" : ""}></td>
    <td><label for="d-pick-${i}">${esc(o.name)}</label>${o.base ? ` <span class="pick-rec">추천</span>` : ""}</td>
    ${o.price != null ? `<td>${qty(o.type, o.ml)}</td><td>${won(o.price)}</td><td>${unitOf(o.type)}당 ${won(Math.round(o.price / o.ml))}</td>` : `<td colspan="3" class="note">가격 기준 준비 중</td>`}
  </tr>`).join("");
  document.getElementById("d-pick-err").textContent = "";
  syncPicks();
  const d = document.getElementById("detail"); d.showModal ? d.showModal() : d.setAttribute("open", "");
}
document.getElementById("d-close").onclick = () => document.getElementById("detail").close();
document.getElementById("detail").addEventListener("click", e => { if (e.target.id === "detail") e.target.close(); });

/* ════════ 화면 전환: 첫 화면 · 출시 기획실 · 요금제 · 마이 기획실 ════════ */
export function showView(v) {
  document.body.dataset.page = v; // 지금 화면 이름 (data-view 로 쓰면 아래 클릭 처리가 body 를 메뉴 버튼으로 착각해요)
  document.querySelectorAll("[data-view-panel]").forEach(p => { p.hidden = p.dataset.viewPanel !== v; });
  document.querySelectorAll(".menu [data-view]").forEach(b => b.classList.toggle("on", b.dataset.view === v));
  // 계절 색은 출시 기획실에서 계절을 고른 뒤에만 써요. 다른 화면은 사이트 기본 색 하나로 보여요.
  if (v === "launch" && season) document.body.dataset.season = season; else delete document.body.dataset.season;
  window.scrollTo(0, 0);
}
/* 화면 이동은 data-view 가 붙은 버튼·링크를 눌렀을 때만 해요 (본문을 눌러도 스크롤이 움직이지 않게) */
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("button[data-view], a[data-view]"); if (b) showView(b.dataset.view); });


/** 기획안 화면(마이 기획실)의 '수치로 보는 근거': 계절 기후 통계 + 원료 근거 점수 그래프 */
/* 기획안에 저장된 네이버 데이터랩 수요 자료 → 점수 계산용 */
const demandFor = (herb, dm) => dm?.interest ? { [herb]: { dist: dm.interest.score, distWhy: dm.interest.why, review: dm.season?.score ?? null, reviewWhy: dm.season?.why, confirmed: !!dm.confirmed } }
  : { [herb]: { missingWhy: dm?.note ? `아직 확인 안 함 · ${dm.note}` : "아직 확인 안 함 · 이 기획안은 네이버 데이터랩 연결 전에 만들어졌어요. 기획안을 새로 만들면 채워져요" } };
export const evidenceChartFor = (herb, s, research, purpose, demand) => {
  const l = purpose && buildCandidates(coreData(), s).find(x => x.herb === herb && x.purpose === purpose);
  /* 새 점수 기준(8개·1~5점·팀 비중)으로 이 라인의 점수를 보여 줘요. 목적을 모르는 예전 기획안은 원료 근거 점수 그대로 */
  return seasonStatsHtml(s) + (l
    ? scoreChartHtml(scoreLine(l, { season: s, seasons: SEASONS, demand: demandFor(herb, demand) || coreData().DEMAND || null }), { title: `${herb} ${purpose} 라인 점수`, research })
    : evidenceChartHtml(HERBS && HERBS.find(h => h.herb === herb), { title: `${herb} 원료 근거 점수`, research }));
};
function seasonStatsHtml(s) {
  const issues = (SEASONS && SEASONS[s] && SEASONS[s].issues) || [];
  if (!issues.length) return "";
  return `<div class="ev-season"><div class="ev-chart-h"><b>${esc(s)} 피부 이슈 (기후 통계)</b></div><div class="ev-stats">${issues.map(([title, stat, concern, purposes]) => {
    const n = statNote(stat);
    return `<div class="ev-stat"><span class="ev-stat-t">${esc(title)}</span><strong>${esc(stat)}</strong><span class="ev-stat-c">${esc(concern)} → ${esc((purposes || []).join("·"))}</span>
      <details class="ev-why"><summary>근거 보기</summary><dl class="ev-why-list">
        <div><dt>어떻게 낸 값</dt><dd>${esc(n.how)}</dd></div>
        <div><dt>피부로 이어지는 이유</dt><dd>${esc(`${title}(${stat}) → ${concern} → ${(purposes || []).join("·")} 케어가 필요하다고 봤어요.`)} ${esc(CONCERN_NOTE)}</dd></div>
        <div><dt>출처</dt><dd>${esc(n.source)} · 팀 계절 기후 표</dd></div>
      </dl></details></div>`;
  }).join("")}</div></div>`;
}

export function startApp(data) {
  document.getElementById("season-prompt").textContent = SEASON_PICKER.prompt;
  ({ SEASONS, HERBS, DESIGN, TREND_SOURCES, TREND_TIERS } = data);
  TREND = data.HERB_TREND;
  BEAUTY_TRENDS = data.BEAUTY_TRENDS;
  beautyFetchNote = data.note || "";
  renderSeasons();
}
