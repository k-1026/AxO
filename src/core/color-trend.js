/* 트렌드 박스 아래 컬러 트렌드 줄: 올해의 색(견본 + 코드) · 이번 계절 리포트 컬러 (MEJ 2026-12-04) */
import { COLOR_OF_YEAR, SEASON_COLORS } from "../config/color-trends.js";

const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[c]);
const link = (url, text) => `<a class="trend-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}<span class="trend-link-mark" aria-hidden="true"> ↗</span></a>`;

/* 수집기가 웹에서 찾은 값(snapshot.colors)이 있으면 그걸 먼저 써요. 없으면 확인해 둔 기본값(config) */
const REPORT_NAME = { ss: "S/S", aw: "A/W" };
export function colorsFromSnapshot(colors) {
  if (!colors || (!colors.coy && !colors.ss && !colors.aw)) return null;
  const src = (colors.sources || [])[0];
  const coy = colors.coy ? { ...colors.coy, announced: String(colors.coy.announced || "").replace(/-/g, "."),
    hex: colors.coy.name === COLOR_OF_YEAR.name ? COLOR_OF_YEAR.hex : "", note: colors.coy.name === COLOR_OF_YEAR.name ? COLOR_OF_YEAR.note : "",
    code: `PANTONE ${colors.coy.code}`, url: colors.coy.name === COLOR_OF_YEAR.name ? COLOR_OF_YEAR.url : (src?.uri || "") } : null;
  const rep = k => colors[k] && { label: colors[k].label, colors: colors[k].colors.map(c => [c.name, c.code]),
    report: `팬톤 패션 컬러 트렌드 리포트 ${colors[k].label} (뉴욕 패션위크${colors[k].published ? `, ${String(colors[k].published).replace(/-/g, ".")} 발표` : ""}) · ${String(colors.checkedAt).slice(0, 10)} 웹 검색`,
    url: (k === "ss" ? SEASON_COLORS["여름"] : SEASON_COLORS["겨울"]).label === colors[k].label ? (k === "ss" ? SEASON_COLORS["여름"] : SEASON_COLORS["겨울"]).url : (src?.uri || "") };
  const ss = rep("ss") || SEASON_COLORS["여름"], aw = rep("aw") || SEASON_COLORS["겨울"];
  return { coy: coy || COLOR_OF_YEAR, bySeason: { "봄": ss, "여름": ss, "가을": aw, "겨울": aw } };
}

export function colorTrendHtml(season, coy = COLOR_OF_YEAR, bySeason = SEASON_COLORS) {
  const sc = bySeason[season];
  const coyRow = coy ? `<div class="ct-row"><span class="ct-h">🎨 올해의 색 ${esc(coy.year)}</span>
    <span class="ct-coy">${coy.hex ? `<i class="ct-swatch" style="background:${esc(coy.hex)}" title="화면 근사색"></i>` : ""}<b>${coy.url ? link(coy.url, coy.name) : esc(coy.name)}</b><small>${esc(coy.code)} · ${esc(coy.announced)} 발표</small></span>
    ${coy.note ? `<span class="ct-note">${esc(coy.note)}</span>` : ""}</div>` : "";
  const seasonRow = sc ? `<div class="ct-row"><span class="ct-h">👗 ${esc(season)} 컬러 (${esc(sc.label)})</span>
    <span class="ct-chips">${sc.colors.map(([n, c]) => `<em title="PANTONE ${esc(c)} TCX">${esc(n)}<small>${esc(c)}</small></em>`).join("")}</span>
    <span class="ct-note">${sc.url ? link(sc.url, sc.report) : esc(sc.report)} 상위 10색 · 패션 리포트라 화장품 판매 데이터는 아님</span></div>` : "";
  return coyRow + seasonRow;
}
