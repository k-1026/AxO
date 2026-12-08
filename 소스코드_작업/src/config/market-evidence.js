/* '이 원료를 내세운 제품이 판매 상위권을 얼마나 차지했나' 자료 (MEJ 2026-12-01).
   점수: 1~5 (높을수록 덜 차지 = 빈자리). 5점은 수요가 확인됐을 때만 → 수요 자료가 없으면 코드에서 4점까지만 줘요 (A안).
   - team: LJH 원료별 경쟁제품 표 2, 올리브영 판매순 상위 20개 (2026-11-03~04 직접 확인)
   - hwahae: 화해 검색 결과 (2026-12-01). 원료명을 제품 이름에 내세운 스킨케어 중 가장 많은 리뷰 수로 매김
     없음 5 · 100 미만 4 · 100~999 3 · 1,000~2,999 또는 한방 브랜드 2 · 3,000 이상 1. 검색 결과는 앞 5개까지만 봤어요. */
export const MARKET = {
  "쑥": { score: 1, note: "올리브영 판매순 상위 20개 중 원료명 스킨케어 5개 (전부 한율, 한방 브랜드)", src: "team", date: "2026-11-04" },
  "어성초": { score: 1, note: "상위 20개 중 스킨케어 3개 + 리뷰 1만 넘는 아비브 세럼", src: "team", date: "2026-11-04" },
  "병풀": { score: 1, note: "상위 20개 중 스킨케어 1개 + 리뷰 1만 넘는 브링그린 토너", src: "team", date: "2026-11-04" },
  "인삼": { score: 2, note: "상위 20개 중 스킨케어 4개 (조선미녀)", src: "team", date: "2026-11-04" },
  "감초": { score: 3, note: "상위 20개 중 스킨케어 1개", src: "team", date: "2026-11-04" },
  "홍삼": { score: 3, note: "상위 20개 중 스킨케어 0개, 한방 브랜드(다나한) 제품이 20위 밖", src: "team", date: "2026-11-04" },
  "오미자": { score: 4, note: "바르는 스킨케어 0개, 파넬 워시오프 세럼만", src: "team", date: "2026-11-04" },
  "작약": { score: 4, note: "상위 20개 0개, 구달 앰플이 20위 밖", src: "team", date: "2026-11-04" },
  "당귀": { score: 5, note: "올리브영 검색 원료명 제품 0개", src: "team", date: "2026-11-04" },
  "황기": { score: 5, note: "올리브영 검색 원료명 제품 0개", src: "team", date: "2026-11-04" },
  "녹두": { score: 1, note: "화해 검색 ‘녹두’: 비플레인 녹두 모공 타이트업 수딩 크림 리뷰 6,233", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EB%85%B9%EB%91%90" },
  "맥문동": { score: 5, note: "화해 검색 ‘맥문동’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EB%A7%A5%EB%AC%B8%EB%8F%99" },
  "구기자": { score: 4, note: "화해 검색 ‘구기자’: 마다 구기자 링클 에센스토너 리뷰 1", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EA%B5%AC%EA%B8%B0%EC%9E%90" },
  "의이인": { score: 4, note: "화해 검색 ‘율무’: 리터니티 율무 스킨클린 모공 앰플 리뷰 12", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EC%9C%A8%EB%AC%B4" },
  "진피": { score: 5, note: "화해 검색 ‘귤피’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EA%B7%A4%ED%94%BC" },
  "구절초": { score: 3, note: "화해 검색 ‘구절초’: 나의온도 구절초 수분진정 약산성 토너 리뷰 345", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EA%B5%AC%EC%A0%88%EC%B4%88" },
  "하엽": { score: 5, note: "화해 검색 ‘연잎’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EC%97%B0%EC%9E%8E" },
  "산약": { score: 5, note: "화해 검색 ‘참마’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EC%B0%B8%EB%A7%88" },
  "상백피": { score: 4, note: "화해 검색 ‘뽕나무’: 시효 우수 뽕나무껍질 인텐스 수딩 앰플 리뷰 0", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EB%BD%95%EB%82%98%EB%AC%B4" },
  "산수유": { score: 5, note: "화해 검색 ‘산수유’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EC%82%B0%EC%88%98%EC%9C%A0" },
  "복분자": { score: 4, note: "화해 검색 ‘복분자’: 스킨푸드 복분자 탄력 아이크림 리뷰 19", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EB%B3%B5%EB%B6%84%EC%9E%90" },
  "길경": { score: 5, note: "화해 검색 ‘도라지’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EB%8F%84%EB%9D%BC%EC%A7%80" },
  "천궁": { score: 4, note: "화해 검색 ‘천궁’: 에코시크릿 심플 미라클 천궁 마사지 크림 리뷰 0", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EC%B2%9C%EA%B6%81" },
  "지황": { score: 5, note: "화해 검색 ‘지황’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EC%A7%80%ED%99%A9" },
  "백지": { score: 5, note: "화해 검색 ‘구릿대’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EA%B5%AC%EB%A6%BF%EB%8C%80" },
  "백출": { score: 5, note: "화해 검색 ‘백출’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EB%B0%B1%EC%B6%9C" },
  "감국": { score: 4, note: "화해 검색 ‘감국’: 시효 한로 감국꽃 아이 링클 케어 앰플 리뷰 0", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EA%B0%90%EA%B5%AD" },
  "금은화": { score: 4, note: "화해 검색 ‘금은화’: 웰더마 금은화 파하 밸런싱 토너 리뷰 0", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EA%B8%88%EC%9D%80%ED%99%94" },
  "상엽": { score: 4, note: "화해 검색 ‘뽕잎’: 티키타카 뽕잎 크림수 리뷰 2", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EB%BD%95%EC%9E%8E" },
  "갈근": { score: 5, note: "화해 검색 ‘칡’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EC%B9%A1" },
  "치자": { score: 4, note: "화해 검색 ‘치자’: 아가페유니버셜 그린치자 모공 앰플 리뷰 0", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EC%B9%98%EC%9E%90" },
  "황금": { score: 5, note: "화해 검색 ‘황금추출물’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%ED%99%A9%EA%B8%88%EC%B6%94%EC%B6%9C%EB%AC%BC" },
  "황백": { score: 5, note: "화해 검색 ‘황백’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%ED%99%A9%EB%B0%B1" },
  "대추": { score: 5, note: "화해 검색 ‘대추’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EB%8C%80%EC%B6%94" },
  "두충": { score: 5, note: "화해 검색 ‘두충’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EB%91%90%EC%B6%A9" },
  "자근": { score: 5, note: "화해 검색 ‘지치’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EC%A7%80%EC%B9%98" },
  "목단피": { score: 5, note: "화해 검색 ‘목단피’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EB%AA%A9%EB%8B%A8%ED%94%BC" },
  "하수오": { score: 5, note: "화해 검색 ‘하수오’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%ED%95%98%EC%88%98%EC%98%A4" },
  "백수오": { score: 5, note: "화해 검색 ‘백수오’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EB%B0%B1%EC%88%98%EC%98%A4" },
  "사삼": { score: 5, note: "화해 검색 ‘잔대’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EC%9E%94%EB%8C%80" },
  "삼백초": { score: 4, note: "화해 검색 ‘삼백초’: 라벨영 푹끓인삼백초토너77 리뷰 15", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EC%82%BC%EB%B0%B1%EC%B4%88" },
  "우슬": { score: 5, note: "화해 검색 ‘우슬’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EC%9A%B0%EC%8A%AC" },
  "천마": { score: 4, note: "화해 검색 ‘천마’: 돌크 천마 돌크 리프팅 크림 리뷰 6", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EC%B2%9C%EB%A7%88" },
  "고삼": { score: 5, note: "화해 검색 ‘고삼추출물’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EA%B3%A0%EC%82%BC%EC%B6%94%EC%B6%9C%EB%AC%BC" },
  "단삼": { score: 4, note: "화해 검색 ‘단삼’: 순야 야생화10™ 단삼 크림 리뷰 0", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EB%8B%A8%EC%82%BC" },
  "현삼": { score: 5, note: "화해 검색 ‘현삼’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%ED%98%84%EC%82%BC" },
  "자소엽": { score: 5, note: "화해 검색 ‘차조기’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EC%B0%A8%EC%A1%B0%EA%B8%B0" },
  "오가피": { score: 5, note: "화해 검색 ‘오가피’: 원료명 스킨케어 없음", src: "hwahae", date: "2026-12-01", url: "https://www.hwahae.co.kr/search?q=%EC%98%A4%EA%B0%80%ED%94%BC" },
};

/* 출시 가격: [경쟁 제품 ml당 정가, 우리 같은 유형 ml당 정가, 메모]. 팀 조사(LJH)와 웹 검색(12.01) */
export const PRICE = {
  쑥: [240, 380, "아임프롬 에센스"], 어성초: [100, 75, "아누아 토너"], 인삼: [567, 380, "조선미녀"], 홍삼: [960, 380, "랩1899"], 감초: [513, 380, "잇츠스킨"],
  병풀: [60, 75, "브링그린 토너"], 작약: [760, 380, "구달"], 오미자: [1367, 380, "파넬"], 녹두: [91, 75, "비플레인 토너"], 맥문동: [1467, 380, "설화수 탄력영양크림"],
  의이인: [77.5, 75, "아로마톡 25원·메디율 130원 중앙값"], 구절초: [200, 75, "owndo° 에센스"], 하엽: [1160, 380, "더퓨어로터스 크림"],
  상백피: [750, 380, "어퓨 앰플 · 해외 판매가"], 산약: [440, 380, "이즈앤트리 크림 · 해외 판매가"], 진피: [200, 75, "프루디아 토너 · 해외 판매가"]
};
/* 팀이 올리브영에서 경쟁 제품 0개를 센 원료: 가격은 비교할 상대가 없어 '해당 없음' */
export const NO_RIVAL = ["당귀", "황기"];

