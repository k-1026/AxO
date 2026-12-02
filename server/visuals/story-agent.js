/* 스토리 비주얼 에이전트: 기획안 1건 → 이미지 3장 (0 제품 샘플 · 1 제품 패키징 · 2 브랜드 팝업). 설계: docs/superpowers/specs/2026-12-02-story-visual-agent-design.md
   서버가 단계·검수·종료 조건을 직접 정해요 (별도 LLM 없음).
   - 0번: Cloudflare 로 제품 샘플(흰 단색 배경) 1장 → 코드로 제품을 오려 냄 → 오려 낸 제품을 콘셉트 색 배경에 다시 놓아 저장 (Q4).
   - 1·2번: 0번에서 오려 낸 제품 PNG를 그대로(해시 확인) 쓰고, Cloudflare 로 배경만 만든 뒤 코드로 합성·검수.
   - 크기: 제품끼리는 용량별 실제 높이(realHeight), 제품↔상자·카운터는 composite.js 비율.
   - 실패하면 그 자리에서 멈추고 기록해요. 자동 재시도·다른 모델로 바꾸기·유료 전환·확대 보정 없음.
   - 받은 이미지는 저장해 두고, 합성만 실패하면 다음 요청은 다시 생성하지 않고 저장한 이미지로 다시 처리해요. */
import { HttpError } from "../http.js";
import { CloudflareImageError } from "../llm/cloudflare.js";
import { realHeight } from "../../src/config/rules.js";
import { lineDesign } from "../../src/core/palette.js";
import { samplePrompt, packagingPrompt, popupPrompt, validColors, SAMPLE_SIZE } from "./story-prompt.js";
import { cutoutProducts, CutoutError } from "./cutout.js";
import { KIND_SPEC, specFor, pickPackagingMode, compositeProducts, normalizeCrops, shelfSpecs, findSurface, layoutProducts, visibleBounds, applyShadows, over, CompositeError } from "./composite.js";
import { inspectComposite, InspectionError } from "./inspect.js";
import { guideOf, guideImage } from "./layout-guide.js";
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
  const spec = idx === 0 ? { ...SAMPLE_SIZE } : specFor(idx === 1 ? "packaging" : "popup", mode);
  let job = decision.job, bytes;

  if (decision.action === "reuse") {
    if (!sameManifest(job.product_manifest, manifest)) throw new HttpError(409, "이미지를 받은 뒤 제품 샘플이 바뀌었어요. [다시 만들기]로 새로 만들어 주세요.", { code: "manifest_changed" });
    bytes = await store.readFile(client, job.background_path);
    if (job.state === "composite_failed") {
      job = await store.setImageJobState(client, job.id, "composite_failed", "background_saved", {});
      if (!job) throw new HttpError(409, "이미지를 만들고 있어요. 잠시 후 다시 확인해 주세요.");
    }
  } else {
    const designs = Array.isArray(content.designs) ? content.designs : [];
    const packDesign = designs.find(d => d?.kind === "제품 패키징"), popDesign = designs.find(d => d?.kind === "오프라인 팝업 디자인");
    const refs = idx === 0 ? [] : [guideImage(spec, guideOf(idx === 1 ? "packaging" : "popup", mode))];
    const prompt = idx === 0 ? samplePrompt({ plan: content.plan, colors })
      : idx === 1 ? packagingPrompt({ spec, plan: content.plan, colors, design: packDesign })
      : popupPrompt({ spec, plan: content.plan, colors, design: popDesign, packaging: packDesign?.description });
    const estimated = estimateNeurons(spec, refs);
    if (decision.action === "new") {
      const r = await store.reserveImageJob(client, { versionId: version.id, idx, attempt, estimated, cap: appDailyCap(env), manifest });
      if (r.status === "over_budget") throw new HttpError(429, `오늘 이 앱의 이미지 예산(자체 추정 ${r.cap} Neurons)을 넘어 만들지 않았어요. 내일(오전 9시, 00:00 UTC) 다시 시도해 주세요.`, { code: "over_budget" });
      if (r.status === "over_user_budget") throw new HttpError(429, "오늘 내 이미지 생성 한도를 넘어 만들지 않았어요. 내일 다시 시도해 주세요.", { code: "over_user_budget" });
      if (r.status === "exists") throw new HttpError(409, "이미지를 만들고 있어요. 잠시 후 다시 확인해 주세요.");
      if (r.status !== "reserved" || !r.job) throw new HttpError(404, "기획안 버전을 찾지 못했어요.");
      job = r.job;
    }
    const started = await store.setImageJobState(client, job.id, "reserved", "generating", {});
    if (!started) throw new HttpError(409, "이미지를 만들고 있어요. 잠시 후 다시 확인해 주세요.");
    job = started;
    try {
      bytes = (await deps.generateImage({ prompt, width: spec.width, height: spec.height, images: refs.map(r => ({ bytes: r.bytes, mime: r.mime, name: r.name })) })).bytes;
    } catch (e) {
      const code = e instanceof CloudflareImageError ? e.code : "unknown";
      await store.setImageJobState(client, job.id, "generating", code === "timeout" || code === "network" || code === "unknown" ? "uncertain" : "failed", { error_code: code });
      if (e instanceof CloudflareImageError) throw cfToHttp(e);
      throw e;
    }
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
    const ext = imageKind(bytes) === "png" ? "png" : "jpg";
    const rawPath = `${user.id}/${planId}/jobs/${job.id}-raw.${ext}`;
    try { await store.uploadFile(client, rawPath, bytes, ext === "png" ? "image/png" : "image/jpeg"); }
    catch (e) { await store.setImageJobState(client, job.id, "generating", "failed", { error_code: "raw_upload" }); throw e; }
    job = (await store.setImageJobState(client, job.id, "generating", "background_saved", { background_path: rawPath })) || { ...job, state: "background_saved", background_path: rawPath };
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
  const img = decodeImage(bytes);
  let png, checks, tag, warnings = [];
  if (idx === 0) {
    let cut;
    try { cut = cutoutProducts(img, products.length); }
    catch (e) { if (e instanceof CutoutError) await unusable(e.code, e.message); throw e; }
    const cutouts = [];
    for (let i = 0; i < cut.parts.length; i++) {
      const b = encodePng(cut.parts[i].crop), path = `${user.id}/${planId}/jobs/${job.id}-cut-${i + 1}.png`;
      await store.uploadFile(client, path, b, "image/png", { upsert: true });
      cutouts.push({ type: products[i].type, path, sha256: sha256(b), box: cut.parts[i].box, height_cm: +heightsOf(products)[i].toFixed(2) });
    }
    tag = sha256(cutouts.map(c => c.sha256).join(",")).slice(0, 8);
    let scene;
    try { scene = sampleScene(normalizeCrops(cut.parts.map(p => p.crop), heightsOf(products)), colors.bg); }
    catch (e) { if (e instanceof CompositeError) await failComposite(e); throw e; }
    png = encodePng(scene.image);
    checks = { cutouts, sample_bg: cut.bg, tag, placements: scene.placements };
  } else {
    tag = src.tag;
    const crops = normalizeCrops(src.crops, heightsOf(products).slice(0, src.crops.length));
    if (src.crops.length !== products.length) warnings.push("제품 샘플을 만든 뒤 기획안 제품 수가 바뀌었어요. 제품 샘플을 다시 만들면 맞춰져요.");
    let result, report;
    try {
      result = compositeProducts(img, crops, spec);
      report = inspectComposite({ final: result.image, background: img, crops, result, spec });
    } catch (e) {
      if (e instanceof CompositeError && e.code === "no_surface") await unusable("no_surface", "받은 배경에서 제품을 놓을 자리를 찾지 못했어요.");
      if (e instanceof CompositeError || e instanceof InspectionError || e instanceof ImageFormatError) await failComposite(e);
      throw e;
    }
    warnings.push(...(result.warnings || []));
    let final = result.image;
    const shelves = [];
    if (idx === 2) {
      /* 팝업: 선반 칸에도 같은 제품을 카운터와 같은 배율로 놓아요 (HSJ 12/2 참고 이미지). 칸마다 앞 결과를 배경으로 다시 합성·검수해요.
         선반 모서리를 못 찾거나 칸에 맞지 않으면 그 칸만 건너뛰어요 (카운터는 꼭 있어야 해요). */
      const small = crops.map(c => downscaleRgba(c, Math.max(1, Math.round(c.width * result.scale)), Math.max(1, Math.round(c.height * result.scale))));
      shelfSpecs().forEach((sh, k) => {
        if (!findSurface(final, sh)) { shelves.push({ shelf: k + 1, placed: false, why: "선반 모서리 없음" }); return; }
        try {
          const r = compositeProducts(final, small, sh);
          const rep = inspectComposite({ final: r.image, background: final, crops: small, result: r, spec: sh });
          if (r.scale < 1) warnings.push(`${k + 1}번 선반이 좁아 제품을 조금 더 작게 놓았어요.`);
          final = r.image;
          shelves.push({ shelf: k + 1, placed: true, checks: rep.checks.filter(c => !c.ok).length === 0 });
        } catch (e) {
          if (!(e instanceof CompositeError || e instanceof InspectionError)) throw e;
          shelves.push({ shelf: k + 1, placed: false, why: e.message });
        }
      });
    }
    png = encodePng(final);
    checks = { checks: report.checks, mode: spec.mode, sample: tag, cutouts: src.cutouts.map(c => c.sha256), ...(idx === 2 ? { shelves } : {}) };
  }
  const path = storyPath(user.id, planId, version.version_no, idx, tag, attempt);
  await store.saveStoryImage(client, version.id, idx, path, png);
  const done = await store.setImageJobState(client, job.id, "background_saved", "done", { output_path: path, checks: { ...checks, output_sha256: sha256(png), warnings } });
  return { path, job_id: job.id, usage: usageOf(done || job), warnings, checks, reused: decision.action === "reuse" };
}

export { KIND_SPEC };
