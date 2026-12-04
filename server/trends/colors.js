/* 컬러 트렌드 리서치 (MEJ 2026-12-04): 트렌드 수집기가 팬톤 '올해의 색'과 계절 패션 컬러 리포트를 직접 검색해요.
   - 찾기: Gemini Google 검색(리서치 에이전트와 같은 searchGrounded). 정리: AI가 검색 글에서 이름·코드만 뽑아요.
   - 거르기는 코드가 해요: 팬톤 TCX 코드 모양(00-0000)이 아니면 버리고, 출처가 팬톤 공식·언론/업계지가 아니면 쓰지 않아요.
   - 색 정보는 1년에 세 번(2월 A/W · 9월 S/S · 12월 올해의 색)만 바뀌어서, 7일에 한 번만 검색해요.
   - 화면 견본 hex 는 검색으로 믿을 만하게 얻기 어려워 받지 않아요 (src/config/color-trends.js 의 확인된 값만 써요). */
import { classifySource } from "../agents/web-research.js";

export const COLOR_REFRESH_DAYS = 7;
const CODE = /^\d{2}-\d{4}$/;
const COLOR = { type: "OBJECT", properties: { name: { type: "STRING" }, code: { type: "STRING" } }, required: ["name", "code"] };
const REPORT = { type: "OBJECT", properties: { label: { type: "STRING" }, published: { type: "STRING" }, colors: { type: "ARRAY", items: COLOR } }, required: ["label", "published", "colors"] };
export const COLOR_SCHEMA = {
  type: "OBJECT",
  properties: {
    coy: { type: "OBJECT", properties: { year: { type: "INTEGER" }, name: { type: "STRING" }, code: { type: "STRING" }, announced: { type: "STRING" } }, required: ["year", "name", "code", "announced"] },
    ss: REPORT, aw: REPORT
  },
  required: ["coy", "ss", "aw"]
};

export function buildColorSearchPrompt(now = Date.now()) {
  const today = new Date(now).toISOString().slice(0, 10);
  return [
    `오늘은 ${today}이에요. 아래 세 가지를 웹에서 찾아 주세요. 오늘까지 발표된 것 중 가장 최신 것이어야 해요.`,
    "1. 팬톤(Pantone) Color of the Year: 연도, 색 이름, PANTONE 코드(예: 14-4812), 발표 날짜",
    "2. 팬톤 Fashion Color Trend Report — New York Fashion Week 가장 최신 Spring/Summer 시즌: 시즌 이름, 발표 날짜, 상위 10색 이름과 TCX 코드",
    "3. 팬톤 Fashion Color Trend Report — New York Fashion Week 가장 최신 Autumn/Winter 시즌: 시즌 이름, 발표 날짜, 상위 10색 이름과 TCX 코드",
    "규칙: 팬톤 공식 사이트(pantone.com)와 언론·패션 업계지를 우선하세요. 블로그·SNS는 쓰지 마세요. 찾지 못한 값은 지어내지 말고 '찾지 못함'이라고 쓰세요. 이름과 코드는 출처에 적힌 그대로 쓰세요."
  ].join("\n");
}

export function buildColorFactsPrompt(found) {
  return [
    "아래는 팬톤 컬러 정보를 웹에서 검색한 결과 글이에요. 글에 적힌 값만 골라 정리해 주세요.",
    "- coy: 올해의 색(연도·이름·코드·발표 날짜 YYYY-MM-DD). ss: 최신 Spring/Summer 리포트, aw: 최신 Autumn/Winter 리포트 (label 예: 'S/S 2027', 'A/W 2026/27', published 예: '2026-09').",
    "- code 는 '14-4812'처럼 숫자만 (TCX 같은 글자는 빼요). 글에 없는 값은 빈 문자열로 두세요. 색은 글 순서대로 최대 10개.",
    "", "[검색 결과]", found.text
  ].join("\n");
}

const str = v => (typeof v === "string" ? v.trim() : "");
const cleanReport = r => {
  const colors = (Array.isArray(r?.colors) ? r.colors : [])
    .map(c => ({ name: str(c?.name), code: str(c?.code).replace(/\s*TCX$/i, "") }))
    .filter(c => c.name && c.name.length <= 40 && CODE.test(c.code)).slice(0, 10);
  const label = str(r?.label);
  return colors.length >= 5 && label ? { label, published: str(r?.published), colors } : null;
};

/** AI 답 + 검색 출처 → 믿을 만한 것만. 팬톤 공식이나 언론/업계지 출처가 하나도 없으면 null */
export function cleanColors(raw, found, now = Date.now()) {
  const sources = (found?.sources || []).map(s => ({ ...s, cls: classifySource(s) }))
    .filter(s => s.cls && (/(^|\.)pantone\.com$/.test(s.cls.domain) || s.cls.tier <= 3))
    .map(s => ({ title: s.cls.domain, uri: s.uri }));
  if (!sources.length) return null;
  const c = raw?.coy || {};
  const coy = str(c.name) && CODE.test(str(c.code)) && Number.isInteger(c.year) ? { year: c.year, name: str(c.name), code: str(c.code), announced: str(c.announced) } : null;
  const ss = cleanReport(raw?.ss), aw = cleanReport(raw?.aw);
  if (!coy && !ss && !aw) return null;
  return { checkedAt: new Date(now).toISOString().replace(/\.\d+Z$/, "Z"), coy, ss, aw, sources: sources.slice(0, 6) };
}

/** 7일이 지났거나 아직 없으면 검색해요. 검색이 없으면(키 없음) null → 이전 값 유지 */
export async function researchColors({ search, generate, prev, now = Date.now() }) {
  if (!search) return null;
  const age = prev?.checkedAt ? (now - Date.parse(prev.checkedAt)) / 864e5 : Infinity;
  if (age < COLOR_REFRESH_DAYS) return null;
  const found = await search(buildColorSearchPrompt(now));
  if (!found?.text) return null;
  return cleanColors(await generate(buildColorFactsPrompt(found), COLOR_SCHEMA), found, now);
}
