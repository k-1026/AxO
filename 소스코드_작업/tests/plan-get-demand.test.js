import { describe, it, expect, vi } from "vitest";
import { fillDemand } from "../server/routes/plan-get.js";

const D = { interest: { score: 4, why: "w" }, season: { score: 3, why: "s" }, confirmed: true, checkedAt: "x" };
describe("지난 기획안 수요 채우기", () => {
  it("수요가 없으면 데이터랩으로 채우고 예전 안내 문구는 지워요", async () => {
    const demand = vi.fn(async () => D);
    const out = await fillDemand({ herb: "우슬", purpose: "보습", season: "가을", demandNote: "옛 안내" }, demand, Date.UTC(2026, 11, 2));
    expect(out.demand).toEqual(D);
    expect(out.demandNote).toBeUndefined();
  });
  it("이미 있으면 다시 부르지 않아요", async () => {
    const demand = vi.fn();
    const c = { herb: "인삼", demand: D };
    expect(await fillDemand(c, demand)).toBe(c);
    expect(demand).not.toHaveBeenCalled();
  });
  it("같은 원료·목적·계절·달은 한 번만 불러요", async () => {
    const demand = vi.fn(async () => D);
    const c = { herb: "황기", purpose: "탄력", season: "겨울" };
    await fillDemand(c, demand, Date.UTC(2026, 11, 2)); await fillDemand(c, demand, Date.UTC(2026, 11, 3));
    expect(demand).toHaveBeenCalledTimes(1);
  });
  it("실패하면 원인을 남겨요", async () => {
    const out = await fillDemand({ herb: "감초", purpose: "진정", season: "봄" }, async () => { throw new Error("네이버 데이터랩 401"); });
    expect(out.demandNote).toMatch(/401/);
    expect(out.demandNote).toMatch(/데이터랩\(검색어트렌드\)/);
  });
  it("키가 없으면 그 이유를 남겨요", async () => {
    expect((await fillDemand({ herb: "감초" }, undefined)).demandNote).toMatch(/네이버 키/);
  });
});
