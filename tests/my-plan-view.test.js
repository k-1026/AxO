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
  const h = { scent: [3, "향 중"], gb: [1, "경북 상위권 아님"], hanbang: [null, "확인 필요"], rival: [null, "확인 필요"] };
  it("점수 없는 항목은 score: null 이고, 평균은 조사한 항목으로만 내요", () => {
    expect(evidenceRows(h).find(r => r.key === "hanbang").score).toBeNull();
    const html = evidenceChartHtml(h, { title: "t" });
    expect(html).toContain("평균 2.0 / 5 · 4개 중 2개로 계산");
    expect(html).toContain("조사 전");
    expect(html).not.toContain(">0<small>");
  });
  it("모두 조사 전이면 평균 대신 '조사 전'", () => {
    expect(evidenceChartHtml({ hanbang: [null, "확인 필요"] })).toContain(">조사 전</span></div>");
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
  it("점수 구분표: 점수마다 기준을 보여 주고, 이 원료가 받은 점수 줄을 강조해요", () => {
    const html = axisWhyHtml({ key: "preempt", score: 3, note: "1개" });
    expect(html).toContain('<table class="ev-scale">');
    expect(html).toContain("<td>5점</td><td>0개 (약함)</td>");
    expect(html).toMatch(/<tr class="on"><td>3점<\/td><td>1~2개 \(보통\) <span class="ev-scale-me">이 원료<\/span>/);
    expect(axisWhyHtml({ key: "gb", score: null, note: "생산 통계 없음" })).toContain('<tr class="on"><td>보류</td><td>생산 통계 없음 → 평균에서 빼요');
  });
  it("이 원료의 메모와 점수를 함께 보여 주고, 조사 전이면 그렇게 밝혀요", () => {
    expect(axisWhyHtml({ key: "gb", label: "경북 산지 비중", score: 4, note: "경북 48.1% (1위)" })).toContain("경북 48.1% (1위) → 4점");
    expect(axisWhyHtml({ key: "hanbang", score: null, note: "확인 필요" })).toContain("아직 조사하지 않았어요");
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
