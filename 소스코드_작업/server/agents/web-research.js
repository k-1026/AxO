/* 리서치 에이전트 (MEJ 2026-12-01): 기획안을 만들 때 고른 원료를 실제 웹에서 찾아요.
   원칙: 추측하지 않는다 · 찾아서 보여 준다 · 공신력 있는 출처만 쓴다.
   1) 찾기: Gemini Google 검색(grounding). 검색한 페이지 목록은 Google 이 돌려준 그대로예요.
   2) 정리: AI 가 검색 결과 글에서 사실만 뽑아요. 사실마다 출처 번호를 꼭 붙이고, 번호가 없거나 틀리면 버려요.
   3) 거르기: 출처의 공신력은 AI 가 아니라 코드가 도메인으로 정해요. 블로그·카페·SNS·위키는 버리고,
      주제마다 가장 공신력 있는 등급의 자료만 남겨요. 공신력 있는 출처가 없으면 '찾지 못함'으로 밝혀요. */
import { STRING } from "./prompt.js";
import { stripBanned } from "./verifier.js";
import { BANNED_PHRASES } from "../../src/config/rules.js";

export const TOPICS = ["경쟁 제품", "한방 브랜드 제품", "산지 표기", "경쟁 제품 가격", "원료 산지 통계", "원료 연구", "시장·소비자 동향"];

/* 출처 등급 (숫자가 작을수록 공신력이 높아요). 위에서부터 먼저 맞는 규칙을 써요 */
const BLOCK = /(^|\.)(blog\.|cafe\.|post\.|kin\.)|tistory\.com|brunch\.co\.kr|instagram\.com|facebook\.com|youtube\.com|youtu\.be|tiktok\.com|threads\.(net|com)|twitter\.com|(^|\.)x\.com|reddit\.com|namu\.wiki|wikipedia\.org|pinterest\.|quora\.com|medium\.com|velog\.io|dcinside|theqoo|fmkorea|ruliweb/i;
export const SOURCE_TIERS = [
  { tier: 1, label: "정부·공공기관", re: /\.go\.kr$|(^|\.)kosis\.kr$|\.gov$|\.gov\.[a-z]{2}$|(^|\.)kcia\.or\.kr$|\.re\.kr$|(^|\.)who\.int$|europa\.eu$/i },
  { tier: 1, label: "학술 자료", re: /koreascience|(^|\.)kci\.go\.kr|dbpia|riss\.kr|ncbi\.nlm\.nih\.gov|pubmed|(^|\.)doi\.org|sciencedirect|springer|wiley|mdpi|nature\.com|tandfonline|\.ac\.kr$|\.edu$|scholar\.kyobobook|earticle/i },
  { tier: 2, label: "브랜드·기업 공식", re: /amorepacific|sulwhasoo|hanyul|lghnh|whoo|thefaceshop|innisfree|skinfood|isntree|beplain|anua|abib|goodal|aromatica|roundlab|torriden|cosrx|dalba|medipeel|missha|apieu|frudia|hkcosmetics|hankookcosmetics|cnpcosmetics|beautyofjoseon|kgcshop|kgc\.co\.kr|donginbi|corp\.oliveyoung|newsroom|apgroup|lgcare|cj\.net/i },
  { tier: 3, label: "유통·리뷰 플랫폼", re: /oliveyoung|hwahae|glowpick|coupang|kurly|ssg\.com|11st|gmarket|auction\.co\.kr|musinsa|zigzag|29cm|wconcept|shopping\.naver|smartstore\.naver|lotteon|lotteimall|unpa\.me/i },
  { tier: 3, label: "언론·업계지", re: /news|ilbo|times|herald|daily|jangup|thebk|cosmorning|beautynury|cosinkorea|yna\.co\.kr|newsis|hankyung|mk\.co\.kr|chosun|joongang|donga|hani\.co\.kr|khan\.co\.kr|imaeil|kbmaeil|edaily|etoday|asiae|mt\.co\.kr|sedaily|fnnews|hankookilbo|kmib|segye|seoul\.co\.kr|vogue|allure|harpersbazaar|marieclaire|elle\.co\.kr|cosmeticsbusiness|cosmeticsdesign|reuters|bloomberg/i }
];

/** 출처(검색 결과 한 줄) → 도메인 */
export function domainOf(src) {
  const t = String(src?.title || "").trim().toLowerCase();
  if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(t)) return t.replace(/^www\./, "");
  try {
    const h = new URL(src?.uri || "").hostname.toLowerCase();
    if (!/vertexaisearch|googleusercontent|google\.com$/.test(h)) return h.replace(/^www\./, "");
  } catch { /* 주소가 이상하면 아래로 */ }
  return t.replace(/^www\./, "");
}

/** 도메인 → { tier, label } · 막는 출처는 null · 모르는 출처는 tier 4 (쓰지 않아요) */
export function classifySource(src) {
  const d = domainOf(src);
  if (!d || BLOCK.test(d)) return null;
  const hit = SOURCE_TIERS.find(t => t.re.test(d));
  return hit ? { tier: hit.tier, label: hit.label, domain: d } : { tier: 4, label: "기타 웹", domain: d };
}

/* ── 1) 찾기 ───────────────────────────── */
export function buildSearchPrompt(cand, season) {
  const l = (cand && cand.l) || cand;
  const products = (l.lineup || []).map(x => x[1]).join(", ");
  return [
    `한국 화장품 시장에서 한방 원료 '${l.herb}'(${l.hanja || ""})에 대해 아래를 웹에서 찾아 정리해 주세요. 우리는 ${season} 출시용 '${l.purpose}' 기초 라인(${products})을 기획하고 있어요.`,
    `1. '${l.herb}'(또는 성분사전 표기명)을 제품 이름이나 대표 성분으로 내세운 국내 스킨케어 제품: 브랜드, 제품명, 용량, 정가`,
    "2. 설화수·한율·후·다나한·수려한·동인비·예화담 같은 한방 브랜드가 이 원료를 대표 성분으로 쓴 제품이 있는지",
    "3. 그런 제품들이 원료 산지(지역명)를 광고에 내세우는지",
    `4. '${l.herb}'의 국내 시도별 생산 통계 (농림축산식품부·산림청·KOSIS 등 공식 통계)`,
    `5. '${l.herb}' 추출물의 피부 관련 연구 (학술지 논문)와 대한화장품협회 성분사전 등록 정보`,
    "6. 최근 1~2년 이 원료 화장품의 시장·소비자 동향",
    "",
    "규칙:",
    "- 정부·공공기관, 학술지, 브랜드 공식 사이트, 주요 유통사(올리브영·화해 등), 언론 기사를 우선해서 찾아 주세요. 블로그·카페·SNS·커뮤니티·위키는 쓰지 마세요.",
    "- 찾은 내용만 쓰고, 찾지 못한 항목은 '찾지 못함'이라고 쓰세요. 추측하거나 비슷한 다른 원료 자료로 대신하지 마세요.",
    "- 숫자(비율·가격·용량·연도)는 출처에 적힌 그대로 쓰세요."
  ].join("\n");
}

/** 검색 결과 글에 출처 번호 [n] 을 끼워 넣어요 (Google 이 알려 준 문장-출처 연결 그대로) */
export function markSources(found) {
  const text = String(found?.text || "");
  const marks = [...(found?.supports || [])].sort((a, b) => b.end - a.end);
  let out = text;
  for (const s of marks) out = out.slice(0, s.end) + s.sources.map(i => `[${i + 1}]`).join("") + out.slice(s.end);
  return out;
}

/* ── 2) 정리 ───────────────────────────── */
export const RESEARCH_FACTS_SCHEMA = {
  type: "OBJECT",
  properties: {
    facts: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { topic: { type: "STRING", enum: TOPICS }, fact: STRING, sources: { type: "ARRAY", items: { type: "INTEGER" } } },
        required: ["topic", "fact", "sources"]
      }
    },
    not_found: { type: "ARRAY", items: { type: "STRING", enum: TOPICS } }
  },
  required: ["facts", "not_found"]
};

export function buildFactsPrompt(herb, found) {
  const list = (found?.sources || []).map((s, i) => `[${i + 1}] ${domainOf(s)}`).join("\n");
  return [
    `아래는 한방 원료 '${herb}'를 웹에서 검색한 결과예요. 문장 끝의 [번호]는 그 문장이 근거한 웹 페이지예요.`,
    "이 글에서 사실만 뽑아 facts 로 정리해 주세요.",
    `- topic 은 다음 중 하나: ${TOPICS.join(", ")}.`,
    "- fact 는 한 문장, 쉬운 존댓말. 글에 적힌 내용만 쓰고, 추측·일반화·평가를 더하지 마세요. 숫자는 글에 적힌 그대로.",
    "- sources 에는 그 사실이 붙어 있던 [번호]를 그대로 적으세요. 번호가 붙지 않은 문장은 쓰지 마세요.",
    `- '${herb}'가 아닌 다른 원료 이야기는 빼세요.`,
    "- 글에서 '찾지 못함'이라고 한 주제는 not_found 에 넣으세요.",
    `- 의약품처럼 낫는다는 표현은 쓰지 마세요 (${BANNED_PHRASES.join(", ")}).`,
    "",
    "[검색 결과]",
    markSources(found),
    "",
    "[출처 목록]",
    list
  ].join("\n");
}

/* ── 3) 거르기 ───────────────────────────── */
const MAX_PER_TOPIC = 3;

/** AI 가 뽑은 사실 + Google 출처 목록 → 공신력 있는 출처가 붙은 사실만, 주제마다 가장 높은 등급만 */
export function cleanFindings(raw, found) {
  const sources = found?.sources || [];
  const byTopic = new Map();
  for (const f of Array.isArray(raw?.facts) ? raw.facts : []) {
    const topic = TOPICS.includes(f?.topic) ? f.topic : null;
    const fact = stripBanned(typeof f?.fact === "string" ? f.fact.trim() : "").slice(0, 220);
    if (!topic || !fact) continue;
    const cites = [...new Set((Array.isArray(f.sources) ? f.sources : []).filter(n => Number.isInteger(n) && n >= 1 && n <= sources.length))]
      .map(n => ({ ...sources[n - 1], ...classifySource(sources[n - 1]) }))
      .filter(c => c.tier && c.tier <= 3)
      .sort((a, b) => a.tier - b.tier);
    if (!cites.length) continue; // 출처가 없거나 공신력 있는 출처가 아니면 버려요
    const best = cites[0].tier;
    const list = byTopic.get(topic) || [];
    list.push({ topic, fact, tier: best, sources: cites.filter(c => c.tier === best).slice(0, 2).map(c => ({ name: c.domain, label: c.label, url: c.uri })) });
    byTopic.set(topic, list);
  }
  const findings = [];
  for (const topic of TOPICS) {
    const list = byTopic.get(topic) || [];
    if (!list.length) continue;
    const top = Math.min(...list.map(x => x.tier));
    findings.push(...list.filter(x => x.tier === top).slice(0, MAX_PER_TOPIC)); // 가장 공신력 있는 등급만
  }
  const missing = TOPICS.filter(t => !byTopic.has(t));
  return { findings, missing };
}

/**
 * 리서치 한 번: 찾기 → 정리 → 거르기. search 가 없으면(키 없음·테스트) null.
 * @returns {Promise<{ findings, missing, queries, searchedAt } | null>}
 */
export async function runWebResearch({ cand, season, search, generate, now = Date.now() }) {
  if (!search) return null;
  const l = (cand && cand.l) || cand;
  const found = await search(buildSearchPrompt(cand, season));
  if (!found?.text || !found.sources?.length) return { findings: [], missing: [...TOPICS], queries: found?.queries || [], searchedAt: new Date(now).toISOString() };
  const raw = await generate(buildFactsPrompt(l.herb, found), RESEARCH_FACTS_SCHEMA, { fast: true });
  const { findings, missing } = cleanFindings(raw, found);
  return { findings, missing, queries: (found.queries || []).slice(0, 8), searchedAt: new Date(now).toISOString() };
}

/** 작성·자료 정리 에이전트에게 줄 글 (출처 등급과 함께) */
export function describeFindings(research) {
  if (!research?.findings?.length) return [];
  return research.findings.map(f => `- [${f.topic}] ${f.fact} (출처: ${f.sources.map(s => `${s.label} ${s.name}`).join(", ")})`);
}
