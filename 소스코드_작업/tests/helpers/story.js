/* 스토리 비주얼 에이전트 테스트 도우미: 네트워크·Supabase·Cloudflare 없이 쓰는 가짜 저장소와 가짜 이미지. */
import { encodePng } from "../../server/visuals/png.js";
import { drawGuide, guideOf } from "../../server/visuals/layout-guide.js";
import { specFor } from "../../server/visuals/composite.js";

export function solid(width, height, [r, g, b, a = 255]) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a; }
  return { width, height, data };
}
export function fillRect(img, x0, y0, x1, y1, [r, g, b]) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * img.width + x) * 4; img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255; }
}

/* 가짜 제품 샘플: 흰 배경에 제품 n개(색 직사각형) + 제품 사이를 잇는 옅은 바닥 그림자 띠 */
export const SAMPLE_RECTS = [[200, 260, 330, 860, [120, 170, 130]], [420, 640, 640, 860, [150, 200, 180]], [730, 300, 850, 860, [90, 140, 120]]];
export function sampleImage(rects = SAMPLE_RECTS) {
  const img = solid(1024, 1024, [255, 255, 255]);
  fillRect(img, rects[0][0] - 20, 846, rects[rects.length - 1][2] + 20, 858, [228, 228, 228]); // 그림자 띠
  for (const [x0, y0, x1, y1, c] of rects) fillRect(img, x0, y0, x1, y1, c);
  return img;
}
export const samplePng = rects => encodePng(sampleImage(rects));

/* 가짜 제품 1개 원본 (제품당 1장, HSJ 12/3 §35): 512×1024 흰 배경에 색 직사각형. rects 로 개수를 바꿔 '쓸 수 없는 이미지'를 흉내 내요 */
export const PRODUCT_RECTS = [[180, 300, 330, 900, [120, 170, 130]]];
export function productImage(rects = PRODUCT_RECTS) {
  const img = solid(512, 1024, [255, 255, 255]);
  for (const [x0, y0, x1, y1, c] of rects) fillRect(img, x0, y0, x1, y1, c);
  return img;
}
export const productPng = rects => encodePng(productImage(rects));
export const TWO_IN_ONE = [[60, 300, 200, 900, [120, 170, 130]], [300, 300, 450, 900, [90, 140, 120]]];

/* 가짜 배경: 자리 안내 그림을 그대로 크게 (밝은 윗면 / 어두운 앞면 모서리가 정확히 안내 위치에 있어요) */
export function guideBackground(kind, mode) {
  const spec = specFor(kind, mode);
  return encodePng(drawGuide(spec, guideOf(kind, kind === "packaging" ? spec.mode : undefined)));
}

/** 가짜 저장소: plan-images 파일·image_jobs·예산 예약·plan_images·관리자 알림·대기열을 메모리에서 흉내 내요 (DB 함수 규칙과 같은 순서)
 *  앱 전체 하루 예산 하나만 있어요 (사용자별 한도 없음). state.budget 으로 바꿀 수 있어요. */
export function memoryStoryStore({ budget = 3000, content }) {
  const files = new Map(), jobs = [], images = [], queue = [], alerts = [];
  const state = { budget, versionId: "v1" };
  let seq = 0, qseq = 0, tick = 0;
  const stamp = () => new Date(Date.UTC(2026, 11, 3, 0, 0, tick++)).toISOString();
  const T = ["reserved>released", "reserved>generating", "generating>failed", "generating>uncertain", "generating>background_saved",
    "background_saved>done", "background_saved>composite_failed", "background_saved>background_saved", "composite_failed>background_saved", "composite_failed>composite_failed", "background_saved>unusable", "composite_failed>unusable"];
  const live = () => jobs.filter(j => j.state !== "released");
  return {
    files, jobs, images, queue, alerts, state,
    userClient: () => ({}), getUser: async () => ({ id: "u1" }),
    serviceClient: userId => ({ actAs: userId ?? null }),
    getPlan: async () => ({ id: "p1", season: "여름", herb: "어성초", purpose: "모공·피지" }),
    getVersion: async () => ({ id: state.versionId, version_no: 1, content, images: images.map(i => ({ ...i })) }),
    listVersionNos: async () => [1],
    signedUrls: async (_c, paths) => Object.fromEntries(paths.map(p => [p, `https://signed/${p}`])),
    async readFile(_c, p) { if (!files.has(p)) throw Object.assign(new Error("not found"), { status: 404 }); return files.get(p); },
    async uploadFile(_c, p, bytes, _t, { upsert = false } = {}) { if (files.has(p) && !upsert) throw new Error("exists"); files.set(p, bytes); return p; },
    async saveStoryImage(_c, versionId, idx, path, bytes) {
      files.set(path, bytes);
      const k = images.findIndex(i => i.idx === idx);
      if (k >= 0) images[k] = { idx, path }; else images.push({ idx, path });
      return path;
    },
    async imageJobs(_c, versionId, idx) { return jobs.filter(j => j.version_id === versionId && j.idx === idx).sort((a, b) => b.attempt - a.attempt).map(j => ({ ...j })); },
    async versionJobs(_c, versionId) { return jobs.filter(j => j.version_id === versionId).map(j => ({ ...j })); },
    async sampleJob(_c, _planId, outputPath) { const j = jobs.find(x => x.idx === 0 && x.state === "done" && x.output_path === outputPath); return j ? { ...j } : null; },
    async reserveImageJob(c0, { versionId, idx, attempt, estimated, cap, manifest, regenerate = false }) {
      const ex = jobs.find(j => j.version_id === versionId && j.idx === idx && j.attempt === attempt);
      if (ex && ex.state !== "released") return { status: "exists", job: { ...ex } };
      const c = Math.min(state.budget, cap), used = live().reduce((a, j) => a + j.estimated_neurons, 0);
      if (used + estimated > c) {
        const a = alerts.find(x => x.usage_day === "2026-12-03");
        if (a) Object.assign(a, { cap: c, used, blocked_count: a.blocked_count + 1 }); else alerts.push({ usage_day: "2026-12-03", cap: c, used, blocked_count: 1 });
        const enqueue = !c0?.actAs; // Cron(서비스)이 부르면 다시 넣지 않아요
        if (enqueue && !queue.some(q => q.version_id === versionId && q.idx === idx && ["waiting", "running"].includes(q.state)))
          queue.push({ id: `q${++qseq}`, user_id: "u1", plan_id: "p1", version_id: versionId, idx, regenerate, state: "waiting", tries: 0, last_error: null, created_at: stamp(), updated_at: stamp() });
        return { status: "over_budget", used, cap: c, queued: enqueue };
      }
      const now = new Date().toISOString();
      const job = { id: `job${++seq}`, version_id: versionId, idx, attempt, state: "reserved", estimated_neurons: estimated, actual_neurons: null, product_manifest: manifest, created_at: now, updated_at: now };
      jobs.push(job);
      return { status: "reserved", job: { ...job } };
    },
    async setImageJobState(_c, id, from, to, f = {}) {
      const j = jobs.find(x => x.id === id);
      if (!j || j.state !== from || !T.includes(`${from}>${to}`)) return null;
      Object.assign(j, { state: to, updated_at: new Date().toISOString() },
        f.background_path ? { background_path: f.background_path } : {}, f.output_path ? { output_path: f.output_path } : {},
        { error_code: ["failed", "uncertain", "composite_failed", "unusable"].includes(to) ? f.error_code : null }, f.checks ? { checks: f.checks } : {});
      return { ...j };
    },
    async queuedImages(_c, versionId) { return [...new Set(queue.filter(q => q.version_id === versionId && ["waiting", "running"].includes(q.state)).map(q => q.idx))].sort(); },
    async requeueStale(_db, olderThanIso) { for (const q of queue) if (q.state === "running" && q.updated_at < olderThanIso) q.state = "waiting"; },
    async waitingQueue(_db, limit = 50) { return queue.filter(q => q.state === "waiting").sort((a, b) => a.created_at.localeCompare(b.created_at) || a.idx - b.idx).slice(0, limit).map(q => ({ ...q })); },
    async setQueueState(_db, id, from, to, { error = null, tries } = {}) {
      const q = queue.find(x => x.id === id);
      if (!q || q.state !== from) return null;
      Object.assign(q, { state: to, last_error: error, updated_at: stamp() }, tries != null ? { tries } : {});
      return { ...q };
    }
  };
}
