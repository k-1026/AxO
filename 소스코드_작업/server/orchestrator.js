/* 총괄: 후보 선택 → 자료 정리 → 기획안 → 검증(필요하면 1회 재작성) + 패키징·팝업 디자인(검증과 동시에) 순서로 에이전트를 불러요. */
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

export async function runPlanPipeline({ data, season, herb, purpose, products, generate, search, demand, now }) {
  const t = now ?? Date.now();
  const log = [];
  const started = Date.now();
  let last = started;
  /* 단계마다 걸린 시간을 서버 로그에 남겨요 (속도 측정용) */
  const step = (agent, ok, note) => {
    const at = Date.now();
    console.log(`[plan] ${agent} ${((at - last) / 1000).toFixed(1)}초 (누적 ${((at - started) / 1000).toFixed(1)}초) ${note}`);
    last = at;
    log.push({ step: log.length + 1, agent, ok, note });
  };
  /* 검증 고칠 점을 서버 로그에 남겨요. 자주 나오는 고칠 점을 작성 지시문에 미리 넣어 다시 쓰는 횟수를 줄이려고요 */
  const logIssues = v => {
    if (!v.approved) console.log(`[plan] 고칠 점 (${herb ?? "-"}·${season ?? "-"}): ${JSON.stringify(v.issues)}`);
  };

  const cand = applySelection(pickCandidate(data, { season, herb, purpose }, t), products);
  const l = cand.l;
  step("후보 생성", true, `${l.name} 후보를 골랐어요.`);

  /* 수요(네이버 데이터랩)는 리서치 결과가 필요 없어서 리서치와 동시에 시작해요 (HSJ 12/3: 기다리는 시간 줄이기).
     결과는 리서치가 끝난 뒤 받아서, 단계 기록 순서는 그대로예요. 실패는 아래에서 그대로 처리해요. */
  const demandTask = demand
    ? Promise.resolve().then(() => demand({ herb, purpose, season, now: t })).then(value => ({ value }), error => ({ error }))
    : null;

  /* 리서치 에이전트: 고른 원료를 실제 웹에서 찾아요 (공신력 있는 출처만). 실패해도 기획안은 계속 만들어요 */
  let research = null;
  try {
    research = await runWebResearch({ cand, season, search, generate, now: t });
    if (!research) step("리서치", false, "웹 리서치가 꺼져 있어요 (RESEARCH_SEARCH=off).");
    else step("리서치", true, `웹에서 출처가 확인된 자료 ${research.findings.length}개를 찾았어요.${research.missing.length ? ` 못 찾은 주제: ${research.missing.join(", ")}` : ""}`);
  } catch (e) {
    console.warn("[research] 웹 리서치 실패, 저장된 자료로 계속:", e?.message || e);
    /* 원인을 기록에 남겨요 (키·주소 같은 값은 빼고 앞 120자만) */
    const why = String(e?.message || e || "").replace(/AIza[\w-]+|https?:\/\/\S+/g, "…").slice(0, 120);
    step("리서치", false, `웹 리서치를 하지 못해 저장된 자료로 계속했어요.${why ? ` (원인: ${why})` : ""}`);
  }

  /* 수요: 네이버 데이터랩으로 이 원료를 화장품으로 찾는지, 이 계절에 이 고민을 더 찾는지 (키가 없으면 건너뜀). 실패해도 기획안은 계속 */
  let demandData = null, demandNote = "";
  if (!demand) {
    demandNote = "서버에서 네이버 키를 찾지 못했어요 (Vercel 환경 변수 Naver_client_ID · Naver_client_secrete 확인 후 Redeploy)";
    step("수요", false, demandNote);
  } else {
    try {
      const r = await demandTask;
      if (r.error) throw r.error;
      demandData = r.value;
      step("수요", true, `네이버 데이터랩: 원료 관심도 ${demandData.interest.score}점${demandData.season ? ` · 계절 관심도 ${demandData.season.score}점` : ""}`);
    } catch (e) {
      const why = String(e?.message || e || "").slice(0, 120);
      console.warn("[demand] 네이버 데이터랩 실패:", why);
      demandNote = `네이버 데이터랩 조회 실패${why ? ` (원인: ${why})` : ""}${/40[13]/.test(why) ? " · 개발자센터 애플리케이션에서 '데이터랩(검색어트렌드)' API 선택·키 확인 필요" : ""}`;
      step("수요", false, demandNote);
    }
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
    ...(research ? { research } : {}),
    ...(demandData ? { demand: demandData } : { demandNote })
  };

  /* 디자인은 기획안만 있으면 만들 수 있어서 검증과 동시에 시작해요 (11/27 회의: 순서가 꼭 필요 없는 호출은 병렬로).
     검증에 걸려 기획안을 다시 쓰면 그 디자인은 버리고 새 기획안으로 다시 시작해요.
     코드 규칙(금지어 등)에 이미 걸려 다시 쓸 게 확실하면 디자인을 미리 시작하지 않아요. */
  const startDesign = p => {
    const pending = Promise.resolve(generate(buildDesignPrompt(p, cand, season, data, content.palette), DESIGN_SCHEMA));
    pending.catch(() => {}); // 버려지는 디자인의 실패가 처리 안 된 오류로 남지 않게
    return pending;
  };
  const surelyRewrite = (p, r) => r <= MAX_REVISIONS && checkRules({ season, plan: p }, cand, data).fix.length > 0;

  let rounds = 1;
  let design = surelyRewrite(plan, rounds) ? null : startDesign(plan);
  let verdict = await verifyContent({ season, plan }, cand, data, generate);
  step("검증", verdict.approved, verdict.approved ? "검토를 통과했어요." : `고칠 점 ${verdict.issues.length}개를 찾았어요.`);
  logIssues(verdict);
  while (!verdict.approved && rounds <= MAX_REVISIONS) {
    plan = await writePlan({ previous: plan, issues: verdict.issues });
    rounds++;
    step("작성", true, "고칠 점을 반영해 기획안을 다시 썼어요.");
    design = surelyRewrite(plan, rounds) ? null : startDesign(plan);
    verdict = await verifyContent({ season, plan }, cand, data, generate);
    step("검증", verdict.approved, verdict.approved ? "다시 검토해 통과했어요." : `남은 의견 ${verdict.issues.length}개를 기록하고 계속해요.`);
    logIssues(verdict);
  }
  content.plan = plan;

  const review_notes = [...verdict.notes];
  if (!verdict.approved) review_notes.unshift(...verdict.issues);

  const dsn = assembleDesigns(await (design ?? startDesign(plan)));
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
