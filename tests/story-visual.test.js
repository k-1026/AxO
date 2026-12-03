/* 스토리 비주얼 에이전트 (제품 샘플 → 패키징 → 팝업) 모의 테스트.
   실제 네트워크·Supabase·Cloudflare 에 접근하지 않아요: fetch 를 막고, 저장소·이미지 생성은 메모리 가짜를 써요. */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import * as fallback from "../src/data/fallback.js";
import { lineDesign, facadeColor, FACADE_MAX } from "../src/core/palette.js";
import { realHeight } from "../src/config/rules.js";
import { productPrompt, PRODUCT_SHAPE, packagingPrompt, popupPrompt } from "../server/visuals/story-prompt.js";
import { cutoutProducts, CutoutError } from "../server/visuals/cutout.js";
import { normalizeCrops, specFor, pickPackagingMode, findSurface, compositeProducts, spotSpecs, shelfSpecs, CLEAR, groundLineBelow, GROUND, placementZone } from "../server/visuals/composite.js";
import { drawGuide, guideOf, packagingCavityGuide } from "../server/visuals/layout-guide.js";
import { storyImages, storyPath, parseStoryPath } from "../server/visuals/story-agent.js";
import { decodePng, decodeImage, encodePng } from "../server/visuals/png.js";
import { CloudflareImageError } from "../server/llm/cloudflare.js";
import planVisual from "../server/routes/plan-visual.js";
import planGet from "../server/routes/plan-get.js";
import { sampleImage, samplePng, SAMPLE_RECTS, productPng, TWO_IN_ONE, guideBackground, memoryStoryStore, solid } from "./helpers/story.js";
import { processQueue } from "../server/visuals/image-queue.js";
import { OVER_BUDGET_QUEUED } from "../server/visuals/story-agent.js";
import { readFileSync } from "node:fs";

const CONTENT = {
  season: "여름", herb: "어성초", purpose: "모공·피지",
  plan: {
    concept_name: "어성초 산뜻 정돈 라인", concept: "땀과 피지로 번들거리는 여름 피부를 가볍게 정돈하는 기초 라인",
    target: "오후마다 번들거림이 올라오는 20대 후반 직장인", key_claims: ["산뜻하게 마무리돼요"],
    products: [{ type: "toner", name: "토너", ml: 200 }, { type: "cream", name: "젤 크림", ml: 50 }, { type: "mist", name: "미스트", ml: 100 }]
  },
  designs: [{ kind: "제품 패키징", title: "초록 상자", description: "잎색 무지 단상자 구성" }, { kind: "오프라인 팝업 디자인", title: "팝업", description: "상자를 쌓은 정면 매장" }]
};
const ENV = { IMAGE_ENGINE: "cloudflare", CLOUDFLARE_IMAGE_ENABLED: "true", CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef", CLOUDFLARE_API_TOKEN: "cf-secret" };
const COLORS = lineDesign(fallback.DESIGN, "어성초", "모공·피지");

let realFetch;
beforeAll(() => { realFetch = globalThis.fetch; globalThis.fetch = vi.fn(async () => { throw new Error("테스트에서 실제 네트워크 금지"); }); });
afterAll(() => { globalThis.fetch = realFetch; });

/* 가짜 Cloudflare: 512×1024 → 제품 1개 원본, 1920×1440 → 패키징 안내 그림 배경, 1440×1920 → 팝업 안내 그림 배경 */
const fakeGenerate = (product = productPng()) => vi.fn(async ({ width, height }) => {
  if (width === 512) return { bytes: product };
  if (width === 1920) return { bytes: guideBackground("packaging", pickPackagingMode("p1:0")) };
  return { bytes: guideBackground("popup") };
});
function setup({ env = ENV, generate = fakeGenerate(), budget, content = CONTENT } = {}) {
  const store = memoryStoryStore({ budget, content: structuredClone(content) });
  const deps = { store, now: () => Date.now(), loadData: async () => fallback, generateImage: generate, editImage: vi.fn(async () => { throw new Error("다른 모델로 바꾸면 안 돼요"); }) };
  const call = body => planVisual({ plan_id: "p1", version_no: 1, ...body }, { token: "t", env, deps });
  return { store, deps, call };
}
const status = async p => { try { await p; return null; } catch (e) { return e.status; } };

describe("지시문: 기획안 내용만 · 원료색 · 글자 없음", () => {
  it("제품 샘플(제품 1개): 콘셉트·타깃·그 제품과 원료색만, 핵심 문구·계절 없음, 흰 배경, 흰색·투명 용기 금지, 라벨 없음", () => {
    const t = productPrompt({ plan: CONTENT.plan, product: CONTENT.plan.products[1], colors: COLORS });
    expect(t).toContain(CONTENT.plan.concept_name);
    expect(t).toContain(CONTENT.plan.target);
    expect(t).toContain("ONE single skincare product: " + PRODUCT_SHAPE.cream);
    expect(t).toContain('"product":{"type":"cream","ml":50}');
    expect(t).not.toContain("toner");
    for (const k of ["cap", "main", "liquid"]) expect(t).toContain(COLORS[k]);
    expect(t).not.toContain(CONTENT.plan.key_claims[0]);
    expect(t).not.toMatch(/"season"|"key_claims"/);
    expect(t).toContain("solid pure white");
    expect(t).toMatch(/must not be pure white and must not be fully clear glass/);
    expect(t).toMatch(/no label/);
    expect(t).not.toMatch(/hanji/i);
  });
  it("제품 샘플 모양 문장: 9종 모두 있고, 무엇이 없는지도 적어요 (HSJ 12/3 §35.2)", () => {
    expect(Object.keys(PRODUCT_SHAPE).sort()).toEqual(["cleanser", "cream", "eye", "lotion", "mask", "mist", "pad", "serum", "toner"]);
    for (const v of Object.values(PRODUCT_SHAPE)) expect(v).toMatch(/ — no /);
  });
  it("6종 시험 뒤 HSJ 결정 (12/3): 클렌저 광택 뚜껑 · 크림 봉긋한 둥근 뚜껑 · 마스크 강조색 파우치 · 아이 뚜껑이 바닥에 닿은 튜브·얇고 길쭉한 토출구", () => {
    expect(PRODUCT_SHAPE.cleanser).toMatch(/same glossy finish as the caps of the other products/);
    expect(PRODUCT_SHAPE.cream).toMatch(/top swells upward into a gentle, plump dome/); expect(PRODUCT_SHAPE.cream).toMatch(/not flat/);
    expect(PRODUCT_SHAPE.eye).toMatch(/at the BOTTOM the tube narrows into a thin, elongated nozzle/); expect(PRODUCT_SHAPE.eye).toMatch(/nothing points upward/); expect(PRODUCT_SHAPE.eye).toMatch(/one fifth of the tube's height/);
    expect(PRODUCT_SHAPE.mask).toMatch(/whole pouch is colored in this line's accent color/);
    expect(PRODUCT_SHAPE.eye).toMatch(/cap rests on the floor/);
    expect(PRODUCT_SHAPE.eye).not.toMatch(/pointed/);
  });
  it("패키징·팝업: 제품을 그리지 않고, 간판·책·가격표 등 글자 요소를 빼고, 기획안 디자인 설명을 데이터로", () => {
    const pk = packagingPrompt({ spec: specFor("packaging", "inside"), plan: CONTENT.plan, colors: COLORS, design: CONTENT.designs[0] });
    const pp = popupPrompt({ spec: specFor("popup"), plan: CONTENT.plan, colors: COLORS, design: CONTENT.designs[1], packaging: CONTENT.designs[0].description });
    for (const t of [pk, pp]) {
      if (t === pp) expect(t).toMatch(/NO cosmetic products anywhere in the store/);
      expect(t).toMatch(/signboards/); expect(t).toMatch(/newspapers/); expect(t).toMatch(/price tags/); expect(t).toMatch(/receipts/);
      expect(t).toContain(COLORS.cap);
      expect(t).toMatch(/LAYOUT GUIDE/);
      expect(t).not.toContain(CONTENT.plan.key_claims[0]);
    }
    expect(pk).toContain(CONTENT.designs[0].description);
    expect(pp).toContain(CONTENT.designs[1].description);
    expect(pp).toContain(CONTENT.designs[0].description); // 패키징과 이어지게
    // 패키징 방법 A + P1·P2 (HSJ 12/3, R1·R2·R3): 맨 앞에 개수 · 제품 샘플(input_image_0) + 칸 안내 그림(input_image_1) · 긍정 문장
    expect(pk.startsWith("A wide landscape photograph of ONE open premium skincare gift box seen from slightly above, holding exactly three products — one product standing in each of its three fitted cavities.")).toBe(true);
    expect(pk).toMatch(/The first image \(input_image_0\) shows this line's real products/); expect(pk).toMatch(/The second image \(input_image_1\) is a LAYOUT GUIDE/);
    expect(pk).toMatch(/exactly as many recesses as products/); expect(pk).toMatch(/exactly three recesses in a single row/); expect(pk).toMatch(/every recess holds its product/);
    const pk2 = packagingPrompt({ plan: { ...CONTENT.plan, products: CONTENT.plan.products.slice(0, 2) }, colors: COLORS, design: CONTENT.designs[0] });
    expect(pk2).toMatch(/holding exactly two products/); expect(pk2).toMatch(/exactly two recesses/);
    // HSJ 12/3 결정 그대로: 칸은 제품 모양 하나씩 · 뚜껑은 상자에 붙은 하나 · 상자 전체가 화면 안
    expect(pk).toMatch(/each ONE clean recess shaped to its own product/);
    expect(pk).toMatch(/ONE lid, hinged to the back of the box and lifted open behind it/);
    expect(pk).toMatch(/The whole box, including its open lid, sits fully inside the frame with a comfortable margin/);
    expect(pk).toMatch(/leaf shadows/); expect(pk).toMatch(/The products are the hero/);
    expect(pk).not.toMatch(/composited|Do not draw any cosmetic products/);
    // R2: 글자 규칙 밖의 금지 문장은 줄였어요
    expect(pk).not.toMatch(/no doubled|no separate loose lid|nothing of the box is cut off|no empty cavities/);
    const pkLines = pk.split("\n");
    expect(pkLines.slice(0, -1).join(" ").replace(/#[0-9A-F]{6}/gi, "").replace(/input_image_\d/g, "")).not.toMatch(/\d/);
    // 15차 (HSJ 12/2): 지시문 속 숫자 없음 (크기·위치는 안내 그림에만). JSON 데이터·색 코드·입력 이미지 이름만 예외
    const lines = pp.split("\n");
    const body = lines.slice(0, -1).join(" ").replace(/#[0-9A-F]{6}/gi, "").replace("input_image_0", "");
    expect(body).not.toMatch(/\d/);
    expect(lines.at(-1)).not.toMatch(/"ml"/);
    // 맨 앞: 팝업이 주인공, 가까이서 찍음, 화면 폭을 거의 다 채움
    expect(pp.startsWith("A tall portrait photograph. A close-up front view of ONE single-story pop-up shop.")).toBe(true);
    expect(pp).toMatch(/hero of the image and fills almost the entire width of the frame/); expect(pp).toMatch(/Shot from close range/);
    // 이웃은 한 단락: 양끝 좁게, 팝업과 같은 1층 높이, 약전골목 느낌의 오래된 현대식 건물, 간판 없음, 지붕선 위는 하늘만
    expect(pp).toMatch(/only narrow slivers of the neighboring shops peek in at the very left and right edges/);
    expect(pp).toMatch(/SINGLE-STORY too, exactly the same height as the pop-up, with flat concrete roof edges/); expect(pp).toMatch(/old, plain modern-era Korean shop buildings that feel like Daegu's Yakjeon-golmok/);
    expect(pp).toMatch(/ONLY open sky: no upper floors, no buildings behind/);
    // 16차 (HSJ 12/2): 지붕 위엔 아무것도 없음 · 이웃은 칠이 벗겨지고 빛바랜 오래된 외벽
    expect(pp).toMatch(/NOTHING at all on its roof — no air conditioner units/); expect(pp).toMatch(/peeling paint, weathered and not new or freshly painted/);
    // P4·P5 (HSJ 12/3, R1·R2): 이웃 문단은 주인공 바로 다음 (앞쪽), 지시문은 짧게
    expect(pp.split("\n")[1].startsWith("Neighbors:")).toBe(true);
    expect(pp.length).toBeLessThan(6000);
    // L2·L3 (HSJ 12/3): 밝기 문단은 이웃 바로 다음 · 실내는 밝은 크림 + 가장 연한 내용물 색 · L1(주인공 문단의 환한 실내 문장)은 뺌
    expect(pp).not.toMatch(/brightly lit interior glows/);
    expect(pp.split("\n")[2].startsWith("The interior is BRIGHT, high-key and airy: it is the brightest part of the whole image")).toBe(true);
    expect(pp).toMatch(/light every corner evenly/); expect(pp).toMatch(/warm light strips glowing under every shelf/);
    expect(pp).toContain(`Interior walls, shelves and ceiling: bright warm cream and ${COLORS.liquid}; ${COLORS.main} only on small areas such as the floor platform`);
    expect(pp).not.toMatch(/herb sacks|timber post|brown brick|two-story|LOW-RISE street/);
    // 정면 고정 · 현대식 매장 · 팝업 지붕 기와 금지
    expect(pp).toMatch(/no three-quarter angle/); expect(pp).toMatch(/MOST IMPORTANT/); expect(pp).toMatch(/twenties and thirties/);
    expect(pp).toMatch(/no roof tiles of any kind on top of it/); expect(pp).toMatch(/No hanok/);
    expect(pp).toMatch(/SAME concept color family as this line's product sample, packaging and props/);
    expect(pp).toMatch(/Exterior walls and fascia: #[0-9A-F]{6}, a calm muted tint that is clearly colored, not white/);
    // 매장 안: 밝은 크림 붙박이 조명 선반, 철제 랙 금지, 제품 없이 상자·봉투·오브제
    expect(pp).toMatch(/The interior is BRIGHT, high-key and airy/); expect(pp).toMatch(/shelves are BUILT-IN, seamless wall units with warm light strips/); expect(pp).toMatch(/no metal racks/);
    expect(pp).toMatch(/NO cosmetic products anywhere in the store/); expect(pp).toMatch(/styled ONLY with this line's packaging and concept objects/);
    expect(pp).toMatch(/TOP PRIORITY among the no-text rules: every box, carton and gift box/);
    expect(pp).not.toMatch(/counter/i); expect(pp).toMatch(/The store is DEEP/);
    expect(pp).toMatch(/No people anywhere in the image/); expect(pp).toMatch(/hang tags/); expect(pp).toMatch(/blank fascia/);
    expect(pp).toMatch(/raised floor platform/); expect(pp).toMatch(/No screens, no monitors, no oversized product sculptures/);
    expect(spotSpecs()).toHaveLength(0); expect(shelfSpecs()).toHaveLength(2);
  });
});

describe("팝업 진열대 찾기·빈자리 (HSJ 12/2 4단계 결과)", () => {
  const spec = specFor("popup");
  const paint = (img, x0, y0, x1, y1, v) => {
    for (let y = Math.round(y0 * img.height); y < Math.round(y1 * img.height); y++) for (let x = Math.round(x0 * img.width); x < Math.round(x1 * img.width); x++) {
      const i = (y * img.width + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
    }
  };
  const box = (w, h, c) => { const d = new Uint8Array(w * h * 4); for (let i = 0; i < d.length; i += 4) { d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; } return { width: w, height: h, data: d }; };
  // 안내 그림의 카운터 자리 (모서리 E, 가로 X0~X1)에 맞춰 칠해요
  const { y: E, x0: X0, x1: X1 } = spec.guideEdge, N = shelfSpecs()[0].guideEdge;
  const groove = (img, y, v = 130) => {
    for (let r = y; r < y + 3; r++) for (let x = Math.round(X0 * spec.width); x < Math.round(X1 * spec.width); x++) { const i = (r * spec.width + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; }
  };
  it("앞 모서리가 가는 홈으로만 보이면 그 아래 판 경계가 아니라 홈 위에 세워요", () => {
    const img = drawGuide(spec, guideOf("popup"));
    // 4단계 1차처럼: 뒤 벽·윗면·앞면 위쪽이 모두 비슷하게 밝고 (밝기 차 없음), 앞 모서리는 3px 어두운 홈, 그 아래(74%)에 어두운 판 경계
    paint(img, X0 - 0.1, E - 0.1, X1 + 0.1, E - 0.01, 240); // 찾는 범위 밖까지 밝은 뒤 벽
    paint(img, X0, E - 0.01, X1, E + 0.04, 236);
    const yLip = Math.round((E - 0.01) * spec.height) + 20;
    groove(img, yLip);
    const s = findSurface(img, spec);
    expect(s.lip).toBe(true);
    expect(Math.abs(s.y - yLip)).toBeLessThanOrEqual(2);
    expect(findSurface(img, { ...spec, preferTop: false }).y).toBeGreaterThan(yLip + 50); // 예전 방법은 아래 판 경계를 골랐어요
  });
  it("눈높이 진열대(위 어두움 → 아래 밝음 윤곽)는 그 선에 세우고, 그 아래 뚜껑 이음새 홈은 고르지 않아요", () => {
    const img = drawGuide(spec, guideOf("popup"));
    const top = E - 0.015; // 안내 그림 카운터 윗면 시작
    paint(img, X0, 0.6, X1, top, 145); // 카운터 뒤 어두운 배경 (안내 그림의 뒷카운터는 밝아서, 아래 선반 판부터 따로 칠해요)
    paint(img, X0, top, X1, E + 0.09, 236); // 카운터 전체 밝게 (윗면 안 보임): 윤곽 = top
    groove(img, Math.round(top * spec.height) + 30);
    const s = findSurface(img, spec);
    expect(Math.abs(s.y - Math.round(top * spec.height))).toBeLessThanOrEqual(2);
    expect(s.lip).toBeUndefined();
  });
  it("팝업 안내 그림: 팝업 칸은 콘셉트 색, 도로·이웃은 회색, 진열면 높이는 색과 상관없이 같아요", () => {
    const gray = drawGuide(spec, guideOf("popup")), tinted = drawGuide(spec, guideOf("popup"), COLORS);
    const px = (img, x, y) => [...img.data.slice((Math.round(y * img.height) * img.width + Math.round(x * img.width)) * 4, (Math.round(y * img.height) * img.width + Math.round(x * img.width)) * 4 + 3)];
    const [r, g, b] = px(tinted, 0.18, 0.5); // 팝업 정면 벽
    expect(g).toBeGreaterThan(b); expect(new Set([r, g, b]).size).toBeGreaterThan(1);
    const road = px(tinted, 0.5, 0.95); expect(new Set(road).size).toBe(1);
    expect(findSurface(tinted, spec).y).toBe(findSurface(gray, spec).y);
  });
  it("카운터 윗면이 보이면 뒤 모서리가 아니라 앞 모서리에 세워요 (안내 그림 그대로)", () => {
    const s = findSurface(drawGuide(spec, guideOf("popup")), spec);
    expect(Math.abs(s.y - Math.round(spec.surface * spec.height))).toBeLessThanOrEqual(2);
  });
  it("제품 자리에 소품이 있으면 옆 빈 곳으로 옮기고, 빈 곳이 없는 선반은 건너뛰어요", () => {
    const img = drawGuide(spec, guideOf("popup"));
    // 카운터 가운데에 줄무늬 소품 (양옆은 비어 있음)
    const XC = (X0 + X1) / 2;
    for (let k = 0; k < 6; k++) paint(img, XC - 0.024 + k * 0.008, E - 0.06, XC - 0.02 + k * 0.008, E - 0.005, k % 2 ? 60 : 250); // 카운터 가운데(제품 자리)에 소품
    const crops = [box(40, 120, [90, 160, 110]), box(60, 60, [90, 160, 110])];
    const r = compositeProducts(img, crops, spec);
    expect(r.clear.shift).not.toBe(0);
    expect(r.clear.score).toBeLessThanOrEqual(CLEAR.max);
    // 벽감 전체를 줄무늬로 덮으면 그 자리는 busy 로 멈춰요
    const niche = shelfSpecs()[0];
    expect(niche.relScale).toBe(0.6);
    for (let k = 0; k * 0.004 < N.x1 - N.x0; k++) paint(img, N.x0 + k * 0.004, N.y - 0.06, N.x0 + 0.002 + k * 0.004, N.y - 0.005, k % 2 ? 60 : 250); // 선반 전체를 덮음
    expect(() => compositeProducts(img, crops, niche)).toThrow(/빈 곳을 찾지 못했어요/);
  });
  it("카운터가 없어 매장 바닥 앞 모서리가 잡히면 (바로 아래 화면 폭 전체 줄) 제품을 바닥에 놓지 않고 다시 만들기로 멈춰요 (7차 결과)", () => {
    const crops = [box(40, 120, [90, 160, 110]), box(60, 60, [90, 160, 110])];
    const ok = drawGuide(spec, guideOf("popup"));
    expect(groundLineBelow(ok, findSurface(ok, spec))).toBeNull(); // 안내 그림: 문턱은 카운터보다 한참 아래 (10%)
    expect(() => compositeProducts(ok, crops, spec)).not.toThrow();
    // 7차처럼: 가운데 카운터 없이 빈 매장 → 바닥 앞 모서리 바로 아래(1.5%)에 화면 폭 전체 인도 줄. 위쪽에서 다시 찾아도 카운터가 없어요
    const bad = drawGuide(spec, guideOf("popup"));
    paint(bad, 0.21, 0.44, 0.79, E, 200); // 빈 매장 안 (선반·카운터 없음)
    paint(bad, 0.21, E, 0.79, E + 0.015, 236); // 바닥 앞쪽
    paint(bad, 0, E + 0.015, 1, E + 0.04, 90); // 인도·연석 줄
    const g = groundLineBelow(bad, findSurface(bad, spec));
    expect(g.coverage).toBeGreaterThanOrEqual(GROUND.cover);
    expect(() => compositeProducts(bad, crops, spec)).toThrow(expect.objectContaining({ code: "no_counter" }));
    // 줄이 팝업 폭에만 있으면(문턱·카운터 아래 판) 카운터로 봐요
    const inner = drawGuide(spec, guideOf("popup"));
    paint(inner, 0.21, E + 0.03, 0.79, E + 0.05, 90);
    expect(groundLineBelow(inner, findSurface(inner, spec))).toBeNull();
    // 뒷벽 선반은 이 확인을 하지 않아요 (선반 아래엔 원래 카운터·바닥이 가까이 있어요)
    expect(shelfSpecs().every(sp => !sp.counterCheck)).toBe(true);
  });
  it("모델이 매장 전체를 위로 올려 그려 카운터가 찾는 범위 위에 있으면, 바닥 모서리 대신 위쪽에서 카운터를 다시 찾아 세워요 (8차 결과)", () => {
    const crops = [box(40, 120, [90, 160, 110]), box(60, 60, [90, 160, 110])];
    const g = drawGuide(spec, guideOf("popup")), up = Math.round(0.07 * spec.height), W = spec.width;
    // 그림 전체를 7% 위로 (8차: 카운터 1277 → 1143), 아래 빈 줄은 길
    g.data.copyWithin(0, up * W * 4); paint(g, 0, 1 - 0.07, 1, 1, 112);
    const r = compositeProducts(g, crops, spec);
    expect(Math.abs(r.surface.y - (Math.round(E * spec.height) - up))).toBeLessThanOrEqual(2);
    expect(r.warnings.join(" ")).toMatch(/위쪽에서 다시 찾았어요/);
    // 검수도 같은 자리를 다시 계산해요
    const v = placementZone(g, spec);
    expect(v.surface.y).toBe(r.surface.y); expect(v.research.from).toBeGreaterThan(v.research.to);
  });
});

describe("제품 오려 내기", () => {
  it("바닥 그림자로 이어진 제품도 왼쪽부터 3개로 나누고, 제품 픽셀은 원본 그대로", () => {
    const img = sampleImage();
    const r = cutoutProducts(img, 3);
    expect(r.bg).toBe("#FFFFFF");
    r.parts.forEach((p, i) => {
      const [x0, y0, x1, y1, c] = SAMPLE_RECTS[i];
      expect(p.box).toEqual([x0, y0, x1 - x0, y1 - y0]);
      const mid = ((p.crop.height >> 1) * p.crop.width + (p.crop.width >> 1)) * 4;
      expect([...p.crop.data.slice(mid, mid + 4)]).toEqual([...c, 255]);
    });
  });
  it("제품 바닥의 무채색 그림자는 지우고, 색 있는 제품 픽셀은 그대로", () => {
    const img = sampleImage();
    const [x0, , x1, y1] = SAMPLE_RECTS[0];
    // 첫 제품 바닥 2줄을 옅은 회색 그림자로 (바깥과 이어짐)
    for (let y = y1 - 2; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * img.width + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 200; }
    const p = cutoutProducts(img, 3).parts[0], c = p.crop;
    const at = (x, y) => c.data[(y * c.width + x) * 4 + 3];
    const by = p.box[1] - Math.max(0, p.box[1] - 2); // 잘라 낸 그림 안 제품 시작 줄
    expect(at(c.width >> 1, by + p.box[3] - 1)).toBe(0); // 회색 그림자 줄 → 투명
    expect(at(c.width >> 1, by + (p.box[3] >> 1))).toBe(255); // 제품 가운데 → 그대로
  });
  it("개수가 다르면 쓰지 않아요 (CutoutError count)", () => {
    expect(() => cutoutProducts(sampleImage(), 2)).toThrow(CutoutError);
    try { cutoutProducts(sampleImage(SAMPLE_RECTS.slice(0, 2)), 3); } catch (e) { expect(e.code).toBe("count"); }
  });
  it("배경이 단색이 아니면 no_background", () => {
    const img = solid(400, 400, [255, 255, 255]);
    for (let i = 0; i < img.data.length; i += 4) { const v = (i / 4) % 400 < 200 ? 255 : 120; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; }
    try { cutoutProducts(img, 1); throw new Error("x"); } catch (e) { expect(e.code).toBe("no_background"); }
  });
  it("제품끼리 크기는 용량별 실제 높이 비율로 줄이기만", () => {
    const crops = [solid(100, 400, [1, 2, 3]), solid(100, 400, [1, 2, 3]), solid(100, 400, [1, 2, 3])];
    const hs = [realHeight("toner", 200), realHeight("cream", 50), realHeight("mist", 100)];
    const out = normalizeCrops(crops, hs);
    expect(out[0].height).toBe(400);
    expect(out[1].height).toBe(Math.round(400 * hs[1] / hs[0]));
    expect(out.every((c, i) => c.height <= crops[i].height && c.width <= crops[i].width)).toBe(true);
  });
});

describe("저장 경로 · 화면에 보일 이미지", () => {
  it("같은 제품 샘플 표시의 패키징·팝업만 보여요", () => {
    const a = storyPath("u", "p", 1, 0, "aaaaaaaa", 0), b = storyPath("u", "p", 1, 1, "aaaaaaaa", 0), c = storyPath("u", "p", 1, 2, "bbbbbbbb", 0);
    expect(parseStoryPath(b)).toEqual({ idx: 1, tag: "aaaaaaaa", attempt: 0 });
    expect(storyImages([{ idx: 0, path: a }, { idx: 1, path: b }, { idx: 2, path: c }])).toEqual({ 0: a, 1: b });
    expect(storyImages([{ idx: 0, path: "u/p/1-0.png" }])).toBeNull(); // 예전 형식
  });
});

describe("/api/plan-visual 전체 흐름", { timeout: 60000 }, () => {
  it("스위치가 꺼져 있으면(키가 있어도) 503, 아무것도 읽거나 만들지 않아요", async () => {
    const t = setup({ env: { ...ENV, CLOUDFLARE_IMAGE_ENABLED: "false" } });
    expect(await status(t.call({ idx: 0 }))).toBe(503);
    expect(t.deps.generateImage).not.toHaveBeenCalled();
    const t2 = setup({ env: { IMAGE_ENGINE: "cloudflare", CLOUDFLARE_IMAGE_ENABLED: "true" } });
    expect(await status(t2.call({ idx: 0 }))).toBe(503);
  });

  it("제품 샘플 없이 패키징을 요청하면 409, 호출·예약 없음", async () => {
    const t = setup();
    expect(await status(t.call({ idx: 1 }))).toBe(409);
    expect(t.deps.generateImage).not.toHaveBeenCalled();
    expect(t.store.jobs).toHaveLength(0);
  });

  it("샘플(제품당 1장) → 패키징 → 팝업: 크기 그대로, 샘플 제품 수만큼·배경 각 1회, 다른 모델로 바꾸지 않음", async () => {
    const t = setup();
    const r0 = await t.call({ idx: 0 });
    const sampleReqs = t.deps.generateImage.mock.calls.slice(0, 3).map(c => c[0]);
    for (const q of sampleReqs) expect([q.width, q.height, q.images.length]).toEqual([512, 1024, 0]);
    expect(new Set(sampleReqs.map(q => q.seed)).size).toBe(1); // 같은 시도 제품끼리 같은 seed
    expect(Number.isInteger(sampleReqs[0].seed)).toBe(true);
    sampleReqs.forEach((q, i) => expect(q.prompt).toContain(PRODUCT_SHAPE[CONTENT.plan.products[i].type]));
    expect(r0.url).toMatch(/1-0-story-[0-9a-f]{8}-a0\.png$/);
    const sample = t.store.jobs.find(j => j.idx === 0);
    expect(sample.state).toBe("done");
    expect(sample.estimated_neurons).toBeCloseTo(52.1 * 3, 2);
    expect(sample.checks.raw).toEqual([1, 2, 3].map(n => `u1/p1/jobs/${sample.id}-raw-${n}.png`));
    expect(sample.checks.cutouts.map(c => c.type)).toEqual(["toner", "cream", "mist"]);
    const scene = decodePng(t.store.files.get(sample.output_path));
    expect([scene.width, scene.height]).toEqual([1024, 1024]);
    const bg = [1, 3, 5].map(i => parseInt(COLORS.bg.slice(i, i + 2), 16));
    expect([...scene.data.slice(0, 3)]).toEqual(bg); // 콘셉트 색 배경

    const r1 = await t.call({ idx: 1 });
    let req = t.deps.generateImage.mock.calls[3][0];
    expect([req.width, req.height, req.images.length]).toEqual([1920, 1440, 2]); // 제품 샘플 참고 사진 + 칸 안내 그림 (HSJ 12/3 방법 A · P1)
    expect(req.images.map(i => i.name)).toEqual(["product-sample.png", "layout-guide.png"]);
    expect(req.prompt).not.toContain("solid pure white");
    const pack = t.store.jobs.find(j => j.idx === 1);
    expect(pack.state).toBe("done");
    expect(pack.checks.products_composited).toBe(false); expect(pack.checks.mode).toBe("reference");
    expect(pack.checks.sample).toBe(parseStoryPath(sample.output_path).tag);
    expect(decodeImage(t.store.files.get(pack.output_path)).width).toBe(1920);

    const r2 = await t.call({ idx: 2 });
    req = t.deps.generateImage.mock.calls[4][0];
    expect([req.width, req.height]).toEqual([1440, 1920]);
    const pop = t.store.jobs.find(j => j.idx === 2);
    expect(pop.state).toBe("done");
    // 14차 (HSJ 12/2): 팝업은 제품을 합성하지 않고 받은 배경 그대로
    expect(pop.checks.products_composited).toBe(false);
    expect([r1.url, r2.url].every(u => u.includes(`-story-${pack.checks.sample}-`))).toBe(true);
    expect(t.deps.generateImage).toHaveBeenCalledTimes(5);
    expect(t.deps.editImage).not.toHaveBeenCalled();
    expect(r2.usage.estimated_neurons).toBeGreaterThan(0);

    // 이미 있으면 다시 만들지 않아요
    await t.call({ idx: 1 });
    expect(t.deps.generateImage).toHaveBeenCalledTimes(5);

    // 화면: 스토리 형식, 3장
    const g = await planGet({ plan_id: "p1" }, { token: "t", env: ENV, deps: t.deps });
    expect(g.image_layout).toBe("story");
    expect(g.visual_on).toBe(true);
    expect(g.image_urls.every(Boolean)).toBe(true);

    // 제품 샘플을 다시 만들면 예전 패키징·팝업은 숨겨져요
    await t.call({ idx: 0, regenerate: true });
    expect(t.deps.generateImage.mock.calls[5][0].seed).not.toBe(sampleReqs[0].seed); // 시도가 바뀌면 seed 도 바뀜
    const g2 = await planGet({ plan_id: "p1" }, { token: "t", env: ENV, deps: t.deps });
    // 같은 가짜 샘플이라 오려 낸 제품 해시가 같아 표시도 같아요 → 그대로 보여요. 다른 샘플이면 숨겨지는 건 storyImages 테스트에서 확인.
    expect(g2.image_urls[0]).toMatch(/-a1\.png$/);
  });

  it("팝업은 제품을 합성하지 않고 받은 배경을 그대로 제공 (14차, HSJ 12/2)", async () => {
    const plain = encodePng({ width: 1440, height: 1920, data: new Uint8ClampedArray(1440 * 1920 * 4).fill(230) });
    const gen = vi.fn(async ({ width }) => width === 512 ? { bytes: productPng() } : width === 1920 ? { bytes: guideBackground("packaging", pickPackagingMode("p1:0")) } : { bytes: plain });
    const t = setup({ generate: gen });
    await t.call({ idx: 0 }); await t.call({ idx: 1 });
    const r2 = await t.call({ idx: 2 });
    const pop = t.store.jobs.find(j => j.idx === 2);
    expect(pop.state).toBe("done");
    expect(pop.checks.products_composited).toBe(false);
    expect(r2.warnings).toEqual([]);
    const out = decodeImage(t.store.files.get(pop.output_path));
    expect([out.width, out.height]).toEqual([1440, 1920]);
    expect(out.data.every(v => v === 230)).toBe(true); // 받은 배경 그대로, 제품 픽셀 없음
    expect(gen).toHaveBeenCalledTimes(5);
  });

  it("제품 1개 원본에 제품이 2개면 '쓸 수 없는 이미지' (422), 자동 재시도 없음 → 다시 만들기는 새 시도", async () => {
    const gen = fakeGenerate(productPng(TWO_IN_ONE));
    const t = setup({ generate: gen });
    expect(await status(t.call({ idx: 0 }))).toBe(422);
    expect(gen).toHaveBeenCalledTimes(3);
    expect(t.store.jobs[0].state).toBe("unusable");
    expect(await status(t.call({ idx: 0 }))).toBe(409); // 그냥 다시 누르면 멈춤
    expect(gen).toHaveBeenCalledTimes(3);
    expect(await status(t.call({ idx: 0, regenerate: true }))).toBe(422);
    expect(t.store.jobs.map(j => j.attempt)).toEqual([0, 1]);
  });

  it("Cloudflare 오류는 실패로 기록하고 다시 부르지 않아요 · 시간 초과는 '결과 불확실'", async () => {
    const t = setup({ generate: vi.fn(async () => { throw new CloudflareImageError("한도", "quota", { status: 429, sent: true }); }) });
    expect(await status(t.call({ idx: 0 }))).toBe(429);
    expect(t.store.jobs[0].state).toBe("failed");
    const t2 = setup({ generate: vi.fn(async () => { throw new CloudflareImageError("느림", "timeout", { sent: true }); }) });
    expect(await status(t2.call({ idx: 0 }))).toBe(504);
    expect(t2.store.jobs[0].state).toBe("uncertain");
    expect(t2.deps.generateImage).toHaveBeenCalledTimes(3); // 제품 3개 동시 요청, 다시 부르지 않음
  });

  it("제품 하나만 실패해도 그 시도 전체가 실패 · 결과 불확실이 섞이면 '결과 불확실'", async () => {
    let n = 0;
    const t = setup({ generate: vi.fn(async ({ width }) => { if (width === 512 && n++ === 1) throw new CloudflareImageError("한도", "quota", { status: 429, sent: true }); return { bytes: productPng() }; }) });
    expect(await status(t.call({ idx: 0 }))).toBe(429);
    expect(t.store.jobs[0]).toMatchObject({ state: "failed", error_code: "quota" });
    expect(t.store.images).toHaveLength(0);
    let m = 0;
    const t2 = setup({ generate: vi.fn(async () => { const k = m++; if (k === 0) throw new CloudflareImageError("한도", "quota", { status: 429 }); if (k === 2) throw new CloudflareImageError("느림", "timeout", { sent: true }); return { bytes: productPng() }; }) });
    expect(await status(t2.call({ idx: 0 }))).toBe(504);
    expect(t2.store.jobs[0]).toMatchObject({ state: "uncertain", error_code: "timeout" });
  });

  it("오려 내기·모으기만 다시 할 때는 저장한 제품별 원본을 다시 읽어요 (Cloudflare 다시 부르지 않음)", async () => {
    const t = setup();
    const real = t.store.saveStoryImage.bind(t.store);
    t.store.saveStoryImage = async () => { throw new Error("저장 실패"); };
    await status(t.call({ idx: 0 }));
    const j = t.store.jobs[0];
    expect(j.state).toBe("background_saved");
    expect(j.checks.raw).toHaveLength(3);
    t.store.saveStoryImage = real;
    j.state = "composite_failed"; // 합성만 실패한 작업 → 다음 요청은 저장한 원본으로 다시 처리
    const r = await t.call({ idx: 0 });
    expect(r.reused).toBe(true);
    expect(t.deps.generateImage).toHaveBeenCalledTimes(3);
    expect(t.store.jobs[0]).toMatchObject({ state: "done" });
    expect(t.store.jobs[0].checks.raw).toHaveLength(3);
    expect(t.store.jobs[0].checks.cutouts).toHaveLength(3);
  });

  it("크기가 다른 이미지는 키우지 않고 실패", async () => {
    const t = setup({ generate: vi.fn(async () => ({ bytes: productPng() })) }); // 패키징에 512×1024 이미지
    await t.call({ idx: 0 });
    expect(await status(t.call({ idx: 1 }))).toBe(502);
    expect(t.store.jobs.find(j => j.idx === 1).error_code).toBe("bg_dims");
  });

  it("예산을 넘으면 호출하지 않아요 (429)", async () => {
    const t = setup({ budget: 50 });
    expect(await status(t.call({ idx: 0 }))).toBe(429);
    expect(t.deps.generateImage).not.toHaveBeenCalled();
  });

  it("지난 버전에서는 만들지 않아요 (409)", async () => {
    const t = setup();
    expect(await status(t.call({ idx: 0, version_no: 2 }))).toBe(409);
  });
});

describe("패키징 칸 안내 그림 · 팝업 외관 색 보정 (HSJ 12/3 P1·P3, 규칙 R3·R4)", () => {
  it("칸 안내 그림: 제품 수만큼 어두운 칸이 한 줄로, 뚜껑은 하나, 상자 둘레에 여백", () => {
    for (const n of [1, 2, 3, 5]) {
      const g = packagingCavityGuide(n);
      expect(g.shapes.filter(s => s[1] === 0.42 && s[3] === 0.6)).toHaveLength(n);
      expect(g.shapes.filter(s => s[5] === "cap" && s[1] < 0.4)).toHaveLength(1); // 뚜껑 하나
      for (const [x0, y0, x1, y1] of g.shapes.slice(1)) { expect(x0).toBeGreaterThanOrEqual(0.2); expect(x1).toBeLessThanOrEqual(0.8); expect(y0).toBeGreaterThanOrEqual(0.1); expect(y1).toBeLessThanOrEqual(0.85); }
    }
    // 그림으로 그려 보면 칸 줄의 어두운 덩어리가 n 개
    const spec = specFor("packaging"), img = drawGuide(spec, packagingCavityGuide(2), COLORS), y = Math.round(0.51 * spec.height);
    let runs = 0, dark = false;
    for (let x = 0; x < spec.width; x++) { const v = img.data[(y * spec.width + x) * 4]; const d = v < 180; if (d && !dark) runs++; dark = d; }
    expect(runs).toBe(2);
  });
  it("외관 색: 너무 연한 몸통 색은 뚜껑 색을 섞어 한 단계 진하게, 충분히 진하면 그대로", () => {
    const L = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); return (Math.max(...c) + Math.min(...c)) / 510; };
    for (const [h, p] of [["황백", "미백(톤)"], ["어성초", "모공·피지"]]) {
      const c = lineDesign(fallback.DESIGN, h, p), f = facadeColor(c);
      expect(L(f)).toBeLessThanOrEqual(FACADE_MAX + 1e-9);
      expect(L(f)).toBeGreaterThan(0.6); // 차분한 색 (진하게 만들지 않음)
    }
    expect(facadeColor({ main: "#B0A090", cap: "#605040" })).toBe("#B0A090");
    expect(facadeColor({ main: "x" })).toBe("x");
  });
  it("팝업 안내 그림 정면은 보정한 외관 색으로 칠하고, 외관 색이 없으면 회색", () => {
    const spec = specFor("popup"), px = (img, x, y) => [...img.data.slice((Math.round(y * img.height) * img.width + Math.round(x * img.width)) * 4, (Math.round(y * img.height) * img.width + Math.round(x * img.width)) * 4 + 3)];
    expect(new Set(px(drawGuide(spec, guideOf("popup"), COLORS), 0.12, 0.5)).size).toBe(1);
    expect(new Set(px(drawGuide(spec, guideOf("popup"), { ...COLORS, facade: facadeColor(COLORS) }), 0.12, 0.5)).size).toBeGreaterThan(1);
  });
});

describe("제품 샘플 제품당 1장 (HSJ 12/3 §35: 한 장에 4개를 그리면 겹치고 빠짐)", () => {
  it("마스크는 혼자 똑바로 선 파우치, 뚜껑·병 없음", () => {
    const t = productPrompt({ plan: CONTENT.plan, product: { type: "mask", ml: 25 }, colors: COLORS });
    expect(t).toMatch(/sachet pouch standing upright by itself/);
    expect(t).toMatch(/no cap, no bottle/);
  });
  it("모든 제품에 같은 라인 디자인 문장 (뚜껑·몸통·내용물 색)", () => {
    const a = productPrompt({ plan: CONTENT.plan, product: CONTENT.plan.products[0], colors: COLORS });
    const b = productPrompt({ plan: CONTENT.plan, product: CONTENT.plan.products[2], colors: COLORS });
    const line = s => s.split("\n\n").find(x => x.startsWith("Shared design of this line"));
    expect(line(a)).toBe(line(b));
    for (const k of ["cap", "main", "liquid"]) expect(line(a)).toContain(COLORS[k]);
  });
});

describe("저장 연결 오류 다시 올리기 · 멈춘 이미지 화면 (HSJ 12/3 로컬 시험)", () => {
  const netErr = () => Object.assign(new Error("파일 올리기에 실패했어요: fetch failed"), { cause: { message: "fetch failed" } });

  it("Supabase 업로드가 연결 오류면 잠깐 쉬고 다시 올려요 (Cloudflare 는 다시 부르지 않음)", async () => {
    const t = setup();
    const real = t.store.uploadFile.bind(t.store);
    let fails = 2;
    t.store.uploadFile = async (...a) => { if (fails-- > 0) throw netErr(); return real(...a); };
    t.deps.sleep = vi.fn(async () => {});
    const r = await t.call({ idx: 0 });
    expect(r.url).toBeTruthy();
    expect(t.deps.generateImage).toHaveBeenCalledTimes(3);
    expect(t.deps.sleep).toHaveBeenCalledTimes(2);
  });

  it("연결 오류가 계속되면 실패로 기록하고, 다른 오류는 다시 올리지 않아요", async () => {
    const t = setup();
    t.store.uploadFile = vi.fn(async () => { throw netErr(); });
    t.deps.sleep = vi.fn(async () => {});
    await expect(t.call({ idx: 0 })).rejects.toThrow(/fetch failed/);
    expect(t.store.uploadFile).toHaveBeenCalledTimes(3);
    expect(t.store.jobs[0]).toMatchObject({ state: "failed", error_code: "raw_upload" });

    const t2 = setup();
    t2.store.uploadFile = vi.fn(async () => { throw new Error("권한이 없어요"); });
    t2.deps.sleep = vi.fn(async () => {});
    await status(t2.call({ idx: 0 }));
    expect(t2.store.uploadFile).toHaveBeenCalledTimes(1);
    expect(t2.deps.sleep).not.toHaveBeenCalled();
  });

  it("마지막 시도가 멈춘 이미지는 화면에 짧은 이유를 보내요 → [다시 만들기]로 새 시도", async () => {
    const t = setup({ generate: fakeGenerate(productPng(TWO_IN_ONE)) });
    expect(await status(t.call({ idx: 0 }))).toBe(422);
    const get = () => planGet({ plan_id: "p1" }, { token: "t", env: ENV, deps: t.deps });
    expect((await get()).image_stopped).toEqual({ 0: "제품 수가 기획안과 달라 쓰지 않았어요." });
    expect(await status(t.call({ idx: 0 }))).toBe(409); // 같은 시도는 다시 만들지 않아요
    t.deps.generateImage = fakeGenerate();
    const r = await t.call({ idx: 0, regenerate: true });
    expect(r.url).toBeTruthy();
    expect((await get()).image_stopped).toEqual({});
  });
});

describe("하루 예산 · 관리자 알림 · 대기열 (HSJ 12/3: 사용자별 한도 없음)", () => {
  const queueDeps = t => ({ ...t.deps, serviceClient: t.store.serviceClient });
  const err = async p => { try { await p; return null; } catch (e) { return e; } };

  it("예산이 다 차면 만들지 않고(429) 관리자 알림을 남기고 대기열에 넣어요", async () => {
    const t = setup({ budget: 50 });
    const e = await err(t.call({ idx: 0 }));
    expect(e.status).toBe(429);
    expect(e.message).toBe(OVER_BUDGET_QUEUED);
    expect(e.extra).toMatchObject({ code: "over_budget", queued: true });
    expect(t.deps.generateImage).not.toHaveBeenCalled();
    expect(t.store.alerts).toEqual([expect.objectContaining({ usage_day: "2026-12-03", cap: 50, blocked_count: 1 })]);
    expect(t.store.queue).toEqual([expect.objectContaining({ version_id: "v1", idx: 0, state: "waiting", regenerate: false })]);
  });

  it("여러 번 눌러도 대기열은 한 줄, 알림은 막힌 횟수만 늘어요", async () => {
    const t = setup({ budget: 50 });
    await err(t.call({ idx: 0 }));
    await err(t.call({ idx: 0 }));
    expect(t.store.queue).toHaveLength(1);
    expect(t.store.alerts[0].blocked_count).toBe(2);
  });

  it("기획안 화면에 대기 중인 이미지 번호를 보내요", async () => {
    const t = setup({ budget: 50 });
    await err(t.call({ idx: 0 }));
    const r = await planGet({ plan_id: "p1" }, { token: "t", env: ENV, deps: { ...t.deps, store: { ...t.store, listVersionNos: async () => [1] } } });
    expect(r.image_queued).toEqual([0]);
  });

  it("예산이 초기화되면 Cron 이 대기열을 먼저 들어온 순서대로 만들어요", async () => {
    const t = setup({ budget: 50 });
    await err(t.call({ idx: 0 }));
    t.store.state.budget = 3000;
    const r = await processQueue({ env: ENV, deps: queueDeps(t) });
    expect(r).toMatchObject({ seen: 1, done: 1, failed: 0, stopped: null });
    expect(t.store.queue[0].state).toBe("done");
    expect(t.store.images.map(i => i.idx)).toEqual([0]);
    expect(t.deps.generateImage).toHaveBeenCalledTimes(3);
  });

  it("Cron 도 예산이 다 차면 멈추고 줄은 다음 날로 넘겨요 (다시 넣거나 시도 횟수를 늘리지 않아요)", async () => {
    const t = setup({ budget: 50 });
    await err(t.call({ idx: 0 }));
    const r = await processQueue({ env: ENV, deps: queueDeps(t) });
    expect(r.stopped).toBe("budget");
    expect(t.store.queue).toHaveLength(1);
    expect(t.store.queue[0]).toMatchObject({ state: "waiting", tries: 0 });
    expect(t.deps.generateImage).not.toHaveBeenCalled();
  });

  it("최신 버전이 아니게 된 줄은 만들지 않고 cancelled", async () => {
    const t = setup({ budget: 50 });
    await err(t.call({ idx: 0 }));
    t.store.state.budget = 3000;
    t.store.state.versionId = "v2";
    const r = await processQueue({ env: ENV, deps: queueDeps(t) });
    expect(r.cancelled).toBe(1);
    expect(t.deps.generateImage).not.toHaveBeenCalled();
  });

  it("이미지 생성이 꺼져 있으면 Cron 은 아무것도 하지 않아요", async () => {
    const t = setup({ budget: 50 });
    const r = await processQueue({ env: { ...ENV, CLOUDFLARE_IMAGE_ENABLED: "false" }, deps: queueDeps(t) });
    expect(r).toEqual({ skipped: "off" });
  });

  it("SQL: 사용자별 한도 없음 · 알림·대기열 표 · 서비스 전용 함수", () => {
    const sql = readFileSync(new URL("../supabase/migrations/2026-12-02_story_image_jobs.sql", import.meta.url), "utf8");
    expect(sql).not.toMatch(/user_daily_neurons\s+numeric/);
    expect(sql).not.toContain("over_user_budget");
    expect(sql).toMatch(/drop column if exists user_daily_neurons/);
    expect(sql).toMatch(/create table if not exists public\.image_budget_alerts/);
    expect(sql).toMatch(/create table if not exists public\.image_queue/);
    expect(sql).toMatch(/revoke all on public\.image_budget_alerts from anon, authenticated;/);
    expect(sql).toMatch(/grant execute on function public\.reserve_image_job_as\([^)]*\) to service_role;/);
    expect(sql).toMatch(/grant execute on function public\.set_image_job_state_as\([^)]*\) to service_role;/);
    expect(sql).not.toMatch(/_as\([^)]*\) to authenticated/);
    expect(sql).not.toMatch(/grant execute on function public\._/);
  });

  it("SQL: 같은 시도 줄이 있었는지는 첫 select 직후에 기억해요 (found 는 다음 select 마다 바뀌어 새 줄이 저장되지 않던 문제, 12/3)", () => {
    const sql = readFileSync(new URL("../supabase/migrations/2026-12-02_story_image_jobs.sql", import.meta.url), "utf8");
    const body = sql.slice(sql.indexOf("function public._reserve_image_job"), sql.indexOf("revoke all on function public._reserve_image_job"));
    expect(body).toMatch(/attempt = p_attempt;\s*(--[^\n]*\n\s*)?v_exists := found;/);
    expect(body).not.toMatch(/\bif found\b/);
  });

  it("vercel.json: 대기열 Cron 은 예산 초기화(00:00 UTC) 뒤에 매일 한 번", () => {
    const v = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
    expect(v.crons).toContainEqual({ path: "/api/image-queue", schedule: "10 0 * * *" });
    expect(v.functions["api/image-queue.js"].maxDuration).toBe(300);
  });
});
