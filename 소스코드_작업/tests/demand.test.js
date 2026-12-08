/* 수요 자료: 네이버 데이터랩 (MEJ 2026-12-02) */
import { describe, it, expect, vi } from "vitest";
import { naverKeys, fetchDemand, interestScore, seasonScore, lastYear, DATALAB_URL, DATALAB_HUB_URL } from "../server/demand/naver-datalab.js";
import { runPlanPipeline } from "../server/orchestrator.js";
import { publicContent } from "../server/routes/plan-get.js";
import * as fallback from "../src/data/fallback.js";
import { buildCandidates } from "../src/core/candidates.js";
import { scoreLine } from "../src/core/score.js";

const months = (vals, start = "2025-11") => vals.map((ratio, i) => { const d = new Date(Date.UTC(+start.slice(0, 4), +start.slice(5) - 1 + i, 1)); return { period: d.toISOString().slice(0, 10), ratio }; });

describe("키 이름", () => {
  it("Vercel 에 넣은 이름(Naver_client_ID · Naver_client_secrete)도 읽어요", () => {
    expect(naverKeys({ Naver_client_ID: "a", Naver_client_secrete: "b" })).toEqual({ id: "a", secret: "b" });
    expect(naverKeys({ NAVER_CLIENT_ID: "a", NAVER_CLIENT_SECRET: "b" })).toEqual({ id: "a", secret: "b" });
    expect(naverKeys({ NAVER_CLIENT_ID: "a" })).toBeNull();
  });
});

describe("점수 구간", () => {
  it("원료 관심도: 어성초와 비교", () => {
    expect(interestScore(60, 100, "대추", "어성초").score).toBe(5);
    expect(interestScore(3, 100, "대추", "어성초").score).toBe(2);
    expect(interestScore(0, 100, "현삼", "어성초")).toMatchObject({ score: 1 });
  });
  it("계절 관심도: 이 계절 평균 ÷ 12개월 평균", () => {
    const s = months([80, 90, 100, 60, 50, 40, 40, 40, 40, 50, 60, 70], "2025-11"); // 11월~10월
    expect(seasonScore(s, "겨울", "보습").score).toBe(5);
    expect(seasonScore(s, "여름", "보습").score).toBe(1);
  });
  it("최근 12개월은 지난달까지", () => expect(lastYear(Date.parse("2026-12-02"))).toEqual({ startDate: "2025-12-01", endDate: "2026-11-30" }));
});

describe("fetchDemand", () => {
  it("데이터랩을 두 번 부르고, 헤더에 키를 넣어요", async () => {
    const f = vi.fn(async (_u, o) => {
      const body = JSON.parse(o.body);
      const res = body.keywordGroups.map(g => ({ title: g.groupName, data: months(g.groupName === "참마" ? [10, 10, 10] : g.groupName === "어성초" ? [40, 40, 40] : [100, 110, 120]) }));
      return { ok: true, status: 200, json: async () => ({ results: res }) };
    });
    const d = await fetchDemand({ herb: "산약", purpose: "보습", season: "겨울", keys: { id: "i", secret: "s" }, fetchImpl: f, now: Date.parse("2026-12-02") });
    expect(f).toHaveBeenCalledTimes(2);
    expect(f.mock.calls[0][0]).toBe(DATALAB_HUB_URL);
    expect(f.mock.calls[0][1].headers["X-NCP-APIGW-API-KEY-ID"]).toBe("i");
    expect(f.mock.calls[0][1].headers["X-NCP-APIGW-API-KEY"]).toBe("s");
    expect(JSON.parse(f.mock.calls[0][1].body).keywordGroups[0].keywords).toContain("참마화장품");
    expect(d.interest.score).toBe(4); // 10/40 = 25%
    expect(d.confirmed).toBe(true);
  });
  it("API HUB 인증이 안 되면 예전 개발자센터 주소로 다시 불러요", async () => {
    const f = vi.fn(async (u, o) => u === DATALAB_HUB_URL
      ? { ok: false, status: 401, json: async () => ({}) }
      : { ok: true, status: 200, json: async () => ({ results: JSON.parse(o.body).keywordGroups.map(g => ({ title: g.groupName, data: months([10, 10, 10]) })) }) });
    const d = await fetchDemand({ herb: "산약", purpose: "보습", season: "겨울", keys: { id: "i", secret: "s" }, fetchImpl: f, now: Date.parse("2026-12-02") });
    expect(f.mock.calls[1][0]).toBe(DATALAB_URL);
    expect(f.mock.calls[1][1].headers["X-Naver-Client-Id"]).toBe("i");
    expect(d.interest.score).toBeGreaterThan(0);
  });
  it("데이터랩 오류는 원인과 함께 던져요", async () => {
    const f = async () => ({ ok: false, status: 401, json: async () => ({ errorMessage: "Authentication failed" }) });
    await expect(fetchDemand({ herb: "산약", purpose: "보습", season: "겨울", keys: { id: "i", secret: "s" }, fetchImpl: f })).rejects.toThrow("401");
  });
});

describe("기획안에 연결", () => {
  const generate = vi.fn(async (_p, schema) => {
    if (schema.properties?.notes) return { notes: ["메모"] };
    if (schema.properties?.designs) return { designs: [{ title: "a", description: "a 구성", image_prompt: "a" }, { title: "b", description: "b 구성", image_prompt: "b" }] };
    if (schema.properties?.approved) return { approved: true, issues: [] };
    return { concept_name: "산약 라인", concept: "콘셉트 제안", target: "타깃", key_claims: ["가", "나", "다"], product_roles: [], cautions: [] };
  });
  it("수요 자료를 저장하고, 실패해도 기획안은 만들어요", async () => {
    const demand = async () => ({ interest: { score: 4, why: "관심도" }, season: { score: 5, why: "계절" }, confirmed: true, checkedAt: "2026-12-02" });
    const ok = await runPlanPipeline({ data: fallback, season: "겨울", herb: "산약", purpose: "보습", generate, demand, now: Date.now() });
    expect(ok.content.demand.interest.score).toBe(4);
    expect(publicContent(ok.content).demand).toMatchObject({ interest: { score: 4 }, season: { score: 5 }, confirmed: true });
    const bad = await runPlanPipeline({ data: fallback, season: "겨울", herb: "산약", purpose: "보습", generate, demand: async () => { throw new Error("401"); }, now: Date.now() });
    expect(bad.content.plan.concept_name).toBe("산약 라인");
    expect(bad.log.some(s => s.agent === "수요" && !s.ok && /401/.test(s.note))).toBe(true);
  });
  it("수요 조회는 리서치를 기다리지 않고 동시에 시작해요 (HSJ 12/3), 단계 기록 순서는 그대로", async () => {
    const order = [];
    let finishSearch;
    const search = () => { order.push("search:start"); return new Promise(r => { finishSearch = () => { order.push("search:end"); r({ text: "", sources: [] }); }; }); };
    const demand = async () => { order.push("demand:start"); setTimeout(() => finishSearch(), 0); return { interest: { score: 3, why: "관심도" }, season: null, confirmed: true, checkedAt: "2026-12-03" }; };
    const r = await runPlanPipeline({ data: fallback, season: "겨울", herb: "산약", purpose: "보습", generate, search, demand, now: Date.now() });
    expect(order.indexOf("demand:start")).toBeLessThan(order.indexOf("search:end"));
    const agents = r.log.map(s => s.agent);
    expect(agents.indexOf("리서치")).toBeLessThan(agents.indexOf("수요"));
    expect(r.content.demand.interest.score).toBe(3);
  });
  it("수요가 확인되면 점수 칸이 채워지고 상위권 차지 4점 제한이 풀려요", () => {
    const l = buildCandidates(fallback, "겨울").find(x => x.herb === "당귀" && x.purpose === "영양");
    const sc = scoreLine(l, { season: "겨울", seasons: fallback.SEASONS, demand: { 당귀: { dist: 4, distWhy: "관심도", review: 5, reviewWhy: "계절", confirmed: true } } });
    const it = k => sc.items.find(i => i.key === k);
    expect([it("dist").score, it("review").score]).toEqual([4, 5]);
    expect(it("market").why).not.toMatch(/4점까지만/);
    expect(sc.needDemand).toBe(false);
  });
});
