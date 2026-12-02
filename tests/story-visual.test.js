/* 스토리 비주얼 에이전트 (제품 샘플 → 패키징 → 팝업) 모의 테스트.
   실제 네트워크·Supabase·Cloudflare 에 접근하지 않아요: fetch 를 막고, 저장소·이미지 생성은 메모리 가짜를 써요. */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import * as fallback from "../src/data/fallback.js";
import { lineDesign } from "../src/core/palette.js";
import { realHeight } from "../src/config/rules.js";
import { samplePrompt, packagingPrompt, popupPrompt } from "../server/visuals/story-prompt.js";
import { cutoutProducts, CutoutError } from "../server/visuals/cutout.js";
import { normalizeCrops, specFor, pickPackagingMode } from "../server/visuals/composite.js";
import { storyImages, storyPath, parseStoryPath } from "../server/visuals/story-agent.js";
import { decodePng, decodeImage } from "../server/visuals/png.js";
import { CloudflareImageError } from "../server/llm/cloudflare.js";
import planVisual from "../server/routes/plan-visual.js";
import planGet from "../server/routes/plan-get.js";
import { sampleImage, samplePng, SAMPLE_RECTS, guideBackground, memoryStoryStore, solid } from "./helpers/story.js";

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

/* 가짜 Cloudflare: 1024 → 제품 샘플, 1920×1440 → 패키징 안내 그림 배경, 1440×1920 → 팝업 안내 그림 배경 */
const fakeGenerate = (sample = samplePng()) => vi.fn(async ({ width, height }) => {
  if (width === 1024) return { bytes: sample };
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
  it("제품 샘플: 콘셉트·타깃·제품 목록과 원료색만, 핵심 문구·계절 없음, 흰 배경, 흰색·투명 용기 금지, 라벨 없음", () => {
    const t = samplePrompt({ plan: CONTENT.plan, colors: COLORS });
    expect(t).toContain(CONTENT.plan.concept_name);
    expect(t).toContain(CONTENT.plan.target);
    expect(t).toContain("exactly 3 products");
    expect(t).toContain(`real height about ${realHeight("cream", 50).toFixed(1)} cm`);
    for (const k of ["cap", "main", "liquid"]) expect(t).toContain(COLORS[k]);
    expect(t).not.toContain(CONTENT.plan.key_claims[0]);
    expect(t).not.toMatch(/"season"|"key_claims"/);
    expect(t).toContain("solid pure white");
    expect(t).toMatch(/must not be pure white and must not be fully clear glass/);
    expect(t).toMatch(/no label/);
    expect(t).not.toMatch(/hanji/i);
  });
  it("패키징·팝업: 제품을 그리지 않고, 간판·책·가격표 등 글자 요소를 빼고, 기획안 디자인 설명을 데이터로", () => {
    const pk = packagingPrompt({ spec: specFor("packaging", "inside"), plan: CONTENT.plan, colors: COLORS, design: CONTENT.designs[0] });
    const pp = popupPrompt({ spec: specFor("popup"), plan: CONTENT.plan, colors: COLORS, design: CONTENT.designs[1], packaging: CONTENT.designs[0].description });
    for (const t of [pk, pp]) {
      expect(t).toMatch(/Do not draw any cosmetic products/);
      expect(t).toMatch(/signboards/); expect(t).toMatch(/newspapers/); expect(t).toMatch(/price tags/); expect(t).toMatch(/receipts/);
      expect(t).toContain(COLORS.cap);
      expect(t).toMatch(/LAYOUT GUIDE/);
      expect(t).not.toContain(CONTENT.plan.key_claims[0]);
    }
    expect(pk).toContain(CONTENT.designs[0].description);
    expect(pp).toContain("FRONT ELEVATION");
    expect(pp).toContain(CONTENT.designs[1].description);
    expect(pp).toContain(CONTENT.designs[0].description); // 패키징과 이어지게
    // 참고 이미지 특징 (글로만): 패키징 선물 세트 연출 · 팝업 칸 선반·오브제·제품 여러 곳
    expect(pk).toMatch(/satin drawstring pouch/); expect(pk).toMatch(/tinted tissue paper/); expect(pk).toMatch(/described, not copied/);
    expect(pp).toMatch(/cubby shelving/); expect(pp).toMatch(/moon jar/); expect(pp).toMatch(/CENTER of each of the four shelf boards/);
    expect(pp).toMatch(/BOTH ENDS of the counter/);
    expect(pp).not.toMatch(/COMPLETELY EMPTY/);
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

  it("샘플 → 패키징 → 팝업: 크기 그대로, 샘플 1회·배경 각 1회, 제품 픽셀은 샘플에서 오려 낸 그대로, 다른 모델로 바꾸지 않음", async () => {
    const t = setup();
    const r0 = await t.call({ idx: 0 });
    let req = t.deps.generateImage.mock.calls[0][0];
    expect([req.width, req.height, req.images.length]).toEqual([1024, 1024, 0]);
    expect(r0.url).toMatch(/1-0-story-[0-9a-f]{8}-a0\.png$/);
    const sample = t.store.jobs.find(j => j.idx === 0);
    expect(sample.state).toBe("done");
    expect(sample.checks.cutouts.map(c => c.type)).toEqual(["toner", "cream", "mist"]);
    const scene = decodePng(t.store.files.get(sample.output_path));
    expect([scene.width, scene.height]).toEqual([1024, 1024]);
    const bg = [1, 3, 5].map(i => parseInt(COLORS.bg.slice(i, i + 2), 16));
    expect([...scene.data.slice(0, 3)]).toEqual(bg); // 콘셉트 색 배경

    const r1 = await t.call({ idx: 1 });
    req = t.deps.generateImage.mock.calls[1][0];
    expect([req.width, req.height, req.images.length]).toEqual([1920, 1440, 1]); // 자리 안내 그림만
    expect(req.prompt).not.toContain("solid pure white");
    const pack = t.store.jobs.find(j => j.idx === 1);
    expect(pack.state).toBe("done");
    expect(pack.checks.checks.every(c => c.ok)).toBe(true);
    expect(pack.checks.checks.find(c => c.name.startsWith("제품 불투명 픽셀")).ok).toBe(true);
    expect(pack.checks.sample).toBe(parseStoryPath(sample.output_path).tag);
    expect(decodeImage(t.store.files.get(pack.output_path)).width).toBe(1920);

    const r2 = await t.call({ idx: 2 });
    req = t.deps.generateImage.mock.calls[2][0];
    expect([req.width, req.height]).toEqual([1440, 1920]);
    const pop = t.store.jobs.find(j => j.idx === 2);
    expect(pop.state).toBe("done");
    // 선반 4칸에도 제품을 놓았어요 (카운터 + 선반 = 제품 묶음 5곳)
    expect(pop.checks.shelves.filter(x => x.placed && x.checks)).toHaveLength(4);
    expect([r1.url, r2.url].every(u => u.includes(`-story-${pack.checks.sample}-`))).toBe(true);
    expect(t.deps.generateImage).toHaveBeenCalledTimes(3);
    expect(t.deps.editImage).not.toHaveBeenCalled();
    expect(r2.usage.estimated_neurons).toBeGreaterThan(0);

    // 이미 있으면 다시 만들지 않아요
    await t.call({ idx: 1 });
    expect(t.deps.generateImage).toHaveBeenCalledTimes(3);

    // 화면: 스토리 형식, 3장
    const g = await planGet({ plan_id: "p1" }, { token: "t", env: ENV, deps: t.deps });
    expect(g.image_layout).toBe("story");
    expect(g.visual_on).toBe(true);
    expect(g.image_urls.every(Boolean)).toBe(true);

    // 제품 샘플을 다시 만들면 예전 패키징·팝업은 숨겨져요
    await t.call({ idx: 0, regenerate: true });
    const g2 = await planGet({ plan_id: "p1" }, { token: "t", env: ENV, deps: t.deps });
    // 같은 가짜 샘플이라 오려 낸 제품 해시가 같아 표시도 같아요 → 그대로 보여요. 다른 샘플이면 숨겨지는 건 storyImages 테스트에서 확인.
    expect(g2.image_urls[0]).toMatch(/-a1\.png$/);
  });

  it("제품 수가 맞지 않는 샘플은 '쓸 수 없는 이미지' (422), 자동 재시도 없음 → 다시 만들기는 새 시도", async () => {
    const gen = fakeGenerate(samplePng(SAMPLE_RECTS.slice(0, 2)));
    const t = setup({ generate: gen });
    expect(await status(t.call({ idx: 0 }))).toBe(422);
    expect(gen).toHaveBeenCalledTimes(1);
    expect(t.store.jobs[0].state).toBe("unusable");
    expect(await status(t.call({ idx: 0 }))).toBe(409); // 그냥 다시 누르면 멈춤
    expect(gen).toHaveBeenCalledTimes(1);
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
    expect(t2.deps.generateImage).toHaveBeenCalledTimes(1);
  });

  it("크기가 다른 이미지는 키우지 않고 실패", async () => {
    const t = setup({ generate: vi.fn(async () => ({ bytes: samplePng() })) }); // 패키징에 1024 이미지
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
