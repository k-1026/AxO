/* 총괄: 후보 선택 → 자료 정리 → 기획안 → 검증(필요하면 1회 재작성) → 패키징·팝업 디자인 순서로 에이전트를 이어 불러요. */
import { pickCandidate, applySelection, RESEARCH_SCHEMA, buildResearchPrompt, cleanNotes } from "./agents/research.js";
import { PLAN_SCHEMA, buildPlanPrompt, assemblePlan } from "./agents/writer.js";
import { DESIGN_SCHEMA, buildDesignPrompt, assembleDesigns } from "./agents/designer.js";
import { checkRules, REVIEW_SCHEMA, buildReviewPrompt, cleanReview } from "./agents/verifier.js";
import { latestPalette } from "./data.js";
import { runWebResearch } from "./agents/web-research.js";

export const MAX_REVISIONS = 1;

const uniq = a => [...new Set(a)];
const UNREADABLE = "AI 검토 응답을 해석하지 못했어요.";

/* 코드 규칙 + AI 검토. 둘 다 통과해야 approved예요. notes는 의견으로만 남겨요 */
export async function verifyContent(content, cand, data, generate) {
  const { fix, notes } = checkRules(content, cand, data);
  const raw = await generate(buildReviewPrompt(content, cand, content.season, data), REVIEW_SCHEMA);
  const readable = raw !== null && typeof raw === "object" && !Array.isArray(raw);
  const ai = readable ? cleanReview(raw) : { approved: false, issues: [UNREADABLE] };
  return { approved: fix.length === 0 && ai.approved, issues: uniq([...fix, ...ai.issues]), notes };
}

export async function runPlanPipeline({ data, season, herb, purpose, products, generate, search, now }) {
  const t = now ?? Date.now();
  const log = [];
  const step = (agent, ok, note) => log.push({ step: log.length + 1, agent, ok, note });

  const cand = applySelection(pickCandidate(data, { season, herb, purpose }, t), products);
  const l = cand.l;
  step("후보 생성", true, `${l.name} 후보를 골랐어요.`);

  /* 리서치 에이전트: 고른 원료를 실제 웹에서 찾아요 (공신력 있는 출처만). 실패해도 기획안은 계속 만들어요 */
  let research = null;
  try {
    research = await runWebResearch({ cand, season, search, generate, now: t });
    if (research) step("리서치", true, `웹에서 출처가 확인된 자료 ${research.findings.length}개를 찾았어요.${research.missing.length ? ` 못 찾은 주제: ${research.missing.join(", ")}` : ""}`);
  } catch (e) {
    console.warn("[research] 웹 리서치 실패, 저장된 자료로 계속:", e?.message || e);
    step("리서치", false, "웹 리서치를 하지 못해 저장된 자료로 계속했어요.");
  }

  /* 자료 정리는 단순 요약이라 빠른 모델로 불러요 (fast) */
  const notes = cleanNotes(await generate(buildResearchPrompt(cand, season, data, research), RESEARCH_SCHEMA, { fast: true }));
  step("후보 생성", true, `근거 메모 ${notes.length}개를 정리했어요.`);

  const writePlan = async revise => assemblePlan(await generate(buildPlanPrompt(cand, season, data, notes, revise, research), PLAN_SCHEMA), cand, notes);
  let plan = await writePlan();
  step("작성", true, "기획안을 썼어요.");

  const content = {
    season, herb, purpose,
    candidate: { name: l.name, lineup: l.lineup, extras: l.extras, selected: l.selected, functional: l.functional, mid: cand.mid, evid: cand.evid },
    plan, designs: [], scenarios: [], palette: latestPalette(data, season), review: { approved: false, issues: [], rounds: 0 },
    ...(research ? { research } : {})
  };

  let verdict = await verifyContent({ season, plan }, cand, data, generate);
  let rounds = 1;
  step("검증", verdict.approved, verdict.approved ? "검토를 통과했어요." : `고칠 점 ${verdict.issues.length}개를 찾았어요.`);
  while (!verdict.approved && rounds <= MAX_REVISIONS) {
    plan = await writePlan({ previous: plan, issues: verdict.issues });
    rounds++;
    step("작성", true, "고칠 점을 반영해 기획안을 다시 썼어요.");
    verdict = await verifyContent({ season, plan }, cand, data, generate);
    step("검증", verdict.approved, verdict.approved ? "다시 검토해 통과했어요." : `남은 의견 ${verdict.issues.length}개를 기록하고 계속해요.`);
  }
  content.plan = plan;

  const review_notes = [...verdict.notes];
  if (!verdict.approved) review_notes.unshift(...verdict.issues);

  const dsn = assembleDesigns(await generate(buildDesignPrompt(plan, cand, season, data, content.palette), DESIGN_SCHEMA));
  content.designs = dsn.designs;
  /* 기획안의 의견 글은 빼고 검사해요 (의견 속 금지어가 다시 잡히지 않게) */
  const after = checkRules({ plan: { ...plan, review_notes: [] }, designs: dsn.designs }, cand, data);
  review_notes.push(...after.fix, ...after.notes, ...dsn.notes);
  step("디자인", true, "제품 패키징·오프라인 팝업 디자인 설명 2개를 만들었어요.");

  if (!content.palette) review_notes.push("트렌드 팔레트 자료 없음");
  plan.review_notes = uniq(review_notes);
  content.review = { approved: verdict.approved, issues: verdict.issues, rounds };
  return { content, log };
}
