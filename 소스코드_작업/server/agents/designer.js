/* 디자인 설명 에이전트: 기획안 글 속의 제품 패키징(용기 + 단상자 세트)과 오프라인 팝업스토어 디자인, 2가지의 짧은 설명을 만들어요.
   (HSJ 결정 2026-11-27: 패키징·팝업 디자인 2가지)
   이미지 생성(Gemini 이미지 지시문·다른 브랜드 레퍼런스·용기 샘플 사진 전달)은 새 디자인 에이전트로 바꾸며 지웠어요 (HSJ 2026-12-02).
   글 설명 생성은 새 에이전트가 대체할 때까지 그대로 둬요. */
import { STRING, describeLine, FACT_IDEA_RULE } from "./prompt.js";
import { stripBanned } from "./verifier.js";
import { PlanFormatError } from "./writer.js";
import { BANNED_PHRASES } from "../../src/config/rules.js";

const str = v => (typeof v === "string" ? v.trim() : "");

/* 지금 형식: 디자인 2가지 (순서 = 이미지 번호 0·1) */
export const DESIGN_KINDS = ["제품 패키징", "오프라인 팝업 디자인"];
export const DESIGN_COUNT = DESIGN_KINDS.length;
const DESIGN_ITEM = { type: "OBJECT", properties: { title: STRING, description: STRING, image_prompt: STRING }, required: ["title", "description", "image_prompt"] };
export const DESIGN_SCHEMA = {
  type: "OBJECT",
  properties: { designs: { type: "ARRAY", items: DESIGN_ITEM } },
  required: ["designs"]
};

export function buildDesignPrompt(plan, cand, season, data, palette) {
  const out = [
    "당신은 한방 뷰티 화장품의 패키징·공간 디자인을 기획하는 디자이너예요. 아래 기획안에 맞춰 디자인 2가지를 이 순서대로 정확히 2개 써 주세요 (designs 목록).",
    "1) 제품 패키징: 이 라인의 용기 전체와 각 용기를 담는 단상자(겉상자)를 함께 놓은 세트 디자인.",
    "   상자 구조(뚜껑·서랍·접는 상자 등), 종이 질감(한지·무광지·엠보), 보자기·끈·전통 소재 중에서 이 기획안의 콘셉트·타깃·계절에 맞는 것을 골라 구체적으로 써요.",
    "2) 오프라인 팝업 디자인: 장소는 대구 약전골목(약령시 한약방 거리)으로 고정이에요. 거리에서 본 팝업스토어 앞면과, 열린 입구·통유리 너머로 보이는 내부를 함께 그려요.",
    "   약장(약재 서랍장)·약초·목재 같은 약전골목의 정체성을 옛 모습 그대로가 아니라 현대적으로 해석하고, 이 라인 제품 진열대와 제형을 손등에 직접 발라 보는 체험 공간(체험 테이블)을 꼭 넣어요.",
    "   팝업은 1) 제품 패키징과 같은 색·소재·분위기를 이어 써서 한눈에 같은 라인으로 보이게 해요.",
    "- 이 기획안만의 디자인이어야 해요. 어느 기획안에나 쓸 수 있는 흔한 한방 디자인 말고, 이 기획안의 원료·콘셉트·타깃·계절에서 나온 색·소재·모양을 고르세요.",
    "- title: 디자인 이름 한 줄 (짧게).",
    "- description: 화면에 보여 줄 간단한 설명 1~2문장. 색·소재·분위기와 기획안 콘셉트를 어떻게 담았는지. '~다', '~요'로 끝내지 말고 '~강조', '~구성', '~연출'처럼 명사로 끝내는 개조식으로 써요. 예) '당귀 뿌리 색을 닮은 갈색 단상자와 크림색 용기로 한방 원료 느낌 강조'.",
    "- image_prompt: 이미지 AI에게 줄 장면 설명 (한국어 또는 영어). 무엇이 어디에 어떻게 놓이는지 구체적으로.",
    "- 용기·단상자·간판·벽·주변 가게 어디에도 로고·글자·브랜드 이름이 보이지 않게 써요. 다른 브랜드의 로고·문구·고유 디자인을 떠올리게 하는 묘사도 쓰지 마세요.",
    "- 가격·용량 같은 숫자는 쓰지 마세요.",
    FACT_IDEA_RULE,
    `- 의약품처럼 낫는다는 표현은 쓰지 마세요 (${BANNED_PHRASES.join(", ")}).`,
    "",
    "[후보 정보]",
    describeLine(cand, season, data),
    "",
    "[기획안]",
    JSON.stringify({ concept_name: plan?.concept_name, concept: plan?.concept, target: plan?.target, key_claims: plan?.key_claims, products: (plan?.products || []).map(p => p?.name) }, null, 1)
  ];
  if (palette?.colors?.length) out.push("", `[트렌드 색] ${palette.colors.join(", ")}`);
  return out.join("\n");
}

/* AI 결과 → 디자인 2개. 금지 표현이 든 문장은 빼고 notes에 남겨요. 모자라거나 비면 PlanFormatError */
export function assembleDesigns(raw) {
  const list = Array.isArray(raw?.designs) ? raw.designs : [];
  if (list.length < DESIGN_COUNT) throw new PlanFormatError(`디자인 설명이 ${DESIGN_COUNT}개보다 적어요 (${list.length}개).`);
  const notes = [];
  const clean = (text, where) => {
    const kept = stripBanned(text);
    if (str(text) && kept !== str(text)) notes.push(`${where}에서 금지 표현이 든 문장을 뺐어요.`);
    return kept;
  };
  const designs = list.slice(0, DESIGN_COUNT).map((d, i) => {
    const where = DESIGN_KINDS[i];
    const out = { kind: where, title: clean(d?.title, `${where} 이름`), description: clean(d?.description, `${where} 설명`), image_prompt: clean(d?.image_prompt, `${where} 이미지 설명`) };
    if (!out.description || !out.image_prompt) throw new PlanFormatError(`${where}의 설명·이미지 설명이 비어 있어요.`);
    if (!out.title) out.title = where;
    return out;
  });
  return { designs, notes };
}

/* 수정으로 이미지가 기획안과 어긋나는 자리를 찾아요 (지금 형식 기획안만).
   - 제품 구성이 바뀌면: 패키징·팝업 모두 (둘 다 제품이 나와요)
   - 타깃(방향)이 바뀌면: 모두
   - 디자인의 이미지 설명이 바뀌면: 그 자리 ('방향' 수정은 디자인 2개를 새로 쓰니 여기서 걸려요)
   콘셉트 문장만 다듬는 수정은 이미지를 다시 만들지 않아요 (시간·비용). */
export function imagesToRefresh(old, next = {}) {
  const oldDesigns = Array.isArray(old?.designs) ? old.designs : [];
  if (!oldDesigns.length) return [];
  const all = DESIGN_KINDS.map((_, i) => i);
  if (next.productsChanged) return all;
  const o = old?.plan || {}, p = next.plan;
  if (p && str(p.target) && str(p.target) !== str(o.target)) return all;
  const designs = Array.isArray(next.designs) ? next.designs : [];
  return all.filter(i => designs[i] && str(designs[i].image_prompt) !== str(oldDesigns[i]?.image_prompt));
}
