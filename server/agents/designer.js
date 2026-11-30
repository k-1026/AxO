/* 디자인 에이전트: 제품 패키징(용기 + 단상자 세트)과 오프라인 팝업스토어 디자인, 2가지의 짧은 설명과 이미지 프롬프트를 만들어요.
   용기·상자·공간에는 로고·글자를 넣지 않아요. (HSJ 결정 2026-11-27: 광고 시나리오 + 이미지 3장 → 패키징·팝업 디자인 이미지 2장)
   예전 기획안(광고 시나리오 + 이미지 3장, 시나리오 3개 + 이미지 각 1장)은 새로 만들지 않고, 이미지 설명을 읽는 함수만 남겨 둬요. */
import { STRING, describeLine, FACT_IDEA_RULE } from "./prompt.js";
import { stripBanned } from "./verifier.js";
import { PlanFormatError } from "./writer.js";
import { BANNED_PHRASES, SAMPLE, sampleType, extrasOf } from "../../src/config/rules.js";
import { lineDesign, PALETTE_RANGE } from "../../src/core/palette.js";

const lineOf = c => (c && c.l) || c;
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

/* 저장된 내용 → 이미지 idx 의 설명. 지금 형식(designs 2개)과 예전 형식(시나리오 1개 + image_prompts 3개,
   시나리오 3개 각자 image_prompt)을 모두 읽어요. */
export function imagePromptAt(content, idx) {
  const designs = Array.isArray(content?.designs) ? content.designs : null;
  if (designs?.length) return str(designs[idx]?.image_prompt);
  const list = Array.isArray(content?.scenarios) ? content.scenarios : [];
  if (Array.isArray(list[0]?.image_prompts)) return list[0].image_prompts[idx] || "";
  return list[idx]?.image_prompt || "";
}

/* 이 내용에 있어야 할 이미지 번호들: 지금 형식 [0,1], 예전 형식 [0,1,2] (시나리오가 1~2개뿐이면 그만큼) */
export function imageSlotsOf(content) {
  if (Array.isArray(content?.designs) && content.designs.length) return content.designs.slice(0, DESIGN_COUNT).map((_, i) => i);
  const list = Array.isArray(content?.scenarios) ? content.scenarios : [];
  return list.length > 1 ? list.slice(0, 3).map((_, i) => i) : list.length ? [0, 1, 2] : [];
}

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

/* 이미지에 나와야 할 제품 목록. 참고 사진(용기 샘플)과 짝지어 알려 줘요 */
const PRODUCT_EN = { toner: "toner bottle", serum: "serum dropper bottle", cream: "cream jar", lotion: "lotion pump bottle", mist: "mist spray bottle",
  cleanser: "cleanser tube", eye: "eye cream tube", pad: "pad jar", mask: "sheet mask pouch" };
const typesOf = l => [...new Set([...(l.lineup || []).map(x => x[0]), ...extrasOf(l).map(x => x.type)])];
function productLine(l) {
  const types = typesOf(l);
  const items = types.map(t => PRODUCT_EN[t] || t);
  if (!items.length) return [];
  const noPhoto = types.filter(t => !sampleType(t)).map(t => PRODUCT_EN[t] || t);
  return [
    `Products in this set: exactly ${items.length} kind(s) — ${items.join(", ")}. Show every one and no other product (do not add or drop any).`,
    "Keep each container's shape, proportions and cap exactly like its OUR PRODUCT reference photo; only recolor it with the container colors below.",
    ...(noPhoto.length ? [`No reference photo for: ${noPhoto.join(", ")}. Draw it in the same design language as the others.`] : [])
  ];
}

/* 이미지 종류별 앞머리. kind 가 없으면(예전 형식) 제품 사진으로 그려요 */
const KIND_LEAD = {
  "제품 패키징": [
    "Premium Korean herbal skincare packaging design shot: every container in this line shown together with its own matching outer carton box (단상자), arranged as one product set, clean studio lighting.",
    "The outer cartons follow the same colors and materials as the containers. Choose the box structure, paper texture and any wrapping cloth (bojagi) or traditional material to fit this plan's concept."
  ],
  "오프라인 팝업 디자인": [
    "Architectural render of a pop-up store for a premium Korean herbal skincare line. Location is fixed: Daegu's traditional herbal medicine market street (대구 약전골목, Yangnyeongsi), with old herbal medicine shops and dried herbs along the street, warm natural daylight.",
    "Street-level view of the storefront with an open entrance and large glass front, so the inside is visible: a modern reinterpretation of traditional medicine cabinets (약장), dried herbs and wood used as product display shelves, and a texture-testing table where visitors try the product textures on their hands.",
    "The storefront and interior use the same colors, materials and mood as this line's packaging, so they read as one line.",
    "No signage text, no letters, no logos anywhere (storefront, awning, windows, banners, neighbouring shop signs)."
  ]
};

/* 이미지 만들기용 프롬프트. 원료 색과 트렌드 색을 #코드로 넣어요.
   scenario.packaging(팝업 외관일 때 같은 기획안의 패키징 설명)이 있으면 외관이 패키징과 이어지게 함께 넣어요. */
export function buildImagePrompt(scenario, cand, data, palette, brief) {
  const l = lineOf(cand), d = data?.DESIGN?.[l.herb] ? lineDesign(data.DESIGN, l.herb, l.purpose) : (l.design || {});
  const lead = KIND_LEAD[scenario?.kind] || ["Premium Korean herbal skincare product photo, clean and natural lighting."];
  const pack = str(scenario?.packaging);
  const out = [
    `Scene: ${stripBanned(scenario.image_prompt)}`,
    ...lead,
    ...briefLines(brief, l),
    ...(pack ? [`This line's packaging design (match it on the storefront): ${stripBanned(pack)}`] : []),
    ...productLine(l),
    REFERENCE_RULE,
    "The containers and boxes must have no logo, no text, no letters and no brand name on them (용기·상자에 로고·글자·브랜드명 없음).",
    `Container colors from the herb: body ${d.main}, cap ${d.cap}, liquid ${d.liquid}.`,
    ...(d.bg ? [`Background color matched to the container: ${d.bg}.`] : []),
    `Palette: any color in the full hex range ${PALETTE_RANGE.from}-${PALETTE_RANGE.to} (${PALETTE_RANGE.count.toLocaleString("en-US")} colors).`
  ];
  if (palette?.colors?.length) out.push(`트렌드 색 (trend palette accents): ${palette.colors.join(", ")}.`);
  return out.join("\n");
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

/* 지금 버전 기획안의 계절·원료·목적·타깃·콘셉트를 이미지 AI에게 알려요. 챗봇으로 방향을 바꾸면 새 버전 내용이 그대로 들어와요. */
function briefLines(brief, l) {
  if (!brief) return [];
  const p = brief.plan || {};
  const claims = (Array.isArray(p.key_claims) ? p.key_claims : []).map(str).filter(Boolean);
  const rows = [
    ["Season", brief.season], ["Key herb", l?.herb || brief.herb], ["Skin purpose", l?.purpose || brief.purpose],
    ["Target", p.target], ["Concept name", p.concept_name], ["Concept", p.concept], ["Key messages", claims.join(" / ")]
  ].filter(([, v]) => str(v));
  return rows.length ? ["Plan brief (this version — the design must express it; never write these words in the image):", ...rows.map(([k, v]) => `- ${k}: ${stripBanned(str(v))}`)] : [];
}

/* 다른 브랜드 레퍼런스 (연출 참고용, 로고·글자는 흐리게 가린 사진). 파일은 server/assets/references/ 에 있어요.
   우리 제품 샘플(유지할 대상)과 구분해서, 분위기·구조·소재 아이디어만 빌리라고 알려요. */
export const STYLE_REFS = {
  "제품 패키징": [
    { file: "packaging/bojagi-gift-box.jpg", note: "fabric wrapping cloth (bojagi) gift and an open paper box with tissue lining" },
    { file: "packaging/celadon-paper-box.jpg", note: "two-tier paper box in celadon tones with crumpled paper lining and a traditional print" },
    { file: "packaging/satin-pouch.jpg", note: "satin drawstring pouch with a contrasting ribbon" },
    { file: "packaging/folded-gift-box.jpg", note: "folded tent-shaped carton with a ribbon on a strong contrasting base box" },
    { file: "packaging/clear-box-knot-tassel.jpg", note: "clear gift case tied with a wide ribbon and a traditional knot tassel (maedeup)" },
    { file: "packaging/counter-display-stand.jpg", note: "tiered countertop display stand: stacked product cartons on top, a row of distinctive-shaped bottles below, all in one color family" }
  ],
  "오프라인 팝업 디자인": [
    { file: "popup/hanok-storefront.jpg", note: "hanok eaves and wooden posts framing a glass shop window" },
    { file: "popup/medicine-cabinet-booth.jpg", note: "booth built from wooden medicine-cabinet drawers and open shelves" },
    { file: "popup/store-plan-zones.jpg", note: "floor plan split into display, tester (try-on) and counter zones" },
    { file: "popup/iso-booth-display.jpg", note: "booth with a texture-testing table and display shelves" },
    { file: "popup/facade-wrap.jpg", note: "storefront facade wrapped in the product's colors and imagery" },
    { file: "popup/iso-lounge-diorama.jpg", note: "one-color themed lounge with oversized products and props around a texture-testing table" },
    { file: "popup/iso-lab-zones.jpg", note: "store divided into small zones with a guided visitor path" },
    { file: "popup/iso-counter-display.jpg", note: "tiled display counter, wall shelves and a round center stand for the hero product" },
    { file: "popup/green-house-facade.jpg", note: "house-shaped facade with big windows showing a soft pastel interior" }
  ]
};
export const STYLE_REF_COUNT = 3;

/* 기획안마다 고르는 레퍼런스를 바꿔서(seed = 기획안 id) 모든 기획안이 같은 디자인이 되지 않게 해요. 같은 기획안은 늘 같은 묶음이에요. */
export function styleRefsFor(kind, seed = "") {
  const list = STYLE_REFS[kind] || [];
  if (list.length <= STYLE_REF_COUNT) return list;
  let h = 0;
  for (const ch of String(seed)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return Array.from({ length: STYLE_REF_COUNT }, (_, i) => list[(h + i) % list.length]);
}

/* 이미지 AI에게 사진마다 붙이는 설명. 우리 제품은 '유지할 대상', 다른 브랜드는 '연출 참고'로 나눠요. */
export function productRefLabel(file) {
  const t = Object.keys(SAMPLE).find(k => SAMPLE[k].replace(/\.png$/, "-nologo.png") === file);
  return `[OUR PRODUCT — KEEP] Our ${PRODUCT_EN[t] || "container"} sample. Keep this exact container shape, proportions and cap in the image (recolor only as instructed).`;
}
export function styleRefLabel(ref) {
  return `[STYLE REFERENCE ONLY — another brand] ${ref.note}. Borrow only the general mood, structure or material idea and adapt it to our concept. Do NOT copy its logo, text, pattern artwork or signature design, and do not draw its products.`;
}
export const REFERENCE_RULE = "Reference images are labeled: [OUR PRODUCT — KEEP] are our own containers to reproduce; [STYLE REFERENCE ONLY] are other brands for inspiration only and must not appear or be copied.";

/* 용기 샘플 파일 이름: 제품 종류별 하나씩. 전용 사진이 없는 클렌저·아이크림·패드는 비슷한 용기 사진(SAMPLE_AS)을 써요 */
export function sampleFilesFor(cand) {
  const types = typesOf(lineOf(cand));
  // 로고를 지운 사진(scripts/remove-logos.py)을 넘겨서 AI가 샘플 로고를 따라 그리지 않게 해요
  return [...new Set(types.map(t => SAMPLE[sampleType(t)]).filter(Boolean))].map(f => f.replace(/\.png$/, "-nologo.png"));
}
