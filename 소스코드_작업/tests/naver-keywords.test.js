/* 네이버 검색광고 키워드 → 계절별 피부 키워드 (MEJ 2026-11-30) */
import { describe, it, expect, vi } from "vitest";
import { createHmac } from "node:crypto";
import { signature, toCount, cleanKeywords, fetchSeasonKeywords, collectSearchKeywords, naverKeysFrom, SEASON_SEEDS } from "../server/trends/naver-keywords.js";
import { seasonKeywords, seasonKeywordsHtml } from "../src/core/season-keywords.js";
import * as fallback from "../src/data/fallback.js";

const keys = { apiKey: "lic", secretKey: "secret", customerId: "123" };

describe("네이버 검색광고 키워드도구", () => {
  it("서명은 '시간.GET./keywordstool'을 비밀키로 HMAC-SHA256 → base64", () => {
    expect(signature("1700000000000", "GET", "/keywordstool", "secret")).toBe(createHmac("sha256", "secret").update("1700000000000.GET./keywordstool").digest("base64"));
  });
  it("'< 10'은 5로, 피부 키워드만 남기고 검색수 순", () => {
    expect(toCount("< 10")).toBe(5);
    const out = cleanKeywords({ keywordList: [
      { relKeyword: "보습크림", monthlyPcQcCnt: 1000, monthlyMobileQcCnt: 9000 },
      { relKeyword: "패딩", monthlyPcQcCnt: 99999, monthlyMobileQcCnt: 99999 },
      { relKeyword: "장벽크림", monthlyPcQcCnt: "< 10", monthlyMobileQcCnt: 20000 },
      { relKeyword: "보습크림", monthlyPcQcCnt: 1, monthlyMobileQcCnt: 1 }
    ] });
    expect(out).toEqual([{ keyword: "장벽크림", monthly: 20005 }, { keyword: "보습크림", monthly: 10000 }]);
  });
  it("요청 주소·헤더 (키 값은 헤더로만)", async () => {
    const fetchFn = vi.fn(async () => ({ ok: true, json: async () => ({ keywordList: [{ relKeyword: "고보습크림", monthlyPcQcCnt: 10, monthlyMobileQcCnt: 20 }] }) }));
    const out = await fetchSeasonKeywords("겨울", keys, { fetchFn, now: () => 1700000000000 });
    expect(out).toEqual([{ keyword: "고보습크림", monthly: 30 }]);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(`https://api.searchad.naver.com/keywordstool?hintKeywords=${encodeURIComponent(SEASON_SEEDS["겨울"].join(","))}&showDetail=1`);
    expect(init.headers).toMatchObject({ "X-Timestamp": "1700000000000", "X-API-KEY": "lic", "X-Customer": "123", "X-Signature": signature("1700000000000", "GET", "/keywordstool", "secret") });
    expect(SEASON_SEEDS["겨울"].length).toBeLessThanOrEqual(5);
  });
  it("실패한 계절은 빼고 이유를 남겨요, 키 3개가 다 있어야 동작", async () => {
    const fetchFn = vi.fn(async url => (url.includes(encodeURIComponent(SEASON_SEEDS["봄"][0])) ? { ok: false, status: 403, json: async () => ({ title: "Forbidden" }) } : { ok: true, json: async () => ({ keywordList: [{ relKeyword: "수분크림", monthlyPcQcCnt: 1, monthlyMobileQcCnt: 1 }] }) }));
    const r = await collectSearchKeywords(keys, { fetchFn, now: () => 0 });
    expect(Object.keys(r.seasons)).toEqual(["여름", "가을", "겨울"]);
    expect(r.errors[0]).toContain("403");
    expect(naverKeysFrom({ NAVER_AD_API_KEY: "a", NAVER_AD_SECRET_KEY: "b" })).toBeNull();
  });
});

describe("계절별 피부 키워드 화면", () => {
  it("날씨 숫자 대신 피부 고민·케어 방향 키워드", () => {
    const kw = seasonKeywords("겨울", fallback.SEASONS, null);
    expect(kw.concerns).toEqual(["푸석함", "탄력 저하", "극건조", "각질", "외부 자극으로 예민함"]);
    expect(kw.care).toContain("보습");
    const html = seasonKeywordsHtml("겨울", kw);
    expect(html).toContain("겨울 피부 키워드");
    expect(html).not.toMatch(/\d+(\.\d+)?일|℃|%/); // 기후 수치는 보여 주지 않아요
    expect(html).not.toContain("검색 많은 키워드"); // 네이버 자료가 없으면 줄을 안 보여요
  });
  it("트렌드 기사 키워드(많이 나온 순)와 네이버 검색 키워드", () => {
    const trends = { items: [{ title: "a", seasons: ["겨울"], tags: ["보습", "장벽"] }, { title: "b", seasons: ["겨울"], tags: ["보습"] }, { title: "c", seasons: ["여름"], tags: ["쿨링"] }],
      searchKeywords: { checkedAt: "2026-11-30T00:00:00Z", seasons: { 겨울: [{ keyword: "고보습크림", monthly: 23400 }] } } };
    const kw = seasonKeywords("겨울", fallback.SEASONS, trends);
    expect(kw.trend).toEqual([{ word: "보습", n: 2 }, { word: "장벽", n: 1 }]);
    const html = seasonKeywordsHtml("겨울", kw);
    expect(html).toContain("고보습크림<small>2.3만</small>");
    expect(html).toContain("2026-11-30 기준");
  });
});

import { collectTrends } from "../server/trends/collect.js";
describe("매일 수집에 연결", () => {
  it("키가 있으면 계절별 검색 키워드를 트렌드 묶음에 저장하고 출처 기록을 남겨요", async () => {
    const save = vi.fn();
    const r = await collectTrends({ now: () => 0, fetchText: async () => ({ status: 404, text: "" }), generate: vi.fn(), loadLatest: async () => null, save,
      searchKeywords: async () => ({ checkedAt: "2026-11-30T00:00:00Z", source: "네이버 검색광고 키워드도구", seasons: { 겨울: [{ keyword: "고보습크림", monthly: 100 }] }, errors: [] }) });
    expect(r.saved).toBe(true);
    expect(save.mock.calls[0][0].searchKeywords.seasons["겨울"][0].keyword).toBe("고보습크림");
    expect(r.checks.find(c => c.id === "naver-searchad").status).toBe("checked");
  });
});
