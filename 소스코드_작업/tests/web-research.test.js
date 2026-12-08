/* 리서치 에이전트 (MEJ 2026-12-01): 추측하지 않고, 찾아서, 공신력 있는 출처만 */
import { describe, it, expect, vi, afterEach } from "vitest";
import * as fallback from "../src/data/fallback.js";
import { pickCandidate } from "../server/agents/research.js";
import { classifySource, domainOf, markSources, cleanFindings, runWebResearch, buildSearchPrompt, describeFindings, TOPICS } from "../server/agents/web-research.js";
import { buildResearchPrompt } from "../server/agents/research.js";
import { buildPlanPrompt } from "../server/agents/writer.js";
import { searchGrounded } from "../server/llm/gemini.js";
import { runPlanPipeline } from "../server/orchestrator.js";
import { evidenceChartHtml } from "../src/core/evidence.js";

const cand = pickCandidate(fallback, { season: "가을", herb: "구기자", purpose: "탄력" }, Date.parse("2026-11-23T00:00:00+09:00"));
const S = (title, uri = "https://vertexaisearch.cloud.google.com/grounding-api-redirect/x") => ({ title, uri });
const found = {
  text: "구기자 생산은 충남이 대부분이에요. 예화담이 구기자 라인을 냈어요. 블로그 후기에서 인기라고 해요. 모르는 사이트 글이에요.",
  sources: [S("mafra.go.kr"), S("thefaceshop.com"), S("blog.naver.com"), S("unknownsite.biz"), S("hwahae.co.kr")],
  supports: [],
  queries: ["구기자 화장품"]
};
// 문장 끝(마침표 포함) 위치로 출처를 이어요
let at = 0;
[[0], [1, 4], [2], [3]].forEach(src => { const end = found.text.indexOf(".", at) + 1; found.supports.push({ start: at, end, sources: src }); at = end + 1; });

describe("출처 등급은 코드가 도메인으로 정해요", () => {
  it("정부·학술 1등급, 브랜드 공식 2등급, 유통·언론 3등급, 모르는 곳 4등급, 블로그·SNS·위키는 버림", () => {
    expect(classifySource(S("mafra.go.kr")).tier).toBe(1);
    expect(classifySource(S("koreascience.kr")).label).toBe("학술 자료");
    expect(classifySource(S("sulwhasoo.com")).tier).toBe(2);
    expect(classifySource(S("oliveyoung.co.kr")).tier).toBe(3);
    expect(classifySource(S("jangup.com")).label).toBe("언론·업계지");
    expect(classifySource(S("unknownsite.biz")).tier).toBe(4);
    for (const b of ["blog.naver.com", "cafe.naver.com", "abc.tistory.com", "instagram.com", "namu.wiki", "ko.wikipedia.org", "youtube.com"]) expect(classifySource(S(b))).toBeNull();
  });
  it("Google 이 준 제목이 도메인이 아니면 주소에서 찾아요", () => {
    expect(domainOf({ title: "농식품부 보고서", uri: "https://www.mafra.go.kr/a.pdf" })).toBe("mafra.go.kr");
  });
});

describe("찾기 → 정리 → 거르기", () => {
  it("문장마다 Google 이 알려 준 출처 번호를 끼워 넣어요", () => {
    const t = markSources(found);
    expect(t).toContain("대부분이에요.[1]");
    expect(t).toContain("냈어요.[2][5]");
  });
  it("출처 번호가 없거나 틀린 사실, 블로그·모르는 사이트만 출처인 사실은 버려요", () => {
    const raw = { facts: [
      { topic: "원료 산지 통계", fact: "구기자 생산은 충남이 대부분이에요.", sources: [1] },
      { topic: "한방 브랜드 제품", fact: "예화담이 구기자 라인을 냈어요.", sources: [2, 5] },
      { topic: "시장·소비자 동향", fact: "블로그 후기에서 인기라고 해요.", sources: [3] },
      { topic: "시장·소비자 동향", fact: "모르는 사이트 글이에요.", sources: [4] },
      { topic: "경쟁 제품", fact: "출처 없는 문장", sources: [] },
      { topic: "경쟁 제품", fact: "없는 번호", sources: [99] }
    ] };
    const { findings, missing } = cleanFindings(raw, found);
    expect(findings.map(f => f.topic)).toEqual(["한방 브랜드 제품", "원료 산지 통계"]);
    expect(findings.find(f => f.topic === "원료 산지 통계").sources[0]).toMatchObject({ name: "mafra.go.kr", label: "정부·공공기관" });
    // 한방 브랜드: 브랜드 공식(2) 과 유통(3) 중 더 높은 등급만 출처로
    expect(findings.find(f => f.topic === "한방 브랜드 제품").sources.map(s => s.label)).toEqual(["브랜드·기업 공식"]);
    expect(missing).toContain("시장·소비자 동향");
    expect(missing).toContain("경쟁 제품");
  });
  it("같은 주제에 여러 등급이 있으면 가장 공신력 있는 등급만 남겨요", () => {
    const f2 = { ...found, sources: [S("kosis.kr"), S("jangup.com")] };
    const { findings } = cleanFindings({ facts: [
      { topic: "원료 산지 통계", fact: "통계청 자료", sources: [1] },
      { topic: "원료 산지 통계", fact: "기사 자료", sources: [2] }
    ] }, f2);
    expect(findings.map(f => f.fact)).toEqual(["통계청 자료"]);
  });
  it("검색 프롬프트: 추측 금지, 블로그·SNS 금지, 못 찾으면 '찾지 못함'", () => {
    const p = buildSearchPrompt(cand, "가을");
    for (const w of ["구기자", "추측", "블로그·카페·SNS", "찾지 못함", "시도별 생산 통계"]) expect(p).toContain(w);
  });
  it("runWebResearch: search 가 없으면 null, 검색 결과가 없으면 모두 못 찾음", async () => {
    expect(await runWebResearch({ cand, season: "가을", generate: vi.fn() })).toBeNull();
    const r = await runWebResearch({ cand, season: "가을", search: async () => ({ text: "", sources: [] }), generate: vi.fn() });
    expect(r.findings).toEqual([]);
    expect(r.missing).toEqual(TOPICS);
  });
});

describe("기획안 만들기에 연결", () => {
  const research = { findings: [{ topic: "원료 산지 통계", fact: "구기자 생산은 충남이 대부분이에요.", tier: 1, sources: [{ name: "mafra.go.kr", label: "정부·공공기관", url: "https://x" }] }], missing: [] };
  it("자료 정리·작성 에이전트가 웹 리서치 결과(출처 포함)를 받아요", () => {
    expect(describeFindings(research)[0]).toContain("(출처: 정부·공공기관 mafra.go.kr)");
    expect(buildResearchPrompt(cand, "가을", fallback, research)).toContain("[웹 리서치 결과]");
    expect(buildPlanPrompt(cand, "가을", fallback, [], null, research)).toContain("구기자 생산은 충남이 대부분이에요.");
  });
  it("총괄: 리서치 결과를 기획안 내용에 저장하고, 리서치가 실패해도 기획안은 만들어요", async () => {
    const generate = vi.fn(async (_p, schema) => {
      if (schema.properties?.facts) return { facts: [{ topic: "원료 산지 통계", fact: "구기자 생산은 충남이 대부분이에요.", sources: [1] }], not_found: [] };
      if (schema.properties?.notes) return { notes: ["메모"] };
      if (schema.properties?.designs) return { designs: [{ title: "a", description: "a 구성", image_prompt: "a" }, { title: "b", description: "b 구성", image_prompt: "b" }] };
      if (schema.properties?.approved) return { approved: true, issues: [] };
      return { concept_name: "구기자 라인", concept: "콘셉트 제안", target: "타깃", key_claims: ["가", "나", "다"], product_roles: [], cautions: [] };
    });
    const ok = await runPlanPipeline({ data: fallback, season: "가을", herb: "구기자", purpose: "탄력", generate, search: async () => found, now: Date.now() });
    expect(ok.content.research.findings[0].sources[0].name).toBe("mafra.go.kr");
    expect(ok.log.some(s => s.agent === "리서치" && s.ok)).toBe(true);
    const fail = await runPlanPipeline({ data: fallback, season: "가을", herb: "구기자", purpose: "탄력", generate, search: async () => { throw new Error("한도"); }, now: Date.now() });
    expect(fail.content.plan.concept_name).toBe("구기자 라인");
    expect(fail.log.some(s => s.agent === "리서치" && !s.ok)).toBe(true);
  });
  it("원료 점수의 빈칸에 리서치 에이전트가 찾은 자료를 출처와 함께 보여 줘요", () => {
    const html = evidenceChartHtml({ gb: [null, "생산 통계 없음"], hanbang: [null, "경쟁 제품 미조사"] }, { research });
    expect(html).toContain(">리서치 자료</span>");
    expect(html).toContain("구기자 생산은 충남이 대부분이에요.");
    expect(html).toContain("정부·공공기관 · mafra.go.kr");
    expect(html).toContain(">조사 전</span>"); // 리서치 자료가 없는 칸은 그대로
  });
});

describe("searchGrounded (Gemini Google 검색)", () => {
  afterEach(() => vi.restoreAllMocks());
  it("google_search 도구로 요청하고, 출처·문장 연결(바이트 위치 → 글자 위치)을 돌려줘요", async () => {
    const text = "한글 문장입니다. 두번째.";
    const end1 = Buffer.byteLength("한글 문장입니다.", "utf8");
    globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text }] }, groundingMetadata: {
      groundingChunks: [{ web: { uri: "https://r/1", title: "mafra.go.kr" } }], groundingSupports: [{ segment: { startIndex: 0, endIndex: end1 }, groundingChunkIndices: [0, 5] }], webSearchQueries: ["q"] } }] }) }));
    const r = await searchGrounded("p", { apiKey: "k", model: "m" });
    const body = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
    expect(body.tools).toEqual([{ google_search: {} }]);
    expect(r.sources).toEqual([{ title: "mafra.go.kr", uri: "https://r/1" }]);
    expect(r.supports).toEqual([{ start: 0, end: "한글 문장입니다.".length, sources: [0] }]);
    expect(r.queries).toEqual(["q"]);
  });
});
