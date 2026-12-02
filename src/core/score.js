/* 원료 라인 점수 (MEJ 2026-12-01): 팀이 정한 6기준·비중(decision_log D-01)과 미채점 계산법(D-08)으로,
   8개 세부 기준을 모두 1~5점 다섯 단계로 매겨요. 기준표: 재설계안 '원료 점수 기준 한눈에'.
   원칙: 자료가 있어야 점수가 있다. 자료가 없으면 '확인 필요', 질문이 성립하지 않으면 '해당 없음' → 둘 다 총점에서 그 비중을 빼요.
   DOM 없이 계산만 해서 화면(출시 기획실 순서·마이 기획실 점수)과 서버가 같이 써요. */
import { PRICE } from "../config/market-evidence.js";
import { MARKET, MARKET_DATE } from "../config/market-ingredient.js";
import { COMPETITORS } from "../config/competitors.js";
import { esc } from "../utils/text.js";

const band = (v, cuts) => { for (const [min, s] of cuts) if (v >= min) return s; return 1; };

/* 기준 8개: 비중은 팀 D-01 (시장 필요도 30 = 기후 10 + 리뷰 10 + 제품 분포 10) */
export const CRITERIA = [
  { key: "climate", group: "시장 필요도", label: "이 계절 기후 이슈와 얼마나 이어지나", weight: 10,
    levels: ["계절 이슈의 2/3 이상과 연결", "1/2 이상", "1/3 이상", "1/3 미만", "이어지는 이슈 없음"],
    source: "팀 계절 기후 표 K4 (기상청 평년값·에어코리아·포항 자외선)" },
  { key: "review", group: "시장 필요도", label: "이 계절에 이 고민을 평소보다 많이 찾나", weight: 10,
    levels: ["평소의 1.2배 이상", "1.1~1.2배", "0.95~1.1배 (평소와 비슷)", "0.85~0.95배", "0.85배 미만"], source: "네이버 데이터랩 검색어 트렌드 (목적 키워드, 최근 12개월)" },
  { key: "dist", group: "시장 필요도", label: "이 원료를 화장품으로 찾는 사람이 있나", weight: 10,
    levels: ["어성초의 50% 이상", "20~50%", "5~20%", "1~5%", "1% 미만 (거의 안 찾음)"], source: "네이버 데이터랩 검색어 트렌드 ('원료 화장품·크림·토너·세럼', 어성초와 비교)" },
  { key: "market", group: "경쟁 우위", label: "이 원료가 들어간 제품이 시장에 얼마나 많나", weight: 30,
    levels: ["50개 미만 + 수요 확인됨", "50~299개 (50개 미만이어도 수요 확인 전이면 여기)", "300~999개", "1,000~4,999개", "5,000개 이상"],
    source: "화해 검색 · 원료의 공식 성분 이름(예: 참당귀뿌리추출물)이 전성분에 들어간 제품 수 (바디·헤어 제품 포함, 12.02)" },
  { key: "gb", group: "대구·경북 산지", label: "경북에서 얼마나 생산되나", weight: 15,
    levels: ["경북 50% 이상", "30~50%", "10~30%", "5~10%", "5% 미만"],
    source: "농식품부 특용작물 생산실적·인삼 통계자료집·산림청 임산물생산조사 (2024)" },
  { key: "price", group: "출시 가격", label: "같은 원료 경쟁 제품보다 ml당 가격이 유리한가", weight: 12,
    levels: ["경쟁이 1.5배 이상 비쌈", "경쟁이 1.1~1.5배 비쌈", "±10% 안", "우리가 10~50% 비쌈", "우리가 50% 넘게 비쌈"],
    source: "팀 경쟁 제품 조사·웹 검색(12.01)의 ml당 정가 · K5 가격 기준" },
  { key: "func", group: "기능성 준비", label: "출시 준비가 얼마나 쉬운가", weight: 7,
    levels: ["일반 화장품, 일반 표현만", "일반 화장품, 기능성 연상 표현", "기능성 보고형, 이 원료가 고시 원료", "기능성 보고형, 고시 성분 추가", "기능성 심사형"],
    source: "사이트 라인 유형 · 식약처 기능성화장품 기준" },
  { key: "scent", group: "향 부담", label: "원료 향이 매일 쓰기에 부담이 적은가", weight: 6,
    levels: ["거의 없음", "약함", "중간, 또는 강하지만 꽃·과일 계열", "강함, 약재·흙 냄새 계열", "강함, 비린내 같은 불쾌한 냄새"],
    source: "공정서(대한민국약전·한약규격집) 성상 · 팀 원료 후보표 K3" }
];

const ok = (score, why) => ({ score, why, status: "ok" });
const check = why => ({ score: null, why, status: "check" });
const na = why => ({ score: null, why, status: "na" });
const none = why => ({ score: null, why, status: "nodata" });

/** 수요 자료 (네이버 검색수가 연결되면 채워요). demand = { [herb]: { review, dist, confirmed } } */
export function scoreLine(l, { season, seasons, demand = null } = {}) {
  const herb = l.herb, d = demand && demand[herb];
  const issues = (seasons && seasons[season] && seasons[season].issues) || [];
  const linked = issues.filter(i => (i[3] || []).includes(l.purpose));
  const r = issues.length ? linked.length / issues.length : 0;
  const climate = issues.length
    ? ok(linked.length ? band(r, [[2 / 3 - 1e-9, 5], [0.5, 4], [1 / 3 - 1e-9, 3], [1e-9, 2]]) : 1,
      `${season} 기후 이슈 ${issues.length}개 중 ${linked.length}개 연결${linked.length ? ` (${linked.map(i => i[0]).join(", ")})` : ""}`)
    : check("계절 기후 표 확인 필요");

  const m = MARKET[herb];
  let market = !m ? check("아직 확인 안 함 · 화해에서 이 원료의 성분 이름으로 직접 확인해야 함")
    : m.status === "check" ? check(`아직 확인 안 함 · ${m.note}`)
    : ok(m.score, `${m.note} (화해 검색 ${MARKET_DATE})`);
  const demandOk = !!(d && d.confirmed);
  if (market.score === 5 && !demandOk) market = { ...market, score: 4, why: market.why + " → 수요 확인 전이라 4점까지만" };

  const gm = l.gb && String(l.gb[1]).match(/경북 ([\d.]+)%/);
  const gb = l.gb && l.gb[0] != null && gm ? ok(band(+gm[1], [[50, 5], [30, 4], [10, 3], [5, 2]]), l.gb[1])
    : l.gb && /통계 없음/.test(String(l.gb[1])) && !/^확인 필요/.test(String(l.gb[1])) ? none(l.gb[1]) : check((l.gb && l.gb[1]) || "아직 확인 안 함");

  const p = PRICE[herb];
  const price = p ? ok(band(p[0] / p[1], [[1.5, 5], [1.1, 4], [0.9, 3], [0.67, 2]]), `경쟁 ${p[2]} ml당 ${p[0]}원 ÷ 우리 ${p[1]}원 = ${(p[0] / p[1]).toFixed(2)}배`)
    : check("아직 확인 안 함 · 올리브영에서 같은 종류(토너·세럼·크림) 경쟁 제품의 정가와 용량을 직접 확인해야 함");

  const func = l.purpose === "미백(톤)"
    ? (herb === "감초" ? ok(3, "미백 기능성 보고형 · 유용성감초추출물이 고시 원료 (식약처 고시 원문 확인 필요)") : ok(2, "미백 기능성 보고형 · 고시 성분을 따로 넣어야 함"))
    : l.purpose === "탄력" ? ok(4, "일반 화장품 · '탄력 있어 보이는' 같은 표현은 문구 검토 필요") : ok(5, "일반 화장품 · 일반 표현만");

  const st = String((l.scent && l.scent[1]) || "");
  const scent = /거의 없음/.test(st) ? ok(5, st) : /향 약/.test(st) ? ok(4, st) : /향 중/.test(st) ? ok(3, st)
    : /향 강.*(방향|향기|꽃)/.test(st) ? ok(2, st) : /향 강.*(비린|탄|악취|불쾌)/.test(st) ? ok(1, st)
    : /향 강/.test(st) ? check(`${st} · 냄새 종류(꽃·약재·불쾌)를 공정서 원문에서 직접 확인해야 함`) : check(st || "공정서에 항목 없음 · 시향 필요");

  const noDemand = (d && d.missingWhy) || "아직 확인 안 함 · 기획안을 만들 때 네이버 데이터랩으로 채워요";
  const review = d && d.review != null ? ok(d.review, d.reviewWhy || "네이버 데이터랩") : check(noDemand);
  const dist = d && d.dist != null ? ok(d.dist, d.distWhy || "네이버 데이터랩") : check(noDemand);

  const by = { climate, review, dist, market, gb, price, func, scent };
  const items = CRITERIA.map(c => ({ ...c, ...by[c.key] }));
  const scored = items.filter(i => i.score != null);
  const coverage = scored.reduce((a, i) => a + i.weight, 0);
  const got = scored.reduce((a, i) => a + i.score / 5 * i.weight, 0);
  const total = coverage ? Math.round(got / coverage * 100) : null;
  return { herb, items, total, coverage, hold: coverage < 50, needDemand: !demandOk };
}

/* ════════ 화면: 마이 기획실 '수치로 보는 근거'의 라인 점수 (DOM 없이 HTML 글만) ════════ */
const TAG = { check: "확인 필요", na: "해당 없음", nodata: "통계 없음" };
const RESEARCH_TOPIC = { market: "경쟁 제품", gb: "원료 산지 통계", price: "경쟁 제품 가격" };
const factsHtml = facts => facts.length ? `<ul class="rs-facts">${facts.map(f => `<li>${esc(f.fact)} ${(f.sources || []).map(s => `<a class="rs-src t${esc(f.tier)}" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.label)} · ${esc(s.name)} ↗</a>`).join(" ")}</li>`).join("")}</ul>` : "";

function levelTable(it) {
  return `<table class="ev-scale"><thead><tr><th scope="col">점수</th><th scope="col">조건</th></tr></thead><tbody>${it.levels.map((t, i) => {
    const pt = 5 - i, on = it.score === pt;
    return `<tr${on ? ' class="on"' : ""}><td>${pt}점</td><td>${esc(t)}${on ? ' <span class="ev-scale-me">이 라인</span>' : ""}</td></tr>`;
  }).join("")}<tr${it.score == null ? ' class="on"' : ""}><td>–</td><td>자료를 못 찾음 / 질문이 성립 안 함 → 총점 계산에서 이 비중을 빼요${it.score == null ? ' <span class="ev-scale-me">이 라인</span>' : ""}</td></tr></tbody></table>`;
}

/* 경쟁 제품 비교 표 (근거 보기 안): 기획자가 '누구와 겨루는지'를 바로 볼 수 있게 */
const won = n => (n == null ? "–" : `${Number(n).toLocaleString("ko-KR")}원`);
export function competitorTableHtml(herb, ourPerMl) {
  const list = COMPETITORS[herb];
  if (!list) return "";
  if (!list.length) return `<p class="ev-comp-none">원료 이름을 내세운 경쟁 스킨케어를 찾지 못했어요 (팀 올리브영 조사 또는 화해 검색 기준). 빈자리일 수 있지만 수요는 따로 확인해야 해요.</p>`;
  return `<div class="ev-comp"><table><thead><tr><th scope="col">브랜드 · 제품</th><th scope="col">용량 · 정가</th><th scope="col">ml당</th><th scope="col">인기 · 산지 강조</th></tr></thead><tbody>${list.map(c => `<tr>
    <td><b>${esc(c.brand)}</b>${c.hanbang ? ' <span class="ev-hb">한방</span>' : ""}<br>${esc(c.name)}${c.type ? ` <small>(${esc(c.type)})</small>` : ""}</td>
    <td>${esc(c.volume || "–")}<br>${won(c.price)}</td>
    <td>${c.perMl != null ? `${won(c.perMl)}${ourPerMl ? `<br><small>우리 ${won(ourPerMl)}</small>` : ""}` : "–"}</td>
    <td>${esc(c.popularity || "")}${c.origin ? `<br><small>산지: ${esc(c.origin)}</small>` : ""}</td></tr>`).join("")}</tbody></table>
    <p class="ev-comp-src">출처: ${esc([...new Set(list.map(c => c.src))].join(" · "))}</p></div>`;
}

/** sc: scoreLine 결과. research: 이 기획안의 리서치 에이전트 결과 (점수 없는 칸에 출처와 함께 보여 줘요) */
export function scoreChartHtml(sc, { title, research = null } = {}) {
  if (!sc) return "";
  const web = key => (research?.findings || []).filter(f => f.topic === RESEARCH_TOPIC[key]);
  const badge = sc.hold ? `판단 보류 · 근거 확보 ${sc.coverage}%` : `${sc.total}점 / 100 · 근거 확보 ${sc.coverage}%`;
  const rows = sc.items.map((it, i) => {
    const w = it.score == null ? web(it.key) : [];
    return `<div class="ev-row${it.score == null ? " ev-todo" : ""}" style="--d:${i * 60}ms">
      <div class="ev-label">${esc(it.label)} <small class="ev-w">${esc(it.group)} · ${it.weight}%</small></div>
      <div class="ev-bar">${it.score == null ? `<span class="ev-todo-tag">${w.length ? "리서치 자료" : TAG[it.status] || "확인 필요"}</span>` : `<span class="ev-fill lv${it.score}" style="--w:${it.score * 20}%"></span>`}</div>
      <div class="ev-score">${it.score == null ? "–" : `${it.score}<small>/5</small>`}</div>
      <div class="ev-note">${esc(it.why)}${w.length ? `<br>리서치 에이전트가 찾은 자료 (점수에는 넣지 않아요)${factsHtml(w)}` : ""}</div>
      <details class="ev-why"><summary>근거 보기</summary><dl class="ev-why-list">
        <div><dt>점수 매기는 법</dt><dd>${levelTable(it)}</dd></div>
        <div><dt>이 라인은</dt><dd>${esc(it.why)}${it.score != null ? ` → ${it.score}점` : ""}</dd></div>
        <div><dt>출처</dt><dd>${esc(it.source)}</dd></div>
        ${it.key === "market" || it.key === "price" ? (t => t ? `<div><dt>경쟁 제품</dt><dd>${t}</dd></div>` : "")(competitorTableHtml(sc.herb, it.key === "price" && PRICE[sc.herb] ? PRICE[sc.herb][1] : null)) : ""}
      </dl></details>
    </div>`;
  }).join("");
  return `<div class="ev-chart" role="figure" aria-label="${esc(title || "라인 점수")}">
    <div class="ev-chart-h"><b>${esc(title || "라인 점수")}</b><span class="ev-avg">${esc(badge)}</span></div>
    ${sc.needDemand ? `<p class="ev-demand">수요 확인 필요 · 이 원료를 화장품으로 찾는 사람이 많은지 아직 확인하지 못했어요 (네이버 데이터랩).</p>` : ""}
    ${rows}
    <div class="ev-legend">총점 = 점수가 있는 기준의 (점수 ÷ 5 × 비중) 합 ÷ 그 비중 합 × 100 · 근거 확보 50% 미만이면 판단 보류 · 비중은 팀 기준(D-01)</div>
  </div>`;
}
