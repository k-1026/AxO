/* 스토리 비주얼 에이전트: 기획안 1건 → 이미지 3장 (0 제품 샘플 · 1 제품 패키징 · 2 브랜드 팝업). 설계: docs/superpowers/specs/2026-12-02-story-visual-agent-design.md
   서버가 단계·검수·종료 조건을 직접 정해요 (별도 LLM 없음).
   - 0번 (HSJ 12/3 §35): 제품마다 흰 단색 배경 1장씩(512×1024, 같은 seed) Cloudflare 에 동시에 요청 → 제품마다 1개를 오려 냄
     → 오려 낸 제품을 실제 높이 비율로 콘셉트 색 배경에 모아 저장 (Q4). 예약은 지금처럼 한 줄(제품 수 × 한 장 추정치).
   - 1번 패키징: 0번에서 오려 낸 제품(해시 확인)을 흰 배경 참고 사진으로 보내고, 모델이 상자 칸에 담긴 제품까지 그대로 그려요 (HSJ 12/3 방법 A, 합성 없음).
   - 2번 팝업: 제품 합성 없이 배경(패키징·봉투·오브제로 꾸민 매장) 그대로 (HSJ 12/2 14차).
   - 크기: 제품끼리는 용량별 실제 높이(realHeight), 제품↔상자·카운터는 composite.js 비율.
   - 실패하면 그 자리에서 멈추고 기록해요. 자동 재시도·다른 모델로 바꾸기·유료 전환·확대 보정 없음.
   - 받은 이미지는 저장해 두고, 합성만 실패하면 다음 요청은 다시 생성하지 않고 저장한 이미지로 다시 처리해요. */
import { HttpError } from "../http.js";
import { CloudflareImageError, CF_LIMITS } from "../llm/cloudflare.js";
import { realHeight } from "../../src/config/rules.js";
import { lineDesign, facadeColor } from "../../src/core/palette.js";
import { productPrompt, packagingPrompt, popupPrompt, validColors, SAMPLE_SIZE, PRODUCT_SIZE } from "./story-prompt.js";
import { cutoutProducts, CutoutError } from "./cutout.js";
import { KIND_SPEC, specFor, pickPackagingMode, normalizeCrops, layoutProducts, visibleBounds, applyShadows, over, CompositeError } from "./composite.js";
import { guideOf, guideImage, packagingCavityGuide } from "./layout-guide.js";
import { estimateNeurons, appDailyCap, decideJob, nextAttempt, STOP_MESSAGE } from "./jobs.js";
import { decodeImage, decodePng, encodePng, imageKind, ImageFormatError, sha256 } from "./png.js";
import { downscaleRgba } from "./resample.js";

export const STORY_KINDS = ["제품 샘플", "제품 패키징", "브랜드 팝업"];
export const MAX_PRODUCTS = 5;

/** 실제 생성이 켜져 있는지: IMAGE_ENGINE=cloudflare + CLOUDFLARE_IMAGE_ENABLED=true (키만 있어서는 켜지지 않아요, 기본 꺼짐) */
export const storyOn = (env = {}) => env.IMAGE_ENGINE === "cloudflare" && env.CLOUDFLARE_IMAGE_ENABLED === "true";
export function assertStoryLive(env = {}) {
  if (!storyOn(env)) throw new HttpError(503, "이미지 생성이 꺼져 있어요 (관리자 설정). 이미지를 만들지 않았어요.");
  if (!env.CLOUDFLARE_ACCOUNT_ID || !env.CLOUDFLARE_API_TOKEN) throw new HttpError(503, "Cloudflare 계정 ID·토큰이 서버에 설정되지 않았어요. 이미지를 만들지 않았어요.");
}

/* 저장 경로: {user}/{plan}/{버전}-{번호}-story-{제품 샘플 표시 8자}-a{시도}.png
   제품 샘플 표시(오려 낸 제품 해시 앞 8자)가 같은 패키징·팝업만 그 제품 샘플과 함께 보여요 (샘플을 다시 만들면 예전 패키징·팝업은 숨겨져요). */
const PATH_RE = /\/\d+-([0-2])-story-([0-9a-f]{8})-a(\d+)\.png$/;
export const storyPath = (userId, planId, versionNo, idx, tag, attempt) => `${userId}/${planId}/${versionNo}-${idx}-story-${tag}-a${attempt}.png`;
export const parseStoryPath = p => { const m = PATH_RE.exec(String(p || "")); return m ? { idx: Number(m[1]), tag: m[2], attempt: Number(m[3]) } : null; };

/** 버전의 이미지 행 → 화면에 보일 스토리 이미지 {0?,1?,2?: path}. 스토리 이미지가 하나도 없으면 null (예전 형식 이미지) */
export function storyImages(images = []) {
  const story = images.map(i => ({ ...i, s: parseStoryPath(i.path) })).filter(i => i.s && i.s.idx === i.idx);
  if (!story.length) return null;
  const sample = story.find(i => i.idx === 0);
  const out = {};
  if (sample) out[0] = sample.path;
  for (const i of story) if (i.idx > 0 && sample && i.s.tag === sample.s.tag) out[i.idx] = i.path;
  return out;
}

const productsOf = content => (Array.isArray(content?.plan?.products) ? content.plan.products : []).filter(p => p && typeof p.type === "string");
const heightsOf = products => products.map(p => realHeight(p.type, p.ml));
const sameManifest = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const usageOf = job => ({ estimated_neurons: Number(job?.estimated_neurons ?? 0), actual_neurons: job?.actual_neurons ?? null, note: "자체 추정치예요. 실제 사용량은 Cloudflare 대시보드에서 확인해요." });
function cfToHttp(e) {
  const map = { quota: 429, rate_limit: 429, auth: 502, missing_config: 503, timeout: 504, network: 502, bad_request: 502, upstream: 502, bad_response: 502 };
  return new HttpError(map[e.code] ?? 502, e.message, { code: e.code });
}
/** 제품 샘플 seed: 같은 시도의 제품끼리는 같고, 시도마다 달라요 (기획안·시도 번호로 정함, HSJ 12/3 §35) */
export function sampleSeed(planId, attempt) {
  let h = 2166136261;
  for (const ch of `${planId}:${attempt}`) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return h % 2147483647;
}
const UNSURE = new Set(["timeout", "network", "unknown"]);
const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

/** 0번 화면 이미지: 오려 낸 제품(실제 높이 비율)을 콘셉트 배경색 위에 나란히. 제품 픽셀은 알파 합성만 해요. */
export function sampleScene(crops, bgHex) {
  const W = SAMPLE_SIZE.width, H = SAMPLE_SIZE.height, [r, g, b] = hex2rgb(bgHex);
  const canvas = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  for (let i = 0; i < canvas.data.length; i += 4) { canvas.data[i] = r; canvas.data[i + 1] = g; canvas.data[i + 2] = b; canvas.data[i + 3] = 255; }
  const spec = { width: W, height: H, gap: 0.05, maxHeight: 0.6 };
  const zone = { x0: Math.round(W * 0.1), x1: Math.round(W * 0.9), y0: Math.round(H * 0.16), y1: Math.round(H * 0.8) };
  const lay = layoutProducts(crops, spec, zone);
  const layers = crops.map((c, i) => downscaleRgba(c, lay.items[i].w, lay.items[i].h));
  const placed = layers.map((L, i) => { const vb = visibleBounds(L); return { L, vb, x: lay.items[i].x, y: zone.y1 - vb.y1 }; });
  const shadows = placed.map(p => ({ cx: p.x + (p.vb.x0 + p.vb.x1) / 2, cy: p.y + p.vb.foot + 1, rx: Math.max(2, (p.vb.x1 - p.vb.x0) * 0.5), ry: Math.max(2, (p.vb.x1 - p.vb.x0) * 0.06) }));
  const out = applyShadows(canvas, shadows);
  for (const { L, x: px, y: py } of placed) {
    for (let y = 0; y < L.height; y++) for (let x = 0; x < L.width; x++) {
      const s = (y * L.width + x) * 4, a = L.data[s + 3];
      if (!a) continue;
      const d = ((py + y) * W + px + x) * 4;
      out.data[d] = over(L.data[s], a, out.data[d]); out.data[d + 1] = over(L.data[s + 1], a, out.data[d + 1]); out.data[d + 2] = over(L.data[s + 2], a, out.data[d + 2]);
    }
  }
  return { image: out, placements: placed.map(p => ({ x: p.x, y: p.y, w: p.L.width, h: p.L.height })) };
}

/** 패키징 참고 사진 (HSJ 12/3 방법 A): 오려 낸 제품을 흰 배경에 실제 높이 비율로 나란히 놓고, Cloudflare 입력 크기로 줄여요. */
export function productReference(crops, products) {
  const scene = sampleScene(normalizeCrops(crops, heightsOf(products).slice(0, crops.length)), "#FFFFFF").image;
  const s = CF_LIMITS.maxInputSide / Math.max(scene.width, scene.height);
  const small = downscaleRgba(scene, Math.floor(scene.width * s), Math.floor(scene.height * s));
  return { bytes: encodePng(small), mime: "image/png", name: "product-sample.png", width: small.width, height: small.height };
}

/**
 * 1·2번에 쓸 제품: 이 버전의 제품 샘플(0번) 작업 기록에서 오려 낸 제품 PNG를 읽고 해시를 다시 확인해요.
 * → { tag, cutouts(기록), crops(RGBA) }
 */
async function loadCutouts({ client, planId, version, store }) {
  const samplePath = storyImages(version.images ?? [])?.[0];
  if (!samplePath) throw new HttpError(409, "제품 샘플 이미지를 먼저 만들어 주세요. 패키징·팝업은 제품 샘플의 제품을 그대로 써요.", { code: "need_sample" });
  const job = await store.sampleJob(client, planId, samplePath);
  const cutouts = job?.checks?.cutouts;
  if (!Array.isArray(cutouts) || !cutouts.length) throw new HttpError(409, "제품 샘플의 오려 낸 제품 기록을 찾지 못했어요. 제품 샘플을 다시 만들어 주세요.", { code: "need_sample" });
  const crops = [];
  for (const c of cutouts) {
    const bytes = await store.readFile(client, c.path);
    if (sha256(bytes) !== c.sha256) throw new HttpError(409, "오려 낸 제품 파일이 기록과 달라요. 제품 샘플을 다시 만들어 주세요.", { code: "cutout_changed" });
    const { width, height, data } = decodePng(bytes);
    crops.push({ width, height, data });
  }
  return { tag: parseStoryPath(samplePath).tag, cutouts, crops };
}

/* Supabase 저장 연결 오류(fetch failed 등)일 때만 잠시 쉬었다가 다시 올려요 (HSJ 12/3: 로컬 시험에서 받은 이미지를 업로드 한 번 실패로 버림).
   Cloudflare 는 다시 부르지 않아요. 권한·중복 같은 다른 오류는 바로 실패로 둬요. */
export const UPLOAD_RETRY_WAIT_MS = [1000, 3000];
export function isNetworkError(e) {
  const msg = [e?.message, e?.cause?.message, e?.cause?.originalError?.message, e?.cause?.originalError?.cause?.code].filter(Boolean).join(" ");
  return /fetch failed|network|ECONNRESET|ETIMEDOUT|ECONNREFUSED|EAI_AGAIN|socket hang up|UND_ERR/i.test(msg);
}
export async function retryUpload(fn, sleep = ms => new Promise(r => setTimeout(r, ms))) {
  for (let i = 0; ; i++) {
    try { return await fn(); }
    catch (e) {
      if (i >= UPLOAD_RETRY_WAIT_MS.length || !isNetworkError(e)) throw e;
      console.warn(`[story] 저장 연결 오류, ${UPLOAD_RETRY_WAIT_MS[i] / 1000}초 뒤 다시 올려요 (${i + 1}/${UPLOAD_RETRY_WAIT_MS.length})`);
      await sleep(UPLOAD_RETRY_WAIT_MS[i]);
    }
  }
}

export const OVER_BUDGET_QUEUED = "내일 오전 9시 이후 자동으로 이미지가 만들어져요.";
export const OVER_BUDGET = "오늘 이미지 예산이 다 차서 만들지 않았어요. 내일 오전 9시 이후 다시 만들어요.";

/**
 * 한 장 만들기. idx: 0 제품 샘플 · 1 제품 패키징 · 2 브랜드 팝업. regenerate: 새 시도.
 * → { path, job_id, usage, warnings, checks, reused }
 */
export async function runStoryImage({ client, user, planId, version, idx, regenerate, data, env, deps }) {
  assertStoryLive(env);
  const { store } = deps;
  const content = version.content ?? {};
  const products = productsOf(content);
  if (!products.length) throw new HttpError(422, "기획안에 제품이 없어 이미지를 만들 수 없어요.");
  if (products.length > MAX_PRODUCTS) throw new HttpError(422, `제품이 ${products.length}개라 한 장에 담을 수 없어요 (최대 ${MAX_PRODUCTS}개).`);
  const colors = lineDesign(data?.DESIGN, content.herb, content.purpose);
  if (!validColors(colors)) throw new HttpError(422, "이 원료의 색 데이터가 없어 이미지를 만들지 않았어요.");

  // 1·2번: 제품 샘플에서 오려 낸 제품 (생성·예약 전에 확인 — 없으면 사용량을 쓰지 않아요)
  const src = idx > 0 ? await loadCutouts({ client, planId, version, store }) : null;
  const manifest = src ? { sample: src.tag, cutouts: src.cutouts.map(c => c.sha256) } : { products: products.map(p => [p.type, Number(p.ml) || null]) };

  const jobs = await store.imageJobs(client, version.id, idx);
  const attempt = regenerate ? nextAttempt(jobs).attempt : 0;
  const now = deps.now?.() ?? Date.now();
  const decision = decideJob(jobs, { attempt, now });
  if (decision.action === "busy") throw new HttpError(409, "이미지를 만들고 있어요. 잠시 후 다시 확인해 주세요.");
  if (decision.action === "stop") throw new HttpError(409, STOP_MESSAGE[decision.reason] ?? STOP_MESSAGE.default, { code: decision.reason });
  if (decision.action === "done" && decision.job.output_path) return { path: decision.job.output_path, job_id: decision.job.id, usage: usageOf(decision.job), warnings: [], checks: decision.job.checks, reused: true };

  const mode = idx === 1 ? pickPackagingMode(`${planId}:${attempt}`) : undefined;
  const spec = idx === 0 ? { ...PRODUCT_SIZE } : specFor(idx === 1 ? "packaging" : "popup", mode);
  let job = decision.job, raws, rawPaths;

  if (decision.action === "reuse") {
    if (!sameManifest(job.product_manifest, manifest)) throw new HttpError(409, "이미지를 받은 뒤 제품 샘플이 바뀌었어요. [다시 만들기]로 새로 만들어 주세요.", { code: "manifest_changed" });
    // 제품 샘플은 제품별 원본 여러 장(checks.raw). 예전 작업(한 장)은 background_path 하나
    rawPaths = idx === 0 && Array.isArray(job.checks?.raw) && job.checks.raw.length ? job.checks.raw : [job.background_path];
    raws = [];
    for (const p of rawPaths) raws.push(await store.readFile(client, p));
    if (job.state === "composite_failed") {
      job = await store.setImageJobState(client, job.id, "composite_failed", "background_saved", {});
      if (!job) throw new HttpError(409, "이미지를 만들고 있어요. 잠시 후 다시 확인해 주세요.");
    }
  } else {
    const designs = Array.isArray(content.designs) ? content.designs : [];
    const packDesign = designs.find(d => d?.kind === "제품 패키징"), popDesign = designs.find(d => d?.kind === "오프라인 팝업 디자인");
    // 패키징 (HSJ 12/3 방법 A): 자리 안내 그림 대신 제품 샘플을 참고 사진으로 보내 모델이 상자 칸에 담긴 제품까지 함께 그려요.
    // 팝업: 안내 그림은 콘셉트 색으로 칠해요 (HSJ 12/2)
    // 패키징 P1 (HSJ 12/3, 규칙 R3): 제품 샘플(input_image_0) + 제품 수만큼 칸을 그린 안내 그림(input_image_1)
    // 팝업 P3 (규칙 R4): 너무 연한 몸통 색 대신 코드가 보정한 외관 색(facade)으로 안내 그림·지시문을 칠해요
    const popColors = idx === 2 ? { ...colors, facade: facadeColor(colors) } : colors;
    const refs = idx === 0 ? [] : idx === 1 ? [productReference(src.crops, products), guideImage(spec, packagingCavityGuide(products.length), colors)] : [guideImage(spec, guideOf("popup"), popColors)];
    // 제품 샘플: 제품마다 지시문 1개, 같은 seed (HSJ 12/3 §35)
    const seed = idx === 0 ? sampleSeed(planId, attempt) : undefined;
    const prompts = idx === 0 ? products.map(product => productPrompt({ plan: content.plan, product, colors }))
      : [idx === 1 ? packagingPrompt({ spec, plan: content.plan, colors, design: packDesign })
        : popupPrompt({ spec, plan: content.plan, colors: popColors, design: popDesign, packaging: packDesign?.description })];
    const estimated = Math.round(estimateNeurons(spec, refs) * prompts.length * 100) / 100;
    if (decision.action === "new") {
      const r = await store.reserveImageJob(client, { versionId: version.id, idx, attempt, estimated, cap: appDailyCap(env), manifest, regenerate: !!regenerate });
      // 앱 전체 하루 예산만 봐요 (사용자별 한도 없음, HSJ 12/3). 다 차면 DB 가 관리자 알림을 남기고 대기열에 넣어요.
      if (r.status === "over_budget") throw new HttpError(429, r.queued ? OVER_BUDGET_QUEUED : OVER_BUDGET, { code: "over_budget", queued: !!r.queued });
      if (r.status === "exists") throw new HttpError(409, "이미지를 만들고 있어요. 잠시 후 다시 확인해 주세요.");
      if (r.status !== "reserved" || !r.job) throw new HttpError(404, "기획안 버전을 찾지 못했어요.");
      job = r.job;
    }
    const started = await store.setImageJobState(client, job.id, "reserved", "generating", {});
    if (!started) throw new HttpError(409, "이미지를 만들고 있어요. 잠시 후 다시 확인해 주세요.");
    job = started;
    // 동시에 요청하고 모두 끝날 때까지 기다려요. 하나라도 실패하면 그 시도 전체가 실패 (다른 제품의 사용량은 추정치에 그대로, §35.3)
    const settled = await Promise.allSettled(prompts.map(prompt => deps.generateImage({
      prompt, width: spec.width, height: spec.height, ...(seed != null ? { seed } : {}), images: refs.map(r => ({ bytes: r.bytes, mime: r.mime, name: r.name }))
    })));
    const errors = settled.filter(r => r.status === "rejected").map(r => r.reason);
    if (errors.length) {
      const codeOf = e => (e instanceof CloudflareImageError ? e.code : "unknown");
      const e = errors.find(x => UNSURE.has(codeOf(x))) ?? errors[0];
      const code = codeOf(e);
      await store.setImageJobState(client, job.id, "generating", UNSURE.has(code) ? "uncertain" : "failed", { error_code: code });
      if (e instanceof CloudflareImageError) throw cfToHttp(e);
      throw e;
    }
    raws = settled.map(r => r.value.bytes);
    for (const bytes of raws) {
      let probe;
      try { probe = decodeImage(bytes); }
      catch (e) {
        await store.setImageJobState(client, job.id, "generating", "failed", { error_code: "bad_image" });
        if (e instanceof ImageFormatError) throw new HttpError(502, "Cloudflare 가 읽을 수 없는 이미지를 보냈어요. 이미지를 만들지 않았어요.", { code: "bad_image" });
        throw e;
      }
      if (probe.width !== spec.width || probe.height !== spec.height) {
        await store.setImageJobState(client, job.id, "generating", "failed", { error_code: "bg_dims" });
        throw new HttpError(502, `Cloudflare 가 ${probe.width}×${probe.height} 이미지를 보내 ${spec.width}×${spec.height} 결과를 만들지 않았어요 (작은 이미지를 키우지 않아요).`, { code: "bg_dims" });
      }
    }
    // 원본 경로는 작업마다 달라서, 첫 업로드가 사실 성공했어도 다시 올려 덮어써도 안전해요 (upsert)
    rawPaths = [];
    try {
      for (let i = 0; i < raws.length; i++) {
        const ext = imageKind(raws[i]) === "png" ? "png" : "jpg";
        const rawPath = `${user.id}/${planId}/jobs/${job.id}-raw${idx === 0 ? `-${i + 1}` : ""}.${ext}`;
        await retryUpload(() => store.uploadFile(client, rawPath, raws[i], ext === "png" ? "image/png" : "image/jpeg", { upsert: true }), deps.sleep);
        rawPaths.push(rawPath);
      }
    } catch (e) { await store.setImageJobState(client, job.id, "generating", "failed", { error_code: "raw_upload" }); throw e; }
    const saved = { background_path: rawPaths[0], ...(idx === 0 ? { checks: { raw: rawPaths } } : {}) };
    job = (await store.setImageJobState(client, job.id, "generating", "background_saved", saved)) || { ...job, state: "background_saved", ...saved };
  }

  // 처리: 0번 오려 내기·다시 놓기 / 1·2번 합성·검수
  const unusable = async (code, message) => {
    await store.setImageJobState(client, job.id, "background_saved", "unusable", { error_code: code });
    throw new HttpError(422, `${message} ${STOP_MESSAGE.unusable}`, { code: "unusable" });
  };
  const failComposite = async e => {
    await store.setImageJobState(client, job.id, "background_saved", "composite_failed", { error_code: e.code || e.name, checks: e.checks ?? null });
    throw new HttpError(422, `${e.message} 받은 이미지는 보관했고, 다시 요청하면 새로 만들지 않고 처리만 다시 해요.`, { code: e.code || "inspection", checks: e.checks });
  };
  const imgs = raws.map(b => decodeImage(b));
  let png, checks, tag, warnings = [];
  if (idx === 0) {
    // 제품별 원본이면 원본마다 1개씩, 예전 한 장 원본이면 그 장에서 제품 수만큼 오려 내요
    let parts, sampleBg;
    try {
      if (imgs.length === products.length) {
        const cuts = imgs.map(im => cutoutProducts(im, 1));
        parts = cuts.map(c => c.parts[0]); sampleBg = cuts[0].bg;
      } else {
        const cut = cutoutProducts(imgs[0], products.length);
        parts = cut.parts; sampleBg = cut.bg;
      }
    } catch (e) { if (e instanceof CutoutError) await unusable(e.code, e.message); throw e; }
    const cutouts = [];
    for (let i = 0; i < parts.length; i++) {
      const b = encodePng(parts[i].crop), path = `${user.id}/${planId}/jobs/${job.id}-cut-${i + 1}.png`;
      await retryUpload(() => store.uploadFile(client, path, b, "image/png", { upsert: true }), deps.sleep);
      cutouts.push({ type: products[i].type, path, sha256: sha256(b), box: parts[i].box, height_cm: +heightsOf(products)[i].toFixed(2) });
    }
    tag = sha256(cutouts.map(c => c.sha256).join(",")).slice(0, 8);
    let scene;
    try { scene = sampleScene(normalizeCrops(parts.map(p => p.crop), heightsOf(products)), colors.bg); }
    catch (e) { if (e instanceof CompositeError) await failComposite(e); throw e; }
    png = encodePng(scene.image);
    checks = { raw: rawPaths, cutouts, sample_bg: sampleBg, tag, placements: scene.placements };
  } else {
    const img = imgs[0];
    /* 패키징 (HSJ 12/3 방법 A)·팝업 (HSJ 12/2 14차): 제품을 합성하지 않고 받은 이미지 그대로 저장해요.
       패키징 제품은 제품 샘플을 참고 사진으로 보고 모델이 그려서, 샘플과 아주 비슷하지만 픽셀까지 같지는 않아요.
       제품 샘플 표시(오려 낸 제품 해시)는 같은 스토리 표시용으로 이어 써요. */
    tag = src.tag;
    png = encodePng(img);
    checks = { mode: idx === 1 ? "reference" : "background", sample: tag, cutouts: src.cutouts.map(c => c.sha256), products_composited: false };
  }
  const path = storyPath(user.id, planId, version.version_no, idx, tag, attempt);
  await retryUpload(() => store.saveStoryImage(client, version.id, idx, path, png), deps.sleep);
  const done = await store.setImageJobState(client, job.id, "background_saved", "done", { output_path: path, checks: { ...checks, output_sha256: sha256(png), warnings } });
  return { path, job_id: job.id, usage: usageOf(done || job), warnings, checks, reused: decision.action === "reuse" };
}

export { KIND_SPEC };
