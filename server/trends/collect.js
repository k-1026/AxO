/* 트렌드 자동 수집 (트렌드 서브에이전트 · 매일 1번, Vercel Cron)
   1) 업계 매체의 공식 공개 RSS(장업신문·뷰티경제)에서 최신 기사 제목·요약을 받아요. 차단된 곳은 우회하지 않아요.
   2) 스킨케어·기초 관련 기사만 거르고, AI(Gemini 1번)가 기사 제목·요약만 근거로 업계 브리핑·키워드·계절을 정리해요.
   3) 이전 묶음의 계절 인사이트와 그 근거 기사는 그대로 이어 붙여 새 트렌드 묶음(beauty_trend_snapshots)으로 저장해요.
   DOM·네트워크 없이 돌아가는 부분(파싱·거르기·검증·합치기)은 함수로 나눠서 테스트해요. */
import { BANNED_PHRASES } from "../../src/config/rules.js";
import { matchesSeason, seasonGuide } from "../../src/core/trend-season.js";
import { SEASONS as SEASON_DATA } from "../../src/data/fallback.js";
import { TREND_SOURCE_LIST } from "../../src/config/trend-sources.js";
import { parseOliveyoungPress, parseHwahaeRanking, pageText } from "./readers.js";
import { researchColors } from "./colors.js";

/* 매일 읽는 출처 (기사·보도자료·랭킹) / 보고서 출처 (바뀌었을 때만 요약) */
export const FEEDS = TREND_SOURCE_LIST.filter(s => s.tier === "daily" && !s.optional).map(s => ({ id: s.id, source: s.name, kind: s.kind, url: s.feed.url, reader: s.feed.kind }));
export const REPORTS = TREND_SOURCE_LIST.filter(s => s.tier === "weekly").map(s => ({ id: s.id, source: s.name, url: s.feed.url, reader: s.feed.kind }));
const MAX_REPORT_SUMMARIES = 2; // 한 번 수집에서 AI로 새로 요약할 보고서 수 (시간 제한 때문에 나눠서 해요)
export const SEASONS = ["봄", "여름", "가을", "겨울"];
const LOOKBACK_DAYS = 30;     // 이 기간 안의 기사만 써요
const MAX_CANDIDATES = 40;    // AI에게 보여 줄 기사 수
const MAX_PICK = 8;           // 하루에 새로 고를 트렌드 수
const MAX_ITEMS = 20;         // 묶음에 남길 트렌드 수 (근거 기사는 별도로 항상 남겨요)
const USER_AGENT = "HerbHub-trend-agent/1.0 (student project)";

/* ── RSS 읽기 ─────────────────────────────── */
const ENTITY = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&#39;": "'", "&apos;": "'", "&nbsp;": " " };
export const cleanText = s => String(s || "")
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/<[^>]+>/g, " ")
  .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, m => ENTITY[m])
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/\s+/g, " ")
  .trim();

const tag = (block, name) => { const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(block); return m ? m[1] : ""; };

/** RSS 글 → [{ title, link, publishedAt(YYYY-MM-DD), summary }] */
export function parseRss(xml) {
  const out = [];
  for (const m of String(xml || "").matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)) {
    const b = m[1];
    const title = cleanText(tag(b, "title"));
    const link = cleanText(tag(b, "link"));
    const raw = cleanText(tag(b, "pubDate") || tag(b, "dc:date")); // 코스모닝 RSS는 dc:date 를 써요
    // 국내 매체 RSS는 "2026-11-26 10:58:50"(한국 시각, 시간대 없음) 모양이라 +09:00 을 붙여요. 그 밖의 모양은 그대로 읽어요.
    const t = /^\d{4}-\d\d-\d\d/.test(raw) ? Date.parse(raw.replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? "" : "+09:00")) : Date.parse(raw);
    const summary = cleanText(tag(b, "description")).slice(0, 300);
    if (!title || !/^https:\/\//.test(link)) continue;
    out.push({ title, link, publishedAt: Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : "", summary });
  }
  return out;
}

/* ── 스킨케어·기초 관련 기사만 ─────────────── */
const KEEP = /스킨케어|기초|토너|세럼|앰플|에센스|크림|로션|보습|진정|장벽|수분|미스트|패드|마스크팩|시트 ?마스크|클렌|선케어|선크림|자외선|피부|성분|원료|한방|트렌드|제형|민감|트러블|탄력|미백|모공|랭킹|skin ?care|serum|moisturi[sz]|sunscreen|\bSPF\b|barrier|hydrat|cleanser|toner|ingredient|K-beauty|complexion/i;
const DROP = /헤어|샴푸|두피|네일|향수|인사|임명|선임|수상|선정|시상|실적|매출액|영업이익|주가|상장|채용|기부|봉사|협약|MOU|후원|부고|결혼|장학|개인정보|fragrance|perfume|hair|nail|acquir|appoint|CEO/i;
export function isSkincareTrend(a, now = Date.now()) {
  const text = `${a.title} ${a.summary}`;
  const age = (now - Date.parse(a.publishedAt)) / 864e5;
  return KEEP.test(text) && !DROP.test(a.title) && Number.isFinite(age) && age >= -1 && age <= LOOKBACK_DAYS;
}

/** 기사 주소의 기사 번호로 안정적인 id 를 만들어요 (같은 기사는 매일 같은 id) */
export function articleId(feedId, link) {
  const n = /idxno=(\d+)/.exec(link)?.[1] || /(\d{4,})/.exec(link)?.[1];
  return n ? `${feedId}-${n}` : `${feedId}-${[...link].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)}`;
}

/* ── AI 정리 ─────────────────────────────── */
export const PICK_SCHEMA = {
  type: "OBJECT",
  properties: {
    picks: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING" },
          easy: { type: "STRING" },
          why: { type: "STRING" },
          tags: { type: "ARRAY", items: { type: "STRING" } },
          seasons: { type: "ARRAY", items: { type: "STRING", enum: SEASONS } }
        },
        required: ["id", "easy", "why", "tags", "seasons"]
      }
    }
  },
  required: ["picks"]
};

export function buildPickPrompt(candidates) {
  return [
    "당신은 한방 기초 화장품 출시 기획을 돕는 트렌드 정리 담당이에요.",
    `아래 업계 기사 중에서 기초 스킨케어 기획에 참고할 만한 소비자·제품 트렌드 기사를 최대 ${MAX_PICK}개 골라 주세요.`,
    "- 회사 소식(인사·실적·행사 후원)이나 한 브랜드 신제품 홍보만 있는 기사는 고르지 마세요. 여러 제품·소비자 흐름이 보이는 기사를 먼저 고르세요.",
    "- easy: 화장품 상품기획자에게 전하는 업계 브리핑 1~2문장. 보도문처럼 사실만, 명사형 개조식으로 끝내세요 (예: '~ 출시.', '~ 소개.', '~ 확대.').",
    "  · 기사 제목·요약에 나온 구체적인 사실을 그대로 쓰세요: 누가(브랜드·유통사), 어디서(채널·국가), 무엇을(제품·카테고리·성분·제형), 어떤 강조 포인트·수치.",
    "  · 업계 용어를 그대로 쓰세요 (예: 카테고리, 라인업, 제형, 텍스처, 발림성, 리뉴얼, 채널, H&B, 더마·클린 뷰티). 단, 'SKU'·'소구'처럼 어려운 말 대신 '제품'·'강조'를 쓰세요.",
    "  · 기사에 없는 사실·숫자·평가를 더하지 마세요. '인기', '흥행'처럼 기사보다 센 표현은 기사에 그렇게 적힌 경우만 쓰세요.",
    "  · 해외 시장(중국·미국 등) 이야기라면 어느 나라 이야기인지 꼭 문장에 넣으세요. 국내 흐름처럼 쓰면 안 돼요.",
    `  · 의약품처럼 낫는다는 표현은 쓰지 마세요 (${BANNED_PHRASES.join(", ")}).`,
    "- why: 이 기사가 한방 기초라인 상품기획에 주는 시사점 1문장 (명사형 개조식). 연예인·아이돌·행사 이름이 나오면 그 사람/행사가 기사에서 무슨 역할(모델·콘텐츠 출연·협업 등)인지와, 그래서 기획자가 읽어야 할 흐름(채널이 미는 카테고리·강조 포인트 등)을 밝히세요. 판매량·시장 선호는 기사에 근거가 있을 때만 쓰세요.",
    "- tags: 기사에 나온 핵심 키워드 2~4개 (예: 보습, 진정, 산뜻한 사용감).",
    "- seasons: 이 트렌드가 어느 계절의 기초라인 출시 기획에 맞는지 아래 [계절별 피부 고민]을 기준으로 판단해 넣으세요.",
    "  · 기사 속 피부 고민·제형·사용감이 그 계절 고민에 분명히 맞을 때만 넣어요 (예: 장벽 보습·고보습 크림 → 겨울, 쿨링·피지 관리 → 여름). 여러 계절이어도 돼요.",
    "  · 기사에 계절이 적혀 있지 않아도 내용이 맞으면 넣어요. 어느 계절에도 두드러지게 맞지 않으면 빈 목록으로 두세요.",
    "",
    "[계절별 피부 고민]",
    ...seasonGuide(SEASON_DATA),
    "- id 는 아래 [기사]의 id 를 그대로 쓰세요.",
    "",
    "[기사]",
    ...candidates.map(c => `- id: ${c.id} | ${c.source} ${c.publishedAt} | 제목: ${c.title} | 요약: ${c.summary}`)
  ].join("\n");
}

const banned = s => BANNED_PHRASES.some(b => s.includes(b));
/** AI 답 → 믿고 쓸 수 있는 트렌드만. 없는 id·빈 설명·금지 표현은 버려요 */
export function cleanPicks(raw, candidates) {
  const byId = new Map(candidates.map(c => [c.id, c]));
  const seen = new Set();
  const out = [];
  for (const p of Array.isArray(raw?.picks) ? raw.picks : []) {
    const c = byId.get(p?.id);
    const easy = typeof p?.easy === "string" ? p.easy.trim() : "";
    if (!c || seen.has(c.id) || !easy || easy.length > 200 || banned(easy)) continue;
    seen.add(c.id);
    const tags = (Array.isArray(p.tags) ? p.tags : []).filter(t => typeof t === "string" && t.trim() && !banned(t)).map(t => t.trim()).slice(0, 4);
    const seasons = (Array.isArray(p.seasons) ? p.seasons : []).filter(s => SEASONS.includes(s));
    const why = typeof p?.why === "string" && p.why.trim().length <= 200 && !banned(p.why) ? p.why.trim() : "";
    out.push({ ...c, easy, ...(why ? { why } : {}), style: "brief", tags, seasons: [...new Set(seasons)] });
    if (out.length >= MAX_PICK) break;
  }
  return out;
}

/* ── 새 묶음 만들기 ───────────────────────── */
/** 이전 묶음 + 오늘 고른 트렌드 → 새 묶음.
 *  insights: 오늘 그 계절 기사로 새로 만든 계절 인사이트. 없는 계절은 이전 인사이트를 쓰되, 근거가 그 계절 자료일 때만 남겨요 */
export function mergeSnapshot(prev, picks, checks, now = Date.now(), insights = {}, reports = null, searchKeywords = null) {
  const nowIso = new Date(now).toISOString().replace(/\.\d+Z$/, "Z");
  const prevItems = prev?.items || [];
  const fresh = picks.map(p => ({
    id: p.id, source: p.source, kind: p.kind, title: p.title, url: p.link, publishedAt: p.publishedAt, checkedAt: nowIso,
    summary: p.summary, tags: p.tags, easy: p.easy, ...(p.why ? { why: p.why } : {}), ...(p.style ? { style: p.style } : {}), seasons: p.seasons
  }));
  const ids = new Set(fresh.map(i => i.id));
  const recent = prevItems.filter(i => i && !ids.has(i.id) && (now - Date.parse(i.publishedAt)) / 864e5 <= LOOKBACK_DAYS);
  const keep = [...fresh, ...recent].slice(0, MAX_ITEMS);
  const all = [...keep, ...prevItems.filter(i => i && !keep.some(k => k.id === i.id))];
  const keptPrev = Object.fromEntries(Object.entries(prev?.insights || {}).filter(([season, ins]) => {
    const ev = (ins?.evidenceIds || []).map(id => all.find(i => i.id === id));
    return ev.length && ev.every(i => i && matchesSeason(i, season));
  }));
  const nextInsights = { ...keptPrev, ...insights };
  const evidence = new Set(Object.values(nextInsights).flatMap(i => i?.evidenceIds || []));
  const kept = new Set(keep.map(i => i.id));
  const evidenceItems = prevItems.filter(i => evidence.has(i.id) && !kept.has(i.id));
  const sourceChecks = [...(prev?.sourceChecks || []).filter(c => !checks.some(n => n.id === c.id)), ...checks];
  const out = { version: 1, updatedAt: nowIso, intervalMinutes: 1440, lookbackDays: LOOKBACK_DAYS, sourceChecks, items: [...keep, ...evidenceItems], insights: nextInsights };
  const rep = reports || prev?.reports;
  if (rep) out.reports = rep;
  const sk = searchKeywords || prev?.searchKeywords;
  if (sk) out.searchKeywords = sk;
  return out;
}

/* ── 계절 인사이트 (그 계절 기사만 근거) ───────── */
export const INSIGHT_SCHEMA = {
  type: "OBJECT",
  properties: {
    insights: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { season: { type: "STRING", enum: SEASONS }, line: { type: "STRING" }, tip: { type: "STRING" }, evidenceIds: { type: "ARRAY", items: { type: "STRING" } } },
        required: ["season", "line", "tip", "evidenceIds"]
      }
    }
  },
  required: ["insights"]
};

/** 계절마다 그 계절 기사만 모아요 → { 계절: [기사] } (기사가 없는 계절은 빼요) */
export function seasonPools(items) {
  return Object.fromEntries(SEASONS.map(s => [s, items.filter(i => matchesSeason(i, s))]).filter(([, l]) => l.length));
}

export function buildInsightPrompt(pools) {
  return [
    "당신은 한방 기초 화장품 출시 기획을 돕는 트렌드 정리 담당이에요.",
    "아래는 계절마다 그 계절 피부 고민에 맞는 뷰티 트렌드 기사예요. 계절마다 기초라인 기획 방향을 정리해 주세요.",
    "- line: 그 계절 기초라인 방향 1~2문장 (업계 용어를 쓴 명사형 개조식). tip: 기획 시 비교·검토 포인트 1문장.",
    "- 반드시 그 계절 기사 내용만 근거로 쓰고, 기사에 없는 사실·숫자는 더하지 마세요. 근거로 쓴 기사 id 를 evidenceIds 에 넣으세요.",
    "- 해외 시장 기사라면 어느 나라 이야기인지 밝히세요.",
    `- 의약품처럼 낫는다는 표현은 쓰지 마세요 (${BANNED_PHRASES.join(", ")}).`,
    "- 아래에 없는 계절은 쓰지 마세요.",
    "",
    ...Object.entries(pools).flatMap(([season, list]) => [`[${season}]`, ...list.map(i => `- id: ${i.id} | ${i.source} ${i.publishedAt} | ${i.title} | ${i.easy || i.summary || ""}`)])
  ].join("\n");
}

/** AI 답 → 계절 인사이트. 근거 id 가 그 계절 기사 안에 있어야 하고, 금지 표현이 있으면 버려요 */
export function cleanInsights(raw, pools) {
  const out = {};
  for (const r of Array.isArray(raw?.insights) ? raw.insights : []) {
    const pool = pools[r?.season];
    if (!pool || out[r.season]) continue;
    const line = typeof r.line === "string" ? r.line.trim() : "", tip = typeof r.tip === "string" ? r.tip.trim() : "";
    const ev = [...new Set((Array.isArray(r.evidenceIds) ? r.evidenceIds : []).filter(id => pool.some(i => i.id === id)))];
    if (!line || !tip || !ev.length || banned(line) || banned(tip) || line.length > 200 || tip.length > 200) continue;
    out[r.season] = { line, tip, evidenceIds: ev };
  }
  return out;
}

/* ── 실행 ─────────────────────────────────── */
/**
 * 수집 한 번. deps: fetchText(url) → {status, text}, generate(prompt, schema), loadLatest() → payload|null, save(payload), now()
 * 돌려주는 값: { saved, picked, candidates, checks }
 */
/* ── 보고서 요약 (바뀌었을 때만) ─────────────── */
export const REPORT_SCHEMA = {
  type: "OBJECT",
  properties: { points: { type: "ARRAY", items: { type: "STRING" } } },
  required: ["points"]
};
export function buildReportPrompt(source, text) {
  return [
    "당신은 한방 기초 화장품 출시 기획을 돕는 트렌드 정리 담당이에요.",
    `아래는 '${source}' 보고서 페이지(또는 문서)의 글이에요. 기초 스킨케어 기획에 참고할 요점을 최대 4개 뽑아 주세요.`,
    "- points: 업계 용어를 쓴 명사형 개조식 한 문장씩. 글에 있는 내용만 쓰고, 없는 숫자·평가를 더하지 마세요.",
    "- 해외 시장 이야기면 어느 나라·지역 이야기인지 밝히세요. '지금 뜬다'·'판매가 늘었다'처럼 글보다 센 말로 바꾸지 마세요.",
    "- 스킨케어와 관련 없는 내용(패션·여행·식품 등)만 있으면 빈 목록으로 두세요.",
    `- 의약품처럼 낫는다는 표현은 쓰지 마세요 (${BANNED_PHRASES.join(", ")}).`,
    ...(text ? ["", "[글]", text] : ["", "[글] 첨부한 PDF 문서"])
  ].join("\n");
}
export function cleanReportPoints(raw) {
  return (Array.isArray(raw?.points) ? raw.points : []).filter(p => typeof p === "string" && p.trim() && p.length <= 200 && !banned(p)).map(p => p.trim()).slice(0, 4);
}

/* 글·바이트 → 짧은 지문 (바뀌었는지 비교용) */
export function fingerprint(data) {
  let h = 2166136261;
  const s = typeof data === "string" ? data : null;
  const n = s ? s.length : data.length;
  for (let i = 0; i < n; i++) { h ^= s ? s.charCodeAt(i) : data[i]; h = Math.imul(h, 16777619) >>> 0; }
  return `${n}-${h.toString(16)}`;
}

/** 출처 한 곳 읽기 → 기사 목록 */
function readFeed(f, text) {
  if (f.reader === "oliveyoung") return parseOliveyoungPress(text);
  if (f.reader === "hwahae") { const one = parseHwahaeRanking(text, f.url); return one ? [one] : []; }
  return parseRss(text);
}

/* ── 실행 ─────────────────────────────────── */
/**
 * 수집 한 번. deps: fetchText(url) → {status, text}, fetchBytes?(url) → {status, bytes}, generate(prompt, schema, opts?), loadLatest() → payload|null, save(payload), now()
 * 돌려주는 값: { saved, picked, candidates, checks, reportsUpdated }
 */
export async function collectTrends(deps) {
  const now = deps.now?.() ?? Date.now();
  const checkedAt = new Date(now).toISOString().replace(/\.\d+Z$/, "Z");
  /* 출처끼리는 서로 상관없어서 동시에 읽어요 (11/27 회의: 순서가 꼭 필요 없는 호출은 병렬로).
     기록(checks)은 읽은 순서가 아니라 목록 순서대로 남겨요. */
  const checks = [], candidates = [];
  const readOneFeed = async f => {
    try {
      const { status, text } = await deps.fetchText(f.url);
      if (status !== 200) return { checks: [{ v: 2, id: f.id, source: f.source, url: f.url, checkedAt, status: "unavailable", http: status, note: "이번에는 받지 못함 · 우회하지 않음" }], found: [] };
      const arts = readFeed(f, text);
      // 랭킹은 날짜와 상관없이 오늘 것이라 기간 거르기 대신 그대로 써요
      const good = f.reader === "hwahae" ? arts : arts.filter(a => isSkincareTrend(a, now));
      return {
        checks: [{ v: 2, id: f.id, source: f.source, url: f.url, checkedAt, status: "checked", http: status, count: good.length, note: f.reader === "hwahae" ? `급상승 랭킹 ${good.length ? "받음" : "없음"}` : `글 ${arts.length}건 중 스킨케어 관련 ${good.length}건` }],
        found: good.map(a => ({ ...a, id: f.reader === "hwahae" ? `hwahae-${a.publishedAt || checkedAt.slice(0, 10)}` : articleId(f.id, a.link), source: f.source, kind: f.kind }))
      };
    } catch (e) {
      return { checks: [{ v: 2, id: f.id, source: f.source, url: f.url, checkedAt, status: "unavailable", http: 0, note: `연결 실패 (${e?.name || "오류"})` }], found: [] };
    }
  };
  /* 보고서 받기도 동시에 (AI 요약은 아래에서) */
  const fetchOneReport = async r => {
    const fail = (http, note) => ({ r, check: { v: 2, id: r.id, source: r.source, url: r.url, checkedAt, status: "unavailable", http, note } });
    try {
      if (r.reader === "pdf") {
        if (!deps.fetchBytes) return { r, skip: true };
        const { status, bytes } = await deps.fetchBytes(r.url);
        if (status !== 200) return fail(status, "이번에는 받지 못함");
        return { r, text: "", fp: fingerprint(bytes), file: { mimeType: "application/pdf", bytes } };
      }
      const { status, text: html } = await deps.fetchText(r.url);
      if (status !== 200) return fail(status, "이번에는 받지 못함");
      const text = pageText(html).text;
      return { r, text, fp: fingerprint(text), file: null };
    } catch (e) {
      return fail(0, `읽기 실패 (${e?.name || "오류"})`);
    }
  };
  const [feedResults, prev, fetchedReports] = await Promise.all([
    Promise.all(FEEDS.map(readOneFeed)),
    deps.loadLatest(),
    Promise.all(REPORTS.map(fetchOneReport))
  ]);
  for (const fr of feedResults) { checks.push(...fr.checks); candidates.push(...fr.found); }

  // 보고서: 바뀌었는지 보고, 바뀐 것만 (목록 앞에서부터 최대 MAX_REPORT_SUMMARIES개) AI가 요점을 동시에 정리해요
  const reports = { ...(prev?.reports || {}) };
  let reportsUpdated = 0, summarizing = 0;
  const reportSlots = fetchedReports.map(({ r, skip, check, text, fp, file }) => {
    if (skip) return null;
    if (check) return check;
    const old = reports[r.id];
    if (old?.fingerprint === fp && old.points?.length) return { v: 2, id: r.id, source: r.source, url: r.url, checkedAt, status: "checked", http: 200, note: "바뀐 내용 없음 · 요점 유지" };
    if (summarizing >= MAX_REPORT_SUMMARIES) return { v: 2, id: r.id, source: r.source, url: r.url, checkedAt, status: "checked", http: 200, note: old ? "바뀜 · 다음 수집 때 요점 정리" : "다음 수집 때 요점 정리" };
    summarizing++;
    return (async () => {
      try {
        const points = cleanReportPoints(await deps.generate(buildReportPrompt(r.source, text), REPORT_SCHEMA, file ? { files: [file] } : undefined));
        reports[r.id] = { source: r.source, url: r.url, points, fingerprint: fp, checkedAt, updatedAt: checkedAt };
        reportsUpdated++;
        return { v: 2, id: r.id, source: r.source, url: r.url, checkedAt, status: "checked", http: 200, count: points.length, note: `요점 ${points.length}개 정리` };
      } catch (e) {
        return { v: 2, id: r.id, source: r.source, url: r.url, checkedAt, status: "unavailable", http: 0, note: `읽기 실패 (${e?.name || "오류"})` };
      }
    })();
  });

  // 네이버 검색광고 키워드도구 (키가 있을 때만): 계절별 '검색 많은 피부 키워드'
  const naver = (check, data = null) => ({ check: { v: 2, id: "naver-searchad", source: "네이버 검색광고 키워드도구", url: "https://searchad.naver.com/", checkedAt, ...check }, data });
  const searchP = !deps.searchKeywords ? Promise.resolve(null) : (async () => {
    try {
      const sk = await deps.searchKeywords();
      const n = Object.values(sk?.seasons || {}).reduce((a, l) => a + l.length, 0);
      return naver({ status: n ? "checked" : "unavailable", http: n ? 200 : 0, count: n, note: n ? `계절별 키워드 ${n}개` : `받지 못함 (${(sk?.errors || []).join(" / ").slice(0, 120)})` },
        n ? { checkedAt: sk.checkedAt, source: sk.source, seasons: sk.seasons } : null);
    } catch (e) {
      return naver({ status: "unavailable", http: 0, note: `받지 못함 (${e?.message || "오류"})` });
    }
  })();

  // 기사 고르기도 보고서 요약·키워드 수집과 동시에 불러요
  const list = candidates.sort((a, b) => (b.publishedAt || "").localeCompare(a.publishedAt || "")).slice(0, MAX_CANDIDATES);
  const picksP = list.length ? Promise.resolve(deps.generate(buildPickPrompt(list), PICK_SCHEMA)).then(raw => cleanPicks(raw, list)) : Promise.resolve([]);
  /* 컬러 트렌드(팬톤): 7일에 한 번 웹 검색. 실패해도 수집은 계속하고 이전 값을 써요 */
  const colorsP = researchColors({ search: deps.search, generate: deps.generate, prev: prev?.colors, now })
    .catch(e => { console.warn("[trend-collect] 컬러 트렌드 검색 실패, 이전 값 유지:", e?.message || e); return null; });
  const [reportChecks, sk, picks, colors] = await Promise.all([Promise.all(reportSlots), searchP, picksP, colorsP]);
  checks.push(...reportChecks.filter(Boolean));
  if (sk) checks.push(sk.check);
  const searchKeywords = sk?.data ?? null;
  const anyChecked = checks.some(c => c.status === "checked");
  if (!picks.length && !reportsUpdated && !anyChecked && !searchKeywords && !colors) return { saved: false, picked: 0, candidates: list.length, checks, reportsUpdated };
  // 계절 인사이트: 오늘 고른 기사 + 남아 있는 기사 중 그 계절 기사만 근거로 새로 만들어요 (기사가 있는 계절만, AI 1번 더)
  let insights = {};
  if (picks.length) {
    const pools = seasonPools(mergeSnapshot(prev, picks, checks, now).items);
    if (Object.keys(pools).length) {
      try { insights = cleanInsights(await deps.generate(buildInsightPrompt(pools), INSIGHT_SCHEMA), pools); }
      catch (e) { console.warn("[trend-collect] 계절 인사이트 정리 실패, 이전 것 유지:", e?.message || e); }
    }
  }
  const payload = mergeSnapshot(prev, picks, checks, now, insights, reports, searchKeywords);
  const keptColors = colors || prev?.colors;
  if (keptColors) payload.colors = keptColors;
  await deps.save(payload);
  return { saved: true, picked: picks.length, candidates: list.length, checks, reportsUpdated, colorsUpdated: Boolean(colors) };
}
