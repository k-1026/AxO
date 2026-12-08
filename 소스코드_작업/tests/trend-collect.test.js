import { describe, it, expect, vi } from "vitest";
import { parseRss, isSkincareTrend, articleId, cleanPicks, mergeSnapshot, collectTrends, cleanInsights, FEEDS } from "../server/trends/collect.js";
import { authorized } from "../api/trend-collect.js";
import { REPORTS, fingerprint } from "../server/trends/collect.js";
import { parseOliveyoungPress, parseHwahaeRanking, pageText } from "../server/trends/readers.js";
import { TREND_SOURCE_LIST } from "../src/config/trend-sources.js";

const NOW = Date.parse("2026-11-27T09:00:00+09:00");
const RSS = `<?xml version="1.0"?><rss><channel>
<item><title><![CDATA[환절기 보습 크림 수요 늘어]]></title><link>https://www.jangup.com/news/articleView.html?idxno=101</link>
<pubDate>2026-11-26 10:00:00</pubDate><description><![CDATA[<p>건조한 날씨에 장벽 보습 크림이 소개됐다 &amp; 주목</p>]]></description></item>
<item><title>토니모리, 일·생활 균형 우수기업 선정</title><link>https://www.jangup.com/news/articleView.html?idxno=102</link>
<pubDate>2026-11-26 09:00:00</pubDate><description>피부 이야기는 아님</description></item>
<item><title>오래된 토너 기사</title><link>https://www.jangup.com/news/articleView.html?idxno=50</link>
<pubDate>2026-09-01 09:00:00</pubDate><description>토너</description></item>
</channel></rss>`;

describe("RSS 읽기·거르기", () => {
  it("CDATA·태그·&amp; 를 풀고 한국 시각 날짜로 읽어요", () => {
    const [a] = parseRss(RSS);
    expect(a).toMatchObject({ title: "환절기 보습 크림 수요 늘어", publishedAt: "2026-11-26", link: "https://www.jangup.com/news/articleView.html?idxno=101" });
    expect(a.summary).toBe("건조한 날씨에 장벽 보습 크림이 소개됐다 & 주목");
  });
  it("스킨케어 기사만 남기고, 회사 소식·30일 넘은 기사는 빼요", () => {
    const kept = parseRss(RSS).filter(a => isSkincareTrend(a, NOW)).map(a => a.title);
    expect(kept).toEqual(["환절기 보습 크림 수요 늘어"]);
  });
  it("기사 번호로 같은 기사는 매일 같은 id", () => {
    expect(articleId("jangup", "https://www.jangup.com/news/articleView.html?idxno=101")).toBe("jangup-101");
  });
});

describe("AI 답 검증", () => {
  const cands = [{ id: "jangup-101", title: "t", link: "https://x", publishedAt: "2026-11-26", summary: "s", source: "장업신문", kind: "업계 기사" }];
  it("없는 id·빈 설명·금지 표현은 버리고, 계절은 봄·여름·가을·겨울만", () => {
    const out = cleanPicks({ picks: [
      { id: "없는id", easy: "x", tags: [], seasons: [] },
      { id: "jangup-101", easy: "여드름 치료에 좋아요", tags: [], seasons: [] },
      { id: "jangup-101", easy: "환절기 보습 크림이 소개됐어요.", tags: ["보습", 3], seasons: ["가을", "장마"] }
    ] }, cands);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ easy: "환절기 보습 크림이 소개됐어요.", tags: ["보습"], seasons: ["가을"] });
  });
});

describe("새 묶음 합치기", () => {
  const prev = {
    insights: { "봄": { line: "l", tip: "t", evidenceIds: ["old-1"] } },
    items: [{ id: "old-1", title: "봄 환절기 보습", publishedAt: "2026-10-01" }, { id: "old-2", publishedAt: "2026-09-01" }],
    sourceChecks: [{ id: "jangup", status: "checked" }]
  };
  it("새 트렌드를 앞에 두고, 계절 인사이트와 그 근거 기사는 이어 가요", () => {
    const p = mergeSnapshot(prev, [{ id: "jangup-101", source: "장업신문", kind: "업계 기사", title: "t", link: "https://x", publishedAt: "2026-11-26", summary: "s", tags: ["보습"], easy: "e", seasons: [] }], [{ id: "rss-jangup", status: "checked" }], NOW);
    expect(p.items.map(i => i.id)).toEqual(["jangup-101", "old-1"]);
    expect(p.items[0]).toMatchObject({ url: "https://x", easy: "e", seasons: [] });
    expect(p.insights).toEqual(prev.insights);
    expect(p.sourceChecks.map(c => c.id)).toEqual(["jangup", "rss-jangup"]);
    expect(p).toHaveProperty("version", 1);
  });
  it("계절 인사이트의 근거가 그 계절 자료가 아니면 버려요 (예: 겨울 포인트를 계절 없는 10월 기사로)", () => {
    const winter = { insights: { "겨울": { line: "l", tip: "t", evidenceIds: ["oy"] } }, items: [{ id: "oy", title: "앵커로 변신한 코르티스", publishedAt: "2026-10-26" }] };
    expect(mergeSnapshot(winter, [], [], NOW).insights).toEqual({});
  });
});

describe("계절 인사이트 검증", () => {
  const pools = { "가을": [{ id: "a1" }] };
  it("그 계절 기사 id 만 근거로 인정하고, 없는 계절·금지 표현은 버려요", () => {
    const out = cleanInsights({ insights: [
      { season: "겨울", line: "x", tip: "y", evidenceIds: ["a1"] },
      { season: "가을", line: "치료 효과", tip: "y", evidenceIds: ["a1"] },
      { season: "가을", line: "보습 레이어링", tip: "마무리감 비교", evidenceIds: ["a1", "없음"] }
    ] }, pools);
    expect(out).toEqual({ "가을": { line: "보습 레이어링", tip: "마무리감 비교", evidenceIds: ["a1"] } });
  });
});

describe("수집 한 번", () => {
  it("RSS → AI(기사 고르기 + 그 계절 인사이트) → 저장", async () => {
    const save = vi.fn();
    const generate = vi.fn(async (_p, schema) => schema.properties.picks
      ? { picks: [{ id: "jangup-101", easy: "환절기 보습 크림이 소개됐어요.", tags: ["보습"], seasons: ["가을"] }] }
      : { insights: [{ season: "가을", line: "가을엔 장벽 보습 중심으로 잡아 보세요.", tip: "보습 크림 사용감을 비교해 보세요.", evidenceIds: ["jangup-101"] }] });
    const r = await collectTrends({ now: () => NOW, fetchText: async u => (FEEDS.some(f => f.url === u) ? { status: 200, text: u === FEEDS[0].url ? RSS : "<rss></rss>" } : { status: 404, text: "" }), generate, loadLatest: async () => null, save });
    expect(r).toMatchObject({ saved: true, picked: 1, candidates: 1 });
    expect(generate).toHaveBeenCalledTimes(2);
    const saved = save.mock.calls[0][0];
    expect(saved.items[0]).toMatchObject({ id: "jangup-101", seasons: ["가을"] });
    expect(saved.insights).toEqual({ "가을": { line: "가을엔 장벽 보습 중심으로 잡아 보세요.", tip: "보습 크림 사용감을 비교해 보세요.", evidenceIds: ["jangup-101"] } });
  });
  it("RSS가 막히면 AI를 부르지 않고 저장도 안 해요 (이전 자료 유지)", async () => {
    const generate = vi.fn(), save = vi.fn();
    const r = await collectTrends({ now: () => NOW, fetchText: async () => ({ status: 403, text: "" }), generate, loadLatest: async () => null, save });
    expect(r.saved).toBe(false);
    expect(r.checks.every(c => c.status === "unavailable")).toBe(true);
    expect(generate).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
});

describe("예약 실행 보호", () => {
  it("CRON_SECRET 이 맞을 때만 실행", () => {
    const secret = "a".repeat(32);
    expect(authorized({ headers: { authorization: `Bearer ${secret}` } }, secret)).toBe(true);
    expect(authorized({ headers: { authorization: "Bearer wrong" } }, secret)).toBe(false);
    expect(authorized({ headers: {} }, secret)).toBe(false);
    expect(authorized({ headers: { authorization: "Bearer short" } }, "short")).toBe(false);
  });
});

describe("출처 넓히기 (MEJ 2026-11-30)", () => {
  it("자동 접근이 막힌 곳은 목록에 없어요", () => {
    const names = TREND_SOURCE_LIST.map(s => s.name).join();
    for (const b of ["Google Trends", "@cosme", "판매 랭킹", "McKinsey", "대한화장품산업연구원", "의약품안전나라", "관세청"]) expect(names).not.toContain(b);
    expect(FEEDS.map(f => f.id)).toEqual(["jangup", "thebk", "cosmorning", "cosmetics-business", "oliveyoung", "hwahae"]);
  });
  it("코스모닝 RSS의 dc:date 와 영어 기사(Cosmetics Business)도 읽어요", () => {
    const xml = `<rss><item><title>New serum launches</title><link>https://www.cosmeticsbusiness.com/a</link><pubDate>Thu, 26 Nov 2026 12:00:00 +0000</pubDate><description>skin care</description></item>
      <item><title>보습 크림</title><link>https://www.cosmorning.com/news/articleView.html?idxno=9</link><dc:date>2026-11-26 10:00:00</dc:date></item></rss>`;
    const a = parseRss(xml);
    expect(a.map(x => x.publishedAt)).toEqual(["2026-11-26", "2026-11-26"]);
    expect(a.filter(x => isSkincareTrend(x, NOW))).toHaveLength(2);
  });
  it("올리브영 보도자료 목록", () => {
    const html = `<ul class="list_post"><li class="item_post"><a href="/ko/newsroom/press/386" class="link_post"><span class="date_post">2026.11.29</span>
      <strong class="title_post">CJ올리브영, &lsquo;어워즈&rsquo; 공개</strong><p class="text_post_excerpt">스킨케어 부문 선정</p></a></li></ul>`;
    expect(parseOliveyoungPress(html)).toEqual([{ title: "CJ올리브영, 'Awards'".replace("Awards", "어워즈") + " 공개", link: "https://corp.oliveyoung.com/ko/newsroom/press/386", publishedAt: "2026-11-29", summary: "스킨케어 부문 선정" }]);
  });
  it("화해 급상승 랭킹 → 기사 1건", () => {
    const data = { props: { pageProps: { rankingProducts: { data: { meta: { last_updated_at: "2026-11-30T05:00:00" }, details: [{ rank: 1, brand: { name: "A" }, goods: { name: "수분 크림" } }, { rank: 2, brand: { name: "B" }, goods: { name: "진정 패드" } }] } } } } };
    const one = parseHwahaeRanking(`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`);
    expect(one).toMatchObject({ publishedAt: "2026-11-30", summary: "1위 A 수분 크림 / 2위 B 진정 패드" });
    expect(parseHwahaeRanking("<html></html>")).toBeNull();
  });
  it("보고서 페이지 글: 제목·설명·소제목·본문", () => {
    const t = pageText(`<title>Beauty 2026</title><meta name="description" content="trend report"><h2>Skin longevity rises</h2><p>${"Consumers look for barrier care and gentle formulas. ".repeat(3)}</p><script>x</script>`);
    expect(t.text).toContain("제목: Beauty 2026");
    expect(t.text).toContain("Skin longevity rises");
    expect(t.text).toContain("barrier care");
  });
  it("보고서는 바뀌었을 때만 AI로 요약하고, 한 번에 최대 2개", async () => {
    const save = vi.fn();
    const generate = vi.fn(async (_p, schema) => (schema.properties.points ? { points: ["유럽에서 장벽 케어가 다뤄졌어요."] } : { picks: [] }));
    const fetchText = async u => (REPORTS.some(r => r.url === u) ? { status: 200, text: `<title>${u}</title><p>${"barrier skincare report text. ".repeat(5)}</p>` } : { status: 404, text: "" });
    const r1 = await collectTrends({ now: () => NOW, fetchText, generate, loadLatest: async () => null, save });
    expect(r1.reportsUpdated).toBe(2);
    const saved = save.mock.calls[0][0];
    expect(Object.keys(saved.reports)).toHaveLength(2);
    // 다음 날: 이미 요약한 2개는 바뀐 게 없어 그대로, 다음 2개를 요약
    const r2 = await collectTrends({ now: () => NOW + 864e5, fetchText, generate, loadLatest: async () => saved, save });
    expect(r2.reportsUpdated).toBe(2);
    expect(r2.checks.filter(c => c.note === "바뀐 내용 없음 · 요점 유지")).toHaveLength(2);
    expect(fingerprint("abc")).toBe(fingerprint("abc"));
  });
});

describe("순서가 필요 없는 호출은 동시에 (11/27 회의)", () => {
  it("출처는 동시에 읽고, 기록은 목록 순서대로 남겨요", async () => {
    let inFlight = 0, most = 0;
    const fetchText = async u => {
      inFlight++; most = Math.max(most, inFlight);
      await new Promise(r => setTimeout(r, u === FEEDS[0].url ? 20 : 1)); // 첫 출처가 가장 늦게 끝나요
      inFlight--;
      return { status: 404, text: "" };
    };
    const r = await collectTrends({ now: () => NOW, fetchText, generate: vi.fn(), loadLatest: async () => null, save: vi.fn() });
    expect(most).toBeGreaterThan(1);
    expect(r.checks.slice(0, FEEDS.length).map(c => c.id)).toEqual(FEEDS.map(f => f.id));
  });
  it("보고서 요약 2개를 동시에 불러요", async () => {
    let inFlight = 0, most = 0;
    const generate = vi.fn(async () => {
      inFlight++; most = Math.max(most, inFlight);
      await new Promise(r => setTimeout(r, 5));
      inFlight--;
      return { points: ["유럽에서 장벽 케어가 다뤄졌어요."] };
    });
    const fetchText = async u => (REPORTS.some(r => r.url === u) ? { status: 200, text: `<title>${u}</title><p>${"barrier skincare report text. ".repeat(5)}</p>` } : { status: 404, text: "" });
    const r = await collectTrends({ now: () => NOW, fetchText, generate, loadLatest: async () => null, save: vi.fn() });
    expect(r.reportsUpdated).toBe(2);
    expect(most).toBe(2);
  });
});

describe("출처 상태는 지금 수집기 기록만 (MEJ 2026-12-01)", () => {
  it("수집 기록마다 v: 2 가 붙어요 (예전 '페이지 열림' 기록과 구분)", async () => {
    const r = await collectTrends({ now: () => NOW, fetchText: async () => ({ status: 404, text: "" }), generate: vi.fn(), loadLatest: async () => null, save: vi.fn() });
    expect(r.checks.length).toBeGreaterThan(0);
    expect(r.checks.every(c => c.v === 2)).toBe(true);
  });
});
