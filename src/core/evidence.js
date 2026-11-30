/* 근거 메모 시각화: 원료마다 있는 [점수(1~5), 메모] 짝을 막대그래프로 그려요.
   점수가 높을수록 우리 기획에 유리해요 (예: 한방 브랜드 제품 없음 = 빈자리 5점). DOM 없이 HTML 글만 만들어서 테스트할 수 있어요. */
import { esc } from "../utils/text.js";
import { AXIS_NOTES } from "../config/evidence-notes.js";

/* 항목마다 [근거 보기]: 무엇을 보나 · 점수 매기는 법 · 이 원료는 · 출처 · 주의 (MEJ 2026-11-30) */
export function axisWhyHtml(r) {
  const n = AXIS_NOTES[r.key];
  if (!n) return "";
  const mine = r.score === null ? "아직 조사하지 않았어요. 점수에 넣지 않아요." : `${r.note || "메모 없음"} → ${r.score}점`;
  return `<details class="ev-why"><summary>근거 보기</summary><dl class="ev-why-list">
      <div><dt>무엇을 보나</dt><dd>${esc(n.what)}</dd></div>
      <div><dt>점수 매기는 법</dt><dd><ul>${n.rule.map(x => `<li>${esc(x)}</li>`).join("")}</ul></dd></div>
      <div><dt>이 원료는</dt><dd>${esc(mine)}</dd></div>
      <div><dt>출처</dt><dd>${esc(n.source)}</dd></div>
      ${n.caution ? `<div><dt>주의</dt><dd>${esc(n.caution)}</dd></div>` : ""}
    </dl></details>`;
}

export const EVIDENCE_AXES = [
  ["gb", "경북 산지 비중"],
  ["origin", "산지 차별화"],
  ["hanbang", "한방 브랜드 빈자리"],
  ["preempt", "시장 선점 여유"],
  ["rival", "가격 경쟁력"],
  ["scent", "향 부담 적음"]
];

/** 원료 → 그래프에 쓸 줄 목록 [{ key, label, score, note }].
    점수가 비어 있는(null) 항목은 아직 조사하지 않은 거라 0점이 아니라 score: null(조사 전)로 둬요. 항목 자체가 없으면 빼요 */
export function evidenceRows(h) {
  return EVIDENCE_AXES.map(([key, label]) => {
    const v = h && h[key];
    if (!Array.isArray(v)) return null;
    const known = v[0] !== null && v[0] !== undefined && v[0] !== "" && Number.isFinite(Number(v[0]));
    return { key, label, score: known ? Math.max(0, Math.min(5, Number(v[0]))) : null, note: (v[1] ?? "").toString() };
  }).filter(Boolean);
}

/** 막대그래프 HTML. 자료가 없으면 빈 글 */
export function evidenceChartHtml(h, { title = "근거 메모 한눈에 보기" } = {}) {
  const rows = evidenceRows(h);
  if (!rows.length) return "";
  const scored = rows.filter(r => r.score !== null);
  const avg = scored.length ? scored.reduce((a, r) => a + r.score, 0) / scored.length : null;
  const bars = rows.map((r, i) => r.score === null ? `
    <div class="ev-row ev-todo" style="--d:${i * 70}ms">
      <div class="ev-label">${esc(r.label)}</div>
      <div class="ev-bar"><span class="ev-todo-tag">조사 전</span></div>
      <div class="ev-score">–</div>
      <div class="ev-note">${esc(r.note && r.note !== "확인 필요" ? r.note : "아직 조사하지 않은 항목이에요 (점수에 넣지 않아요)")}</div>
      ${axisWhyHtml(r)}
    </div>` : `
    <div class="ev-row" style="--d:${i * 70}ms">
      <div class="ev-label">${esc(r.label)}</div>
      <div class="ev-bar"><span class="ev-fill lv${Math.round(r.score)}" style="--w:${(r.score / 5) * 100}%"></span></div>
      <div class="ev-score">${r.score}<small>/5</small></div>
      ${r.note ? `<div class="ev-note">${esc(r.note)}</div>` : ""}
      ${axisWhyHtml(r)}
    </div>`).join("");
  const badge = avg === null ? "조사 전" : `평균 ${avg.toFixed(1)} / 5${scored.length < rows.length ? ` · ${rows.length}개 중 ${scored.length}개 조사` : ""}`;
  return `<div class="ev-chart" role="figure" aria-label="${esc(title)}">
    <div class="ev-chart-h"><b>${esc(title)}</b><span class="ev-avg">${esc(badge)}</span></div>
    ${bars}
    <div class="ev-legend">점수가 높을수록 우리 기획에 유리해요 · 수집한 근거 메모 기준</div>
  </div>`;
}
