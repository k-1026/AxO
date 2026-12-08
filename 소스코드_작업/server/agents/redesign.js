/* 방향 재설계 (MEJ 2026-11-30): 타깃·사용 상황·가격 방향처럼 '누구에게·무엇을·어떻게 팔지'가 바뀌면
   수정 챗봇이 요청 문구만 바꾸지 않고, 바뀐 조건에서 고객의 불편과 사용 목적을 다시 해석한 뒤
   기획안 항목마다 바꿀지·유지할지와 그 이유('새 타깃에게 왜 필요한가')를 남기게 해요.
   확인되지 않은 고객 특성·성분 효과·가격은 '기획 가설' 또는 '확인 필요'로 구분해요. */
import { STRING } from "./prompt.js";
import { stripBanned } from "./verifier.js";

/* 재설계 때 빠짐없이 살펴볼 항목 (순서대로 화면에 보여 줘요) */
export const REDESIGN_PARTS = ["콘셉트", "제품 특징", "제형·원료 선정 이유", "용량·구성", "핵심 문구", "패키징", "팝업", "제품 이미지"];
export const DECISIONS = ["변경", "유지"];
/* 근거 구분: 자료 = [후보 정보]에 있는 사실 / 기획 가설 = 기획자의 판단·제안 / 확인 필요 = 조사해야 알 수 있는 것 */
export const BASES = ["자료", "기획 가설", "확인 필요"];
export const NUMBER_STATUS = ["그대로 적용", "다시 검토", "확인 필요"];

const BASIS = { type: "STRING", enum: BASES };
export const REDESIGN_SCHEMA = {
  type: "OBJECT", nullable: true,
  properties: {
    direction: STRING,
    customer: { type: "OBJECT", properties: { pain: STRING, purpose: STRING, basis: BASIS }, required: ["pain", "purpose", "basis"] },
    items: {
      type: "ARRAY",
      items: { type: "OBJECT", properties: { part: { type: "STRING", enum: REDESIGN_PARTS }, decision: { type: "STRING", enum: DECISIONS }, why: STRING, basis: BASIS }, required: ["part", "decision", "why", "basis"] }
    },
    numbers: {
      type: "ARRAY",
      items: { type: "OBJECT", properties: { item: STRING, status: { type: "STRING", enum: NUMBER_STATUS }, why: STRING }, required: ["item", "status", "why"] }
    }
  },
  required: ["direction", "customer", "items", "numbers"]
};

/* 지금 기획안의 수치: 제품 용량·정가, 계절 기후 통계. 새 타깃에도 맞는지 AI가 하나씩 확인해요 */
export function currentNumbers(content, data) {
  const out = [];
  for (const p of content?.plan?.products || []) {
    if (Number.isFinite(p?.ml) && Number.isFinite(p?.price)) out.push(`${p.name} ${p.ml}${p.type === "mask" || p.type === "pad" ? "매" : "ml"} · 정가 ${p.price.toLocaleString("ko-KR")}원`);
  }
  for (const [title, stat] of data?.SEASONS?.[content?.season]?.issues || []) out.push(`${content.season} ${title}: ${stat}`);
  return out;
}

export const REDESIGN_RULE = [
  "[방향 재설계: 범위가 '방향'이면 proposal.redesign 을 꼭 채우세요]",
  "1. 바뀐 조건(타깃·사용 상황·가격 방향 등)에서 고객이 겪는 불편(customer.pain)과 제품을 쓰는 목적(customer.purpose)을 먼저 다시 해석하세요. 근거가 [후보 정보]에 있으면 basis '자료', 기획자의 판단이면 '기획 가설', 조사해야 알 수 있으면 '확인 필요'.",
  `2. items 에는 다음 ${REDESIGN_PARTS.length}개 항목을 하나도 빠짐없이 한 번씩 적으세요: ${REDESIGN_PARTS.join(", ")}.`,
  "   - decision: 새 고객의 불편·목적에 맞추려면 바꿔야 하면 '변경', 이미 맞으면 '유지'. 바꿀 이유가 없는 항목은 억지로 바꾸지 말고 유지하세요.",
  "   - why: '새 타깃에게 왜 필요한가'(변경) 또는 '왜 그대로 맞는가'(유지)를 한 문장으로. 예) '출근 준비 시간이 짧은 직장인에게 단계를 줄인 올인원 구성이 필요'.",
  "   - basis: 자료 / 기획 가설 / 확인 필요 중 하나.",
  "   - 제형·원료 선정 이유: 후보 원료만 쓰고, 원료 효과는 [후보 정보]에 있는 말(쓸 수 있는 말)만 사실로 쓰세요. 그 밖의 성분 효과는 '확인 필요'.",
  "   - 용량·구성: 바꿔야 하면 proposal.products·volumes 로 실제로 바꾸세요. 정가는 코드가 기준표로 계산하니 가격 숫자를 새로 정하지 마세요. 목표 가격대가 바뀐다면 '확인 필요'로 적으세요.",
  "   - 변경한 항목은 proposal.plan·designs 에 실제로 반영하세요. 패키징·팝업·제품 이미지 방향이 바뀌면 designs 의 설명과 image_prompt 도 새 고객에 맞게 다시 쓰세요.",
  "3. numbers 에는 [지금 수치]의 항목마다 새 타깃에게도 그대로 적용되는지 적으세요: '그대로 적용' / '다시 검토'(바꾸는 게 맞아 보임) / '확인 필요'(새 타깃 자료가 없음). why 는 한 문장. 수치를 새로 지어내지 마세요.",
  "4. direction 은 바뀐 출시 방향을 한 줄로 (예: '20대 후반 사무직의 출근 전 1분 진정 루틴 라인').",
  "5. 확인되지 않은 고객 특성(비율·소득·구매 빈도 등), 성분 효과, 가격은 사실처럼 쓰지 말고 basis 로 '기획 가설'·'확인 필요'를 표시하세요.",
  "- 범위가 '문구'면 redesign 은 null 로 두세요."
].join("\n");

const str = v => (typeof v === "string" ? v.trim() : "");
const pickEnum = (v, list, dflt) => (list.includes(str(v)) ? str(v) : dflt);
const clip = (v, n) => stripBanned(str(v)).slice(0, n);

/** AI(또는 화면)가 보낸 redesign → 믿고 저장할 수 있는 모양. 쓸 내용이 없으면 null */
export function cleanRedesign(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const direction = clip(raw.direction, 120);
  const c = raw.customer && typeof raw.customer === "object" ? raw.customer : {};
  const customer = { pain: clip(c.pain, 200), purpose: clip(c.purpose, 200), basis: pickEnum(c.basis, BASES, "기획 가설") };
  const seen = new Set();
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .filter(x => x && typeof x === "object" && REDESIGN_PARTS.includes(str(x.part)) && !seen.has(str(x.part)) && seen.add(str(x.part)))
    .map(x => ({ part: str(x.part), decision: pickEnum(x.decision, DECISIONS, "유지"), why: clip(x.why, 200), basis: pickEnum(x.basis, BASES, "기획 가설") }))
    .filter(x => x.why)
    .sort((a, b) => REDESIGN_PARTS.indexOf(a.part) - REDESIGN_PARTS.indexOf(b.part));
  const numbers = (Array.isArray(raw.numbers) ? raw.numbers : []).slice(0, 20)
    .filter(x => x && typeof x === "object" && str(x.item))
    .map(x => ({ item: clip(x.item, 80), status: pickEnum(x.status, NUMBER_STATUS, "확인 필요"), why: clip(x.why, 160) }));
  if (!direction && !items.length) return null;
  return { direction, customer, items, numbers };
}

/** '방향' 수정안의 재설계가 모자란 점 (없으면 null) */
export function redesignGaps(redesign, numbersExpected = 0) {
  if (!redesign) return "출시 방향 재설계(proposal.redesign)를 쓰지 않았어요.";
  const why = [];
  if (!redesign.direction) why.push("바뀐 출시 방향(direction)이 비어 있어요.");
  if (!redesign.customer?.pain || !redesign.customer?.purpose) why.push("새 조건에서 고객의 불편·사용 목적(customer)을 다시 해석하지 않았어요.");
  const missing = REDESIGN_PARTS.filter(p => !redesign.items.some(i => i.part === p));
  if (missing.length) why.push(`항목별 변경·유지 이유가 빠졌어요: ${missing.join(", ")}.`);
  if (numbersExpected && !redesign.numbers.length) why.push("지금 수치가 새 타깃에도 맞는지(numbers) 확인하지 않았어요.");
  return why.length ? why.join(" ") : null;
}
