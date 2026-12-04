import { describe, it, expect } from "vitest";
import { climateHypothesis } from "../src/core/climate-hypothesis.js";
import { SEASONS } from "../src/data/fallback.js";

describe("기사가 없을 때의 예비 문구", () => {
  it("기후 수치·기간 출처를 밝히고 가설이라고 적어요", () => {
    const h = climateHypothesis("겨울", SEASONS);
    expect(h.line).toContain("평균기온 0.5℃ · 한파 6.4일");
    expect(h.line).toContain("최소습도 30% 미만 31.2일");
    expect(h.line).toContain("가설");
    expect(h.line).toContain("트렌드 기사·판매 자료 근거 아님");
    expect(h.line).not.toMatch(/꾸준한 흐름|밤\(balm\)/);
    expect(h.source).toContain("기상청 기후평년값 1991~2020");
    expect(h.line.startsWith("겨울은 ")).toBe(true);
    expect(climateHypothesis("여름", SEASONS).line.startsWith("여름은 ")).toBe(true);
  });
  it("계절 자료가 없으면 null", () => {
    expect(climateHypothesis("겨울", {})).toBeNull();
  });
});
