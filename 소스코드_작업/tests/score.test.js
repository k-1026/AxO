/* 새 점수 기준 (MEJ 2026-12-01): 8개 기준 · 1~5점 · 팀 비중(D-01) · 미채점 계산(D-08) · A안 */
import { describe, it, expect } from "vitest";
import * as fallback from "../src/data/fallback.js";
import { buildCandidates, rankLines } from "../src/core/candidates.js";
import { scoreLine, scoreChartHtml, CRITERIA } from "../src/core/score.js";
import { MARKET } from "../src/config/market-ingredient.js";

/* 상위권 차지 5점 후보(성분이 든 제품 50개 미만)가 있는 라인 하나 */
const rareLine = season => buildCandidates(fallback, season).find(l => MARKET[l.herb]?.score === 5);

const line = (season, herb, purpose) => buildCandidates(fallback, season).find(l => l.herb === herb && l.purpose === purpose);
const firstPurpose = herb => fallback.HERBS.find(h => h.herb === herb).purposes[0];
const sc = (season, herb, purpose, demand) => scoreLine(line(season, herb, purpose || firstPurpose(herb)), { season, seasons: fallback.SEASONS, demand });
const item = (s, key) => s.items.find(i => i.key === key);

describe("기준표", () => {
  it("비중 합은 100, 모든 기준이 1~5점 다섯 단계를 가져요", () => {
    expect(CRITERIA.reduce((a, c) => a + c.weight, 0)).toBe(100);
    for (const c of CRITERIA) expect(c.levels).toHaveLength(5);
  });
  it("원료 48개 모두 성분 기준 자료가 있어요 (점수 또는 '확인 필요' 이유)", () => {
    for (const h of fallback.HERBS) expect(MARKET[h.herb]?.score || MARKET[h.herb]?.status === "check", h.herb).toBeTruthy();
  });
  it("성분이 든 제품 수 → 점수: 5,000↑ 1 · 1,000↑ 2 · 300↑ 3 · 50↑ 4 · 그 아래 5", () => {
    for (const m of Object.values(MARKET).filter(m => m.score)) {
      const n = m.count;
      expect(m.score).toBe(n >= 5000 ? 1 : n >= 1000 ? 2 : n >= 300 ? 3 : n >= 50 ? 4 : 5);
    }
    expect(MARKET["우슬"]).toMatchObject({ score: 3, term: "우슬추출물" });
  });
});

describe("점수 매기기", () => {
  it("경북 산지: 5단계 (5~10%는 2점)", () => {
    expect(item(sc("가을", "작약", "미백(톤)"), "gb").score).toBe(5);   // 58.0%
    expect(item(sc("가을", "오미자", "보습"), "gb").score).toBe(4);     // 40.7%
    expect(item(sc("가을", "오가피"), "gb").score).toBe(2);            // 6.3%
    expect(item(sc("봄", "쑥"), "gb").score).toBe(1);                  // 0.2%
  });
  it("통계가 없는 작물은 '통계 없음', 못 찾은 칸은 '확인 필요' (둘 다 점수 없음)", () => {
    const h = fallback.HERBS.find(x => /^통계 없음/.test(String(x.gb?.[1])));
    const l = buildCandidates(fallback, "가을").find(x => x.herb === h.herb);
    const g = item(scoreLine(l, { season: "가을", seasons: fallback.SEASONS }), "gb");
    expect([g.score, g.status]).toEqual([null, "nodata"]);
  });
  it("A안: 성분이 든 제품 50개 미만은 수요 확인 전이면 4점까지만, 수요가 확인되면 5점", () => {
    const l = ["봄", "여름", "가을", "겨울"].map(s => [s, rareLine(s)]).find(([, l]) => l);
    const [season, r] = l;
    const at = demand => item(scoreLine(r, { season, seasons: fallback.SEASONS, demand }), "market").score;
    expect(at()).toBe(4);
    expect(at({ [r.herb]: { confirmed: true } })).toBe(5);
  });
  it("성분 이름이 애매한 원료(황금)는 점수 대신 '확인 필요'", () => {
    expect(MARKET["황금"].status).toBe("check");
  });
  it("가격: 조사한 가격이 없으면 '확인 필요', 비율 5단계", () => {
    expect(item(sc("가을", "당귀", "영양"), "price")).toMatchObject({ score: null, status: "check" });
    expect(item(sc("가을", "작약", "미백(톤)"), "price").score).toBe(5); // 760/380 = 2배
    expect(item(sc("봄", "쑥"), "price").score).toBe(1);         // 240/380 = 0.63배
  });
  it("향: 강해도 방향 계열(쑥)은 2점, 비린내(어성초)는 1점", () => {
    expect(item(sc("봄", "쑥"), "scent").score).toBe(2);
    expect(item(sc("여름", "어성초"), "scent").score).toBe(1);
  });
  it("기능성: 미백 라인은 보고형(2점), 감초는 고시 원료(3점), 일반 라인은 5점", () => {
    expect(item(sc("가을", "작약", "미백(톤)"), "func").score).toBe(2);
    expect(item(sc("가을", "감초", "미백(톤)"), "func").score).toBe(3);
    expect(item(sc("가을", "오미자", "보습"), "func").score).toBe(5);
  });
  it("총점 = 점수 있는 기준만으로 100점 환산, 수요 칸은 아직 '확인 필요'", () => {
    const s = sc("가을", "오미자", "보습");
    expect(item(s, "review").status).toBe("check");
    const scored = s.items.filter(i => i.score != null);
    const want = Math.round(scored.reduce((a, i) => a + i.score / 5 * i.weight, 0) / s.coverage * 100);
    expect(s.total).toBe(want);
    expect(s.coverage).toBe(80);
    expect(s.needDemand).toBe(true);
  });
});

describe("순서와 화면", () => {
  it("출시 기획실 순서: 판단 보류(근거 50% 미만)는 뒤로", () => {
    const r = rankLines(fallback, "가을", Date.now());
    const firstHold = r.findIndex(x => x.score.hold);
    if (firstHold >= 0) expect(r.slice(firstHold).every(x => x.score.hold)).toBe(true);
    expect(r[0].score.total).toBeGreaterThan(0);
  });
  it("마이 기획실 점수: 총점·근거 확보·수요 확인 필요·채점 기준표가 보여요 (받은 점수 줄은 색으로만)", () => {
    const html = scoreChartHtml(sc("가을", "당귀", "영양"), { title: "당귀 영양 라인 점수" });
    expect(html).toContain("근거 확보");
    expect(html).toContain("수요 확인 필요");
    expect(html).toContain("화해 검색");
    expect(html).toContain("<dt>채점 기준</dt>");
    expect(html).toContain('<tr class="on">');
    expect(html).not.toContain("ev-scale-me");
    expect(html).not.toContain("이 라인은");
  });
});
