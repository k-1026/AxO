/* 트렌드 에이전트가 실제로 읽는 출처 (MEJ 2026-11-30).
   화면 [근거 보기]의 출처 목록과 서버 자동 수집(server/trends/collect.js)이 이 목록 하나를 같이 써요.
   자동 접근이 막힌 곳(Google Trends 429, @cosme·올리브영 판매 랭킹·McKinsey·대한화장품산업연구원 403,
   의약품안전나라·관세청 해외 접속 차단)은 우회하지 않고 목록에서 뺐어요.
   - daily: 매일 수집해서 기사·랭킹을 AI가 골라 트렌드로 정리해요.
   - weekly: 연 1~2회 나오는 보고서 페이지. 매일 바뀌었는지만 보고, 바뀌었을 때만 AI가 요점을 정리해요. */
export const TREND_SOURCE_LIST = [
  { id: "jangup", tier: "daily", name: "장업신문", type: "국내 업계 기사", url: "https://www.jangup.com/", feed: { kind: "rss", url: "https://www.jangup.com/rss/allArticle.xml" }, kind: "업계 기사" },
  { id: "thebk", tier: "daily", name: "뷰티경제", type: "국내 업계 기사", url: "https://www.thebk.co.kr/", feed: { kind: "rss", url: "https://www.thebk.co.kr/rss/allArticle.xml" }, kind: "업계 기사" },
  { id: "cosmorning", tier: "daily", name: "코스모닝", type: "국내 업계 기사", url: "https://www.cosmorning.com/", feed: { kind: "rss", url: "https://www.cosmorning.com/data/rss/news.xml" }, kind: "업계 기사" },
  { id: "cosmetics-business", tier: "daily", name: "Cosmetics Business", type: "해외 업계 기사", url: "https://www.cosmeticsbusiness.com/", feed: { kind: "rss", url: "https://www.cosmeticsbusiness.com/rss" }, kind: "해외 업계 기사" },
  { id: "oliveyoung", tier: "daily", name: "올리브영 뉴스룸", type: "유통사 보도자료", url: "https://corp.oliveyoung.com/ko/newsroom/press", feed: { kind: "oliveyoung", url: "https://corp.oliveyoung.com/ko/newsroom/press" }, kind: "유통사 보도자료" },
  { id: "hwahae", tier: "daily", name: "화해 급상승 랭킹", type: "리뷰 앱 랭킹", url: "https://www.hwahae.co.kr/rankings", feed: { kind: "hwahae", url: "https://www.hwahae.co.kr/rankings" }, kind: "랭킹" },
  { id: "naver-searchad", tier: "daily", optional: true, name: "네이버 검색광고 키워드도구", type: "국내 월간 검색수", url: "https://searchad.naver.com/", feed: { kind: "naver-searchad" }, kind: "검색 키워드" },
  { id: "spate", tier: "weekly", name: "Spate 트렌드 리포트", type: "해외 검색·소셜 분석", url: "https://www.spate.nyc/resources/reports", feed: { kind: "page", url: "https://www.spate.nyc/resources/reports" } },
  { id: "mintel", tier: "weekly", name: "Mintel 뷰티 인사이트", type: "시장 전망", url: "https://www.mintel.com/insights/beauty-and-personal-care/", feed: { kind: "page", url: "https://www.mintel.com/insights/beauty-and-personal-care/" } },
  { id: "niq", tier: "weekly", name: "NielsenIQ State of Global Beauty", type: "구매·시장 데이터", url: "https://nielseniq.com/global/en/insights/report/2026/niq-state-of-global-beauty-2026/", feed: { kind: "page", url: "https://nielseniq.com/global/en/insights/report/2026/niq-state-of-global-beauty-2026/" } },
  { id: "pinterest", tier: "weekly", name: "Pinterest Predicts", type: "시각 트렌드 전망", url: "https://business.pinterest.com/en-gb/pinterest-predicts/", feed: { kind: "page", url: "https://business.pinterest.com/en-gb/pinterest-predicts/" } },
  { id: "opensurvey", tier: "weekly", name: "오픈서베이 뷰티 트렌드 리포트", type: "국내 소비자 조사", url: "https://blog.opensurvey.co.kr/trendreport/beauty-2026/", feed: { kind: "page", url: "https://blog.opensurvey.co.kr/trendreport/beauty-2026/" } },
  { id: "cosmotrends", tier: "weekly", name: "Cosmoprof CosmoTrends", type: "전시·제품 혁신 보고서(PDF)", url: "https://lp.cosmoprof.com/hubfs/BEAUTYSTREAMS_CosmoProfWorldwideBologna_CosmoTrends_2026_compressed.pdf", feed: { kind: "pdf", url: "https://lp.cosmoprof.com/hubfs/BEAUTYSTREAMS_CosmoProfWorldwideBologna_CosmoTrends_2026_compressed.pdf" } }
];

/* optional: 키를 연결해야 읽는 출처. 실제로 받은 기록이 있을 때만 화면 목록에 보여요 */
export const TREND_SOURCE_TIERS = {
  daily: { name: "매일 자동 수집", cadence: "매일", rule: "기사·보도자료·랭킹을 받아 스킨케어 관련만 AI가 골라 쉬운 말로 정리" },
  weekly: { name: "보고서 자동 확인", cadence: "바뀔 때마다", rule: "매일 페이지가 바뀌었는지 보고, 바뀌면 AI가 요점을 정리. '지금 뜬다'로 바꿔 말하지 않음" }
};
