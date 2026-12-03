/* 마이 기획실 기획안 보기 (HSJ 결정 2026-11-27): 제품 구성 예시, 근거 메모·검토 의견 숨김, 주의사항은 원료 / 금지 표현 두 묶음, 기획안 말투는 명사로 끝내는 개조식 */
import { describe, it, expect } from "vitest";
import { splitCautions } from "../src/plan/cautions.js";
import { buildPlanPrompt, PLAN_STYLE, CAUTION_RULE } from "../server/agents/writer.js";
import { buildEditPrompt } from "../server/agents/editor.js";
import * as fallback from "../src/data/fallback.js";
import { pickCandidate, applySelection } from "../server/agents/research.js";

const NOW = Date.parse("2026-11-23T00:00:00+09:00");
const cand = applySelection(pickCandidate(fallback, { season: "여름", herb: "어성초", purpose: "모공·피지" }, NOW));

describe("주의사항 나누기", () => {
  it("[원료]·[표현] 머리말로 나누고 머리말은 떼요", () => {
    expect(splitCautions(["[원료] 향 부담 확인 필요", "[표현] 기능성 심사 전 미백 표현 자제", "  "])).toEqual({ herb: ["향 부담 확인 필요"], claim: ["기능성 심사 전 미백 표현 자제"] });
  });
  it("예전 기획안은 낱말로 나누고, 원료·표현이 아닌 항목은 빼요", () => {
    const r = splitCautions(["광고 문구는 효능 단정 금지", "원료 산지 표기 확인", "출시 일정 확인"]);
    expect(r.claim).toEqual(["광고 문구는 효능 단정 금지"]);
    expect(r.herb).toEqual(["원료 산지 표기 확인"]);
  });
});

describe("기획안 말투·주의사항 규칙이 프롬프트에 들어가요", () => {
  it("작성 에이전트", () => {
    const p = buildPlanPrompt(cand, "여름", fallback, [], null);
    expect(p).toContain(PLAN_STYLE);
    expect(p).toContain(CAUTION_RULE);
    expect(p).not.toContain("존댓말로 써 주세요");
  });
  it("수정 챗봇도 같은 규칙 (답은 존댓말 그대로)", () => {
    const content = { season: "여름", herb: "어성초", purpose: "모공·피지", plan: { concept_name: "x", concept: "y", target: "z", key_claims: ["a", "b", "c"], cautions: [], products: [] }, scenarios: [] };
    const p = buildEditPrompt(content, [{ role: "user", content: "말투 바꿔줘" }], cand, fallback);
    expect(p).toContain(PLAN_STYLE);
    expect(p).toContain(CAUTION_RULE);
    expect(p).toContain("존댓말로 답해 주세요");
  });
});

import { TARGET_RULE } from "../server/agents/writer.js";
describe("타깃을 구체적으로 (MEJ 2026-11-30)", () => {
  it("작성 에이전트와 수정 챗봇 프롬프트에 타깃 규칙이 들어가요", () => {
    expect(buildPlanPrompt(cand, "여름", fallback, [], null)).toContain(TARGET_RULE);
    const content = { season: "여름", plan: { concept_name: "a", concept: "b", target: "c", key_claims: ["1", "2", "3"], products: [] }, designs: [] };
    const edit = buildEditPrompt(content, [{ role: "user", content: "타깃을 직장인으로" }], cand, fallback);
    for (const w of ["나이대와 생활 형태", "하루 장면", "구매 방식", "통계 숫자는 지어내지"]) expect(edit).toContain(w);
  });
});

import { ensureIngredientCautions, baseIngredientCautions } from "../src/plan/cautions.js";
import { assemblePlan } from "../server/agents/writer.js";
describe("원료 주의사항은 항상 있어요 (MEJ 2026-11-30)", () => {
  it("AI가 원료 항목을 빠뜨리면 주원료·베이스 원료·향료 항목을 [원료]로 채워요", () => {
    const out = ensureIngredientCautions(["[표현] 효능 단정 대신 화장품 표현 사용"], "감초", ["toner", "cream", "cleanser"]);
    const herb = splitCautions(out).herb;
    expect(herb).toHaveLength(3);
    expect(herb[0]).toContain("감초 추출물");
    expect(herb[1]).toContain("토너: 정제수·보습제 / 크림: 유분·유화제·보습제 / 클렌저: 세정 성분(계면활성제)");
    expect(herb[1]).toContain("전성분");
  });
  it("AI가 이미 쓴 원료 항목은 그대로 두고, 빠진 종류만 더해요", () => {
    const out = ensureIngredientCautions(["[원료] 감초 향이 강해 함량 조절", "[원료] 방부제 전성분 표시"], "감초", ["toner"]);
    expect(out.filter(t => t.startsWith("[원료]"))).toHaveLength(3); // 향료·패치 항목만 더해요
  });
  it("기획안을 조립하면 원료 주의사항이 비지 않아요", () => {
    const plan = assemblePlan({ concept_name: "a", concept: "b", target: "c", key_claims: ["1", "2", "3"], cautions: [] }, cand, []);
    expect(splitCautions(plan.cautions).herb.length).toBeGreaterThanOrEqual(2);
  });
  it("예전 기획안 화면용 기본 안내", () => {
    expect(baseIngredientCautions("오가피", ["serum"])[1]).toContain("세럼: 정제수·보습제·점증제");
  });
});

import { evidenceRows, evidenceChartHtml } from "../src/core/evidence.js";
describe("근거 점수: 조사 안 한 항목은 0점이 아니라 '조사 전'", () => {
  const h = { scent: [3, "향 중"], gb: [1, "경북 0.2%"], hanbang: [null, "미조사"], rival: [null, "미조사"] };
  it("점수 없는 항목은 score: null 이고, 평균은 조사한 항목으로만 내요", () => {
    expect(evidenceRows(h).find(r => r.key === "hanbang").score).toBeNull();
    const html = evidenceChartHtml(h, { title: "t" });
    expect(html).toContain("평균 2.0 / 5 · 4개 중 2개로 계산");
    expect(html).toContain("조사 전");
    expect(html).not.toContain(">0<small>");
  });
  it("모두 조사 전이면 평균 대신 '조사 전'", () => {
    expect(evidenceChartHtml({ hanbang: [null, "미조사"] })).toContain(">조사 전</span></div>");
    expect(evidenceChartHtml({ hanbang: [null, "확인 필요 · 웹 검색에서 못 찾음"] })).toContain(">확인 필요</span></div>");
    expect(evidenceChartHtml({ hanbang: [null, "확인 필요"] })).toContain("자료 준비 중");
  });
});

import { AXIS_NOTES, statNote } from "../src/config/evidence-notes.js";
import { EVIDENCE_AXES, axisWhyHtml } from "../src/core/evidence.js";
describe("수치로 보는 근거: 항목마다 [근거 보기]", () => {
  it("'통계 없음'처럼 조사했지만 자료가 없는 항목은 '조사 전'이 아니라 '자료 없음'으로", () => {
    const html = evidenceChartHtml({ gb: [null, "생산 통계 없음"], hanbang: [null, "경쟁 제품 미조사"] });
    expect(html).toContain(">자료 없음</span>");
    expect(html).toContain(">조사 전</span>");
    expect(axisWhyHtml({ key: "gb", score: null, note: "생산 통계 없음" })).toContain("조사했지만 점수를 매길 공식 자료가 없어요");
  });
  it("6개 축 모두 설명·점수 기준·출처가 있어요", () => {
    for (const [key] of EVIDENCE_AXES) {
      expect(AXIS_NOTES[key].what).toBeTruthy();
      expect(AXIS_NOTES[key].scale.filter(([pt]) => pt !== null).length).toBeGreaterThan(1);
      expect(AXIS_NOTES[key].source).toBeTruthy();
    }
  });
  it("채점 기준표: 점수마다 기준을 보여 주고, 이 원료가 받은 점수 줄은 색으로만 강조해요", () => {
    const html = axisWhyHtml({ key: "preempt", score: 3, note: "1개" });
    expect(html).toContain('<table class="ev-scale">');
    expect(html).toContain("<td>5점</td><td>0개 (약함)</td>");
    expect(html).toContain('<tr class="on"><td>3점</td><td>1~2개 (보통)</td></tr>');
    expect(html).toContain("<dt>채점 기준</dt>");
    expect(html).not.toContain("ev-scale-me");
    expect(axisWhyHtml({ key: "gb", score: null, note: "생산 통계 없음" })).toContain('<tr class="on"><td>보류</td><td>생산 통계 없음 (확인 필요) → 평균에서 빼요');
  });
  it("이 원료의 메모와 점수를 함께 보여 주고, 조사 전이면 그렇게 밝혀요", () => {
    expect(axisWhyHtml({ key: "gb", label: "경북 산지 비중", score: 4, note: "경북 48.1% (1위)" })).toContain("경북 48.1% (1위) → 4점");
    expect(axisWhyHtml({ key: "hanbang", score: null, note: "미조사" })).toContain("아직 조사하지 않았어요");
    expect(axisWhyHtml({ key: "hanbang", score: null, note: "확인 필요 · 웹 검색에서 못 찾음" })).toContain("자료를 찾으면 기준표대로 점수를 넣어요");
    const html = evidenceChartHtml({ gb: [4, "경북 48.1% (1위)"], hanbang: [null, "확인 필요"] });
    expect(html.match(/근거 보기/g)).toHaveLength(2);
  });
  it("계절 기후 수치는 낱말로 설명을 찾아요", () => {
    expect(statNote("최소습도 30% 미만 41.9일").how).toContain("62개 지점");
    expect(statNote("자외선지수 3월 4.3 → 5월 6.7").source).toContain("포항");
    expect(statNote("PM2.5 나쁨 이상 11.0일").source).toContain("에어코리아");
    expect(statNote("무엇").source).toBeTruthy();
  });
});

/* 원칙 (MEJ 2026-12-01): 자료가 있어야 점수가 있다. 점수는 메모의 자료에서 기준표대로 나와야 해요 */
describe("원료 점수는 자료에서 기준표대로", async () => {
  const { HERBS } = await import("../src/data/fallback.js");
  const gbScore = p => (p >= 50 ? 5 : p >= 30 ? 4 : p >= 10 ? 3 : 1);
  it("경북 생산: 메모의 경북 비율로 계산한 점수와 같아요", () => {
    for (const h of HERBS) {
      if (!h.gb || h.gb[0] === null) continue;
      const m = String(h.gb[1]).match(/경북 (\d+(?:\.\d+)?)%/);
      if (!m) continue; // 대추처럼 다른 공식 통계(산림청)를 쓴 경우는 따로 적혀 있어요
      expect([h.herb, h.gb[0]]).toEqual([h.herb, gbScore(Number(m[1]))]);
    }
  });
  it("'못 찾음'·'확인 필요' 메모에는 점수를 주지 않아요", () => {
    for (const h of HERBS) for (const k of ["gb", "origin", "hanbang", "preempt", "rival", "scent"]) {
      const v = h[k];
      if (v && /^확인 필요|찾지 못함|못 찾아서|상위권 아님/.test(v[1])) expect([h.herb, k, v[0]]).toEqual([h.herb, k, null]);
    }
  });
});

describe("콘셉트·타깃은 문장마다 한 줄 (MEJ 2026-12-01)", async () => {
  const { splitSentences } = await import("../src/utils/text.js");
  it("마침표 뒤에서 나누고, 숫자(10.9°C·1.5배)는 나누지 않아요", () => {
    expect(splitSentences("가을철 평균 일교차 10.9°C와 건조한 날씨. 올리브영에서 성분표를 확인하는 고객 제안.")).toEqual(["가을철 평균 일교차 10.9°C와 건조한 날씨.", "올리브영에서 성분표를 확인하는 고객 제안."]);
    expect(splitSentences("한 문장뿐이에요")).toEqual(["한 문장뿐이에요"]);
  });
  it("뜻 묶음: '수분 보습과'·'예민함 속에서'는 쪼개지 않고 그 뒤에서만 줄이 넘어가요", async () => {
    const { splitPhrases } = await import("../src/utils/text.js");
    expect(splitPhrases("가을철 급격한 습도 하락과 일교차로 당기는 피부에 경북 산약 원료를 활용하여 겹겹이 쌓이는 수분 보습과 편안한 마무리 제공"))
      .toEqual(["가을철 급격한 습도 하락과", "일교차로", "당기는 피부에", "경북 산약 원료를 활용하여", "겹겹이 쌓이는 수분 보습과", "편안한 마무리 제공"]);
    expect(splitPhrases("출퇴근길 환절기 예민함 속에서 성분표를 꼼꼼히 확인하고 합리적인 가격의 스킨케어를 찾는 고객"))
      .toEqual(["출퇴근길 환절기 예민함 속에서", "성분표를 꼼꼼히 확인하고", "합리적인 가격의 스킨케어를 찾는 고객"]);
  });
});

describe("문장 줄 나누기: 줄 길이 고르게, 뜻이 끊기는 자리에서, 위 줄 ≥ 아래 줄 (MEJ 2026-12-01)", async () => {
  const { balanceBreaks, breakStrength } = await import("../src/utils/text.js");
  const words = "국내 최초 우슬 성분 내세움, 가을철 습도 하락과 일교차로 지친 피부를 차분하게 진정시키고 영양을 채워주는 한방 스킨케어 콘셉트 제안.".split(" ");
  const widths = words.map(w => w.length * 15);
  const lines = br => { let s = 0; return br.map(e => { const l = words.slice(s, e + 1).join(" "); s = e + 1; return l; }); };
  it("폭이 넉넉하면 한 줄", () => expect(balanceBreaks(widths, 4, words.map(breakStrength), 2000)).toEqual([words.length - 1]));
  it("두 줄이면 '진정시키고' 뒤에서 나누고, 아래 줄이 위 줄보다 짧아요", () => {
    const br = balanceBreaks(widths, 4, words.map(breakStrength), 680);
    const ls = lines(br);
    expect(ls[0].endsWith("진정시키고")).toBe(true);
    expect(ls[1].length).toBeLessThanOrEqual(ls[0].length);
  });
  it("뜻이 끝나는 자리(~고·~과·~에서·쉼표)를 알아봐요", () => {
    expect(["진정시키고", "보습과", "속에서", "내세움,", "피부를", "한방"].map(breakStrength)).toEqual([2, 2, 2, 2, 1, 0]);
  });
});

describe("콘셉트·타깃 점 목록: 문장·쉼표 덩어리마다 한 항목, 끝 마침표 없음", async () => {
  const { splitPoints } = await import("../src/utils/text.js");
  it("우슬 콘셉트는 세 항목", () => {
    expect(splitPoints("국내 최초 우슬 성분 내세움, 가을철 습도 하락과 일교차로 지친 피부를 차분하게 진정시키고 영양을 채워주는 한방 스킨케어 콘셉트 제안. 경북 산지 원료 강조 및 겹쳐 바르는 수분 레이어링 루틴 설계."))
      .toEqual(["국내 최초 우슬 성분 내세움", "가을철 습도 하락과 일교차로 지친 피부를 차분하게 진정시키고 영양을 채워주는 한방 스킨케어 콘셉트 제안", "경북 산지 원료 강조 및 겹쳐 바르는 수분 레이어링 루틴 설계"]);
  });
  it("'토너, 세럼, 크림'처럼 짧은 나열은 나누지 않아요", () => {
    expect(splitPoints("토너, 세럼, 크림의 단계별 레이어링으로 수분 유지")).toEqual(["토너, 세럼, 크림의 단계별 레이어링으로 수분 유지"]);
  });
});
