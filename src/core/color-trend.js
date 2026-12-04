/* 트렌드 박스 아래 컬러 트렌드 줄: 올해의 색(견본 + 코드) · 이번 계절 리포트 컬러 (MEJ 2026-12-04) */
import { COLOR_OF_YEAR, SEASON_COLORS, SWATCH_HEX } from "../config/color-trends.js";

const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[c]);
const link = (url, text) => `<a class="trend-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`;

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

/* 올해의 색과 계절 컬러를 한 줄로 (MEJ 2026-12-04): 최대 3색 — 올해의 색(견본 + '올해의 색' 표시) + 계절 리포트 상위 2색, 아래에 출처 한 줄 */
export function colorTrendHtml(season, coy = COLOR_OF_YEAR, bySeason = SEASON_COLORS) {
  const sc = bySeason[season];
  if (!coy && !sc) return "";
  const name = (url, text) => (url ? link(url, text) : esc(text));
  const coyChip = coy ? `<em class="ct-coy" title="${esc(coy.note || "")}">${coy.hex ? `<i class="ct-swatch" style="background:${esc(coy.hex)}" title="화면 근사색"></i>` : ""}<b>${name(coy.url, coy.name)}</b><small>올해의 색 ${esc(coy.year)} · ${esc(coy.code.replace(/^PANTONE\s*/, ""))}</small></em>` : "";
  const chips = sc ? sc.colors.slice(0, coy ? 2 : 3).map(([n, c]) => `<em title="PANTONE ${esc(c)} TCX">${SWATCH_HEX[c] ? `<i class="ct-swatch" style="background:${SWATCH_HEX[c]}" title="화면 근사색"></i>` : ""}${esc(n)}<small>${esc(c)}</small></em>`).join("") : "";
  const notes = [
    coy && `올해의 색: 팬톤 ${esc(coy.year)} (${esc(coy.announced)} 발표)`,
    sc && `${esc(season)} 컬러: ${name(sc.url, sc.report)} 상위 ${coy ? 2 : 3}색`,
    "패션 리포트라 화장품 판매 데이터는 아님"
  ].filter(Boolean).join(" · ");
  return `<div class="ct-row"><span class="ct-h">🎨 ${esc(season)} 컬러 트렌드${sc ? ` (${esc(sc.label)})` : ""}</span>
    <span class="ct-chips">${coyChip}${chips}</span>
    <span class="ct-note">${notes}</span></div>`;
}
