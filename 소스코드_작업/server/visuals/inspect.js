/* 디자인 에이전트 5단계: 제품 보존·비율·배치·출력 크기 기술 검수.
   합성 코드의 중간 결과를 믿지 않고, 확정 제품 PNG와 배경에서 기준을 다시 계산해 최종 이미지와 대조해요.
   - 보간(축소 평균)은 '같은 변환으로 만든 기준 레이어'와의 일치로 검사하고,
   - 디자인·색 변경은 '제품 픽셀에 다른 처리가 없었는지'(정확 일치)와 '원본 대비 평균색'으로 따로 검사해요.
   하나라도 실패하면 통과시키지 않아요. 이 검수는 기술 검사이고, 배경과 제품이 자연스러워 보이는지는 판단하지 않아요. */
import { downscaleRgba } from "./resample.js";
import { applyShadows, opaqueBackground, over, placementZone, footLine, isHidden, SHADOW, MIN_SHOWN } from "./composite.js";

export const MEAN_COLOR_TOLERANCE = 3; // 축소 전후 불투명 영역 평균색 차이 허용 (0~255)

export class InspectionError extends Error {
  constructor(message, checks) { super(message); this.name = "InspectionError"; this.checks = checks; }
}

function meanOpaque({ data }) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 255) { r += data[i]; g += data[i + 1]; b += data[i + 2]; n++; }
  return n ? [r / n, g / n, b / n] : null;
}

/**
 * final: 최종 RGBA · background: 받은 배경 RGBA · crops: 확정 제품 PNG를 자른 RGBA · result: compositeProducts 결과(배치 정보만 씀)
 * → { ok: true, checks } 또는 InspectionError
 */
export function inspectComposite({ final, background, crops, result, spec }) {
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });

  add("출력 크기", final.width === spec.width && final.height === spec.height, `${final.width}×${final.height} (기준 ${spec.width}×${spec.height}, ${spec.ratio})`);
  add("배경 크기(확대 없음)", background.width === spec.width && background.height === spec.height, `${background.width}×${background.height}`);
  if (!checks.every(c => c.ok)) throw new InspectionError("이미지 크기 검수에 실패했어요.", checks);

  // 놓을 자리는 받은 배경에서 다시 계산해 합성 결과와 같은지 봐요 (배경을 읽기만 하는 같은 규칙)
  const where = placementZone(background, spec), z = where.zone;
  const occ = where.occlusion;
  add("놓을 자리 = 배경의 진열면(다시 계산)", JSON.stringify(z) === JSON.stringify(result.zone) && JSON.stringify(occ) === JSON.stringify(result.occlusion ?? null),
    where.surface ? `진열면 모서리 y ${where.surface.y} · 기울기 ${where.surface.slope} (x ${where.surface.x0}~${where.surface.x1}, 점 비율 ${where.surface.coverage}, 안내 그림과 겹침 ${where.surface.guideOverlap})` : "진열면 없음 → 정해 둔 자리");
  if (where.surface && spec.guideEdge) add("모서리 위치 = 안내 그림 근처", where.surface.guideOverlap >= (spec.guideMin ?? 0.6), `안내 모서리 폭과 겹친 비율 ${where.surface.guideOverlap} (최소 ${spec.guideMin ?? 0.6})`);
  const { placements } = result;
  add("제품 수", placements.length === crops.length && crops.length > 0, `${placements.length}개`);
  const s = placements[0]?.scale;
  add("모든 제품 같은 배율·확대 없음", placements.every(p => p.scale === s) && s > 0 && s <= 1, `배율 ${s}`);
  if (spec.maxHeight) {
    const cap = Math.ceil(spec.maxHeight * spec.height), tallest = Math.max(...placements.map(p => p.h));
    add("제품 크기 상한", tallest <= cap, `가장 큰 제품 높이 ${tallest}px (상한 ${cap}px = 이미지 높이의 ${Math.round(spec.maxHeight * 100)}%)`);
  }

  const layers = [];
  placements.forEach((p, i) => {
    const c = crops[i];
    const w = Math.max(1, Math.round(c.width * p.scale)), h = Math.max(1, Math.round(c.height * p.scale));
    add(`${i + 1}번 제품 비율 유지`, p.w === w && p.h === h, `${c.width}×${c.height} → ${p.w}×${p.h} (비율 ${(c.width / c.height).toFixed(4)} → ${(p.w / p.h).toFixed(4)}, 반올림 1px 이내)`);
    const L = downscaleRgba(c, p.w, p.h);
    layers.push(L);
    let vx0 = Infinity, vy0 = Infinity, vx1 = -1, vy1 = -1;
    for (let y = 0; y < L.height; y++) for (let x = 0; x < L.width; x++) if (L.data[(y * L.width + x) * 4 + 3]) {
      vx0 = Math.min(vx0, x); vx1 = Math.max(vx1, x + 1); vy0 = Math.min(vy0, y); vy1 = Math.max(vy1, y + 1);
    }
    const X0 = p.x + vx0, X1 = p.x + vx1, Y0 = p.y + vy0, Y1 = p.y + vy1;
    add(`${i + 1}번 제품 배치 영역 안`, X0 >= z.x0 && X1 <= z.x1 && Y0 >= z.y0 && Y1 <= z.y1 && X0 >= 0 && Y0 >= 0 && X1 <= spec.width && Y1 <= spec.height,
      `보이는 범위 x ${X0}~${X1}, y ${Y0}~${Y1} / 영역 x ${z.x0}~${z.x1}, y ${z.y0}~${z.y1}`);
    if (where.surface) {
      const cx = p.x + Math.round((vx0 + vx1) / 2), want = footLine(where, spec, cx, vy1 - vy0);
      add(`${i + 1}번 제품 바닥 = 모서리 선`, Y1 === want, `바닥 y ${Y1} / 선 기준 ${want} (기울기 ${where.surface.slope})`);
    }
    const m0 = meanOpaque(c), m1 = meanOpaque(L);
    const dm = m0 && m1 ? Math.max(...m0.map((v, k) => Math.abs(v - m1[k]))) : Infinity;
    add(`${i + 1}번 제품 평균색 유지(보간 범위)`, dm <= MEAN_COLOR_TOLERANCE, `불투명 영역 평균색 차이 ${dm.toFixed(2)} (허용 ${MEAN_COLOR_TOLERANCE})`);
  });
  for (let i = 0; i < placements.length; i++) for (let j = i + 1; j < placements.length; j++) {
    const a = placements[i], b = placements[j];
    add(`${i + 1}·${j + 1}번 제품 겹침 없음`, a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, "");
  }

  // 기준 화면 = 받은 배경 + 같은 그림자 레이어 + 기준 제품 레이어 알파 합성. 최종 이미지와 모든 픽셀을 대조해요.
  if (occ) add("상자 안: 그림자 없음", result.shadows.length === 0, "앞벽에 가려진 바닥에는 그림자를 깔지 않아요");
  const base = applyShadows(opaqueBackground(background), result.shadows);
  const owner = new Int32Array(spec.width * spec.height).fill(-1);
  const hidden = (X, Y) => isHidden(occ, X, Y);
  placements.forEach((p, i) => {
    const L = layers[i];
    let opaque = 0, shown = 0;
    for (let y = 0; y < L.height; y++) for (let x = 0; x < L.width; x++) {
      const a = L.data[(y * L.width + x) * 4 + 3];
      if (!a) continue;
      const X = p.x + x, Y = p.y + y;
      if (a === 255) opaque++;
      if (hidden(X, Y)) continue; // 앞벽에 가려진 칸은 배경(앞벽) 그대로여야 해요 → 아래 '제품 밖' 검사에 들어가요
      if (a === 255) shown++;
      owner[Y * spec.width + X] = i;
    }
    if (occ) add(`${i + 1}번 제품 상자 앞벽 가림`, opaque && shown / opaque >= MIN_SHOWN,
      `앞벽 테두리(열마다 따라감, 평균 y ${occ.y}) 아래는 가려짐 · 보이는 불투명 부분 ${opaque ? Math.round(shown / opaque * 100) : 0}% (최소 ${MIN_SHOWN * 100}%) · 보이는 픽셀은 확정 PNG 그대로`);
  });
  let exactBad = 0, edgeBad = 0, bgBad = 0, exactN = 0, edgeN = 0;
  for (let k = 0; k < owner.length; k++) {
    const d = k * 4, i = owner[k];
    if (i < 0) {
      if (final.data[d] !== base.data[d] || final.data[d + 1] !== base.data[d + 1] || final.data[d + 2] !== base.data[d + 2]) bgBad++;
      continue;
    }
    const p = placements[i], L = layers[i], x = (k % spec.width) - p.x, y = Math.floor(k / spec.width) - p.y, s = (y * L.width + x) * 4, a = L.data[s + 3];
    if (a === 255) {
      exactN++;
      if (final.data[d] !== L.data[s] || final.data[d + 1] !== L.data[s + 1] || final.data[d + 2] !== L.data[s + 2]) exactBad++;
    } else {
      edgeN++;
      for (let c = 0; c < 3; c++) if (Math.abs(final.data[d + c] - over(L.data[s + c], a, base.data[d + c])) > 1) { edgeBad++; break; }
    }
  }
  add("제품 불투명 픽셀 = 기준 레이어 (정확 일치)", exactBad === 0 && exactN > 0, `${exactN}개 중 다른 픽셀 ${exactBad}개`);
  add("제품 가장자리 = 알파 합성 공식 (±1)", edgeBad === 0, `${edgeN}개 중 다른 픽셀 ${edgeBad}개`);
  add(occ ? "제품 밖·앞벽에 가려진 칸 = 배경 그대로 (보정·필터 없음)" : "제품 밖 = 배경+그림자 그대로 (보정·필터 없음)", bgBad === 0, `다른 픽셀 ${bgBad}개${occ ? "" : ` · 그림자 불투명도 ${SHADOW.opacity}`}`);

  const failed = checks.filter(c => !c.ok);
  if (failed.length) throw new InspectionError(`제품 보존 검수에 실패했어요: ${failed.map(c => c.name).join(", ")}`, checks);
  return { ok: true, checks };
}
