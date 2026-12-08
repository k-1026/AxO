import { describe, it, expect } from "vitest";
import * as fallback from "../src/data/fallback.js";
import { runPlanPipeline, verifyContent, MAX_REVISIONS } from "../server/orchestrator.js";
import { RESEARCH_SCHEMA, pickCandidate } from "../server/agents/research.js";
import { PLAN_SCHEMA, assemblePlan } from "../server/agents/writer.js";
import { DESIGN_SCHEMA } from "../server/agents/designer.js";
import { REVIEW_SCHEMA } from "../server/agents/verifier.js";
import { LlmError } from "../server/llm/gemini.js";

const NOW = Date.parse("2026-11-23T00:00:00+09:00");
const args = { season: "여름", herb: "어성초", purpose: "모공·피지", now: NOW };

const rawPlan = (concept = "번들거림을 가볍게 정돈해요.") => ({
  concept_name: "어성초 산뜻 토너", concept, target: "20대",
  key_claims: ["산지가 확인돼요", "가볍게 마무리돼요", "수시로 쓰기 좋아요"],
  product_roles: [{ name: "토너", role: "결 정돈" }], cautions: []
});
const rawDsn = () => ({
  designs: [
    { title: "패키징", description: "갈색 단상자와 크림색 용기 세트 구성", image_prompt: "d0" },
    { title: "팝업", description: "한지 소재 부스와 원목 진열대 연출", image_prompt: "d1" }
  ]
});

/* schema별로 큐에서 응답을 꺼내는 가짜 generate. 큐가 비면 마지막 값을 되풀이해요 */
function fake(queues) {
  const calls = [];
  const names = new Map([[RESEARCH_SCHEMA, "RESEARCH"], [PLAN_SCHEMA, "PLAN"], [REVIEW_SCHEMA, "REVIEW"], [DESIGN_SCHEMA, "DESIGN"]]);
  const generate = async (prompt, schema) => {
    const name = names.get(schema);
    calls.push(name);
    const q = queues[name];
    const v = q.length > 1 ? q.shift() : q[0];
    if (v instanceof Error) throw v;
    return v;
  };
  return { generate, calls };
}
const ok = () => ({ approved: true, issues: [] });
const base = (over = {}) => ({
  RESEARCH: [{ notes: ["메모 하나"] }], PLAN: [rawPlan()], REVIEW: [ok()], DESIGN: [rawDsn()], ...over
});

describe("runPlanPipeline", () => {
  it("MAX_REVISIONS는 1이에요", () => expect(MAX_REVISIONS).toBe(1));

  it("정상: 호출 순서와 rounds (디자인은 검증과 동시에 시작)", async () => {
    const f = fake(base());
    const { content, log } = await runPlanPipeline({ data: fallback, ...args, generate: f.generate });
    expect(f.calls).toEqual(["RESEARCH", "PLAN", "DESIGN", "REVIEW"]);
    expect(content.review.rounds).toBe(1);
    expect(content.review.approved).toBe(true);
    expect(content.scenarios).toEqual([]);
    expect(content.designs.map(d => d.kind)).toEqual(["제품 패키징", "오프라인 팝업 디자인"]);
    expect(content.designs[1].image_prompt).toBe("d1");
    expect(content.candidate.name).toBeTruthy();
    expect(content.candidate.lineup.length).toBeGreaterThan(0);
    expect(content.plan.products.length).toBeGreaterThan(0);
    expect(log.length).toBeGreaterThan(0);
    expect(log[0]).toEqual(expect.objectContaining({ step: expect.anything(), agent: expect.any(String), ok: expect.any(Boolean), note: expect.any(String) }));
  });

  it("첫 검토 거절 → 다시 쓰고 통과, rounds 2", async () => {
    const f = fake(base({ REVIEW: [{ approved: false, issues: ["문구가 길어요."] }, ok()] }));
    const { content } = await runPlanPipeline({ data: fallback, ...args, generate: f.generate });
    expect(f.calls).toEqual(["RESEARCH", "PLAN", "DESIGN", "REVIEW", "PLAN", "DESIGN", "REVIEW"]);
    expect(content.review.rounds).toBe(2);
    expect(content.review.approved).toBe(true);
  });

  it("다시 쓰면 버린 디자인 대신 새 기획안의 디자인을 써요", async () => {
    const second = { designs: [{ title: "새 패키징", description: "새 단상자 구성 설명입니다", image_prompt: "n0" }, { title: "새 팝업", description: "새 부스 연출 설명입니다", image_prompt: "n1" }] };
    const f = fake(base({ REVIEW: [{ approved: false, issues: ["문구가 길어요."] }, ok()], DESIGN: [rawDsn(), second] }));
    const { content } = await runPlanPipeline({ data: fallback, ...args, generate: f.generate });
    expect(content.designs[1].image_prompt).toBe("n1");
  });

  it("검증보다 디자인이 늦게 끝나도 기다렸다가 넣어요", async () => {
    let release;
    const gate = new Promise(r => { release = r; });
    const f = fake(base());
    const generate = async (p, schema, o) => {
      if (schema === DESIGN_SCHEMA) { await gate; return rawDsn(); }
      const v = await f.generate(p, schema, o);
      if (schema === REVIEW_SCHEMA) setTimeout(release, 5);
      return v;
    };
    const { content } = await runPlanPipeline({ data: fallback, ...args, generate });
    expect(content.designs).toHaveLength(2);
  });

  it("버려진 디자인 호출이 실패해도 기획안은 계속 만들어요", async () => {
    const f = fake(base({ REVIEW: [{ approved: false, issues: ["문구가 길어요."] }, ok()], DESIGN: [new LlmError("붐빔", 503), rawDsn()] }));
    const { content } = await runPlanPipeline({ data: fallback, ...args, generate: f.generate });
    expect(content.designs).toHaveLength(2);
  });

  it("금지어로 다시 쓸 게 확실하면 첫 디자인은 시작하지 않아요", async () => {
    const f = fake(base({ PLAN: [rawPlan("염증 완화에 좋아요."), rawPlan()] }));
    await runPlanPipeline({ data: fallback, ...args, generate: f.generate });
    expect(f.calls.filter(c => c === "DESIGN")).toHaveLength(1);
    expect(f.calls.indexOf("DESIGN")).toBeGreaterThan(f.calls.lastIndexOf("PLAN"));
  });

  it("두 번 다 거절: PLAN 2번만, review_notes 남기고 계속", async () => {
    const f = fake(base({ REVIEW: [{ approved: false, issues: ["아쉬워요."] }] }));
    const { content } = await runPlanPipeline({ data: fallback, ...args, generate: f.generate });
    expect(f.calls.filter(c => c === "PLAN")).toHaveLength(2);
    expect(f.calls).toContain("DESIGN");
    expect(content.plan.review_notes.length).toBeGreaterThan(0);
    expect(content.review.approved).toBe(false);
    expect(content.review.rounds).toBe(2);
  });

  it("금지어는 AI 검토가 통과해도 다시 쓰게 해요", async () => {
    const f = fake(base({ PLAN: [rawPlan("염증 완화에 좋아요."), rawPlan()] }));
    const { content } = await runPlanPipeline({ data: fallback, ...args, generate: f.generate });
    expect(f.calls.filter(c => c === "PLAN")).toHaveLength(2);
    expect(content.review.rounds).toBe(2);
    expect(content.plan.concept).not.toContain("염증");
  });

  it("LlmError는 그대로 던져요", async () => {
    const err = new LlmError("실패", 429);
    const f = fake(base({ PLAN: [err] }));
    await expect(runPlanPipeline({ data: fallback, ...args, generate: f.generate })).rejects.toBe(err);
  });

  it("팔레트가 없으면 review_notes에 남겨요", async () => {
    const f = fake(base());
    const { content } = await runPlanPipeline({ data: { ...fallback, COLOR_TRENDS: [] }, ...args, generate: f.generate });
    expect(content.palette).toBeNull();
    expect(content.plan.review_notes).toContain("트렌드 팔레트 자료 없음");
  });
});

describe("verifyContent", () => {
  const cand = () => pickCandidate(fallback, args, NOW);
  const plan = async () => {
    const c = cand();
    return { c, content: { plan: assemblePlan(rawPlan(), c, []) } };
  };

  it("AI 응답이 객체가 아니면 통과시키지 않아요", async () => {
    const { c, content } = await plan();
    const r = await verifyContent(content, c, fallback, async () => null);
    expect(r.approved).toBe(false);
    expect(r.issues).toContain("AI 검토 응답을 해석하지 못했어요.");
  });

  it("코드 규칙과 AI 검토가 모두 통과해야 승인돼요", async () => {
    const { c, content } = await plan();
    expect((await verifyContent(content, c, fallback, async () => ({ approved: true, issues: [] }))).approved).toBe(true);
    const r = await verifyContent(content, c, fallback, async () => ({ approved: false, issues: ["고쳐요"] }));
    expect(r.approved).toBe(false);
    expect(r.issues).toContain("고쳐요");
  });
});
