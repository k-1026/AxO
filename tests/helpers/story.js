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

/* 가짜 배경: 자리 안내 그림을 그대로 크게 (밝은 윗면 / 어두운 앞면 모서리가 정확히 안내 위치에 있어요) */
export function guideBackground(kind, mode) {
  const spec = specFor(kind, mode);
  return encodePng(drawGuide(spec, guideOf(kind, kind === "packaging" ? spec.mode : undefined)));
}

/** 가짜 저장소: plan-images 파일·image_jobs·예산 예약·plan_images 를 메모리에서 흉내 내요 (DB 함수 규칙과 같은 순서) */
export function memoryStoryStore({ budget = 3000, userBudget = 3000, content }) {
  const files = new Map(), jobs = [], images = [];
  let seq = 0;
  const T = ["reserved>released", "reserved>generating", "generating>failed", "generating>uncertain", "generating>background_saved",
    "background_saved>done", "background_saved>composite_failed", "background_saved>background_saved", "composite_failed>background_saved", "composite_failed>composite_failed", "background_saved>unusable", "composite_failed>unusable"];
  const live = () => jobs.filter(j => j.state !== "released");
  return {
    files, jobs, images,
    userClient: () => ({}), getUser: async () => ({ id: "u1" }),
    getPlan: async () => ({ id: "p1", season: "여름", herb: "어성초", purpose: "모공·피지" }),
    getVersion: async () => ({ id: "v1", version_no: 1, content, images: images.map(i => ({ ...i })) }),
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
    async sampleJob(_c, _planId, outputPath) { const j = jobs.find(x => x.idx === 0 && x.state === "done" && x.output_path === outputPath); return j ? { ...j } : null; },
    async reserveImageJob(_c, { versionId, idx, attempt, estimated, cap, manifest }) {
      const ex = jobs.find(j => j.version_id === versionId && j.idx === idx && j.attempt === attempt);
      if (ex && ex.state !== "released") return { status: "exists", job: { ...ex } };
      const c = Math.min(budget, cap), used = live().reduce((a, j) => a + j.estimated_neurons, 0);
      if (used + estimated > c) return { status: "over_budget", used, cap: c };
      if (used + estimated > userBudget) return { status: "over_user_budget", used, cap: userBudget };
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
    }
  };
}
