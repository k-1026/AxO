/* 수정 챗봇 방향 재설계 (MEJ 2026-11-30) */
import { describe, it, expect, vi } from "vitest";
import * as fallback from "../src/data/fallback.js";
import { REDESIGN_PARTS, cleanRedesign, redesignGaps, currentNumbers, REDESIGN_RULE } from "../server/agents/redesign.js";
import { buildEditPrompt, narrowForDirection, EDIT_SCHEMA } from "../server/agents/editor.js";
import { textOf, checkRules } from "../server/agents/verifier.js";
import { pickCandidate } from "../server/agents/research.js";
import { publicContent } from "../server/routes/plan-get.js";

const cand = pickCandidate(fallback, { season: "봄", herb: "감초", purpose: "진정" }, Date.parse("2026-11-23T00:00:00+09:00"));
const full = () => ({
  direction: "20대 후반 사무직의 출근 전 1분 진정 루틴",
  customer: { pain: "출퇴근길 미세먼지 뒤 오후 붉어짐", purpose: "아침 단계를 줄이면서 진정", basis: "기획 가설" },
  items: REDESIGN_PARTS.map((part, i) => ({ part, decision: i % 2 ? "유지" : "변경", why: `${part} 이유`, basis: i === 2 ? "자료" : "기획 가설" })),
  numbers: [{ item: "토너 200ml", status: "그대로 적용", why: "데일리 사용량에 맞음" }]
});

describe("방향 재설계", () => {
  it("스키마·프롬프트: redesign 칸과 규칙, 지금 수치가 들어가요", () => {
    expect(EDIT_SCHEMA.properties.proposal.properties.redesign).toBeTruthy();
    const content = { season: "봄", plan: { target: "t", products: [{ type: "toner", name: "토너", ml: 200, price: 15000 }] }, designs: [] };
    const p = buildEditPrompt(content, [{ role: "user", content: "타깃을 직장인으로" }], cand, fallback);
    expect(p).toContain(REDESIGN_RULE);
    expect(p).toContain("- 토너 200ml · 정가 15,000원");
    expect(p).toMatch(/- 봄 .+: /); // 계절 기후 통계도 확인 대상
  });
  it("cleanRedesign: 모르는 항목·값은 버리고, 중복은 하나만, 순서는 고정", () => {
    const raw = full();
    raw.items.push({ part: "콘셉트", decision: "변경", why: "중복", basis: "자료" }, { part: "엉뚱한 칸", decision: "변경", why: "x", basis: "자료" });
    raw.items[0].basis = "아무거나";
    const r = cleanRedesign(raw);
    expect(r.items.map(i => i.part)).toEqual(REDESIGN_PARTS);
    expect(r.items[0].basis).toBe("기획 가설");
    expect(cleanRedesign(null)).toBeNull();
  });
  it("금지 표현은 재설계 글에서도 빠져요", () => {
    const raw = full(); raw.items[0].why = "트러블 진정에 도움. 염증 완화";
    expect(cleanRedesign(raw).items[0].why).not.toContain("염증");
  });
  it("'방향' 수정안에 재설계가 없거나 항목이 빠지면 다시 받아요", () => {
    const content = { plan: { concept: "old", key_claims: ["a", "b", "c"], products: [{ type: "toner", name: "토너", ml: 200, price: 15000 }] } };
    const base = { plan: { concept: "new", key_claims: ["x", "y", "z"] }, designs: [{}, {}] };
    expect(narrowForDirection({ ...base }, content)).toContain("재설계");
    const partial = cleanRedesign({ ...full(), items: full().items.slice(0, 3) });
    expect(narrowForDirection({ ...base, redesign: partial }, content)).toContain("제품 이미지");
    expect(narrowForDirection({ ...base, redesign: cleanRedesign(full()) }, content)).toBeNull();
    expect(redesignGaps(cleanRedesign({ ...full(), numbers: [] }), 1)).toContain("numbers");
  });
  it("검증: 재설계 글에 지어낸 가격이 있으면 걸러요", () => {
    const raw = full(); raw.numbers = [{ item: "토너 정가 9,900원", status: "다시 검토", why: "가성비" }];
    const content = { season: "봄", plan: { products: [] }, designs: [], redesign: cleanRedesign(raw) };
    expect(textOf(content)).toContain("9,900원");
    expect(checkRules(content, cand, fallback).fix.join()).toContain("9,900원");
  });
  it("마이 기획실로 보내는 내용에 재설계가 포함돼요", () => {
    expect(publicContent({ plan: {}, redesign: cleanRedesign(full()) }).redesign.direction).toContain("출근 전");
    expect(publicContent({ plan: {} }).redesign).toBeUndefined();
  });
  it("currentNumbers: 제품 용량·정가 + 계절 통계", () => {
    const n = currentNumbers({ season: "봄", plan: { products: [{ type: "mask", name: "마스크", ml: 5, price: 10000 }] } }, fallback);
    expect(n[0]).toBe("마스크 5매 · 정가 10,000원");
    expect(n.length).toBeGreaterThan(1);
  });
});
