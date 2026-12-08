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
  /* 팝업 (HSJ 12/2 2차: 거리에서 본 매장 정면 · 쇼윈도 가운데 진열대). preferTop: 진열대 아래 판 경계가 아니라 맨 위 모서리 (4단계: 카운터 아래 판 선에 떠 보임).
     clear: 받은 배경에서 제품 자리에 소품이 있으면 빈 곳으로 옮겨요 (4단계: 선반 제품이 소품과 겹침).
     segGap 12px: 진열대 옆 상자 윗면이 같은 높이에 있으면 넓은 틈(40px)을 건너 이어 붙여 제품이 진열대 밖 허공에 놓여요 (4단계 2차 결과).
     maxHeight 0.06: 도로 건너편에서 찍고 카운터가 매장 안쪽에 있어 작아져요 (5·7차). 실제 비율보다 크게 두지만 카운터 폭의 34%를 넘지 않게.
     near 0.045: 카운터 위 선반(60%)과 아래 정면 문턱(76%)을 피해서 찾아요.
     guideMin 0.5: 모델이 진열대를 안내 그림보다 좁게 그려요 (4단계 2차: 안내 폭의 63%).
     maxSlope 0.01: 정면 사진이라 진열대는 수평이에요. 기울기를 넓게 두면 진열대와 옆 상자 윗면을 잇는 비스듬한 선을 골라 제품이 떠요 (4단계 2차 결과).
    counterCheck: 찾은 선이 카운터가 아니라 매장 바닥 앞 모서리면 합성하지 않고 다시 만들기로 돌려요 (7차 결과, groundLineBelow). */
  popup: { width: 1440, height: 1920, ratio: "3:4", gap: 0.015, maxHeight: 0.06, maxHeightOfSurface: 0.34, requireSurface: true, preferTop: true, clear: true, maxSlope: 0.01, guideMin: 0.5, segGap: 12, counterCheck: true,
    ...fromGuide(GUIDES.popup, { near: 0.045 }) }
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
/* 팝업 추가 제품 자리 (HSJ 12/2: 제품이 여러 곳에 · 7차: 뒷벽 선반 2단 · 9차: 선반 제품이 떠 보여 끔 → GUIDES.popup.spots 가 비어 있음).
   카운터보다 뒤에 있어 카운터 배율 x relScale 로 놓아요. h: 선반 사이 높이 (그 위로는 찾지 않아요).
   모서리를 못 찾거나, 자리에 소품이 있어 빈 곳이 없으면 그 자리는 건너뛰어요 (optional). shelfSpecs: 선반 자리 규격 (켤 때·테스트용) */
export const spotSpecs = () => edgeSpecs(GUIDES.popup.spots);
export const shelfSpecs = () => edgeSpecs(GUIDES.popup.shelves);
function edgeSpecs(list) {
  return (list || []).map(({ relScale = 1, h = 0.12, ...edge }) => {
    const g = fromGuide({ edge }, { near: 0.03 });
    return { ...KIND_SPEC.popup, ...g, zone: { ...g.zone, y0: Math.max(0, edge.y - h), y1: Math.min(1, edge.y + 0.02) },
      maxHeightOfSurface: undefined, counterCheck: undefined, gap: 0.01, optional: true, relScale };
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
  // j 시작을 i 마다 한 칸씩 밀어요: 열마다 경계점이 2개씩 번갈아 있으면 같은 간격으로만 고를 때 늘 서로 다른 선의 점끼리 짝지어져 선을 못 찾아요 (팝업 3차 안내 그림)
  let off = 0;
  for (let i = 0; i < pts.length; i += step) for (let j = i + 1 + (off++ % step); j < pts.length; j += step) {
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
  let pts = [];
  for (let x = X0; x < X1; x += EDGE.colStep) {
    // preferTop(팝업): 눈높이 진열대는 윗면이 안 보여 '위 어두움(쇼윈도 안) → 아래 밝음(진열대)' 경계로만 보일 수 있어요 (4단계 2차 결과) → 방향과 상관없이 수평 경계를 찾아요
    if (spec.preferTop) for (const y of columnPeaks((cx, cy) => Math.abs(field(cx, cy)), x, Y0, Y1)) pts.push({ x, y });
    else { const by = bestRow(field, x, Y0, Y1); if (by >= 0) pts.push({ x, y: by }); }
  }
  const xc = Math.round((gx0 + gx1) / 2);
  // 선 후보: 가장 많은 점이 붙는 선. preferTop 이면 그 점들을 빼고 다시 찾아 후보 여러 개 중 안내 그림과 맞는 '맨 위' 선을 골라요
  // (진열대 윗모서리 아래의 판·서랍 경계를 고르는 문제, 4단계 결과)
  const found = [];
  for (let round = 0; round < (spec.preferTop ? CANDIDATES : 1); round++) {
    if (pts.length < EDGE.minPoints) break;
    const fit = fitLine(pts, maxSlope, EDGE.tol);
    if (!fit || fit.inliers.length < EDGE.minPoints) break;
    const used = new Set(fit.inliers);
    pts = pts.filter(p => !used.has(p));
    const c = lineCandidate(fit, gx0, gx1, gw, xc, spec.guideMin ?? EDGE.guide, spec.segGap ?? EDGE.gap);
    if (c) found.push(c);
  }
  if (!found.length) return null;
  if (!spec.preferTop) return found[0];
  const top = found.reduce((t, c) => (c.y < t.y ? c : t));
  const asLip = (base, lip) => ({ ...base, y: lip.y, slope: 0, x0: lip.x0, x1: lip.x1, coverage: lip.coverage, guideOverlap: lip.guideOverlap, lip: true });
  // 맨 위 선이 '위 어두움 → 아래 밝음'이면: 바로 아래(4% 안)에 '밝음 → 어두움' 계단 경계가 있으면 그게 보이는 윗면의 앞 모서리라 거기에,
  // 없으면 그 선(눈높이라 윗면이 안 보이는 진열대 윤곽)에 세워요. 그 아래 가는 홈은 뚜껑·판 이음새라 고르지 않아요 (4단계 2차 결과).
  if (signAt(field, top) < 0) {
    const front = found.filter(c => c.y > top.y + WIN / 2 && c.y <= top.y + Math.round(TOP_DEPTH * H) && signAt(field, c) > 0 && stepHolds(bg, c)).sort((a, b) => a.y - b.y)[0];
    return front || top;
  }
  // 진열대 앞 모서리가 위·아래 밝기가 같은 가는 홈(2~3px 어두운 줄)으로만 보이면 위 방법으로는 못 찾고 그 아래 판 경계를 골라요 (4단계 결과).
  // 고른 선 위(제품 높이 상한 안)에 안내 그림 폭 60% 이상 이어지는 가는 어두운 줄이 있으면 그 줄이 진열면 앞 모서리예요.
  const lip = thinLineIn(bg, top.y - Math.round((spec.maxHeight ?? 0.1) * H), top.y - WIN, gx0, gx1);
  return lip ? asLip(top, lip) : top;
}
/* 카운터 확인 (HSJ 12/2 7차 결과: 모델이 가운데 카운터를 안 그리자 매장 바닥 앞 모서리가 카운터 높이에 잡혀 제품이 바닥에 놓였어요).
   카운터는 매장 안쪽에 있어서 그 아래로 앞면·바닥이 보이고, 건물 줄 아래 끝(문턱·인도·연석처럼 화면 폭 전체를 가로지르는 수평선)은 한참 아래에 있어요.
   찾은 선 아래 gap(이미지 높이의 8%) 안에 화면 폭 70% 이상 이어지는 수평선이 있으면 카운터가 아니라 바닥 앞 모서리로 봐요.
   맞춤 (12/2 팝업 배경 6장): 카운터가 있는 안내 그림·1~6차 배경은 가장 가까운 전체 폭 수평선이 카운터 모서리보다 10.4% 이상 아래(또는 없음),
   카운터 없는 7차 배경은 3.2%(연석)·5.4%(도로 차선) 아래 → 8% 로 갈라요. */
export const GROUND = { gap: 0.08, cover: 0.7, step: 4, maxSlope: 0.01 };
export function groundLineBelow(bg, s, field = gradField(bg)) {
  const W = bg.width, H = bg.height, Y0 = s.y + WIN, Y1 = Math.min(H - WIN, s.y + Math.round(GROUND.gap * H));
  let pts = [];
  for (let x = 0; x < W; x += GROUND.step) for (const y of columnPeaks((cx, cy) => Math.abs(field(cx, cy)), x, Y0, Y1)) pts.push({ x, y });
  const cols = Math.ceil(W / GROUND.step);
  for (let round = 0; round < CANDIDATES && pts.length >= EDGE.minPoints; round++) {
    const fit = fitLine(pts, GROUND.maxSlope, EDGE.tol);
    if (!fit) break;
    const n = new Set(fit.inliers.map(p => p.x)).size;
    if (n >= GROUND.cover * cols) return { y: Math.round(fit.my), coverage: +(n / cols).toFixed(3) };
    const used = new Set(fit.inliers);
    pts = pts.filter(p => !used.has(p));
  }
  return null;
}
/* 진짜 계단 경계인지: 선 아래 12~20px 가 위 4~12px 보다 여전히 어두워요 (가는 이음새 홈은 아래가 다시 밝아져요, 4단계 2차 결과) */
function stepHolds(bg, c) {
  const W = bg.width, d = bg.data, a = [], b = [];
  for (let x = c.x0; x < c.x1; x += 4) {
    const y = lineY(c, x);
    for (let k = 4; k < 12; k += 2) if (y - k >= 0) a.push(lum(d, ((y - k) * W + x) * 4));
    for (let k = 12; k < 20; k += 2) if (y + k < bg.height) b.push(lum(d, ((y + k) * W + x) * 4));
  }
  const med = v => { v.sort((p, q) => p - q); return v[v.length >> 1] ?? 0; };
  return med(a) - med(b) > EDGE.diff;
}
/* 선의 방향: 선을 따라 본 밝기 변화의 중앙값 (양수 = 위 밝음 → 아래 어두움) */
function signAt(field, c) {
  const v = [];
  for (let x = c.x0; x < c.x1; x += 4) v.push(field(x, lineY(c, x)));
  v.sort((a, b) => a - b);
  return v.length ? v[v.length >> 1] : 0;
}
const CANDIDATES = 4;
const TOP_DEPTH = 0.04;
export const LIP = { dip: 30, reach: 4, cover: 0.6 };

/* [y0, y1) 에서 가장 위의 '가는 어두운 줄' (위·아래 reach px 보다 dip 이상 어두운 칸이 한 줄(±1)에 안내 폭 60% 이상) */
function thinLineIn(bg, from, to, gx0, gx1) {
  const W = bg.width, d = bg.data, at = (x, y) => lum(d, (y * W + x) * 4), r = LIP.reach;
  const y0 = Math.max(r + 1, from), y1 = Math.min(bg.height - r - 2, to), cols = [];
  for (let x = gx0; x < gx1; x += EDGE.colStep) cols.push(x);
  const dipAt = (x, y) => { const v = at(x, y); return v < at(x, y - r) - LIP.dip && v < at(x, y + r) - LIP.dip; };
  for (let y = y0; y < y1; y++) {
    const hit = cols.filter(x => dipAt(x, y) || dipAt(x, y + 1));
    if (hit.length < LIP.cover * cols.length) continue;
    return { y: y + 1, x0: hit[0], x1: hit.at(-1) + 1, coverage: +(hit.length / cols.length).toFixed(3), guideOverlap: +((hit.at(-1) + 1 - hit[0]) / (gx1 - gx0)).toFixed(3) };
  }
  return null;
}

/* 열 하나의 뚜렷한 경계 줄 여러 개 (서로 WIN 이상 떨어진 극대값, 강한 순 최대 4개) */
function columnPeaks(field, x, y0, y1) {
  const out = [];
  for (let y = y0; y < y1; y++) {
    const v = field(x, y);
    if (v <= EDGE.diff) continue;
    let end = y;
    while (end + 1 < y1 && field(x, end + 1) >= v - 0.5 && field(x, end + 1) <= v + 0.5) end++;
    const before = y > y0 ? field(x, y - 1) : -Infinity, after = end + 1 < y1 ? field(x, end + 1) : -Infinity;
    if (before < v && after < v) out.push({ y: Math.round((y + end) / 2), v });
    y = end;
  }
  out.sort((p, q) => q.v - p.v);
  const keep = [];
  for (const p of out) if (keep.length < 4 && keep.every(k => Math.abs(k.y - p.y) >= WIN)) keep.push(p);
  return keep.map(p => p.y);
}

/* 맞춘 선이 이어진 가장 긴 구간이 안내 그림 모서리 폭의 60% 이상이고 그 위치와 겹치면 → 진열면 후보 */
function lineCandidate(fit, gx0, gx1, gw, xc, guideMin, segGap) {
  const xs = fit.inliers.map(p => p.x).sort((a, b) => a - b);
  let seg = { x0: xs[0], x1: xs[0], n: 1 }, cur = { ...seg };
  for (let k = 1; k < xs.length; k++) {
    if (xs[k] - cur.x1 <= segGap) { cur.x1 = xs[k]; cur.n++; } else cur = { x0: xs[k], x1: xs[k], n: 1 };
    if (cur.x1 - cur.x0 > seg.x1 - seg.x0) seg = { ...cur };
  }
  const x0 = seg.x0, x1 = seg.x1 + 1;
  const overlap = Math.max(0, Math.min(x1, gx1) - Math.max(x0, gx0));
  if (x1 - x0 < guideMin * gw || overlap < guideMin * gw) return null; // 안내 그림 위치와 맞지 않으면 쓰지 않아요
  return { y: Math.round(fit.my + fit.slope * (xc - fit.mx)), slope: fit.slope, xc, x0, x1,
    coverage: +(seg.n / Math.max(1, (x1 - x0) / EDGE.colStep)).toFixed(3), guideOverlap: +(overlap / gw).toFixed(3) };
}

/* 빈자리 확인 (HSJ 12/2 4단계: 선반 제품이 소품 위에 덮임): 제품이 들어갈 네모 안에서 가로로 3px 떨어진 이웃과 밝기 차가 큰 칸의 비율(세로 윤곽 밀도).
   진열대 뒤 모서리 같은 가로 줄은 세지 않아요 (소품은 세로 윤곽이 있어요).
   4단계 팝업 배경으로 맞춤: 무늬 없는 벽·거울·진열대 앞면 0.000, 상자·파우치·화병이 있는 칸 0.077~0.177 → 0.03 넘으면 소품이 있다고 봐요. */
export const CLEAR = { max: 0.03, step: 6, sample: 2, offset: 3, diff: 12 };
export function busyScore(bg, x0, x1, y0, y1) {
  const W = bg.width, d = bg.data, o = CLEAR.offset;
  x0 = Math.max(0, Math.round(x0)); x1 = Math.min(W - 1 - o, Math.round(x1)); y0 = Math.max(0, Math.round(y0)); y1 = Math.min(bg.height - 1, Math.round(y1));
  let e = 0, n = 0;
  for (let y = y0; y < y1; y += CLEAR.sample) for (let x = x0; x < x1; x += CLEAR.sample) {
    const i = (y * W + x) * 4, l = lum(d, i);
    if (Math.abs(l - lum(d, i + o * 4)) > CLEAR.diff) e++;
    n++;
  }
  return n ? e / n : 0;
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
  const field = gradField(bg);
  if (spec.counterCheck) return counterZone(bg, spec, field);
  return zoneAt(bg, spec, field);
}
/* 카운터 확인 + 위로 한 번 더 찾기 (HSJ 12/2 8차 결과): 모델이 매장 전체를 안내 그림보다 위로 올려 그리면 (8차: 카운터가 7% 위)
   찾는 범위(±4.5%)에 카운터가 없어 그 아래 바닥 모서리를 잡고, 카운터 확인에 걸려요. 그때만 바닥 모서리 위 ~ 안내 높이 −COUNTER_UP 에서 다시 찾아요.
   처음부터 넓게 찾지 않는 건 뒷벽 선반(안내 60%)을 카운터로 고를 수 있어서예요. 다시 찾은 선도 카운터 확인을 통과해야 써요. */
export const COUNTER_UP = 0.08;
function counterZone(bg, spec, field) {
  const first = zoneAt(bg, spec, field);
  if (!first.surface) return first;
  const ground = groundLineBelow(bg, first.surface, field);
  if (!ground) return first;
  const y1 = (first.surface.y - WIN) / spec.height, y0 = spec.surface - COUNTER_UP;
  if (y1 > y0) {
    const again = zoneAt(bg, { ...spec, search: { y0, y1 } }, field);
    if (again.surface && !groundLineBelow(bg, again.surface, field)) {
      return { ...again, warning: `카운터가 안내 그림보다 ${Math.round(spec.surface * spec.height) - again.surface.y}px 위에 있어 위쪽에서 다시 찾았어요 (처음 잡은 ${first.surface.y}px 줄은 매장 바닥 앞 모서리).`, research: { from: first.surface.y, to: again.surface.y } };
    }
  }
  return { ...first, noCounter: { ground, surface: first.surface } };
}
function zoneAt(bg, spec, field) {
  const z = zonePx(spec), capH = Math.round((spec.maxHeight ?? 1) * spec.height);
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
  if (where.noCounter) {
    const { ground, surface } = where.noCounter;
    throw new CompositeError(`받은 배경에 가운데 카운터가 없어 보여요 (찾은 진열면 바로 아래 ${ground.y - surface.y}px 에 건물 앞 바닥선·인도 줄이 있고, 위쪽에서 다시 찾아도 카운터가 없어요). 제품을 바닥에 놓지 않고 배경을 다시 만들어야 해요.`, "no_counter");
  }
  const occ = where.occlusion;
  const hidden = (X, Y) => isHidden(occ, X, Y);
  const lay = layoutProducts(crops, spec, where.zone, where.capH);
  const layers = crops.map((c, i) => downscaleRgba(c, lay.items[i].w, lay.items[i].h));
  const vbs = layers.map(layer => {
    const vb = visibleBounds(layer);
    if (!vb) throw new CompositeError("보이는 제품 픽셀이 없어요.", "empty_product");
    return vb;
  });
  const warnings = where.warning ? [where.warning] : [];
  // 빈자리 확인: 제품 묶음이 들어갈 네모에 소품이 있으면 진열면을 따라 옆으로 옮겨 가장 빈 곳에 놓아요. 빈 곳이 없으면 건너뛰는 자리는 멈추고, 가운데 자리는 경고만 남겨요.
  let dx = 0, clear = null;
  if (spec.clear && where.surface) {
    const bx0 = lay.items[0].x + vbs[0].x0, bx1 = lay.items.at(-1).x + vbs.at(-1).x1;
    const topOf = off => Math.min(...lay.items.map((it, i) => footLine(where, spec, it.x + off + Math.round((vbs[i].x0 + vbs[i].x1) / 2), vbs[i].y1 - vbs[i].y0) - (vbs[i].y1 - vbs[i].y0)));
    const footY = off => lineY(where.surface, Math.round((bx0 + bx1) / 2) + off) - EDGE.sink;
    const scoreAt = off => busyScore(background, bx0 + off, bx1 + off, topOf(off), footY(off) - 2);
    let best = { off: 0, v: scoreAt(0) };
    for (let off = where.zone.x0 - bx0; off <= where.zone.x1 - bx1; off += CLEAR.step) {
      const v = scoreAt(off);
      if (v < best.v - 0.002 || (Math.abs(v - best.v) <= 0.002 && Math.abs(off) < Math.abs(best.off))) best = { off, v };
    }
    if (best.v > CLEAR.max) {
      if (spec.optional) throw new CompositeError(`제품 자리에 소품이 있어 빈 곳을 찾지 못했어요 (윤곽 밀도 ${best.v.toFixed(3)} > ${CLEAR.max}).`, "busy");
      warnings.push(`제품 자리에 소품이 겹칠 수 있어요 (윤곽 밀도 ${best.v.toFixed(3)}, 눈으로 확인해 주세요).`);
    }
    dx = best.off; clear = { score: +best.v.toFixed(3), shift: dx };
  }
  const placements = layers.map((layer, i) => {
    const vb = vbs[i];
    lay.items[i] = { ...lay.items[i], x: lay.items[i].x + dx };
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
  return { image: { width: spec.width, height: spec.height, data: out }, placements, shadows, scale: lay.scale, zone: lay.zone, surface: where.surface, occlusion: occ, mode: spec.mode, clear, warnings };
}
