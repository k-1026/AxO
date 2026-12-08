/* 스토리 비주얼 에이전트: 흰 단색 배경의 제품 샘플 이미지에서 제품을 하나씩 오려 내요 (코드, 외부 호출 없음).
   2단계 실제 시험(2026-12-02, 샘플 3장)에서 확인한 방법:
   1) 테두리 색의 중앙값 = 배경색 → 테두리부터 배경과 비슷한 색을 이어서 지워요 (제품 안쪽은 건드리지 않아요).
   2) 바닥의 옅은 그림자가 제품끼리 이어 붙이는 문제: 열마다 '가장 긴 세로 연속 길이'가 이미지 높이의 8% 미만이면
      그림자 띠로 보고 지워요 (그림자 띠는 6% 미만, 제품은 훨씬 길어요).
   3) 남은 덩어리를 열 골짜기로 나누고, 왼쪽부터 기획안 제품 순서와 짝지어요. 개수가 다르면 실패예요(다시 만들기).
   4) 덩어리 아래쪽의 좁은 그림자 꼬리를 잘라요.
   - 제품 픽셀은 원본 그대로 복사해요 (색·모양 보정 없음). 가장자리만 배경과의 색 거리로 투명도를 부드럽게 줘요.
   - 완전 흰색 부품·완전 투명 병은 배경과 구분이 어려워서, 지시문에서 피하게 해요 (HSJ 12/2 결정). */

export const CUT = { t1: 14, t2: 34, minRun: 0.08, minArea: 0.002, minWidth: 0.02, valley: 0.06, tail: 0.5, foot: 0.12, chroma: 10, shadeMin: 110 };

export class CutoutError extends Error {
  constructor(message, code, info = {}) { super(message); this.name = "CutoutError"; this.code = code; this.info = info; }
}

const dist = (d, i, c) => Math.hypot(d[i] - c[0], d[i + 1] - c[1], d[i + 2] - c[2]);
const hex = c => `#${c.map(v => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;

/**
 * img: {width, height, data(RGBA)} · expected: 기획안 제품 수
 * → { bg, parts: [{ box:[x,y,w,h], crop:{width,height,data} }], mask } (개수가 맞을 때만)
 *   개수가 다르거나 제품이 테두리에 닿으면 CutoutError (code: count | edge | no_background)
 */
export function cutoutProducts(img, expected) {
  const { width: w, height: h, data: d } = img, N = w * h;
  // 1) 배경색 = 테두리 색 중앙값
  const border = [];
  for (let x = 0; x < w; x += 2) border.push(x * 4, ((h - 1) * w + x) * 4);
  for (let y = 0; y < h; y += 2) border.push(y * w * 4, (y * w + w - 1) * 4);
  const med = k => { const v = border.map(i => d[i + k]).sort((a, b) => a - b); return v[v.length >> 1]; };
  const bg = [med(0), med(1), med(2)];
  const spread = border.reduce((a, i) => a + dist(d, i, bg), 0) / border.length;
  if (spread > 12) throw new CutoutError("제품 샘플 배경이 단색이 아니라 제품을 오려 낼 수 없어요.", "no_background", { spread: +spread.toFixed(2) });

  // 테두리부터 배경과 비슷한 색을 이어서 지우기
  const isBg = new Uint8Array(N), q = new Int32Array(N);
  let qh = 0, qt = 0;
  const push = p => { if (!isBg[p] && dist(d, p * 4, bg) < CUT.t1) { isBg[p] = 1; q[qt++] = p; } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (qh < qt) { const p = q[qh++], x = p % w; if (x > 0) push(p - 1); if (x < w - 1) push(p + 1); if (p >= w) push(p - w); if (p < N - w) push(p + w); }

  // 2) 그림자 띠 지우기: 열마다 가장 긴 세로 연속 길이
  const minRun = Math.round(h * CUT.minRun), run = new Int32Array(w);
  for (let x = 0; x < w; x++) { let r = 0, best = 0; for (let y = 0; y < h; y++) { if (!isBg[y * w + x]) { r++; if (r > best) best = r; } else r = 0; } run[x] = best; }
  for (let s = 0; s < N; s++) if (!isBg[s] && run[s % w] < minRun) isBg[s] = 2;

  // 3) 덩어리 → 열 골짜기로 나누기
  const lab = new Int32Array(N).fill(-1), comps = [];
  for (let s = 0; s < N; s++) {
    if (isBg[s] || lab[s] >= 0) continue;
    const c = { id: comps.length, n: 0, x0: w, x1: 0 };
    let a = 0, b = 0; q[b++] = s; lab[s] = c.id;
    while (a < b) {
      const p = q[a++], x = p % w; c.n++; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x;
      const nbs = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < N - w ? p + w : -1];
      for (const nb of nbs) if (nb >= 0 && !isBg[nb] && lab[nb] < 0) { lab[nb] = c.id; q[b++] = nb; }
    }
    comps.push(c);
  }
  const parts = [];
  for (const c of comps.filter(c => c.n >= N * CUT.minArea)) {
    const cc = new Int32Array(c.x1 - c.x0 + 1);
    for (let s = 0; s < N; s++) if (lab[s] === c.id) cc[(s % w) - c.x0]++;
    const cut = Math.max(minRun, Math.max(...cc) * CUT.valley);
    let start = -1;
    for (let i = 0; i <= cc.length; i++) {
      const on = i < cc.length && cc[i] >= cut;
      if (on && start < 0) start = i;
      if (!on && start >= 0) { if (i - start >= w * CUT.minWidth) parts.push({ id: c.id, x0: c.x0 + start, x1: c.x0 + i - 1 }); start = -1; }
    }
  }
  const inPart = (s, p) => { const x = s % w, y = (s / w) | 0; return lab[s] === p.id && x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1; };
  for (const p of parts) {
    p.y0 = h; p.y1 = -1;
    for (let y = 0; y < h; y++) for (let x = p.x0; x <= p.x1; x++) if (lab[y * w + x] === p.id) { if (y < p.y0) p.y0 = y; if (y > p.y1) p.y1 = y; }
    // 4) 아래쪽 좁은 그림자 꼬리 자르기
    const rowW = y => { let n = 0; for (let x = p.x0; x <= p.x1; x++) if (lab[y * w + x] === p.id) n++; return n; };
    const mid = rowW(Math.round(p.y0 + (p.y1 - p.y0) * 0.75));
    while (p.y1 > p.y0 && rowW(p.y1) < mid * CUT.tail) p.y1--;
  }
  parts.sort((a, b) => a.x0 - b.x0);

  if (parts.length !== expected) {
    throw new CutoutError(`제품 샘플에서 제품 ${parts.length}개를 찾았어요 (기획안 제품 ${expected}개). 개수가 맞지 않아 쓰지 않아요.`, "count", { found: parts.length, expected, bg: hex(bg) });
  }
  if (parts.some(p => p.x0 <= 1 || p.y0 <= 1 || p.x1 >= w - 2 || p.y1 >= h - 2)) {
    throw new CutoutError("제품이 이미지 테두리에 닿아 잘렸을 수 있어요. 쓰지 않아요.", "edge", { bg: hex(bg) });
  }

  // 5) 제품별 RGBA (원본 픽셀 그대로, 배경과 가까운 가장자리만 투명도)
  //    반투명 유리 바닥의 흰 테두리·바닥 반사(4단계 결과): 바깥에서 이어지는 '배경과 가까운 색(거리 < t2)' 칸을 따라 들어가며 모두 투명도를 줘요.
  //    제품 안쪽 픽셀(배경과 먼 색, 또는 바깥과 이어지지 않은 칸)은 그대로 255예요.
  const out = parts.map(p => {
    const x0 = Math.max(0, p.x0 - 2), y0 = Math.max(0, p.y0 - 2), x1 = Math.min(w - 1, p.x1 + 2), y1 = Math.min(h - 1, p.y1 + 2);
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1, data = new Uint8Array(cw * ch * 4);
    const inside = new Uint8Array(cw * ch), soft = new Uint8Array(cw * ch), sq = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inPart(y * w + x, p)) inside[(y - y0) * cw + (x - x0)] = 1;
    // 바닥 띠(제품 높이 아래 12%)의 무채색 칸 = 바닥 그림자 (용기는 흰색·무색이 아니게 만들어요) → 바깥과 이어지면 지워요
    const footY = p.y1 - Math.round((p.y1 - p.y0) * CUT.foot);
    const shade = k => { const y = y0 + ((k / cw) | 0), i = (y * w + x0 + (k % cw)) * 4, mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
      return y >= footY && mx - mn < CUT.chroma && mn >= CUT.shadeMin; };
    const near = k => shade(k) || dist(d, ((y0 + ((k / cw) | 0)) * w + x0 + (k % cw)) * 4, bg) < CUT.t2;
    const nb = k => { const x = k % cw, r = []; if (x > 0) r.push(k - 1); if (x < cw - 1) r.push(k + 1); if (k >= cw) r.push(k - cw); if (k < cw * (ch - 1)) r.push(k + cw); return r; };
    for (let k = 0; k < inside.length; k++) if (inside[k] && near(k) && (k % cw === 0 || k % cw === cw - 1 || k < cw || k >= cw * (ch - 1) || nb(k).some(j => !inside[j]))) { soft[k] = 1; sq.push(k); }
    while (sq.length) { const k = sq.pop(); for (const j of nb(k)) if (inside[j] && !soft[j] && near(j)) { soft[j] = 1; sq.push(j); } }
    for (let k = 0; k < inside.length; k++) {
      if (!inside[k]) continue; // 완전 투명 (0,0,0,0)
      const si = ((y0 + ((k / cw) | 0)) * w + x0 + (k % cw)) * 4, o = k * 4;
      const edge = soft[k] || nb(k).some(j => !inside[j]);
      const a = soft[k] && shade(k) ? 0 : edge ? Math.round(255 * Math.min(1, Math.max(0, (dist(d, si, bg) - CUT.t1) / (CUT.t2 - CUT.t1)))) : 255;
      if (!a) continue;
      data[o] = d[si]; data[o + 1] = d[si + 1]; data[o + 2] = d[si + 2]; data[o + 3] = a;
    }
    return { box: [p.x0, p.y0, p.x1 - p.x0 + 1, p.y1 - p.y0 + 1], crop: { width: cw, height: ch, data } };
  });
  return { bg: hex(bg), parts: out };
}
