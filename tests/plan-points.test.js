import { describe, it, expect } from "vitest";
import { planPoints, planPointsHtml } from "../src/core/plan-points.js";

describe("종합 기획 포인트", () => {
  const kw = { concerns: ["극건조", "각질", "푸석함"], care: ["보습", "민감·장벽", "진정"], trend: [{ word: "보습", n: 2 }, { word: "장벽", n: 1 }], search: [{ keyword: "고보습크림", monthly: 23400 }] };
  const color = { coy: { name: "Aqua Splash" }, sc: { colors: [["Muted Clay", "16-1330"], ["Neptune Green", "14-6017"]] } };
  it("근거별로 한 줄씩 (기후 통계 · 기사 · 검색 · 팬톤)", () => {
    const p = planPoints("겨울", kw, color);
    expect(p.map(x => x.tag)).toEqual(["기후 통계", "트렌드 기사", "네이버 검색", "팬톤"]);
    expect(p[0].text).toBe("보습·민감·장벽 중심 라인업 — 극건조·각질·푸석함 고민 대응");
    expect(p[2].text).toContain("월 2.3만회");
    expect(p[3].text).toBe("패키지·팝업 컬러 검토 — 포인트 컬러 Aqua Splash(올해의 색) · 보조 컬러 Muted Clay, Neptune Green(겨울 리포트)");
    expect(planPointsHtml("겨울", p)).toContain("검토용 제안");
  });
  it("계절 기사가 없으면 트렌드 박스의 최신 기사 시사점을 써요", () => {
    const p = planPoints("겨울", { ...kw, trend: [] }, color, { why: "보습 지속력이 공통 강조점." });
    expect(p[1]).toEqual({ tag: "최신 기사", text: "보습 지속력이 공통 강조점." });
  });
  it("없는 자료의 줄은 빼요", () => {
    const p = planPoints("겨울", { concerns: [], care: ["보습"], trend: [], search: [] }, {});
    expect(p.map(x => x.tag)).toEqual(["기후 통계"]);
    expect(planPointsHtml("겨울", [])).toBe("");
  });
});
