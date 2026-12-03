import { statNote, CONCERN_NOTE } from "./config/evidence-notes.js";
import { seasonKeywords, seasonKeywordsHtml } from "./core/season-keywords.js";
import { TREND_SOURCE_LIST, TREND_SOURCE_TIERS } from "./config/trend-sources.js";
import {
  COMBO_KW, SEASON_TREND_NOTES, PRODUCT_BOX, SAMPLE, sampleType, qty, unitOf, productOptions, realHeight
} from "./config/rules.js";
import { SAMPLE_BASE } from "./config/assets.js";
import { recolorPixels } from "./core/recolor.js";
import { evidenceChartHtml } from "./core/evidence.js";
import { TREND_EASY } from "./config/trend-easy.js";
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
const designMode = "tint";

/* 후보 계산은 core 모듈을 써요. 화면이 가진 데이터를 묶어서 넘겨요. */
const coreData = () => ({ SEASONS, HERBS, DESIGN, HERB_TREND: TREND });

function hsl(hex) {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
  if (!d) return [0, 0, l];
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, d / (1 - Math.abs(2 * l - 1)), l];
}
/* 용기 색 입히기: 누끼 사진을 캔버스에 그려 명암은 그대로 두고 색만 원료 색으로 바꿔요 (core/recolor.js).
   같은 사진·같은 색은 한 번만 계산해서 다시 써요. 이미지가 로드되면(아래 load 리스너) 바꾼 그림으로 갈아 끼워요. */
const tinted = new Map();
function tintedUrl(src, hex) {
  const key = src + "|" + hex;
  if (!tinted.has(key)) tinted.set(key, new Promise((done, fail) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
      const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height); recolorPixels(d.data, hex); x.putImageData(d, 0, 0);
      c.toBlob(b => b ? done(URL.createObjectURL(b)) : fail(new Error("색 입히기 실패")), "image/png");
    };
    img.onerror = fail; img.src = src;
  }));
  return tinted.get(key);
}
if (typeof document !== "undefined") document.addEventListener("load", e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.dataset.tint || img.dataset.tinted) return;
  img.dataset.tinted = "1";
  tintedUrl(img.src, img.dataset.tint).then(u => { img.src = u; }).catch(() => {});
}, true);
/* 원본 1536×1024 사진에서 본품만 둘러싼 영역 [x0, y0, x1, y1] (기본 라인·후보 카드·상세 화면 공통) */
const boxOf = t => PRODUCT_BOX[t] || PRODUCT_BOX.toner;
/* scale: 제품이 많아 한 줄에 다 안 들어갈 때 모든 제품을 같은 비율로 줄여요 (잘리지 않게) */
/* widthPct: 이 제품 칸의 너비(그림 전체 너비 대비 %). 없으면 예전처럼 샘플 사진 크기 그대로 */
const boxStyle = (t, scale = 1, widthPct = null) => { const b = boxOf(t), w = b[2] - b[0], h = b[3] - b[1], p = v => (+v.toFixed(3)) + "%";
  return { tile: `aspect-ratio:${w} / ${h};max-width:none;--w:${(widthPct ?? w / 16 * scale).toFixed(3)}%;`, img: `position:absolute;max-width:none;object-fit:fill;width:${p(1536 / w * 100)};height:${p(1024 / h * 100)};left:${p(-b[0] / w * 100)};top:${p(-b[1] / h * 100)};` }; };
const tileHtml = (l, type, k, mode, scale = 1, widthPct = null) => {
  const t = sampleType(type) || type;
  const bx = boxStyle(t, scale, widthPct);
  if (!SAMPLE[t]) return `<span class="tile sample-pending" style="${bx.tile}"><span>${esc(k)}<small>청향 샘플 준비 중</small></span></span>`;
  /* 화면에는 바탕을 지운 누끼(-cutout.png, scripts/make-cutouts.py)를 써요 */
  const original = `${SAMPLE_BASE}${SAMPLE[t].replace(/.png$/, "-cutout.png")}`, recolor = mode === "tint";
  return `<span class="tile" style="${bx.tile}"><span class="product-cutout"><img src="${original}" alt="${esc(k)} · 청향 로고 2 적용 샘플 형태와 재질" loading="lazy" style="${bx.img}"${recolor ? ` data-tint="${l.design.cap}"` : ""}></span><span class="tl">${esc(k)}</span></span>`;
};
/* 한 줄에 쓸 수 있는 너비(%)와 제품 사이 간격(%). 제품 너비 합이 넘치면 전체를 같은 비율로 줄여요 */
const ROW_WIDTH = 96, GAP_PCT = 0.8;
/* 용량 비율 맞추기 (MEJ 2026-12-02): 제품마다 실제 높이(용량의 세제곱근)에 비례하게 칸 너비를 정해요.
   가장 높은 제품이 그림 높이의 90%, 너비 합이 그림 너비의 94% 안에 들어가게 한 비율(c)로 모두 같이 줄여요 */
const VISUAL_H = 960 / 1600; // .visual 의 세로 ÷ 가로
function sizedWidths(rows) {
  const items = rows.map(([type, , ml]) => { const t = sampleType(type) || type, b = boxOf(t); return { ratio: (b[2] - b[0]) / (b[3] - b[1]), h: realHeight(t, ml) }; });
  const maxH = Math.max(...items.map(x => x.h)), sumW = items.reduce((a, x) => a + x.ratio * x.h, 0);
  const gaps = GAP_PCT * Math.max(0, rows.length - 1);
  const c = Math.min((VISUAL_H * 100 * 0.9) / maxH, (94 - gaps) / sumW);
  return items.map(x => x.ratio * x.h * c);
}
const tiles = (l, mode = designMode, rows = l.lineup) => { const ws = sizedWidths(rows); return rows.map(([t, k], i) => tileHtml(l, t, k, mode, 1, ws[i])).join(""); };
/* 배경은 용기 색에 맞춰 고른 색이에요 (core/palette.js) */
const tileBg = l => `background:${l.design.bg || "#FAF8F3"}`;

/* 마이 기획실에서 기획안의 제품 이미지(용기 샘플)를 그릴 때 써요. 후보 카드에는 이미지를 띄우지 않아요.
   계절·원료·목적으로 후보 라인을 다시 찾아 색을 정하고, 제품은 기획안에 저장된 제품(사용자가 고른 것)을 그려요.
   저장된 제품이 없으면(예전 기획안) 후보의 추천 구성을 그려요. 자료가 없거나 라인을 못 찾으면 빈 문자열이에요. */
export function productVisual(s, herb, purpose, products) {
  if (!SEASONS || !SEASONS[s]) return "";
  const l = buildCandidates(coreData(), s).find(x => x.herb === herb && x.purpose === purpose);
  if (!l) return "";
  const rows = Array.isArray(products) && products.length ? products.map(p => [p?.type, p?.name, p?.ml]).filter(([t, k]) => t && k) : l.lineup;
  /* 제품 크기는 용량 비율에 맞춰요 (sizedWidths) */
  return `<div class="visual" style="${tileBg(l)};--k:1">${tiles(l, designMode, rows)}</div>`;
}

/* ════════ 화면 ════════ */
function renderSeasons() {
  const el = document.getElementById("seasons");
  el.innerHTML = Object.keys(SEASONS).map(s => `<button class="season" role="tab" type="button" aria-selected="${s === season}" data-s="${s}">${SEASONS[s].icon} ${s}</button>`).join("");
  el.querySelectorAll(".season").forEach(b => b.onclick = () => selectSeason(b.dataset.s));
}
function renderSeasonInfo() {
  document.getElementById("title").textContent = `${season}, 어떤 라인을 먼저 낼까요?`;
}
/* 트렌드 박스 아래 계절별 피부 키워드 (트렌드 묶음을 새로 불러오면 같이 바뀌어요) */
function renderSeasonKeywords() {
  document.getElementById("season-keywords").innerHTML = seasonKeywordsHtml(season, seasonKeywords(season, SEASONS, BEAUTY_TRENDS));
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
  const note = SEASON_TREND_NOTES[s];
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
  return { status: `${s} 트렌드 기사 없음 · 기후 자료 기반 가설`, line: note.line, tip: note.tip,
    source: `아직 ${s}에 해당하는 트렌드 기사가 없어 ${s} 기후 통계로 세운 기획 가설이에요. ${s} 기사가 모이면 자동으로 바뀌어요.` };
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
   가장 최근(핫한) 뷰티 트렌드를 한 장씩 넘겨 보여 줘요 (글 길이에 맞춰 읽을 시간을 둬요). 기획 포인트는 이번 시즌 것으로 고정해요. */
/* 한 장을 보여 주는 시간: 글자가 길면 충분히 읽을 수 있게 늘려요.
   한국어를 편하게 읽는 속도(1초에 약 8글자)에 1.5초 여유를 더하고, 최소 4초·최대 15초로 둬요 */
const READ_MIN_MS = 4000, READ_MAX_MS = 15000, READ_MS_PER_CHAR = 125, READ_EXTRA_MS = 1500;
const readMs = sl => Math.min(READ_MAX_MS, Math.max(READ_MIN_MS, READ_EXTRA_MS + String((sl && (sl.easy || sl.line)) || "").length * READ_MS_PER_CHAR));
let tickTimer = null, tickSlides = [], tickAt = 0, tickPaused = false;

/* 출시할 계절에 맞는 트렌드만 골라요.
   - 맨 앞: 그 계절 트렌드 방향. 그 계절 기사로 만든 인사이트가 있으면 그걸, 없으면 그 계절 기후 통계로 세운 가설이라고 밝혀요.
   - 그 계절 기사(계절이 적힌 자료)를 먼저, 그다음 계절과 상관없는 최근 트렌드를 보여 줘요. 다른 계절 기사는 빼요.
   - 그 계절 기사가 없으면 그 계절 기후 통계(폭염 일수·습도 등)를 대신 보여 줘요. */
const SEASON_ICON = { "봄": "🌸", "여름": "☀️", "가을": "🍂", "겨울": "❄️" };
function hotTrends(s) {
  const items = ((BEAUTY_TRENDS && BEAUTY_TRENDS.items) || []).filter(i => i && i.title);
  const extra = i => TREND_EASY[i.id] || "";
  const bySeason = items.filter(i => matchesSeason(i, s, extra(i)));
  const general = items.filter(i => Array.isArray(i.seasons) && !i.seasons.length);
  const byDate = (a, b) => String(b.publishedAt || "").localeCompare(String(a.publishedAt || ""));
  const slide = (i, head) => ({ head, src: `${i.source || "뷰티 트렌드"}${i.kind ? " " + i.kind : ""}${i.publishedAt ? " · " + i.publishedAt : ""}`, easy: easyTrend(i), tags: (i.tags || []).slice(0, 3) });
  const seasonSlides = bySeason.sort(byDate).slice(0, 5).map(i => slide(i, `🔥 요즘 ${s} 뷰티 트렌드`));
  const generalSlides = general.sort(byDate).slice(0, Math.max(0, 5 - seasonSlides.length)).map(i => slide(i, "🔥 요즘 뷰티 트렌드"));
  const insight = beautyComment(s, BEAUTY_TRENDS);
  const note = SEASON_TREND_NOTES[s];
  const lead = insight
    ? [{ head: `${SEASON_ICON[s] || "🔥"} ${s} 뷰티 트렌드 방향`, easy: insight.line.replace(/잡아보세요/g, "잡아 보세요"), from: `수집한 ${s} 트렌드 기사를 바탕으로 정리` }]
    : note ? [{ head: `${SEASON_ICON[s] || "🔥"} ${s} 뷰티 트렌드 방향 (기후 기반 가설)`, easy: note.line, from: `${s} 트렌드 기사가 아직 없어 ${s} 기후 통계로 세운 가설이에요` }] : [];
  return [...lead, ...seasonSlides, ...generalSlides].filter(x => x.easy);
}

/* 기사 제목(연예인·행사 이름 등)은 처음 보는 사람이 이해하기 어려워서, 자료 내용을 쉬운 말로 풀어 보여 줘요 */
function easyTrend(i) {
  if (typeof i.easy === "string" && i.easy.trim()) return i.easy.trim();
  if (TREND_EASY[i.id]) return TREND_EASY[i.id];
  const first = String(i.summary || "").split(/(?<=다\.)\s+/)[0].trim();
  return first ? first.replace(/다\.$/, "어요.") : "";
}

/* 문장 단위로 나눠요 ("…해요. …했어요." → 두 문장) */
const splitSentences = t => String(t).split(/(?<=[.!?])\s+/).map(x => x.trim()).filter(Boolean);

function showTrendSlide(i) {
  const lineEl = document.getElementById("trend-line"), sl = tickSlides[i];
  if (!sl || !lineEl) return;
  tickAt = i;
  /* 긴 글도 한눈에: 문장마다 줄을 바꿔 왼쪽에 가지런히 놓고, 키워드는 칩으로 보여 줘요 */
  const sentences = splitSentences(sl.easy || sl.line || "");
  const tags = (sl.tags || []).filter(Boolean);
  lineEl.innerHTML = `<span class="trend-kind">${esc(sl.easy ? sl.head : "이번 시즌 방향")}</span>`
    + sentences.map(t => `<span class="trend-main">${esc(t)}</span>`).join("")
    + (tags.length ? `<span class="trend-tags">${tags.map(t => `<em>#${esc(t)}</em>`).join("")}</span>` : "");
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
  const comment = beautyComment(season, BEAUTY_TRENDS) || trendComment(season, TREND);
  document.getElementById("trend-status").textContent = comment.status;
  const line = comment.line.replace(/올리브영의\s*|장업신문의\s*/g, "").replace(/올리브영은\s*/g, "관련 콘텐츠에서는 ").replace(/장업신문은\s*/g, "관련 기사에서는 ");
  const hot = hotTrends(season);
  startTrendTicker(hot.length ? hot : [{ line }]);
  document.getElementById("trend-plan").innerHTML = `<span class="trend-plan-tag">기획 포인트</span>${esc(comment.tip)}`;
  renderSeasonKeywords();
  document.getElementById("trend-source").textContent = comment.source;
  const evHtml = (comment.evidence || []).map(item => `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" title="${esc(item.title)}">${esc(item.source)} · ${esc(item.publishedAt)} · ${esc(item.kind || "자료")} ↗</a>`).join("");
  /* 출처 목록: 에이전트가 실제로 읽는 곳만 (src/config/trend-sources.js). 자동 접근이 막힌 곳은 넣지 않아요 */
  const checksNow = (BEAUTY_TRENDS && BEAUTY_TRENDS.sourceChecks) || [];
  const reports = (BEAUTY_TRENDS && BEAUTY_TRENDS.reports) || {};
  const day = iso => (iso ? String(iso).slice(5, 10).replace("-", ".") : "");
  const srcItem = s => {
    // v: 2 = 지금 수집기가 실제로 읽은 기록. 예전 기록(페이지가 열리는지만 본 것)은 '확인'으로 보여 주지 않아요
    const c = checksNow.find(x => x.id === s.id && x.v === 2);
    const st = !c ? ["wait", "다음 수집부터"] : c.status === "checked" ? ["ok", `${day(c.checkedAt)} 확인${Number.isFinite(c.count) && s.tier === "daily" ? ` · ${c.count}건` : ""}`] : ["wait", "이번엔 못 받음 · 다음에 다시"];
    const pts = (reports[s.id]?.points || []).map(p => `<li>${esc(p)}</li>`).join("");
    return `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.name)} ↗</a><span class="src-type">${esc(s.type)}</span><span class="src-st ${st[0]}">${esc(st[1])}</span>${pts ? `<ul class="src-points">${pts}</ul>` : ""}</li>`;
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
    ROUND_NOTE[s] = `${s} 후보 ${list.length}개를 모두 봤어요. 처음 순서부터 다시 보여 드려요.`;
  }
  SHOWN[s] = pick;
  if (s === season) renderResults();
  await addSeen(s, pick.map(r => lineKey(r.l)));
}
function renderResults() {
  RES = SHOWN[season] || [];
  const el = document.getElementById("results");
  if (!RES.length) { el.innerHTML = `<div class="empty">더 추천할 후보가 없어요.</div>`; return; }
  /* 후보 카드 = 원료 색이 은은한 밝은 타일 + 약재 그림이 천천히 떠 있는 카드 (MEJ 2026-12-03, 애플 서비스 타일의 움직임 참고) */
  el.innerHTML = `${ROUND_NOTE[season] ? `<p class="round-note">${esc(ROUND_NOTE[season])}</p>` : ""}<div class="top3">${RES.map(r => `
    <button class="card cand-tile" type="button" data-k="${esc(lineKey(r.l))}" style="--herb:${esc(r.l.color || "#8A6A5A")}">
      <span class="ct-stage" aria-hidden="true"><span class="ct-shadow"></span><span class="ct-plate"><span class="ct-food"><img class="ct-img" src="${import.meta.env.BASE_URL}IMAGE/HERBS_TOP/${encodeURIComponent(r.l.herb)}.png" alt="" loading="lazy"></span></span></span>
      <span class="ct-go" aria-hidden="true">자세히 보기 →</span>
      <div class="body">
        <div class="herb">${esc(r.l.herb)} · ${esc(r.l.purpose)} · ${r.l.functional ? "기능성 보고 필요" : "일반 화장품"}</div>
        <h3>${esc(r.l.name)}</h3>
        <div class="price">${r.l.lineup.map(([t, k, ml, p]) => `${esc(k)} ${qty(t, ml)} ${won(p)}`).join(" · ")}</div>
      </div>
    </button>`).join("")}</div>`;
  el.querySelectorAll("[data-k]").forEach(b => b.onclick = () => openDetail(RES.find(r => lineKey(r.l) === b.dataset.k)));
  /* 접시 위 약재: 위에서 찍은 사진(public/IMAGE/HERBS_TOP/{약재}.png)이 있으면 사진, 없으면 원료 색·모양으로 그린 그림 */
  el.querySelectorAll(".ct-img").forEach(img => img.addEventListener("error", function onErr() {
    const tile = img.closest(".cand-tile"), food = img.closest(".ct-food");
    if (!tile || !food) return;
    img.removeEventListener("error", onErr);
    const name = RES.find(r => lineKey(r.l) === tile.dataset.k)?.l.herb || "";
    const look = herbLook(name);
    tile.classList.add("no-img");
    tile.style.setProperty("--herb", look.c[3] || look.c[0]);
    food.innerHTML = herbTop(name, look);
  }));
}
/* 약재의 실제 색(진한·중간·밝은 [+ 카드 바탕 색])과 모양: slice 둥근 편 · strip 길쭉한 뿌리/껍질 · grain 알갱이 · date 열매 · leaf 잎 · flower 꽃 */
const HERB_LOOK = {
  감초: ["slice", "#8A5A2B", "#E8C77A", "#F2DA9A"], 강활: ["slice", "#5A3E2A", "#B08A5E", "#D2B486"], 구기자: ["date", "#A8241C", "#D2402C", "#E66A4A"],
  금은화: ["flower", "#EADBA0", "#FFF6D6", "#E2B94E"], 길경: ["slice", "#CDB894", "#F1E7D2", "#FBF6EA", "#C9B38A"], 당귀: ["slice", "#6E4B32", "#C9A57A", "#E3CBA2"],
  대추: ["date", "#6E1A14", "#962A1E", "#B8432F"], 독활: ["slice", "#6A4E3A", "#BFA07C", "#DCC4A0"], 맥문동: ["date", "#B0904E", "#D9C08A", "#EAD7A8"],
  목향: ["slice", "#5E4632", "#A88A68", "#C9AE8A"], 박하: ["leaf", "#3F7F4A", "#5FA060", "#8CC58A"], 반하: ["grain", "#CDBB92", "#EFE6D2", "#FBF7EC", "#C8B486"],
  방풍: ["slice", "#7A5A3E", "#D8BE92", "#EBD9B5"], 백출: ["slice", "#8A6A44", "#D9BE8C", "#EAD5AA"], 복령: ["slice", "#C9BBA2", "#F4EFE6", "#FFFFFF", "#C2B193"],
  산수유: ["date", "#7E161C", "#AC2428", "#CC4A44"], 생강: ["slice", "#B88A3E", "#E9C97E", "#F4DDA4"], 숙지황: ["slice", "#120B08", "#2A1A14", "#4A3228"],
  시호: ["strip", "#6E5638", "#9C8058", "#C2A67E"], 연교: ["date", "#5E3A20", "#8A5A32", "#B0804C"], 오미자: ["grain", "#5A1420", "#8A1F2E", "#B0384A"],
  우슬: ["strip", "#7A6248", "#B09878", "#CDB896"], 육계: ["strip", "#5E2C14", "#8E4622", "#B0643A"], 인삼: ["strip", "#B8955E", "#E6CFA0", "#F3E4C2"],
  작약: ["slice", "#C9A88A", "#EDDCC8", "#F8EEE2", "#D2A88E"], 진피: ["strip", "#B4581E", "#D97A32", "#EBA15A"], 천궁: ["slice", "#6A4A30", "#C8A270", "#E2C79A"],
  치자: ["date", "#A23A18", "#CC5A24", "#E2803E"], 형개: ["leaf", "#5E7A4A", "#7E9A64", "#A6BC8A"], 황금: ["slice", "#8A6A20", "#D9B23C", "#EACB6A"],
  황기: ["slice", "#8A6A3E", "#E6CE92", "#F3E2B6"], 황련: ["strip", "#7A5A14", "#B08A28", "#D6B04A"], 황백: ["strip", "#9A7A14", "#D8B42A", "#ECCE58"],
  갈근: ["slice", "#C9A46E", "#E2C99A", "#F2E3C2"], 감국: ["flower", "#E8A317", "#F4C430", "#FFE27A"], 고삼: ["slice", "#B08A4C", "#D2B26E", "#EAD39A"],
  구절초: ["flower", "#F4D7E4", "#FFFFFF", "#F2C94C", "#E7A9C4"], 녹두: ["grain", "#3F7F35", "#5E9E4A", "#8DBE6E"], 단삼: ["strip", "#7E2E20", "#A0412D", "#C9674E"],
  두충: ["slice", "#3E2F24", "#5B4636", "#8A7360"], 목단피: ["strip", "#8E5F55", "#B9877A", "#DDB4A6"], 백수오: ["slice", "#C7AE84", "#DCC9A6", "#F3E9D4", "#C9A877"],
  백지: ["slice", "#C9B796", "#E1D4BA", "#F5EFE2", "#C8AF85"], 병풀: ["leaf", "#3F7F35", "#5E9E4A", "#86BF63"], 복분자: ["grain", "#3A0F22", "#5A1A36", "#8A3358"],
  사삼: ["strip", "#BFA676", "#D6C29A", "#EDE0C2"], 산약: ["slice", "#D3C4A4", "#E8DEC9", "#FAF6EC", "#C9B48C"], 삼백초: ["leaf", "#5A8A42", "#7DAA5A", "#F2F4EC"],
  상백피: ["strip", "#BFA571", "#D8C497", "#EFE3C4"], 상엽: ["leaf", "#4F7D38", "#6E9B4B", "#93B96C"], 쑥: ["leaf", "#6C8A63", "#8AA680", "#B9CCAE"],
  어성초: ["leaf", "#356E33", "#4E8C4A", "#78AD62"], 오가피: ["strip", "#6A5747", "#8A7562", "#AD977F"], 의이인: ["grain", "#CDBB98", "#E3D7BE", "#F7F1E4", "#C8B184"],
  자근: ["strip", "#41193F", "#5E2B5A", "#8A4A84"], 자소엽: ["leaf", "#5A2A52", "#7A3E6E", "#A0629A"], 지황: ["slice", "#241712", "#3A2A22", "#5E4334"],
  천마: ["slice", "#BF9A58", "#D9B878", "#EBD6A6"], 하수오: ["slice", "#6E3525", "#8E4A34", "#B56E52"], 하엽: ["leaf", "#5E8A4E", "#7FA66A", "#A6C68C"],
  현삼: ["slice", "#1C1513", "#2E2422", "#55443E"], 홍삼: ["strip", "#8E3B1E", "#B5532E", "#D9813F"],
};
function herbLook(name) {
  const v = HERB_LOOK[name];
  if (v) return { shape: v[0], c: v.slice(1) };
  let h = 0; for (const ch of name) h = (h * 31 + ch.codePointAt(0)) % 360; /* 목록에 없는 약재는 이름으로 정한 색 */
  return { shape: "slice", c: [`hsl(${h} 38% 32%)`, `hsl(${h} 42% 46%)`, `hsl(${h} 50% 66%)`] };
}
/* 약재 이름으로 늘 같은 모양이 나오는, 접시 위에서 내려다본 원료 그림 */
function herbTop(name, look) {
  let h = 2166136261; for (const c of name) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
  const { shape, c } = look, f = n => n.toFixed(1);
  const N = { grain: 64, slice: 19, strip: 12, leaf: 12, flower: 11, date: 10 }[shape];
  const R = { grain: 54, slice: 52, strip: 40, leaf: 52, flower: 50, date: 46 }[shape];
  const base = rnd() * 180, parts = [];
  for (let i = 0; i < N; i++) {
    const r = R * Math.sqrt((i + rnd()) / N), t = i * 2.39996 + rnd() * .6; /* 해바라기 씨 배열: 고르게 퍼지되 자연스럽게 */
    const rot = shape === "strip" ? base + (rnd() - .5) * 40 : rnd() * 360;
    parts.push({ x: 100 + Math.cos(t) * r, y: 100 + Math.sin(t) * r, r: Math.round(rot), k: Math.floor(rnd() * 3), s: 1.15 + rnd() * .4 });
  }
  parts.sort((a, b) => a.y - b.y);
  const piece = p => {
    const fill = c[p.k], at = `transform="translate(${f(p.x)} ${f(p.y)}) rotate(${p.r}) scale(${f(p.s)})"`;
    if (shape === "grain") return `<g ${at}><ellipse rx="5.2" ry="4.2" fill="${fill}"/><ellipse cx="-1.6" cy="-1.4" rx="1.6" ry="1.1" fill="#fff" opacity=".4"/></g>`;
    if (shape === "strip") return `<g ${at}><rect x="-26" y="-5.5" width="52" height="11" rx="5" fill="${c[0]}"/><rect x="-25" y="-4" width="50" height="7" rx="3.5" fill="${p.k ? c[1] : c[2]}"/><path d="M-22 -1 L18 -1" stroke="#fff" stroke-opacity=".25" stroke-width="1.2"/></g>`;
    if (shape === "date") return `<g ${at}><ellipse rx="13" ry="8.5" fill="${c[0]}"/><ellipse rx="11.6" ry="7.2" fill="${c[1]}"/><path d="M-8 -2 Q-2 1 4 -2 M-6 3 Q0 5 7 2" stroke="${c[0]}" stroke-opacity=".55" stroke-width="1" fill="none"/><ellipse cx="-4" cy="-3.5" rx="4" ry="1.6" fill="#fff" opacity=".35"/></g>`;
    if (shape === "leaf") return `<g ${at}><path d="M-22 0 Q0 -13 22 0 Q0 13 -22 0Z" fill="${fill}"/><path d="M-20 0 L20 0" stroke="#fff" stroke-opacity=".35" stroke-width="1.1"/></g>`;
    if (shape === "flower") return `<g ${at}>${Array.from({ length: 14 }, (_, j) => `<ellipse rx="9" ry="2.8" cx="8" transform="rotate(${j * 360 / 14})" fill="${j % 2 ? c[0] : c[1]}" stroke="rgba(90,60,40,.12)" stroke-width=".5"/>`).join("")}<circle r="4.5" fill="${c[2]}"/></g>`;
    return `<g ${at}><circle r="12" fill="${c[0]}"/><circle r="10.4" fill="${p.k === 0 ? c[1] : c[2]}"/><circle r="6.5" fill="none" stroke="${c[0]}" stroke-opacity=".35" stroke-width="1"/><circle r="2.4" fill="${c[1]}" opacity=".7"/></g>`;
  };
  return `<svg class="ct-draw" viewBox="0 0 200 200"><defs><filter id="ctds" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="1.6" stdDeviation="1.4" flood-color="#3a2418" flood-opacity=".28"/></filter></defs><g filter="url(#ctds)">${parts.map(piece).join("")}</g></svg>`;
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
  if (!on.length) return "제품을 1개 이상 골라 주세요.";
  if (!on.some(b => b.dataset.priced === "1")) return "용량·정가가 있는 제품을 1개 이상 골라 주세요.";
  return "";
}

/* 체크가 바뀔 때마다 줄 흐리게·전체 선택·개수·버튼 문구를 맞춰요 */
function syncPicks() {
  const boxes = pickBoxes(), n = boxes.filter(b => b.checked).length;
  boxes.forEach(b => b.closest("tr").classList.toggle("off", !b.checked));
  const all = document.getElementById("d-pick-all");
  all.checked = n === boxes.length; all.indeterminate = n > 0 && n < boxes.length;
  document.getElementById("d-pick-count").textContent = `${n}개 선택`;
  document.getElementById("d-create").textContent = n ? `선택한 ${n}개로 기획안 만들기` : "기획안 만들기";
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
    <dt>대표 약재</dt><dd>${esc(l.herb)}${l.hanja ? `(${l.hanja})` : ""}</dd>
    <dt>쓸 수 있는 말</dt><dd>${esc(l.words)}</dd>`;
  document.getElementById("d-why-combo").innerHTML = `<dt>목적</dt><dd>${chips([l.purpose])}</dd><dt>구성</dt><dd>${chips([l.lineup.map(([, k]) => k).join(" → ")])}</dd><dt>포인트</dt><dd>${chips(String(COMBO_KW[l.purpose] || "").split(" · "))}</dd>`;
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
  ({ SEASONS, HERBS, DESIGN, TREND_SOURCES, TREND_TIERS } = data);
  TREND = data.HERB_TREND;
  BEAUTY_TRENDS = data.BEAUTY_TRENDS;
  beautyFetchNote = data.note || "";
  renderSeasons();
}
