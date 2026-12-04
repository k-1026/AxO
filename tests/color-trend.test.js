import { describe, it, expect } from "vitest";
import { colorTrendHtml } from "../src/core/color-trend.js";

describe("컬러 트렌드 줄", () => {
  it("올해의 색과 계절별 리포트(봄·여름 S/S, 가을·겨울 A/W)를 보여 줘요", () => {
    const winter = colorTrendHtml("겨울");
    expect(winter).toContain("Aqua Splash");
    expect(winter).toContain("올해의 색 2027 · 14-4812");
    expect(winter).toContain("A/W 2026/27");
    expect(winter).toContain("Muted Clay");
    expect(winter).toContain("Neptune Green");
    expect(winter).not.toContain("Green Envy"); // 최대 3색 (올해의 색 + 상위 2색)
    const summer = colorTrendHtml("여름");
    expect(summer).toContain("S/S 2027");
    expect(summer).toContain("Anise Flower");
    expect(summer).toContain('target="_blank"');
  });
  it("자료가 없으면 빈 칸", () => {
    expect(colorTrendHtml("겨울", null, {})).toBe("");
  });
});

import { colorTrendHtml as ctHtml } from "../src/core/color-trend.js";
describe("계절 컬러 동그라미", () => {
  it("상위 2색에도 화면 근사색 동그라미", () => {
    const h = ctHtml("겨울");
    expect(h).toContain("background:#D29380");
    expect(h).toContain("background:#7FBB9E");
    expect(ctHtml("여름")).toContain("background:#00539C");
  });
});
