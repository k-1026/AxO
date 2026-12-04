import { describe, it, expect } from "vitest";
import { cleanColors, researchColors, buildColorSearchPrompt } from "../server/trends/colors.js";
import { colorsFromSnapshot, colorTrendHtml } from "../src/core/color-trend.js";

const ten = p => Array.from({ length: 10 }, (_, i) => ({ name: `${p}${i}`, code: `1${i}-000${i}` }));
const raw = { coy: { year: 2027, name: "Aqua Splash", code: "14-4812", announced: "2026-12-01" },
  ss: { label: "S/S 2027", published: "2026-09", colors: ten("S") }, aw: { label: "A/W 2026/27", published: "2026-02", colors: [...ten("A"), { name: "Bad", code: "xx" }] } };
const found = { text: "…", sources: [{ title: "pantone.com", uri: "https://vertexaisearch.cloud.google.com/x" }, { title: "blog.naver.com", uri: "https://vertexaisearch.cloud.google.com/y" }] };

describe("팬톤 컬러 리서치", () => {
  it("코드 모양·출처를 코드로 걸러요", () => {
    const c = cleanColors(raw, found, Date.parse("2026-12-04T00:00:00Z"));
    expect(c.coy).toMatchObject({ name: "Aqua Splash", code: "14-4812" });
    expect(c.aw.colors).toHaveLength(10);
    expect(c.sources.map(s => s.title)).toEqual(["pantone.com"]); // 블로그는 빼요
  });
  it("믿을 만한 출처가 없으면 쓰지 않아요", () => {
    expect(cleanColors(raw, { text: "x", sources: [{ title: "blog.naver.com", uri: "u" }] })).toBeNull();
  });
  it("7일 안에 찾았으면 다시 검색하지 않아요", async () => {
    let n = 0;
    const out = await researchColors({ search: async () => { n++; return found; }, generate: async () => raw, prev: { checkedAt: "2026-12-01T00:00:00Z" }, now: Date.parse("2026-12-04T00:00:00Z") });
    expect(out).toBeNull(); expect(n).toBe(0);
    const fresh = await researchColors({ search: async () => found, generate: async () => raw, prev: null, now: Date.parse("2026-12-04T00:00:00Z") });
    expect(fresh.ss.label).toBe("S/S 2027");
    expect(buildColorSearchPrompt(Date.parse("2026-12-04T00:00:00Z"))).toContain("2026-12-04");
  });
  it("화면은 검색 값을 먼저 써요", () => {
    const c = cleanColors(raw, found, Date.parse("2026-12-04T00:00:00Z"));
    const v = colorsFromSnapshot(c);
    const html = colorTrendHtml("여름", v.coy, v.bySeason);
    expect(html).toContain("S0");
    expect(html).toContain("웹 검색");
    expect(colorsFromSnapshot(null)).toBeNull();
  });
});
