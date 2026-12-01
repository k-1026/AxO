/* 근거 메모 시각화: 원료마다 있는 [점수(1~5), 메모] 짝을 막대그래프로 그려요.
   점수가 높을수록 우리 기획에 유리해요 (예: 한방 브랜드 제품 없음 = 빈자리 5점). DOM 없이 HTML 글만 만들어서 테스트할 수 있어요. */
import { esc } from "../utils/text.js";
import { AXIS_NOTES } from "../config/evidence-notes.js";

/* 항목마다 [근거 보기]: 무엇을 보나 · 점수 매기는 법 · 이 원료는 · 출처 · 주의 (MEJ 2026-11-30) */
/* 점수가 없는 이유: 조사했지만 자료 자체가 없음(통계 없음 등) / 아직 조사 전. 데모에서 '조사를 안 했다'로 보이지 않게 나눠 보여 줘요 */
export function missingKind(note) {
  const t = String(note || "");
  if (/확인 필요/.test(t)) return "check";
  return /통계 없음|공정서에 (약재 )?항목 없음|자료 없음|찾지 못함/.test(t) && !/미조사/.test(t) ? "nodata" : "todo";
}
/* 원칙 (MEJ 2026-12-01): 자료가 있어야 점수가 있다. 못 찾은 칸에 점수를 주지 않고 '확인 필요'로 비워 둬요.
   팀원이 자료를 찾으면 그때 기준표대로 점수를 넣어요. */
const MISSING = {
  check: { tag: "확인 필요", mine: n => `${n.replace(/^확인 필요 · /, "")} → 자료를 아직 못 찾아서 점수를 매기지 않았어요. 자료를 찾으면 기준표대로 점수를 넣어요. 평균에는 넣지 않아요.` },
  nodata: { tag: "자료 없음", mine: n => `${n} → 조사했지만 점수를 매길 공식 자료가 없어요. 평균에는 넣지 않아요.` },
  todo: { tag: "조사 전", mine: () => "아직 조사하지 않았어요. 평균에는 넣지 않아요." }
};
/* 점수 구분표: 점수마다 기준을 한 줄씩, 이 원료가 받은 점수 줄은 강조해요 (MEJ 2026-12-01) */
export function scaleTableHtml(scale, score) {
  if (!scale?.length) return "";
  return `<table class="ev-scale"><thead><tr><th scope="col">점수</th><th scope="col">기준</th></tr></thead><tbody>${scale.map(([pt, cond]) => {
    const on = pt === score;
    return `<tr${on ? ' class="on"' : ""}><td>${pt === null ? "보류" : `${pt}점`}</td><td>${esc(cond)}${pt === null ? " → 평균에서 빼요" : ""}${on ? ' <span class="ev-scale-me">이 원료</span>' : ""}</td></tr>`;
  }).join("")}</tbody></table>`;
}
export function axisWhyHtml(r) {
  const n = AXIS_NOTES[r.key];
  if (!n) return "";
  const mine = r.score === null ? MISSING[missingKind(r.note)].mine(r.note) : `${r.note || "메모 없음"} → ${r.score}점`;
  return `<details class="ev-why"><summary>근거 보기</summary><dl class="ev-why-list">
      <div><dt>무엇을 보나</dt><dd>${esc(n.what)}</dd></div>
      <div><dt>점수 매기는 법</dt><dd>${n.rule.length ? `<p class="ev-method">${n.rule.map(esc).join("<br>")}</p>` : ""}${scaleTableHtml(n.scale, r.score)}</dd></div>
      <div><dt>이 원료는</dt><dd>${esc(mine)}</dd></div>
      <div><dt>출처</dt><dd>${esc(n.source)}</dd></div>
      ${n.caution ? `<div><dt>주의</dt><dd>${esc(n.caution)}</dd></div>` : ""}
    </dl></details>`;
}

/* 항목 이름은 줄임말 대신 누구나 알 수 있는 질문 문장으로 (MEJ 2026-12-01). 점수가 높을수록 '예'에 가까워요 */
export const EVIDENCE_AXES = [
  ["gb", "경북에서 많이 생산되는 원료인가요?"],
  ["origin", "경쟁 제품들이 원료 산지를 광고에 내세우지 않나요? (그러면 우리가 '경북산'으로 차별화하기 쉬워요)"],
  ["hanbang", "설화수·한율 같은 한방 브랜드가 아직 이 원료로 제품을 내지 않았나요?"],
  ["preempt", "이 원료를 내세운 제품이 시장에 아직 적은가요?"],
  ["rival", "같은 원료 경쟁 제품보다 우리 ml당 가격이 더 싼가요?"],
  ["scent", "원료 자체의 향이 약해서 매일 쓰기 부담이 적은가요?"]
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

/* 점수 항목 ↔ 리서치 에이전트 주제: 점수가 비어 있는 칸에 리서치 에이전트가 찾은 자료를 출처와 함께 보여 줘요 */
export const AXIS_TOPIC = { gb: "원료 산지 통계", origin: "산지 표기", hanbang: "한방 브랜드 제품", preempt: "경쟁 제품", rival: "경쟁 제품 가격" };
export function researchFactsHtml(facts) {
  if (!facts?.length) return "";
  return `<ul class="rs-facts">${facts.map(f => `<li>${esc(f.fact)} ${(f.sources || []).map(s => `<a class="rs-src t${esc(f.tier)}" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.label)} · ${esc(s.name)} ↗</a>`).join(" ")}</li>`).join("")}</ul>`;
}

/** 막대그래프 HTML. 자료가 없으면 빈 글. research: 이 기획안의 리서치 에이전트 결과 (있으면 빈 칸에 보여 줘요) */
export function evidenceChartHtml(h, { title = "근거 메모 한눈에 보기", research = null } = {}) {
  const webFor = key => (research?.findings || []).filter(f => f.topic === AXIS_TOPIC[key]);
  const rows = evidenceRows(h);
  if (!rows.length) return "";
  const scored = rows.filter(r => r.score !== null);
  const avg = scored.length ? scored.reduce((a, r) => a + r.score, 0) / scored.length : null;
  const bars = rows.map((r, i) => r.score === null ? (web => `
    <div class="ev-row ev-todo" style="--d:${i * 70}ms">
      <div class="ev-label">${esc(r.label)}</div>
      <div class="ev-bar"><span class="ev-todo-tag">${web.length ? "리서치 자료" : MISSING[missingKind(r.note)].tag}</span></div>
      <div class="ev-score">–</div>
      <div class="ev-note">${web.length ? `점수표에는 아직 없지만 리서치 에이전트가 찾은 자료예요 (평균에 넣지 않아요)${researchFactsHtml(web)}` : esc(missingKind(r.note) === "todo" ? "아직 조사하지 않은 항목이에요 (평균에 넣지 않아요)" : `${r.note} (평균에 넣지 않아요)`)}</div>
      ${axisWhyHtml(r)}
    </div>`)(webFor(r.key)) : `
    <div class="ev-row" style="--d:${i * 70}ms">
      <div class="ev-label">${esc(r.label)}</div>
      <div class="ev-bar"><span class="ev-fill lv${Math.round(r.score)}" style="--w:${(r.score / 5) * 100}%"></span></div>
      <div class="ev-score">${r.score}<small>/5</small></div>
      ${r.note ? `<div class="ev-note">${esc(r.note)}</div>` : ""}
      ${axisWhyHtml(r)}
    </div>`).join("");
  const badge = avg === null ? "자료 준비 중" : `평균 ${avg.toFixed(1)} / 5${scored.length < rows.length ? ` · ${rows.length}개 중 ${scored.length}개로 계산` : ""}`;
  return `<div class="ev-chart" role="figure" aria-label="${esc(title)}">
    <div class="ev-chart-h"><b>${esc(title)}</b><span class="ev-avg">${esc(badge)}</span></div>
    ${bars}
    <div class="ev-legend">점수가 높을수록 우리 기획에 유리해요 · 수집한 근거 메모 기준</div>
  </div>`;
}
