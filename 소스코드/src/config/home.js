// 홈의 콘텐츠, 메인 이미지와 스크롤 동작을 이 파일에서 관리합니다.
export const homeConfig = {
  hero: {
    eyebrow: "HerbHub 출시 기획실",
    title: "계절을 고르고,\n출시안을 만들다.",
    description: "계절별 피부 고민과 한방 원료를 살펴보고\n제품 라인과 패키징 시안까지 한 번에 만들어 보세요.",
    action: { label: "출시 기획 시작", view: "launch" },
    media: {
      src: "/IMAGE/LOGO/herbhub-home-model.png",
      alt: "스킨케어 모델과 분홍색 세럼, 토너 패키징",
      fit: "cover",
      position: "100% 50%",
      desktopHeight: "490px",
      mobileHeight: "clamp(245px, 68vw, 430px)",
    },
  },
  process: {
    title: "출시안을 만드는 세 단계",
    steps: [
      { title: "계절 고르기", description: "피부 고민과 계절별 트렌드 확인" },
      { title: "라인 후보 고르기", description: "원료와 제품 구성 비교" },
      { title: "기획안 받기", description: "출시안과 패키징 시안 확인" },
    ],
  },
  motion: {
    sticky: { enabled: true, offsetPx: 90 },
    reveal: { enabled: true, threshold: 0.2, durationMs: 430, staggerMs: 70 },
  },
};

