/* 출시 기획실: 트렌드 박스 아래 '계절별 피부 키워드' (MEJ 2026-11-30)
   날씨 숫자 대신 기획자가 바로 쓸 수 있는 키워드로 보여 줘요. DOM 없이 글만 만들어서 테스트해요.
   - 피부 고민: 계절 기후 통계에서 나온 피부 고민 (당김·속건조·각질 …)
   - 케어 방향: 그 고민에 맞는 피부 목적 (보습·진정·민감·장벽 …)
   - 요즘 트렌드: 트렌드 에이전트가 모은 그 계절 기사의 키워드 (많이 나온 순)
   - 검색 많은 키워드: 네이버 검색광고 키워드도구의 월간 검색수 (키를 연결하면 매일 수집해서 채워요) */
import { esc } from "../utils/text.js";
import { matchesSeason } from "./trend-season.js";

const uniq = a => [...new Set(a.filter(Boolean))];

/** 계절 → 키워드 묶음 */
export function seasonKeywords(season, seasons, trends) {
  const issues = seasons?.[season]?.issues || [];
  const concerns = uniq(issues.flatMap(([, , concern]) => String(concern || "").split(/\s*·\s*/).map(w => w.trim())));
  const care = uniq(issues.flatMap(([, , , purposes]) => purposes || []));
  const count = new Map();
  for (const i of (trends?.items || []).filter(i => i && matchesSeason(i, season))) {
    for (const t of i.tags || []) if (typeof t === "string" && t.trim()) count.set(t.trim(), (count.get(t.trim()) || 0) + 1);
  }
  const trend = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([word, n]) => ({ word, n }));
  const sk = trends?.searchKeywords;
  const search = (sk?.seasons?.[season] || []).slice(0, 10);
  return { concerns, care, trend, search, searchCheckedAt: sk?.checkedAt || "" };
}

const chips = (list, cls = "") => list.map(x => `<span class="kw-chip${cls}">${esc(x)}</span>`).join("");
const won = n => (n >= 10000 ? `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)}만` : n.toLocaleString("ko-KR"));

/** 키워드 묶음 → HTML (비어 있는 줄은 빼요) */
export function seasonKeywordsHtml(season, kw) {
  const rows = [
    kw.concerns.length && ["피부 고민", chips(kw.concerns), `${season} 기후 통계에서 나온 고민`],
    kw.care.length && ["케어 방향", chips(kw.care, " care"), "고민에 맞는 피부 목적"],
    kw.trend.length && ["요즘 트렌드", chips(kw.trend.map(t => t.word), " trend"), "트렌드 에이전트가 모은 기사 키워드 · 많이 나온 순"],
    kw.search.length && ["검색 많은 키워드", kw.search.map(s => `<span class="kw-chip search">${esc(s.keyword)}<small>${won(s.monthly)}</small></span>`).join(""),
      `네이버 월간 검색수${kw.searchCheckedAt ? ` · ${esc(String(kw.searchCheckedAt).slice(0, 10))} 기준` : ""}`]
  ].filter(Boolean);
  if (!rows.length) return "";
  return `<h2 class="season-kw-h">${esc(season)} 피부 키워드</h2>
    <dl class="season-kw-list">${rows.map(([k, v, note]) => `<div class="kw-row"><dt>${esc(k)}</dt><dd>${v}<small class="kw-note">${note}</small></dd></div>`).join("")}</dl>`;
}
