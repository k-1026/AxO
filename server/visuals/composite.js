/* 스토리 비주얼 에이전트: 생성된 배경 위에 제품 샘플에서 오려 낸 제품 PNG를 코드로 합성해요.
   (2026-12-01 디자인 에이전트 v1 의 검증된 합성·자리 찾기를 그대로 써요. 제품 입력만 '제품 샘플에서 오려 낸 PNG'로 바뀌었어요 — HSJ 12/2)
   - 제품끼리 크기는 normalizeCrops 가 용량별 실제 높이(realHeight, MEJ 12/2)에 맞춰 먼저 줄여 둬요.
   - 그 뒤 배율 하나(s ≤ 1)로 가로·세로를 같이 줄여요 (늘리기·찌그러뜨리기 없음).
   - 그림자는 제품 아래 별도 레이어(배경에만 어둡게)로 먼저 깔고, 그 위에 제품을 알파 합성만 해요.
   - 제품 픽셀에 색·조명 보정, 필터, AI 처리를 하지 않아요. 합성 후에도 다시 처리하지 않아요. */
import { downscaleRgba } from "./resample.js";

import { GUIDES } from "./layout-guide.js";

/* 최종 크기와 제품 놓을 자리. 12/2부터 자리 안내 그림(layout-guide.js)으로 상자·카운터 위치를 정하고,
   합성은 그 그림의 모서리 높이(edge) 근처(±7%)에서만 받은 배경의 실제 줄을 찾아요. (넓게 찾으면 엉뚱한 선을 고르는 문제 — 12/2 결과)
   maxHeight: 가장 큰 제품의 최대 높이(이미지 높이 대비). maxHeightOfSurface: 모서리 폭 대비 최대 높이. 줄이기만 하고 비율은 그대로예요. */
const NEAR = 0.07;
const fromGuide = (g, { near = NEAR, ...extra } = {}) => ({
  zone: { x0: g.edge.x0 - 0.03, x1: g.edge.x1 + 0.03, y0: Math.max(0, g.edge.y - 0.4), y1: Math.min(1, g.edge.y + 0.2) },
  surface: g.edge.y, search: { y0: g.edge.y - near, y1: g.edge.y + near }, guideEdge: g.edge, ...extra
});
export const KIND_SPEC = {
  packaging: { width: 1920, height: 1440, ratio: "4:3", gap: 0.02, maxHeight: 0.3,
    ...fromGuide(GUIDES.packaging.front) },
  popup: { width: 1440, height: 1920, ratio: "3:4", gap: 0.015, maxHeight: 0.11, maxHeightOfSurface: 0.2, requireSurface: true,
    ...fromGuide(GUIDES.popup) }
};
/* 패키징 제품 배치 방식 (HSJ 요청 12/1: 상자 앞에만 두지 말고 상자 안·상자 위 등 다양하게).
   - inside: 열린 상자 안에 세워요. 상자 앞벽 윗모서리 아래로 내려가는 제품 부분은 앞벽에 가려져 보이지 않아요
             (가린 부분은 상자 배경 그대로이고, 보이는 제품 픽셀은 확정 PNG 그대로예요 — 모양을 바꾸는 게 아니라 앞에 있는 벽에 가려지는 것).
   - on_box: 닫힌 상자 뚜껑 위에 세워요 (뚜껑 앞 모서리 위).
   - front : 상자 앞 낮은 받침대 위에 세워요.
   기획안마다(기획안 id + 시도 번호) 정해져서, 받은 배경을 다시 쓸 때도 같은 방식이에요. */
export const PACKAGING_MODES = {
  /* 12/2 안내 그림 1차: 앞벽 윗모서리가 안내(66%)보다 5~8% 높고 약 4° 기울어 나와서 ±10%, ±6°(0.105)까지 찾아요 */
  /* productToBox: 가장 큰 제품 높이 = 상자 폭(안내 그림의 상자 폭) x 비율. 찾은 테두리가 포장지에 가려 짧게 잡혀도 상자 크기에 맞춰요 (HSJ 12/2: 상자 속 제품이 너무 작음).
     200ml 토너(약 15cm)가 폭 25~30cm 선물 상자에 들어간 비율 ≈ 0.5 */
  inside: fromGuide(GUIDES.packaging.inside, { near: 0.1, maxSlope: 0.105, requireSurface: true, occlude: true, insideDepth: 0.25, maxHeight: 0.42, productToBox: 0.5 }),
  on_box: fromGuide(GUIDES.packaging.on_box, { requireSurface: true, maxSlope: 0.15, maxHeight: 0.36, productToBox: 0.45 }),
  front: {}
};
export const MODE_LIST = Object.keys(PACKAGING_MODES);
/* 팝업 선반 칸 (HSJ 12/2: 제품이 카운터 하나에만 있지 않고 선반에도 여러 개). 카운터에 놓은 제품과 같은 배율로 놓아요.
   선반 사이 높이(약 14%)보다 작게 maxHeight 0.1. 받은 배경에서 선반 모서리를 못 찾으면 그 칸은 건너뛰어요. */
export function shelfSpecs() {
  return (GUIDES.popup.shelves || []).map(edge => {
    const g = fromGuide({ edge }, { near: 0.05 });
    return { ...KIND_SPEC.popup, ...g, zone: { ...g.zone, y0: Math.max(0, edge.y - 0.12), y1: Math.min(1, edge.y + 0.02) },
      maxHeight: 0.1, maxHeightOfSurface: undefined, requireSurface: true, gap: 0.012, shelf: true };
  });
}
/** 종류·배치 방식 → 합성 규격 (팝업은 방식 없음) */
export function specFor(kind, mode) {
  const base = KIND_SPEC[kind];
  if (!base) throw new CompositeError(`알 수 없는 이미지 종류: ${kind}`, "kind");
  if (kind !== "packaging" || !mode) return { ...base, mode: kind === "packaging" ? "front" : undefined };
  if (!PACKAGING_MODES[mode]) throw new CompositeError(`알 수 없는 배치 방식: ${mode}`, "mode");
  return { ...base, ...PACKAGING_MODES[mode], mode };
}
/** 기획안 id·시도 번호로 배치 방식을 정해요 (같은 기획안·같은 시도는 늘 같은 방식) */
export function pickPackagingMode(seed = "") {
  let h = 0;
  for (const ch of String(seed)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return MODE_LIST[h % MODE_LIST.length];
}

/* 진열면 찾기 기준: 한 줄에서 밝기가 위아래로 크게 바뀌는(차 > EDGE.diff) 칸이 영역 너비의 EDGE.coverage 이상이면 '모서리'로 봐요. */
/* 자리 찾기 기준 (12/2 A단계): 열마다 '위가 밝고 아래가 어두운' 가장 뚜렷한 경계점을 찾고, 튀는 점을 걸러 선을 맞춰요.
   diff: 경계로 볼 최소 밝기 차 · tol: 선에서 이 거리(px) 안의 점만 같은 선 · gap: 이 폭(px)까지 끊겨도 이어진 선으로 봄
   guide: 찾은 선이 안내 그림 모서리 폭의 60% 이상 이어지고 겹쳐야 해요 (엉뚱한 선 거절) · rim: 상자 안 테두리를 열마다 따라갈 때 선에서 볼 범위(px) */
export const EDGE = { diff: 10, tol: 6, gap: 40, guide: 0.6, rim: 40, minPoints: 12, margin: 0.06, sink: 4, maxSlope: 0.06, colStep: 2 };
export const MIN_SHOWN = 0.6; // 상자 안에 넣어도 제품 불투명 부분의 60% 이상은 보여야 해요
export const SHADOW = { opacity: 0.32, widthRatio: 0.45, heightRatio: 0.06 };

export class CompositeError extends Error {
  constructor(message, code) { super(message); this.name = "CompositeError"; this.code = code; }
}

export const zonePx = spec => ({
  x0: Math.round(spec.zone.x0 * spec.width), x1: Math.round(spec.zone.x1 * spec.width),
  y0: Math.round(spec.zone.y0 * spec.height), y1: Math.round(spec.zone.y1 * spec.height)
});

/* 보이는 픽셀(알파 > 0) 범위와, 바닥에 닿는 줄(알파 ≥ 128 인 가장 아래 줄) */
export function visibleBounds({ width, height, data }) {
  let x0 = width, y0 = height, x1 = -1, y1 = -1, foot = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const a = data[(y * width + x) * 4 + 3];
    if (!a) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (a >= 128 && y > foot) foot = y;
  }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1, foot: foot < 0 ? y1 : foot };
}

const lum = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
/** 모서리 선의 x 위치에서의 높이 (기울기 포함) */
export const lineY = (s, x) => Math.round(s.y + s.slope * (x - s.xc));

/* 위가 밝고 아래가 어두우면 양수인 세로 밝기 변화: 위 10줄 중앙값 - 아래 10줄 중앙값.
   중앙값이라 포장지 무늬·글자 같은 가는 선은 무시되고, 넓은 면이 바뀌는 테두리·모서리만 남아요 (12/2 A단계). */
const WIN = 10;
function gradField(bg) {
  const W = bg.width, H = bg.height, d = bg.data, L = new Float32Array(W * H);
  for (let i = 0, k = 0; i < d.length; i += 4, k++) L[k] = lum(d, i);
  const cache = new Map();
  const med = (x, y0, y1) => { const a = []; for (let y = y0; y < y1; y++) a.push(L[y * W + x]); a.sort((p, q) => p - q); return a[a.length >> 1]; };
  return (x, y) => {
    if (y < WIN || y >= H - WIN || x < 0 || x >= W) return 0;
    const k = y * W + x;
    let v = cache.get(k);
    if (v === undefined) { v = med(x, y - WIN, y) - med(x, y + 1, y + 1 + WIN); cache.set(k, v); }
    return v;
  };
}

/* 열 하나에서 [y0, y1) 안의 가장 뚜렷한 경계 줄. 중앙값 창 때문에 최대값이 몇 줄 평평하게 이어져서, 그 구간의 가운데를 써요. */
function bestRow(field, x, y0, y1) {
  let by = -1, bv = EDGE.diff;
  for (let y = y0; y < y1; y++) { const v = field(x, y); if (v > bv) { bv = v; by = y; } }
  if (by < 0) return -1;
  let end = by;
  while (end + 1 < y1 && field(x, end + 1) >= bv - 0.5) end++;
  return Math.round((by + end) / 2);
}

/* 점들에 맞는 선: 두 점씩 골라 기울기 범위 안의 선을 만들고, 가장 많은 점이 붙는 선을 고른 뒤 그 점들로 다듬어요 (튀는 점 무시) */
function fitLine(pts, maxSlope, tol) {
  let best = null;
  const step = Math.max(1, Math.floor(pts.length / 120));
  for (let i = 0; i < pts.length; i += step) for (let j = i + 1; j < pts.length; j += step) {
    const a = pts[i], b = pts[j];
    if (b.x - a.x < 20) continue;
    const sl = (b.y - a.y) / (b.x - a.x);
    if (Math.abs(sl) > maxSlope) continue;
    let n = 0;
    for (const p of pts) if (Math.abs(p.y - (a.y + sl * (p.x - a.x))) <= tol) n++;
    if (!best || n > best.n || (n === best.n && Math.abs(sl) < Math.abs(best.sl))) best = { n, sl, x: a.x, y: a.y };
  }
  if (!best) return null;
  const inl = pts.filter(p => Math.abs(p.y - (best.y + best.sl * (p.x - best.x))) <= tol);
  // 최소제곱으로 다듬기 (기울기는 범위 안으로)
  const n = inl.length, mx = inl.reduce((t, p) => t + p.x, 0) / n, my = inl.reduce((t, p) => t + p.y, 0) / n;
  let sxx = 0, sxy = 0;
  for (const p of inl) { sxx += (p.x - mx) ** 2; sxy += (p.x - mx) * (p.y - my); }
  const sl = Math.max(-maxSlope, Math.min(maxSlope, sxx ? sxy / sxx : 0));
  return { mx, my, slope: +sl.toFixed(4), inliers: inl.filter(p => Math.abs(p.y - (my + sl * (p.x - mx))) <= tol) };
}

/**
 * 받은 배경에서 제품이 설 모서리(받침대·카운터·뚜껑 앞 모서리, 상자 앞벽 테두리)를 찾아요. 배경 픽셀은 읽기만 해요.
 * 1) 안내 그림 모서리 주변(가로 ±8%, 세로 search 범위)에서 열마다 '위 밝음 → 아래 어두움' 경계점 하나
 * 2) 튀는 점을 걸러 선을 맞춤 (포장지·소품에 몇 군데 가려져도 됨)
 * 3) 선이 이어진 구간이 안내 그림 모서리 폭의 60% 이상이고 그 위치와 겹쳐야 통과 (엉뚱한 선 거절)
 * → { y, slope, xc, x0, x1, coverage, guideOverlap } 또는 null
 */
export function findSurface(bg, spec, field = gradField(bg)) {
  if (!spec.search) return null;
  const W = bg.width, H = bg.height, g = spec.guideEdge;
  const maxSlope = spec.maxSlope ?? EDGE.maxSlope;
  const gx0 = Math.round((g ? g.x0 : spec.zone.x0) * W), gx1 = Math.round((g ? g.x1 : spec.zone.x1) * W), gw = gx1 - gx0;
  const X0 = Math.max(0, gx0 - Math.round(0.08 * W)), X1 = Math.min(W, gx1 + Math.round(0.08 * W));
  const Y0 = Math.round(spec.search.y0 * H), Y1 = Math.round(spec.search.y1 * H);
  const pts = [];
  for (let x = X0; x < X1; x += EDGE.colStep) {
    const by = bestRow(field, x, Y0, Y1);
    if (by >= 0) pts.push({ x, y: by });
  }
  if (pts.length < EDGE.minPoints) return null;
  const fit = fitLine(pts, maxSlope, EDGE.tol);
  if (!fit || fit.inliers.length < EDGE.minPoints) return null;
  // 선이 이어진 가장 긴 구간 (gap px 까지 끊겨도 이어진 것으로)
  const xs = fit.inliers.map(p => p.x).sort((a, b) => a - b);
  let seg = { x0: xs[0], x1: xs[0], n: 1 }, cur = { ...seg };
  for (let k = 1; k < xs.length; k++) {
    if (xs[k] - cur.x1 <= EDGE.gap) { cur.x1 = xs[k]; cur.n++; } else cur = { x0: xs[k], x1: xs[k], n: 1 };
    if (cur.x1 - cur.x0 > seg.x1 - seg.x0) seg = { ...cur };
  }
  const x0 = seg.x0, x1 = seg.x1 + 1;
  const overlap = Math.max(0, Math.min(x1, gx1) - Math.max(x0, gx0));
  if (x1 - x0 < EDGE.guide * gw || overlap < EDGE.guide * gw) return null; // 안내 그림 위치와 맞지 않으면 쓰지 않아요
  const xc = Math.round((gx0 + gx1) / 2);
  return { y: Math.round(fit.my + fit.slope * (xc - fit.mx)), slope: fit.slope, xc, x0, x1,
    coverage: +(seg.n / Math.max(1, (x1 - x0) / EDGE.colStep)).toFixed(3), guideOverlap: +(overlap / gw).toFixed(3) };
}

/* 상자 안: 앞벽 테두리를 열마다 따라가요. 맞춘 선 ±rim px 안에서 가장 뚜렷한 '위 밝음 → 아래 어두움' 경계,
   없으면 선 높이. 튀는 값은 7칸 가운데값으로 눌러요. → x0..x1-1 각 열의 테두리 높이 */
function rimProfile(s, field, x0 = s.x0, x1 = s.x1) {
  const raw = [];
  for (let x = x0; x < x1; x++) {
    const base = lineY(s, x);
    const by = bestRow(field, x, base - EDGE.rim, base + EDGE.rim + 1);
    raw.push(by >= 0 ? by : base);
  }
  return raw.map((_, i) => {
    const w = raw.slice(Math.max(0, i - 3), Math.min(raw.length, i + 4)).sort((a, b) => a - b);
    return w[w.length >> 1];
  });
}

/** 제품을 놓을 실제 자리: 모서리 선을 찾으면 그 선 위(또는 상자 안), 못 찾으면 정해 둔 자리 바닥 + 경고 */
export function placementZone(bg, spec) {
  const z = zonePx(spec), capH = Math.round((spec.maxHeight ?? 1) * spec.height);
  const field = gradField(bg);
  const s = findSurface(bg, spec, field);
  if (!s) return { zone: z, surface: null, occlusion: null, warning: "받은 배경에서 진열면 모서리를 찾지 못해 정해 둔 자리 바닥에 놓았어요 (위치를 눈으로 확인해 주세요)." };
  const g = spec.guideEdge, gx0 = g ? Math.round(g.x0 * spec.width) : s.x0, gx1 = g ? Math.round(g.x1 * spec.width) : s.x1;
  // 상자 안: 테두리가 포장지에 가려 짧게 잡혀도 제품은 상자 폭 전체(안내 그림 상자 ∪ 찾은 테두리)에 놓고, 그 폭 전체에서 테두리를 따라가요
  const span = spec.occlude ? { x0: Math.max(z.x0, Math.min(s.x0, gx0)), x1: Math.min(z.x1, Math.max(s.x1, gx1)) } : { x0: s.x0, x1: s.x1 };
  const m = Math.round(EDGE.margin * (span.x1 - span.x0));
  // 크기 상한: 패키징은 상자 폭 x productToBox (상자와 제품 비율), 팝업은 카운터 폭 x maxHeightOfSurface (카운터 1.2~1.5m 에 15cm 안팎 용기)
  const capS = spec.productToBox && g ? Math.min(capH, Math.round(spec.productToBox * (gx1 - gx0)))
    : spec.maxHeightOfSurface ? Math.min(capH, Math.round(spec.maxHeightOfSurface * (s.x1 - s.x0))) : capH;
  const x0 = Math.max(z.x0, span.x0 + m), x1 = Math.min(z.x1, span.x1 - m);
  const ya = lineY(s, x0), yb = lineY(s, x1);
  // 제품 바닥: 모서리 선 바로 위(sink) / 상자 안이면 선 아래로 제품 높이 x insideDepth (앞벽에 가려지는 부분)
  const depthMax = spec.occlude ? Math.round(spec.insideDepth * capS) : -EDGE.sink;
  const zone = { x0, x1, y0: Math.max(0, Math.min(ya, yb) - EDGE.sink - capS), y1: Math.min(spec.height, Math.max(ya, yb) + depthMax) };
  const occlusion = spec.occlude ? { y: s.y, slope: s.slope, xc: s.xc, x0: span.x0, x1: span.x1, rim: rimProfile(s, field, span.x0, span.x1) } : null;
  if (x1 - x0 < 0.1 * spec.width) {
    if (spec.requireSurface) return { zone, surface: null, occlusion: null, warning: null };
    return { zone: z, surface: s, occlusion: null, warning: "찾은 진열면이 너무 좁아 정해 둔 자리 바닥에 놓았어요 (위치를 눈으로 확인해 주세요)." };
  }
  return { zone, surface: s, occlusion, capH: capS, warning: null };
}

/** 상자 앞벽에 가려지는 칸인지 (열마다 따라간 테두리 아래) */
export const isHidden = (occ, X, Y) => !!occ && X >= occ.x0 && X < occ.x1 && Y >= occ.rim[X - occ.x0];

/** 제품 하나의 보이는 바닥 줄이 와야 할 높이 (가운데 x 기준, 모서리 선을 따라요) */
export function footLine(where, spec, cx, visibleHeight) {
  const s = where.surface;
  if (!s) return where.zone.y1;
  return spec.occlude ? lineY(s, cx) + Math.round(spec.insideDepth * visibleHeight) : lineY(s, cx) - EDGE.sink;
}

/**
 * 제품끼리 크기 맞추기: 제품 샘플 이미지 속 높이는 모델이 정해서 실제 비율과 조금 달라요.
 * 높이가 용량별 실제 높이(realHeight)에 비례하도록 줄이기만 해요 (확대 없음, 가로·세로 같은 배율).
 * heightsCm: 제품 순서대로 실제 높이(cm). → 줄인 RGBA 목록 (가장 많이 줄여야 하는 제품 기준)
 */
export function normalizeCrops(crops, heightsCm) {
  if (!crops.length || crops.length !== heightsCm.length) throw new CompositeError("제품 수와 실제 높이 수가 달라요.", "normalize");
  if (!heightsCm.every(h => h > 0)) throw new CompositeError("제품 실제 높이를 확인해 주세요.", "normalize");
  const unit = Math.min(...crops.map((c, i) => c.height / heightsCm[i])); // px/cm — 모든 제품이 줄이기만 하도록 가장 작은 값
  return crops.map((c, i) => {
    const h = Math.max(1, Math.min(c.height, Math.round(heightsCm[i] * unit)));
    const w = Math.max(1, Math.min(c.width, Math.round(c.width * h / c.height)));
    return downscaleRgba(c, w, h);
  });
}

/** 제품들을 놓을 자리와 배율. 모든 제품에 같은 배율(normalizeCrops 로 맞춘 상대 크기)을 써요. */
export function layoutProducts(crops, spec, zone = zonePx(spec), capOverride) {
  const z = zone, gap = Math.round(spec.gap * spec.width);
  const zw = z.x1 - z.x0, zh = z.y1 - z.y0;
  const sumW = crops.reduce((a, c) => a + c.width, 0), maxH = Math.max(...crops.map(c => c.height));
  // 기울어진 선이면 영역 높이에 기울기 폭이 섞여서, 놓을 자리에서 정한 제품 높이 상한(capOverride)을 따로 써요
  const capH = Math.min(capOverride ?? Infinity, spec.maxHeight ? Math.min(zh, spec.maxHeight * spec.height) : zh);
  const s = Math.min(1, (zw - gap * (crops.length - 1)) / sumW, capH / maxH);
  if (!(s > 0)) throw new CompositeError("제품을 놓을 자리가 부족해요.", "layout");
  const sizes = crops.map(c => ({ w: Math.max(1, Math.round(c.width * s)), h: Math.max(1, Math.round(c.height * s)) }));
  const total = sizes.reduce((a, d) => a + d.w, 0) + gap * (crops.length - 1);
  let x = z.x0 + Math.floor((zw - total) / 2);
  return { scale: s, zone: z, items: sizes.map(d => { const it = { x, w: d.w, h: d.h }; x += d.w + gap; return it; }) };
}

/* 그림자 레이어: 배경에만 어둡게 곱해요 (제품보다 먼저, 제품 아래). */
export function applyShadows(bg, shadows) {
  const out = new Uint8Array(bg.data);
  for (const { cx, cy, rx, ry } of shadows) {
    for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(bg.height, Math.ceil(cy + ry)); y++) {
      for (let x = Math.max(0, Math.floor(cx - rx)); x < Math.min(bg.width, Math.ceil(cx + rx)); x++) {
        const d = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2;
        if (d >= 1) continue;
        const k = 1 - SHADOW.opacity * (1 - d) ** 1.5, i = (y * bg.width + x) * 4;
        out[i] = Math.round(out[i] * k); out[i + 1] = Math.round(out[i + 1] * k); out[i + 2] = Math.round(out[i + 2] * k);
      }
    }
  }
  return { width: bg.width, height: bg.height, data: out };
}

/** 배경은 불투명으로 봐요 (배경 PNG에 투명 칸이 있어도 알파만 255로. 배경 색은 그대로) */
export function opaqueBackground(bg) {
  const data = new Uint8Array(bg.data);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { width: bg.width, height: bg.height, data };
}

/** 알파 합성 한 칸: 제품 값 × 알파 + 배경 × (1 − 알파) */
export const over = (p, a, b) => Math.round((p * a + b * (255 - a)) / 255);

/**
 * background: 생성된 배경 RGBA (정확히 spec 크기여야 해요 — 크기가 다르면 키우지 않고 멈춰요)
 * crops: 확정 제품 PNG에서 PRODUCT_BOX 로 자른 RGBA 목록 (화면 순서)
 */
export function compositeProducts(background, crops, spec) {
  if (background.width !== spec.width || background.height !== spec.height) {
    throw new CompositeError(`배경 크기가 ${background.width}×${background.height}라 ${spec.width}×${spec.height}로 합성하지 않았어요 (확대하지 않아요).`, "bg_dims");
  }
  const where = placementZone(background, spec);
  // 팝업은 카운터가 없으면 제품이 길거리에 떠 보여요 (12/1 2차 결과). 진열면을 못 찾으면 합성하지 않고 멈춰요.
  if (spec.requireSurface && !where.surface) throw new CompositeError("받은 배경에서 제품을 놓을 자리(카운터·상자 모서리)를 찾지 못해 합성하지 않았어요. 배경을 다시 만들어야 해요.", "no_surface");
  const occ = where.occlusion;
  const hidden = (X, Y) => isHidden(occ, X, Y);
  const lay = layoutProducts(crops, spec, where.zone, where.capH);
  const layers = crops.map((c, i) => downscaleRgba(c, lay.items[i].w, lay.items[i].h));
  const placements = layers.map((layer, i) => {
    const vb = visibleBounds(layer);
    if (!vb) throw new CompositeError("보이는 제품 픽셀이 없어요.", "empty_product");
    // 보이는 픽셀의 가장 아래 줄을 자리의 바닥선에 맞춰요 (반사·잔여물까지 자리 안에 들어오게). 그림자는 불투명 바닥 줄(foot)에 깔아요.
    // 상자 안: 각 제품의 보이는 높이 × insideDepth 만큼만 앞벽 아래로 내려가요 (작은 제품이 너무 많이 가려지지 않게)
    // 보이는 바닥 줄을 모서리 선(가운데 x 기준)에 맞춰요. 상자 안이면 보이는 높이 x insideDepth 만큼 선 아래(앞벽 뒤)로.
    const cx = lay.items[i].x + Math.round((vb.x0 + vb.x1) / 2);
    const y = footLine(where, spec, cx, vb.y1 - vb.y0) - vb.y1;
    return { ...lay.items[i], y, scale: lay.scale, visible: vb, source: { width: crops[i].width, height: crops[i].height } };
  });
  // 상자 안에 넣을 때는 바닥이 앞벽에 가려져 그림자를 깔지 않아요
  const shadows = occ ? [] : placements.map(p => ({
    cx: p.x + (p.visible.x0 + p.visible.x1) / 2, cy: p.y + p.visible.foot + 1,
    rx: Math.max(2, (p.visible.x1 - p.visible.x0) * SHADOW.widthRatio), ry: Math.max(2, (p.visible.x1 - p.visible.x0) * SHADOW.heightRatio)
  }));
  const base = applyShadows(opaqueBackground(background), shadows);
  const out = new Uint8Array(base.data);
  placements.forEach((p, i) => {
    const L = layers[i];
    let opaque = 0, shown = 0;
    for (let y = 0; y < L.height; y++) for (let x = 0; x < L.width; x++) {
      const s = (y * L.width + x) * 4, a = L.data[s + 3];
      if (!a) continue;
      const X = p.x + x, Y = p.y + y;
      if (X < 0 || Y < 0 || X >= spec.width || Y >= spec.height) throw new CompositeError("제품이 이미지 밖으로 나가요.", "out_of_canvas");
      if (a === 255) opaque++;
      if (hidden(X, Y)) continue; // 상자 앞벽에 가려지는 부분: 배경(앞벽) 그대로
      if (a === 255) shown++;
      const d = (Y * spec.width + X) * 4;
      out[d] = over(L.data[s], a, out[d]); out[d + 1] = over(L.data[s + 1], a, out[d + 1]); out[d + 2] = over(L.data[s + 2], a, out[d + 2]); out[d + 3] = 255;
    }
    p.shownRatio = opaque ? +(shown / opaque).toFixed(3) : 0;
    if (p.shownRatio < MIN_SHOWN) throw new CompositeError(`${i + 1}번 제품이 상자에 너무 많이 가려져요 (보이는 부분 ${Math.round(p.shownRatio * 100)}%).`, "too_hidden");
  });
  return { image: { width: spec.width, height: spec.height, data: out }, placements, shadows, scale: lay.scale, zone: lay.zone, surface: where.surface, occlusion: occ, mode: spec.mode, warnings: where.warning ? [where.warning] : [] };
}
