/* 컬러 트렌드 (MEJ 2026-12-04, 2026-12-04 확인): 트렌드 박스 아래 '덤'으로 보여 줘요.
   - 올해의 색: 팬톤 Color of the Year. 화면 견본 hex 는 공식 값이 아니라 널리 쓰이는 화면 근사값이에요 (팬톤도 화면 색은 시뮬레이션이라고 안내).
   - 계절 색: 팬톤 패션 컬러 트렌드 리포트(뉴욕 패션위크) 상위 10색. 봄·여름 → S/S, 가을·겨울 → A/W 최신 리포트.
     화면에 보이는 상위 2색은 SWATCH_HEX 의 화면 근사값으로 작은 동그라미를 그려요 (팬톤 공식 hex 아님).
   팬톤 사이트는 이 개발 환경에서 직접 열리지 않아, 이름·코드는 아래 언론 보도 여러 곳으로 맞춰 봤어요. 새 리포트(매년 2월 A/W · 9월 S/S · 12월 올해의 색)가 나오면 바꿔 주세요. */
export const COLOR_OF_YEAR = {
  year: 2027,
  name: "Aqua Splash",
  code: "PANTONE 14-4812",
  hex: "#85CED1", // 화면 근사값 (TCX 기준으로 널리 쓰이는 값)
  announced: "2026.12.01",
  note: "물빛 블루그린. 2026년 Cloud Dancer(화이트)·2025년 Mocha Mousse 같은 뉴트럴 뒤에 나온 유채색으로, S/S 2027 패션 컬렉션에서 먼저 포착돼 인테리어·코스메틱으로 번진 색이라고 소개됨.",
  url: "https://www.pantone.com/na/en-us/articles/press-releases/pantone-announces-color-of-the-year-2027-aqua-splash",
  press: "https://www.wallpaper.com/design-interiors/pantone-colour-of-the-year-2027"
};

const SS27 = {
  label: "S/S 2027",
  report: "팬톤 패션 컬러 트렌드 리포트 S/S 2027 (뉴욕 패션위크, 2026.09 발표)",
  url: "https://www.pantone.com/fashion-color-trend-report/new-york-fashion-week-spring-summer-2027",
  press: "https://fashionunited.com/news/fashion/pantone-nyfw-spring-summer-2027-color-trend-report-the-top-10-colors/2026092174743",
  colors: [["Anise Flower", "12-0717"], ["Princess Blue", "19-4150"], ["Waterfall", "15-5516"], ["Langoustino", "16-1440"], ["Chili Pepper", "19-1557"],
    ["Rosy Future", "15-1910"], ["Dragon Fire", "16-1460"], ["Daiquiri Green", "12-0435"], ["Hibiscus", "18-1762"], ["Lavender Oil", "15-3615"]]
};
const AW2627 = {
  label: "A/W 2026/27",
  report: "팬톤 패션 컬러 트렌드 리포트 A/W 2026/27 (뉴욕 패션위크, 2026.02 발표)",
  url: "https://www.pantone.com/articles/fashion-color-trend-report/new-york-fashion-week-autumn-winter-2026",
  press: "https://fashionunited.com/news/fashion/pantone-nyfw-colour-palette-for-aw26-is-invigorating-and-refreshing/2026021170536",
  colors: [["Muted Clay", "16-1330"], ["Neptune Green", "14-6017"], ["Green Envy", "16-0541"], ["Arabian Spice", "19-1245"], ["Foxglove", "16-1710"],
    ["Festival Fuchsia", "19-2434"], ["Red Mahogany", "19-1521"], ["Acacia", "13-0640"], ["All Aboard", "17-4140"], ["Burnt Olive", "18-0521"]]
};
export const SEASON_COLORS = { "봄": SS27, "여름": SS27, "가을": AW2627, "겨울": AW2627 };

/* 화면 근사색 (MEJ 2026-12-04): TCX 코드 → 화면용 hex. 팬톤 공식 사이트는 hex 를 내지 않아 hextoral·colorxs 변환값으로 맞춤.
   팬톤도 화면 색은 컴퓨터 시뮬레이션이라고 안내해요. 여기 없는 코드는 동그라미 없이 이름만 보여 줘요. */
export const SWATCH_HEX = {
  "14-4812": "#85CED1", // Aqua Splash (올해의 색 2027)
  "12-0717": "#F4E3B5", // Anise Flower
  "19-4150": "#00539C", // Princess Blue
  "16-1330": "#D29380", // Muted Clay
  "14-6017": "#7FBB9E"  // Neptune Green
};
