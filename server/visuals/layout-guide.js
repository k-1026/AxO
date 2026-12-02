/* 자리 안내 그림 (layout guide): 코드가 그리는 회색 블록 그림이에요. Cloudflare 에 input_image_0 으로 같이 보내요.
   - 모델은 입력 그림의 구도를 강하게 따라 해요 (12/1 거리 사진 결과). 그 성질로 상자·카운터의 위치와
     '밝은 윗면 / 어두운 앞면' 경계선(제품을 세울 모서리)을 우리가 정한 높이에 그리게 해요.
   - 제품·실제 사진·글자는 들어가지 않아요 (배경 생성 정보만). 크기는 입력 제한(512 미만)에 맞춰 줄여요.
   - 합성은 이 그림의 모서리 높이(edge)를 기준으로, 받은 배경에서 그 근처(±7%)만 다시 찾아 정확한 줄을 써요. (HSJ 12/2) */
import { encodePng } from "./png.js";
import { downscaleRgba } from "./resample.js";
import { CF_LIMITS } from "../llm/cloudflare.js";

/* 모양: [x0, y0, x1, y1, 밝기(0~255)] (이미지 대비 비율). 뒤에 오는 것이 위에 그려져요.
   edge: 제품이 설 모서리 (밝은 윗면이 끝나고 어두운 앞면이 시작하는 줄) */
export const GUIDES = {
  packaging: {
    inside: {
      edge: { y: 0.66, x0: 0.3, x1: 0.7 },
      shapes: [
        [0, 0, 1, 0.84, 196], [0, 0.84, 1, 1, 214], // 벽 · 바닥
        [0.29, 0.26, 0.71, 0.46, 150], // 뒤로 열린 뚜껑
        [0.31, 0.46, 0.69, 0.66, 232], // 상자 안 (밝은 안감)
        [0.3, 0.66, 0.7, 0.85, 118], // 상자 앞벽 (어두움)
        [0.74, 0.52, 0.87, 0.85, 160] // 옆 단상자
      ]
    },
    on_box: {
      edge: { y: 0.66, x0: 0.3, x1: 0.7 },
      shapes: [
        [0, 0, 1, 0.84, 196], [0, 0.84, 1, 1, 214],
        [0.12, 0.44, 0.3, 0.66, 165], // 뒤쪽 열린 상자
        [0.3, 0.6, 0.7, 0.66, 236], // 닫힌 상자 뚜껑 윗면 (밝음)
        [0.3, 0.66, 0.7, 0.82, 124], // 상자 앞면 (어두움)
        [0.74, 0.55, 0.86, 0.82, 158] // 주머니·단상자 자리
      ]
    },
    front: {
      edge: { y: 0.8, x0: 0.22, x1: 0.78 },
      shapes: [
        [0, 0, 1, 0.9, 196], [0, 0.9, 1, 1, 214],
        [0.2, 0.42, 0.4, 0.76, 160], [0.6, 0.5, 0.8, 0.76, 150], // 뒤쪽 단상자
        [0.22, 0.76, 0.78, 0.8, 236], // 받침대 윗면
        [0.22, 0.8, 0.78, 0.9, 122] // 받침대 앞면
      ]
    }
  },
  /* 팝업 (HSJ 12/2 참고 이미지 반영): 정면 외벽 + 매장 안 붙박이 칸 선반(왼쪽·오른쪽 2단) + 가운데 거울 판 + 아래 서랍장 + 앞 카운터.
     제품은 카운터 가운데와 선반 4칸에 여러 번 합성해요. shelves: 선반 판 윗모서리 (밝은 칸 안 → 어두운 선반 판) */
  popup: {
    edge: { y: 0.68, x0: 0.28, x1: 0.72 },
    shelves: [
      { y: 0.36, x0: 0.15, x1: 0.42 }, { y: 0.36, x0: 0.58, x1: 0.85 },
      { y: 0.5, x0: 0.15, x1: 0.42 }, { y: 0.5, x0: 0.58, x1: 0.85 }
    ],
    shapes: [
      [0, 0, 1, 1, 186], // 하늘·주변 (참고 정도)
      [0, 0.9, 1, 1, 150], // 보도
      [0.06, 0.08, 0.94, 0.9, 172], // 팝업 정면 외벽
      [0.14, 0.11, 0.86, 0.17, 222], // 빈 간판 띠 (브랜드 자리)
      [0.12, 0.2, 0.88, 0.88, 196], // 열린 정면 (매장 안)
      [0.15, 0.24, 0.42, 0.6, 222], [0.58, 0.24, 0.85, 0.6, 222], // 왼쪽·오른쪽 칸 선반 (밝은 칸 안)
      [0.15, 0.36, 0.42, 0.372, 132], [0.58, 0.36, 0.85, 0.372, 132], // 위 선반 판
      [0.15, 0.5, 0.42, 0.512, 132], [0.58, 0.5, 0.85, 0.512, 132], // 아래 선반 판
      [0.15, 0.588, 0.42, 0.6, 132], [0.58, 0.588, 0.85, 0.6, 132], // 칸 선반 바닥 판
      [0.45, 0.26, 0.55, 0.58, 236], // 가운데 거울 판 (무지)
      [0.15, 0.6, 0.85, 0.86, 168], // 아래 서랍장
      [0.28, 0.655, 0.72, 0.68, 238], // 카운터 윗면 (밝음)
      [0.28, 0.68, 0.72, 0.85, 120] // 카운터 앞면 (어두움)
    ]
  }
};

export function guideOf(kind, mode) {
  const g = kind === "packaging" ? GUIDES.packaging[mode || "front"] : GUIDES[kind];
  if (!g) throw new Error(`자리 안내 그림이 없어요: ${kind}/${mode}`);
  return g;
}

/** 전체 크기 회색 그림 (RGBA) */
export function drawGuide(spec, guide) {
  const { width: W, height: H } = spec, data = new Uint8Array(W * H * 4);
  for (const [x0, y0, x1, y1, t] of guide.shapes) {
    const X0 = Math.round(x0 * W), X1 = Math.round(x1 * W), Y0 = Math.round(y0 * H), Y1 = Math.round(y1 * H);
    for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) { const i = (y * W + x) * 4; data[i] = data[i + 1] = data[i + 2] = t; data[i + 3] = 255; }
  }
  return { width: W, height: H, data };
}

/** 보낼 그림: 긴 변 511px 이하 PNG (입력 칸 1개 ≈ 5.37 Neurons) */
export function guideImage(spec, guide) {
  const full = drawGuide(spec, guide), s = CF_LIMITS.maxInputSide / Math.max(spec.width, spec.height);
  const small = downscaleRgba(full, Math.floor(spec.width * s), Math.floor(spec.height * s));
  return { bytes: encodePng(small), mime: "image/png", name: "layout-guide.png", width: small.width, height: small.height };
}

export const GUIDE_PROMPT = "The attached image (input_image_0) is a LAYOUT GUIDE made of flat gray blocks — not a photo and not a style reference. Follow its composition exactly: the position and size of the main box or counter, and above all the straight edge where its light top area meets its darker front. Render everything with real materials, colors and textures from the description; do not reproduce the flat gray blocks, outlines or guide look.";
