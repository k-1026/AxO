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
  /* 팝업 (HSJ 12/2 5차: 정면 고정 · 1층 건물 · 도로 옆 건물 줄 안에 이웃 건물과 붙어 서 있고, 도로 건너편에서 찍은 사진).
     아래부터 길(비어 있음) → 연석 → 인도 → 건물 줄: 양옆 이웃 건물이 팝업 벽에 바로 붙어 있고, 건물 줄 위로 하늘.
     6차: 약전골목엔 높은 건물이 없어요 → 이웃 건물도 팝업과 비슷하게 낮게. 하늘을 옅은 하늘색으로 칠해 그 자리에 건물을 그리지 않게 (6차 결과: 하늘 자리를 건물로 채움).
     7차 (HSJ 12/2): 카운터가 팝업 밖으로 튀어나와 보임 → 매장을 깊게(천장·옆벽이 안쪽 뒷벽으로 들어감), 카운터는 안쪽에 두고 앞에 바닥이 보이게.
     제품 판매 매장처럼 → 뒷벽에 긴 선반 2단 (상자 진열 + 제품 합성).
     실내 구성 (HSJ 12/2 백화점 팝업 사진 참고, 글로만): 콘셉트 색 바닥 단, 뒷벽 진열장(진한 색 머리 띠·조명 선반·아래 낮은 카운터),
     왼쪽 독립 진열 타워(조명 들어간 홈), 오른쪽 쌓은 선물 상자 탑과 둥근 받침대, 가운데 카운터.
     8차 (HSJ 12/2 7차 결과): 모델이 가운데 카운터를 안 그리고 바닥에 제품이 놓임 → 카운터를 넓고 높게(폭 30%, 앞면 7%), 상자 탑·받침대는 오른쪽으로.
     이웃 건물이 또 3층으로 나옴 → 이웃 칸을 벽돌·베이지 색으로 칠하고 어두운 차양 띠·지붕 끝 줄을 그려 '팝업과 같은 높이에서 끝나는 낮은 가게'로 보이게.
     9차 (HSJ 12/2, 8차가 가장 마음에 듦): 매장 안을 더 환하게(옆벽·뒷벽·천장·바닥 칸 밝기 올림), 이웃 지붕은 팝업보다 약간 낮게(팝업 30% / 이웃 32·33%).
     6번째 값(main·bg·liquid·cap 또는 #색)은 그 칸을 그 색으로 칠하라는 뜻이에요 (건물 색 = 콘셉트 색 계열, 5차부터).
     제품은 카운터 가운데에만 합성해요 (HSJ 12/2 9차 결과: 선반 제품이 상자 줄 위에 떠 보임 → 선반 합성 끔, 선반은 상자로 채움).
     spots: 제품을 더 놓을 자리 (지금은 없음). shelves: 뒷벽 선반 판 앞 모서리 (y) · 선반 사이 높이 (h) · 놓을 때 배율 (relScale). 다시 켜려면 spots 에 넣어요. */
  popup: {
    edge: { y: 0.665, x0: 0.318, x1: 0.682 },
    spots: [],
    shelves: [{ y: 0.52, x0: 0.294, x1: 0.706, relScale: 0.6, h: 0.07 }, { y: 0.6, x0: 0.294, x1: 0.706, relScale: 0.6, h: 0.07 }],
    shapes: [
      [0, 0, 1, 1, 206, "#C8D9E8"], // 하늘 (옅은 하늘색: 건물 없음)
      [0, 0.3, 0.1, 0.77, 120, "#8A5A44"], [0.9, 0.3, 1, 0.77, 168, "#C8B89A"], // 양옆 이웃 (양끝에 좁게, 팝업과 같은 1층 높이, 팝업에 바로 붙음 · 15차)
      [0, 0.3, 0.1, 0.31, 90], [0.9, 0.3, 1, 0.31, 100], // 이웃 지붕 끝 (그 위는 하늘)
      [0, 0.5, 0.1, 0.53, 70], [0.9, 0.5, 1, 0.53, 70], // 이웃 가게 어두운 차양
      [0.1, 0.3, 0.9, 0.77, 196, "facade"], // 1층 팝업 건물 정면 (코드가 보정한 외관 색, HSJ 12/3 P3 · 없으면 회색)
      [0.1, 0.3, 0.9, 0.32, 150, "cap"], // 지붕 끝 (진한 강조 색, 가늘게)
      [0.136, 0.329, 0.864, 0.38, 232, "bg"], // 빈 간판 띠 (브랜드 자리)
      [0.148, 0.4, 0.852, 0.76, 224, "main"], // 열린 정면 안: 옆벽 (안쪽으로 들어감, 환하게)
      [0.148, 0.4, 0.852, 0.44, 242, "liquid"], // 천장 (조명 판)
      [0.258, 0.44, 0.742, 0.64, 232, "liquid"], // 깊숙한 뒷벽 (환하게)
      [0.282, 0.445, 0.718, 0.46, 160, "cap"], // 뒷벽 진열장 머리 띠 (진한 강조 색, 글자 없음)
      [0.282, 0.46, 0.718, 0.52, 236], [0.282, 0.53, 0.718, 0.6, 236], // 뒷벽 진열장 조명 선반 칸 (밝음)
      [0.282, 0.52, 0.718, 0.53, 150], [0.282, 0.6, 0.718, 0.61, 150], // 선반 판 (앞 모서리)
      [0.282, 0.61, 0.718, 0.644, 232, "bg"], // 진열장 아래 낮은 카운터 (아래 모서리는 가운데 카운터 윗면에 가려져 짧게만 보여요)
      [0.148, 0.644, 0.852, 0.76, 226, "main"], // 콘셉트 색 바닥 단 (환하게) (카운터 앞까지 보임)
      [0.173, 0.48, 0.282, 0.741, 226, "bg"], [0.191, 0.52, 0.264, 0.62, 244], // 왼쪽 독립 진열 타워 · 조명 홈
      [0.7, 0.62, 0.761, 0.741, 176, "main"], // 오른쪽 쌓은 선물 상자 탑 (차분한 콘셉트 색)
      [0.769, 0.661, 0.837, 0.741, 230, "bg"], // 오른쪽 둥근 받침대
      [0.318, 0.635, 0.682, 0.665, 240, "liquid"], [0.318, 0.665, 0.682, 0.735, 168, "main"], // 가운데 카운터 윗면(밝음) · 앞면 (넓고 높게, 바닥 단 위, 정면보다 뒤)
      [0.1, 0.76, 0.9, 0.77, 200], // 문턱
      [0, 0.77, 1, 0.845, 172], // 인도
      [0, 0.845, 1, 0.86, 188], // 연석
      [0, 0.86, 1, 1, 112] // 길 (비어 있음)
    ]
  }
};

export function guideOf(kind, mode) {
  const g = kind === "packaging" ? GUIDES.packaging[mode || "front"] : GUIDES[kind];
  if (!g) throw new Error(`자리 안내 그림이 없어요: ${kind}/${mode}`);
  return g;
}

/* 칸 색: 콘셉트 색(colors[key])의 색감을 쓰고 밝기만 안내 그림 밝기(t)에 맞춰요. 색이 없으면 회색. 합성은 밝기 경계만 써서 색과 상관없어요. */
function shapeColor(t, key, colors) {
  const hex = key && (key[0] === "#" ? (colors ? key : null) : colors && colors[key]);
  if (!hex || !/^#[0-9A-F]{6}$/i.test(hex)) return [t, t, t];
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)), l = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2] || 1;
  return c.map(v => Math.max(0, Math.min(255, Math.round(v * t / l))));
}

/** 전체 크기 안내 그림 (RGBA). colors 를 주면 6번째 값이 있는 칸을 콘셉트 색으로 칠해요 */
export function drawGuide(spec, guide, colors) {
  const { width: W, height: H } = spec, data = new Uint8Array(W * H * 4);
  for (const [x0, y0, x1, y1, t, key] of guide.shapes) {
    const X0 = Math.round(x0 * W), X1 = Math.round(x1 * W), Y0 = Math.round(y0 * H), Y1 = Math.round(y1 * H), [r, g, b] = shapeColor(t, key, colors);
    for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) { const i = (y * W + x) * 4; data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255; }
  }
  return { width: W, height: H, data };
}

/** 보낼 그림: 긴 변 511px 이하 PNG (입력 칸 1개 ≈ 5.37 Neurons) */
export function guideImage(spec, guide, colors) {
  const full = drawGuide(spec, guide, colors), s = CF_LIMITS.maxInputSide / Math.max(spec.width, spec.height);
  const small = downscaleRgba(full, Math.floor(spec.width * s), Math.floor(spec.height * s));
  return { bytes: encodePng(small), mime: "image/png", name: "layout-guide.png", width: small.width, height: small.height };
}

/* 패키징 칸 안내 그림 (HSJ 12/3 P1 · 규칙 R3 '개수·위치는 그림으로'): 글로만 칸 수를 적으니 제품 2개에 4칸이 나옴.
   위에서 비스듬히 본 열린 상자: 뒤로 열린 뚜껑 하나 · 밝은 안감 · 제품 수만큼 어두운 칸 한 줄 · 상자 둘레에 탁자 여백 (화면 끝 잘림 방지).
   제품 참고 사진(input_image_0) 다음에 input_image_1 로 보내요. 합성 기준이 아니라 구도 안내만 해요. */
export function packagingCavityGuide(count) {
  const n = Math.max(1, Math.min(5, count | 0)), gap = 0.03, x0 = 0.27, x1 = 0.73, w = (x1 - x0 - gap * (n - 1)) / n;
  const cavities = Array.from({ length: n }, (_, i) => [x0 + i * (w + gap), 0.42, x0 + i * (w + gap) + w, 0.6, 140]);
  return {
    shapes: [
      [0, 0, 1, 1, 206], // 탁자 (상자 둘레 여백)
      [0.27, 0.12, 0.73, 0.36, 118, "cap"], // 뒤로 열린 뚜껑 하나 (상자 뒤에 붙음)
      [0.22, 0.36, 0.78, 0.66, 222, "bg"], // 상자 안 밝은 안감 (칸이 파인 판)
      [0.22, 0.66, 0.78, 0.84, 104, "cap"], // 상자 앞면 (진한 강조 색)
      ...cavities // 제품 수만큼 칸
    ]
  };
}

export const GUIDE_PROMPT = "The attached image (input_image_0) is a LAYOUT GUIDE made of flat blocks — not a photo. Follow its composition exactly: the position and size of the main box or counter, and above all the straight edge where its light top area meets its darker front. Where blocks are tinted, keep that color family for those surfaces; gray blocks carry no color information. Render everything with real materials and textures from the description; do not reproduce the flat blocks, outlines or guide look.";
