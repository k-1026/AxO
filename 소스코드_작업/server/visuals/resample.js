/* 축소 전용 리샘플 (면적 평균, 투명도 곱한 값으로 계산).
   - 줄이기만 해요. 늘리기(확대)는 거절해요: 작은 이미지를 키워서 고해상도인 척하지 않게요.
   - 가로·세로 크기는 호출하는 쪽이 같은 배율 하나로 정해서 넘겨요 (비율 유지는 composite.js 가 보장·검사해요).
   - 결과 픽셀은 원본 픽셀들의 면적 가중 평균이에요. 색을 새로 정하거나 보정하지 않아요.
     그래서 축소 후 픽셀 값이 원본 픽셀 하나와 같지 않은 것은 '보간'이고, 디자인·색 변경과는 달라요. */

export class ResampleError extends Error {
  constructor(message) { super(message); this.name = "ResampleError"; }
}

/* 한 축의 가중치 표: 결과 i 칸이 원본 j 칸을 얼마나 덮는지 */
function weights(src, dst) {
  const scale = src / dst, out = [];
  for (let i = 0; i < dst; i++) {
    const a = i * scale, b = (i + 1) * scale, list = [];
    for (let j = Math.floor(a); j < Math.min(src, Math.ceil(b)); j++) {
      const w = Math.min(b, j + 1) - Math.max(a, j);
      if (w > 1e-9) list.push([j, w / scale]);
    }
    out.push(list);
  }
  return out;
}

/** RGBA(w×h) → RGBA(dw×dh). dw ≤ w, dh ≤ h 이어야 해요. 같은 크기면 복사본을 그대로 돌려줘요. */
export function downscaleRgba({ width: w, height: h, data }, dw, dh) {
  if (!Number.isInteger(dw) || !Number.isInteger(dh) || dw < 1 || dh < 1) throw new ResampleError("줄일 크기를 확인해 주세요.");
  if (dw > w || dh > h) throw new ResampleError("이미지를 키우지 않아요 (축소만 해요).");
  if (dw === w && dh === h) return { width: w, height: h, data: new Uint8Array(data) };
  const wx = weights(w, dw), wy = weights(h, dh);
  // 1) 가로 축소 (투명도 곱한 값)
  const mid = new Float64Array(dw * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < dw; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (const [j, k] of wx[x]) {
        const i = (y * w + j) * 4, al = data[i + 3] / 255;
        r += data[i] * al * k; g += data[i + 1] * al * k; b += data[i + 2] * al * k; a += al * k;
      }
      const o = (y * dw + x) * 4;
      mid[o] = r; mid[o + 1] = g; mid[o + 2] = b; mid[o + 3] = a;
    }
  }
  // 2) 세로 축소 후 투명도로 다시 나눠요
  const out = new Uint8Array(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (const [j, k] of wy[y]) {
        const i = (j * dw + x) * 4;
        r += mid[i] * k; g += mid[i + 1] * k; b += mid[i + 2] * k; a += mid[i + 3] * k;
      }
      const o = (y * dw + x) * 4, A = Math.round(Math.min(1, a) * 255);
      if (A === 0) continue; // 완전 투명: 0,0,0,0
      out[o] = Math.round(Math.min(255, r / a)); out[o + 1] = Math.round(Math.min(255, g / a)); out[o + 2] = Math.round(Math.min(255, b / a)); out[o + 3] = A;
    }
  }
  return { width: dw, height: dh, data: out };
}

/** RGBA 이미지에서 [x0,y0,x1,y1] 영역만 복사해요 (자르기만, 값은 그대로) */
export function cropRgba({ width, height, data }, [x0, y0, x1, y1]) {
  if (!(x0 >= 0 && y0 >= 0 && x1 <= width && y1 <= height && x1 > x0 && y1 > y0)) throw new ResampleError("자를 영역이 이미지 밖이에요.");
  const w = x1 - x0, h = y1 - y0, out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) out.set(data.subarray(((y0 + y) * width + x0) * 4, ((y0 + y) * width + x1) * 4), y * w * 4);
  return { width: w, height: h, data: out };
}
