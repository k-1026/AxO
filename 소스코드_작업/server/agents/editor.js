/* 수정 에이전트: 사용자의 수정 요청을 듣고 답과 "바꿀 내용" 제안을 만들어요. 저장은 하지 않아요.
   AI가 글만 바꾸고, 제품 이름·용량·정가는 작성 에이전트의 assemble 이 코드 값으로 다시 채워요. */
import { STRING, describeLine, FACT_IDEA_RULE } from "./prompt.js";
import { PLAN_SCHEMA, assemblePlan, PlanFormatError } from "./writer.js";
import { DESIGN_SCHEMA, DESIGN_KINDS, assembleDesigns, imagesToRefresh } from "./designer.js";
import { BANNED_PHRASES, CATALOG_NAMES, catalogItem, qty } from "../../src/config/rules.js";
import { withProducts, withVolumes } from "./research.js";
import { PLAN_STYLE, PLAIN_WORDS, CAUTION_RULE, TARGET_RULE } from "./writer.js";
import { REDESIGN_SCHEMA, REDESIGN_RULE, cleanRedesign, redesignGaps, currentNumbers } from "./redesign.js";

const CHANGE = { type: "OBJECT", properties: { part: STRING, before: STRING, after: STRING }, required: ["part", "before", "after"] };

/* 수정 범위: 문구(그 부분만) / 방향(기획안·디자인 전체 다시 쓰기) / 질문(고칠 것 없음) */
export const SCOPE = { wording: "문구", direction: "방향", question: "질문" };

export const EDIT_SCHEMA = {
  type: "OBJECT",
  /* 답을 쓰기 전에 사용자의 속뜻부터 정하게 하려고 understanding 을 맨 앞에 둬요 */
  propertyOrdering: ["understanding", "reply", "proposal"],
  properties: {
    understanding: {
      type: "OBJECT",
      properties: { intent: STRING, scope: { type: "STRING", enum: Object.values(SCOPE) } },
      required: ["intent", "scope"]
    },
    reply: STRING,
    proposal: {
      type: "OBJECT", nullable: true,
      properties: {
        summary: STRING,
        changes: { type: "ARRAY", items: CHANGE },
        plan: PLAN_SCHEMA,
        designs: DESIGN_SCHEMA.properties.designs,
        regenerate_images: { type: "ARRAY", items: { type: "INTEGER" } },
        products: { type: "ARRAY", items: STRING },
        volumes: { type: "ARRAY", items: { type: "OBJECT", properties: { name: STRING, ml: { type: "INTEGER" } }, required: ["name", "ml"] } },
        redesign: REDESIGN_SCHEMA
      },
      required: ["summary", "changes", "regenerate_images"]
    }
  },
  required: ["understanding", "reply", "proposal"]
};

const str = v => (typeof v === "string" ? v.trim() : "");

/* 저장된 기획안 → 작성 에이전트가 받는 글 형식 (제품 역할은 product_roles 로) */
export function rawPlanOf(plan) {
  return {
    concept_name: plan?.concept_name, concept: plan?.concept, target: plan?.target,
    key_claims: plan?.key_claims, cautions: plan?.cautions,
    product_roles: (plan?.products || []).map(p => ({ name: p?.name, role: p?.role }))
  };
}

export function buildEditPrompt(content, messages, cand, data) {
  const plan = content?.plan || {};
  const current = {
    plan: { concept_name: plan.concept_name, concept: plan.concept, target: plan.target, key_claims: plan.key_claims, cautions: plan.cautions, products: plan.products },
    designs: (Array.isArray(content?.designs) ? content.designs : []).map((d, i) => ({ kind: DESIGN_KINDS[i], title: d?.title, description: d?.description, image_prompt: d?.image_prompt }))
  };
  const talk = (messages || []).map(m => `${m.role === "user" ? "사용자" : "챗봇"}: ${m.content}`);
  return [
    "당신은 한방 뷰티 화장품 출시 기획안을 고쳐 주는 수정 도우미예요. 사용자와 대화하며 아래 [지금 기획안]을 고쳐요.",
    "- 존댓말로 답해 주세요. 답(reply)은 짧고 친절하게 쓰고, 첫 문장에서 요청을 어떻게 이해했는지 말해 주세요.",
    "",
    "[요청을 이해하는 법: 말 그대로 받아들이지 말고 속뜻을 판단하세요]",
    "사용자는 AI에 맞춘 말투로 부탁하지 않아요. 평소 말투 그대로 짧게 말해요. 글자에 쓰인 부분만 보지 말고, 기획자라면 그 말이 기획안에 무엇을 바라는지 생각해서 understanding에 적으세요.",
    "- understanding.intent: 사용자가 실제로 바라는 것을 한 문장으로 (예: '20대 직장인에 맞게 출시 방향 전체를 다시 잡아 달라').",
    "- understanding.scope: 아래 기준으로 하나를 고르세요.",
    "  · 문구: 특정 문장·단어·말투·오타만 고쳐 달라는 요청. 예) '핵심 문구 2번 어색해', '말투 좀 부드럽게', '콘셉트 이름 더 짧게', '오타 있어'.",
    "  · 방향: 누구에게·무엇을·어떻게 팔지가 바뀌는 요청. 글자로는 한 칸만 말해도 방향이에요.",
    "    예) '20대 직장인을 타깃으로 바꿔줘', '남자도 쓰게', '좀 더 고급스럽게', '가성비로 가자', 'MZ 느낌', '틱톡에 올릴 거야', '진정 말고 보습 위주로', '이거 별로야', '너무 평범해', '트렌드 반영해줘'.",
    "    타깃이 바뀌면 그 사람들의 생활·피부 고민·제품 쓰는 때·좋아하는 채널과 말투가 바뀌니까, 콘셉트·핵심 문구·제품 역할·디자인(패키징·팝업)이 모두 따라 바뀌어야 해요.",
    "  · 질문: 고칠 것 없이 묻거나 인사하는 말. proposal은 null.",
    "  · 헷갈리면 '방향'을 고르세요. 사용자가 결과가 부족하다고 지적하면(예: '타깃만 바뀌었네', '달라진 게 없어') 언제나 '방향'이에요.",
    "",
    "[범위별로 고치는 법]",
    "- 문구: 그 부분만 바꾸고 나머지는 그대로 두세요.",
    "- 방향: 한 줄만 바꾸지 마세요. 새 방향에 맞춰 기획안 전체(콘셉트 이름·설명, 핵심 문구 3개 모두, 제품마다 맡는 역할과 쓰는 순서·상황, 주의사항)와 디자인 2개 전체(제품 패키징·오프라인 팝업 디자인의 이름·설명·이미지 설명)를 새로 쓰세요.",
    "  기존 콘셉트에 타깃 이름만 붙이지 마세요. 새 타깃의 생활·소비 습관에서 출발해 기획 각도(무엇을 내세울지, 언제·어떻게 쓰게 할지, 어디서 팔지, 어떤 분위기로 보일지)를 새로 잡으세요. 사실(숫자·효능)은 [후보 정보] 근거, 아이디어는 자유롭게 제안해요.",
    "  지금 콘셉트·핵심 문구 문장을 고쳐 쓰지 말고 처음부터 새로 쓰세요 (같은 표현을 다시 쓰지 마세요).",
    "  새 타깃에 맞는 구체적인 아이디어를 2개 이상 담으세요. 예) 사용 상황(출근 전 1분, 사무실 책상, 운동 후), 제형·용기(휴대용 미니, 올인원, 펌프·스틱), 판매·체험 채널(라이브커머스, 회사 근처 팝업), 패키지·팝업 분위기(미니멀 오피스룩 등).",
    "  왜 그렇게 바꿨는지 reply에 한두 문장으로 알려 주세요. changes에는 바뀐 칸을 빠짐없이 적으세요.",
    "  사용자가 말하지 않은 것을 새로 정해야 하면(예: 타깃만 말했을 때 채널·분위기) 그 타깃에 가장 알맞게 직접 판단해서 정하세요.",
    "",
    REDESIGN_RULE,
    "",
    "[제품 구성 바꾸기]",
    `- 사용자가 제품을 더하거나 빼 달라고 하면(예: '마스크팩도 같이 내고 싶어', '클렌저는 빼줘') proposal.products에 바뀐 뒤의 제품 이름 전체를 쓰세요. 넣을 수 있는 제품: ${CATALOG_NAMES.join(", ")}. ('마스크팩'은 '마스크'예요.)`,
    "- 제품 구성을 바꾸면 그 자체로 '방향' 변경이에요. 새 제품이 라인 안에서 맡는 역할·쓰는 때(예: 주 2~3회 집중 케어)를 product_roles에 넣고, 콘셉트·핵심 문구·디자인 설명·이미지 설명(특히 0 제품 패키징)에 새 제품이 나오게 다시 쓰세요. 뺀 제품은 어디에도 남기지 마세요.",
    "- 제품을 바꾸지 않는다면 proposal.products는 비워 두세요(빈 목록).",
    "- 고칠 내용이 있으면 proposal을 채우고, 단순한 질문이나 인사라면 proposal을 null로 두세요.",
    "- proposal.summary는 한 줄 요약, changes에는 바뀌는 부분마다 part(어디), before(전), after(후)를 한 줄씩 적어 주세요.",
    "- 기획안 글을 바꾸면 proposal.plan에 바뀐 뒤의 기획안 전체(concept_name, concept, target, key_claims 정확히 3개, product_roles, cautions)를 빠짐없이 쓰세요.",
    "  기획안 글은 아래 말투·주의사항 형식을 따르세요 (답 reply는 그대로 존댓말).",
    "  " + PLAN_STYLE,
    PLAIN_WORDS,
    "  " + CAUTION_RULE,
    "  타깃(target)을 쓰거나 바꿀 때는 이 규칙을 따르세요.",
    TARGET_RULE.split("\n").map(l => "  " + l).join("\n"),
    "- 디자인을 바꾸면 proposal.designs에 바뀐 뒤의 디자인 2개를 이 순서대로 빠짐없이 쓰세요: 0 제품 패키징(용기 + 단상자 세트), 1 오프라인 팝업 디자인(장소는 대구 약전골목 고정: 약장·약초·목재를 현대적으로 해석한 외관·내부, 제품 진열대와 제형 체험 테이블, 패키징과 같은 색·소재·분위기). 각각 title, description(화면에 보일 간단한 설명 1~2문장, 명사로 끝내는 개조식), image_prompt(이미지 AI에게 줄 장면 설명). 용기·상자·공간 어디에도 로고·글자가 보이지 않게 쓰세요.",
    "- [지금 기획안]의 designs가 비어 있으면 예전 형식 기획안이에요. 디자인을 바꿔 달라는 요청이면 2개를 새로 쓰세요.",
    "",
    "[제품 용량 바꾸기]",
    "- 사용자가 제품 용량을 바꿔 달라고 하면(예: '토너 300ml, 미스트 150ml로') proposal.volumes에 [{name, ml}]로 사용자가 말한 용량만 적으세요. 마스크·패드는 ml 대신 매수예요.",
    `- 정가는 쓰지 마세요. 코드가 단위당 기준 정가 × 용량으로 계산해요. 최소 용량(이보다 작게는 못 바꿔요): ${CATALOG_NAMES.map(n => { const it = catalogItem(n); return `${n} ${qty(it[0], it[2])}`; }).join(", ")}.`,
    "- 사용자가 최소 용량보다 작게 말하면 volumes에 넣지 말고, reply에서 최소 용량을 알려 주세요.",
    "- 용량만 바꾸는 요청이면 기획안 글·디자인은 그대로 두세요(proposal.plan·designs 비움).",
    "- 기획안 글(콘셉트·핵심 문구·디자인 설명)에는 가격·용량 숫자를 쓰지 마세요. 제품 이름·용량·가격은 코드가 제품 표에 채워요.",
    FACT_IDEA_RULE,
    `- 의약품처럼 낫는다는 표현은 쓰지 마세요 (${BANNED_PHRASES.join(", ")}).`,
    "- regenerate_images는 사용자가 이미지를 바꿔 달라고 분명히 말했을 때만 이미지 번호(0 제품 패키징, 1 오프라인 팝업 디자인)를 넣고, 아니면 빈 목록으로 두세요. 디자인의 image_prompt를 바꿨다면 그 번호도 넣으세요.",
    "",
    "[후보 정보]",
    describeLine(cand, content?.season, data),
    "",
    "[지금 기획안]",
    JSON.stringify(current, null, 1),
    "",
    "[지금 수치] (방향을 바꿀 때 새 타깃에도 맞는지 하나씩 확인해요)",
    ...currentNumbers(content, data).map(n => `- ${n}`),
    "",
    "[대화]",
    ...talk
  ].join("\n");
}

const isStrings = a => Array.isArray(a) && a.every(x => typeof x === "string");

/* AI가 보낸 디자인 2개에서 형식이 맞는 칸만 쓰고, 빠지거나 어긋난 칸은 지금 디자인으로 채워요.
   (예: 패키징 설명만 바꾸고 팝업은 빼고 보냄) */
function mergeDesigns(ai, cur) {
  const list = Array.isArray(ai) ? ai : (ai && typeof ai === "object" ? [ai] : []);
  const now = Array.isArray(cur) ? cur : [];
  return DESIGN_KINDS.map((_, i) => {
    const a = list[i] && typeof list[i] === "object" ? list[i] : {};
    const out = { ...(now[i] || {}) };
    for (const k of ["title", "description", "image_prompt"]) if (str(a[k])) out[k] = a[k];
    return out;
  });
}

/* 이 내용의 이미지 번호 끝: 지금 형식(디자인 2개)은 1, 예전 형식은 2 */
export const maxImageIdx = content => (Array.isArray(content?.designs) && content.designs.length ? DESIGN_KINDS.length - 1 : 2);

/* '방향' 요청인데 수정안이 일부만 바꿨는지 봐요. 콘셉트·핵심 문구·디자인이 함께 바뀌어야 해요.
   모자란 점을 글로 돌려주고, 충분하면 null 이에요. */
export function narrowForDirection(proposal, content) {
  const why = [];
  const old = content?.plan || {};
  if (!proposal?.plan) why.push("기획안 전체(proposal.plan)를 새로 쓰지 않았어요.");
  else {
    if (str(proposal.plan.concept) === str(old.concept)) why.push("콘셉트 설명이 그대로예요.");
    const same = (proposal.plan.key_claims || []).filter(k => (old.key_claims || []).includes(k)).length;
    if (same >= 2) why.push("핵심 문구가 거의 그대로예요.");
  }
  if (!proposal?.designs) why.push("디자인 2개 전체(proposal.designs)를 새로 쓰지 않았어요.");
  const gaps = redesignGaps(proposal?.redesign, currentNumbers(content, null).length);
  if (gaps) why.push(gaps);
  return why.length ? why.join(" ") : null;
}

const picks = (arr, n) => (Array.isArray(arr) ? arr : []).slice(0, n);

/* AI 제안 → 믿고 쓸 수 있는 제안. 글만 AI 것이고 숫자(제품 이름·용량·정가)는 코드 값으로 다시 채워요.
   보여 줄 게 없으면 null 이에요. 형식이 틀리면 PlanFormatError 를 던져요. */
export function cleanProposal(raw, content, cand) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const summary = str(raw.summary).slice(0, 200);
  const changes = picks(raw.changes, 10)
    .filter(c => c && typeof c === "object")
    .map(c => ({ part: str(c.part), before: str(c.before), after: str(c.after) }))
    .filter(c => c.part);
  const regenerate_images = [...new Set(picks(raw.regenerate_images, 10).filter(i => Number.isInteger(i) && i >= 0 && i <= 2))];

  const out = { summary, changes, regenerate_images };
  const redesign = cleanRedesign(raw.redesign);
  if (redesign) out.redesign = redesign;
  /* 제품 구성 바꾸기: 이름만 AI 것이고, 용량·정가는 저장된 값·기준표 값으로 코드가 채워요 */
  const swap = withProducts(cand, Array.isArray(raw.products) && raw.products.length ? raw.products : null);
  if (swap) {
    cand = swap.cand;
    out.products = swap.names;
    if (!out.regenerate_images.includes(0)) out.regenerate_images = [0, ...out.regenerate_images]; // 패키징(예전 형식은 대표 컷)에 새 구성이 나오게
  }
  /* 용량 바꾸기: 용량만 AI(사용자 말) 것이고, 정가는 코드가 계산해요. 최소 용량보다 작으면 바꾸지 않고 안내해요 */
  const vol = withVolumes(cand, Array.isArray(raw.volumes) ? raw.volumes : null);
  if (vol.volumes.length) {
    cand = vol.cand;
    out.volumes = vol.volumes;
    out.changes = [...vol.changes, ...out.changes.filter(c => !/용량|정가/.test(c.part))];
  }
  if (vol.rejected.length) out.notices = vol.rejected;
  /* AI 답은 모양이 매번 조금씩 달라요. 칸마다 쓸 수 있는 것만 쓰고, 빠지거나 어긋난 칸은 지금 기획안 글로 채워요.
     그래도 조립이 안 되는 부분은 버리고(지금 것 유지), 쓸 게 하나도 없을 때만 PlanFormatError 를 던져요. */
  let dropped = null;
  if ((raw.plan != null && typeof raw.plan === "object") || swap || vol.volumes.length) {
    const old = rawPlanOf(content?.plan);
    const ai = raw.plan && typeof raw.plan === "object" ? raw.plan : {};
    const merged = { ...old };
    for (const k of ["concept_name", "concept", "target"]) if (str(ai[k])) merged[k] = ai[k];
    if (isStrings(ai.key_claims) && ai.key_claims.filter(x => x.trim()).length >= 3) merged.key_claims = ai.key_claims;
    if (isStrings(ai.cautions)) merged.cautions = ai.cautions;
    if (Array.isArray(ai.product_roles) && ai.product_roles.length) merged.product_roles = ai.product_roles;
    else if (Array.isArray(ai.products) && ai.products.length) merged.product_roles = ai.products.map(x => ({ name: x?.name, role: x?.role }));
    try {
      const plan = assemblePlan(merged, cand, content?.plan?.notes);
      out.plan = { ...plan, product_roles: plan.products.map(p => ({ name: p.name, role: p.role })) };
    } catch (e) {
      if (!(e instanceof PlanFormatError)) throw e;
      dropped = e;
    }
  }
  if (raw.designs != null) {
    const list = Array.isArray(raw.designs) ? raw.designs : (raw.designs?.designs ?? raw.designs);
    try {
      out.designs = assembleDesigns({ designs: mergeDesigns(list, content?.designs) }).designs;
    } catch (e) {
      if (!(e instanceof PlanFormatError)) throw e;
      dropped = e;
    }
  }
  /* 예전 형식 기획안에 디자인이 새로 생기면 이미지 2장을 모두 새로 만들어요. 번호는 형식에 맞는 것만 남겨요 */
  const converted = out.designs && !(Array.isArray(content?.designs) && content.designs.length);
  const last = out.designs ? DESIGN_KINDS.length - 1 : maxImageIdx(content);
  // 제품·방향·디자인이 바뀐 자리는 사용자가 말하지 않아도 이미지를 새로 만들어요 (적용 API도 같은 규칙으로 다시 정해요)
  const refresh = imagesToRefresh(content, { plan: out.plan, designs: out.designs, productsChanged: !!swap });
  out.regenerate_images = converted ? DESIGN_KINDS.map((_, i) => i) : [...new Set([...out.regenerate_images, ...refresh])].filter(i => i <= last).sort((a, b) => a - b);
  if (!out.plan && !out.designs && !out.regenerate_images.length) {
    if (dropped) throw dropped;
    return null; // 최소 용량 미달 같은 안내(notices)는 답(reply)으로 전해요
  }
  if (!out.summary) out.summary = out.changes[0]?.part ? `${out.changes[0].part} 수정` : "기획안 수정";
  return out;
}
