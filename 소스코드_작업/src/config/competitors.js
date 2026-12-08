/* 원료별 경쟁 제품 (MEJ 2026-12-02): 마이 기획실 '근거 보기'에서 경쟁 비교 표로 보여 줘요.
   - 팀 조사: research/LJH_원료별-경쟁제품.md 표 1 (올리브영 판매순·화해·브랜드 공식몰, 2026-11-03~04)
   - 화해 검색: 원료 이름을 제품 이름에 내세운 스킨케어 (검색 결과 앞 5개 중, 2026-12-01)
   빈 목록 = 찾아봤지만 원료 이름을 내세운 스킨케어가 없었어요. */
export const COMPETITORS = {
 "쑥": [
  {
   "brand": "한율",
   "hanbang": true,
   "name": "쑥판텐 인텐시브 리페어 진정 캡슐 크림",
   "type": "크림",
   "volume": "60ml",
   "price": 30000,
   "perMl": 500,
   "origin": "",
   "popularity": "올영 '쑥' 스킨케어 1위 / 올영 리뷰 1,236 / 화해 59",
   "src": "팀 올리브영·화해 조사 (LJH, 2026-11-03~04)"
  },
  {
   "brand": "한율",
   "hanbang": true,
   "name": "어린쑥 속수분 쑥히알 세럼",
   "type": "세럼",
   "volume": "40ml",
   "price": 28000,
   "perMl": 700,
   "origin": "",
   "popularity": "올영 '쑥' 스킨케어 2위 / 올영 리뷰 7,465 / 화해 449",
   "src": "팀 올리브영·화해 조사 (LJH, 2026-11-03~04)"
  },
  {
   "brand": "아임프롬",
   "hanbang": false,
   "name": "머그워트 에센스",
   "type": "에센스",
   "volume": "150ml",
   "price": 36000,
   "perMl": 240,
   "origin": "강화",
   "popularity": "올영 '쑥' 스킨케어 6위 / 화해 1,202",
   "src": "팀 올리브영·화해 조사 (LJH, 2026-11-03~04)"
  }
 ],
 "어성초": [
  {
   "brand": "아누아",
   "hanbang": false,
   "name": "어성초 77 히알루론산 수분 진정 토너",
   "type": "토너",
   "volume": "250ml",
   "price": 25000,
   "perMl": 100,
   "origin": "",
   "popularity": "올영 '어성초' 스킨케어 1위 / 올영 리뷰 2,578 / 화해 28 (구버전 8,718)",
   "src": "팀 올리브영·화해 조사 (LJH, 2026-11-03~04)"
  },
  {
   "brand": "아비브",
   "hanbang": false,
   "name": "어성초 테카 캡슐 세럼 카밍 드롭",
   "type": "세럼",
   "volume": "50ml",
   "price": 32000,
   "perMl": 640,
   "origin": "",
   "popularity": "올영 '어성초' 스킨케어 2위 / 올영 리뷰 17,120 / 화해 1,396",
   "src": "팀 올리브영·화해 조사 (LJH, 2026-11-03~04)"
  }
 ],
 "인삼": [
  {
   "brand": "조선미녀",
   "hanbang": true,
   "name": "인삼아이크림",
   "type": "아이크림",
   "volume": "30ml",
   "price": 17000,
   "perMl": 567,
   "origin": "",
   "popularity": "올영 '인삼' 판매순 1·2위 / 올영 리뷰 5,436 / 화해 63",
   "src": "팀 올리브영·화해 조사 (LJH, 2026-11-03~04)"
  },
  {
   "brand": "설화수",
   "hanbang": true,
   "name": "자음생크림",
   "type": "크림",
   "volume": "50ml",
   "price": 270000,
   "perMl": 5400,
   "origin": "",
   "popularity": "올영 'ginseng' 스킨케어 7위 (신상) / 화해 4",
   "src": "팀 올리브영·화해 조사 (LJH, 2026-11-03~04)"
  },
  {
   "brand": "플렌티플랜트",
   "hanbang": false,
   "name": "멜팅 리프 진생 앰플",
   "type": "앰플",
   "volume": "40ml",
   "price": 58900,
   "perMl": 1473,
   "origin": "",
   "popularity": "올영 미입점 / 화해 '진생' 1위, 리뷰 546",
   "src": "팀 올리브영·화해 조사 (LJH, 2026-11-03~04)"
  }
 ],
 "홍삼": [
  {
   "brand": "랩1899",
   "hanbang": false,
   "name": "레드 진생 펩타이드 세럼",
   "type": "세럼",
   "volume": "50ml",
   "price": 48000,
   "perMl": 960,
   "origin": "",
   "popularity": "올영 없음 / 화해 114",
   "src": "팀 올리브영·화해 조사 (LJH, 2026-11-03~04)"
  },
  {
   "brand": "다나한",
   "hanbang": true,
   "name": "본연고 홍삼초 에센스",
   "type": "에센스",
   "volume": "45ml (쿠팡 표기)",
   "price": null,
   "perMl": null,
   "origin": "",
   "popularity": "올영 없음 / 화해 13",
   "src": "팀 올리브영·화해 조사 (LJH, 2026-11-03~04)"
  }
 ],
 "감초": [
  {
   "brand": "잇츠스킨",
   "hanbang": false,
   "name": "파워10 포뮬라 LI 이펙터 감초줄렌",
   "type": "에센스",
   "volume": "30ml",
   "price": 15400,
   "perMl": 513,
   "origin": "",
   "popularity": "올영 '감초' 1위 / 올영 리뷰 1,368 / 화해 3,353",
   "src": "팀 올리브영·화해 조사 (LJH, 2026-11-03~04)"
  },
  {
   "brand": "루트리",
   "hanbang": false,
   "name": "감초주소사이드 흔적 진정 세럼",
   "type": "세럼",
   "volume": "40ml",
   "price": 34000,
   "perMl": 850,
   "origin": "",
   "popularity": "올영 없음 / 화해 109",
   "src": "팀 올리브영·화해 조사 (LJH, 2026-11-03~04)"
  }
 ],
 "병풀": [
  {
   "brand": "스킨1004",
   "hanbang": false,
   "name": "마다가스카르 센텔라 앰플",
   "type": "앰플",
   "volume": "55ml",
   "price": 18000,
   "perMl": 327,
   "origin": "마다가스카르",
   "popularity": "올영 '센텔라' 스킨케어 2위 / 올영 리뷰 10,976 / 화해 545",
   "src": "팀 올리브영·화해 조사 (LJH, 2026-11-03~04)"
  },
  {
   "brand": "브링그린",
   "hanbang": false,
   "name": "티트리 시카 수딩 토너",
   "type": "토너",
   "volume": "250ml",
   "price": 15000,
   "perMl": 60,
   "origin": "",
   "popularity": "올영 '시카' 스킨케어 4위 / 올영 리뷰 44,004 / 화해 621",
   "src": "팀 올리브영·화해 조사 (LJH, 2026-11-03~04)"
  }
 ],
 "작약": [
  {
   "brand": "구달",
   "hanbang": false,
   "name": "피오니 펩타이드 주름 흔적 앰플",
   "type": "앰플",
   "volume": "50ml",
   "price": 38000,
   "perMl": 760,
   "origin": "",
   "popularity": "올영 검색에 안 나옴 / 화해 219",
   "src": "팀 올리브영·화해 조사 (LJH, 2026-11-03~04)"
  }
 ],
 "오미자": [
  {
   "brand": "파넬",
   "hanbang": false,
   "name": "아하 오미자 도자기 워시오프 세럼",
   "type": "세럼 (씻어내는 타입)",
   "volume": "30ml",
   "price": 41000,
   "perMl": 1367,
   "origin": "",
   "popularity": "올영 '오미자' 스킨케어 1위 (결과 1개) / 올영 리뷰 631 / 화해 153",
   "src": "팀 올리브영·화해 조사 (LJH, 2026-11-03~04)"
  }
 ],
 "당귀": [
  {
   "brand": "순야",
   "hanbang": false,
   "name": "야생화10™ 참당귀 앰플",
   "type": "",
   "volume": "50ml",
   "price": 45000,
   "perMl": 900,
   "origin": "",
   "popularity": "화해 리뷰 0",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EB%8B%B9%EA%B7%80"
  }
 ],
 "황기": [],
 "녹두": [
  {
   "brand": "비플레인",
   "hanbang": false,
   "name": "녹두 모공 타이트업 수딩 크림",
   "type": "",
   "volume": "60ml",
   "price": 26000,
   "perMl": 433,
   "origin": "",
   "popularity": "화해 리뷰 6,233",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EB%85%B9%EB%91%90"
  },
  {
   "brand": "비플레인",
   "hanbang": false,
   "name": "녹두 모공 타이트업 세럼",
   "type": "",
   "volume": "30ml",
   "price": 24000,
   "perMl": 800,
   "origin": "",
   "popularity": "화해 리뷰 5,312",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EB%85%B9%EB%91%90"
  }
 ],
 "맥문동": [],
 "구기자": [
  {
   "brand": "마다",
   "hanbang": false,
   "name": "구기자 광채 세럼스틱",
   "type": "",
   "volume": "10g",
   "price": 24000,
   "perMl": 2400,
   "origin": "",
   "popularity": "화해 리뷰 0",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EA%B5%AC%EA%B8%B0%EC%9E%90"
  },
  {
   "brand": "라프레",
   "hanbang": false,
   "name": "구기자 앰플",
   "type": "",
   "volume": "50ml",
   "price": 29900,
   "perMl": 598,
   "origin": "",
   "popularity": "화해 리뷰 0",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EA%B5%AC%EA%B8%B0%EC%9E%90"
  },
  {
   "brand": "마다",
   "hanbang": false,
   "name": "구기자 링클 크림",
   "type": "",
   "volume": "50ml",
   "price": 24000,
   "perMl": 480,
   "origin": "",
   "popularity": "화해 리뷰 0",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EA%B5%AC%EA%B8%B0%EC%9E%90"
  },
  {
   "brand": "마다",
   "hanbang": false,
   "name": "구기자 링클 에센스토너",
   "type": "",
   "volume": "120ml",
   "price": 21000,
   "perMl": 175,
   "origin": "",
   "popularity": "화해 리뷰 1",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EA%B5%AC%EA%B8%B0%EC%9E%90"
  }
 ],
 "의이인": [
  {
   "brand": "리터니티",
   "hanbang": false,
   "name": "율무 스킨클린 모공 앰플",
   "type": "",
   "volume": "",
   "price": null,
   "perMl": null,
   "origin": "",
   "popularity": "화해 리뷰 12",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EC%9C%A8%EB%AC%B4"
  },
  {
   "brand": "리브나",
   "hanbang": false,
   "name": "챕터3 밸런스 율무 수분 진정 크림",
   "type": "",
   "volume": "",
   "price": null,
   "perMl": null,
   "origin": "",
   "popularity": "화해 리뷰 3",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EC%9C%A8%EB%AC%B4"
  }
 ],
 "진피": [],
 "구절초": [
  {
   "brand": "로디션",
   "hanbang": false,
   "name": "구절초 수분진정 앰플크림",
   "type": "",
   "volume": "55g",
   "price": 39000,
   "perMl": 709,
   "origin": "",
   "popularity": "화해 리뷰 238",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EA%B5%AC%EC%A0%88%EC%B4%88"
  },
  {
   "brand": "나의온도",
   "hanbang": false,
   "name": "구절초 수분진정 약산성 토너",
   "type": "",
   "volume": "300ml",
   "price": 25000,
   "perMl": 83,
   "origin": "",
   "popularity": "화해 리뷰 345",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EA%B5%AC%EC%A0%88%EC%B4%88"
  },
  {
   "brand": "나의온도",
   "hanbang": false,
   "name": "구절초 콜라겐 리프팅 세럼",
   "type": "",
   "volume": "30ml",
   "price": 32000,
   "perMl": 1067,
   "origin": "",
   "popularity": "화해 리뷰 2",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EA%B5%AC%EC%A0%88%EC%B4%88"
  }
 ],
 "하엽": [],
 "산약": [],
 "상백피": [
  {
   "brand": "시효",
   "hanbang": false,
   "name": "우수 뽕나무껍질 인텐스 수딩 앰플",
   "type": "",
   "volume": "20ml",
   "price": 99000,
   "perMl": 4950,
   "origin": "",
   "popularity": "화해 리뷰 0",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EB%BD%95%EB%82%98%EB%AC%B4"
  }
 ],
 "산수유": [],
 "복분자": [
  {
   "brand": "스킨파크",
   "hanbang": false,
   "name": "로즈복분자 미백 크림",
   "type": "",
   "volume": "30ml",
   "price": 44000,
   "perMl": 1467,
   "origin": "",
   "popularity": "화해 리뷰 3",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EB%B3%B5%EB%B6%84%EC%9E%90"
  },
  {
   "brand": "스킨푸드",
   "hanbang": false,
   "name": "복분자 탄력 아이크림",
   "type": "",
   "volume": "25ml",
   "price": 16000,
   "perMl": 640,
   "origin": "",
   "popularity": "화해 리뷰 19",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EB%B3%B5%EB%B6%84%EC%9E%90"
  }
 ],
 "길경": [],
 "천궁": [
  {
   "brand": "에코시크릿",
   "hanbang": false,
   "name": "심플 미라클 천궁 마사지 크림",
   "type": "",
   "volume": "100g",
   "price": 12000,
   "perMl": 120,
   "origin": "",
   "popularity": "화해 리뷰 0",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EC%B2%9C%EA%B6%81"
  }
 ],
 "지황": [],
 "백지": [],
 "백출": [],
 "감국": [
  {
   "brand": "시효",
   "hanbang": false,
   "name": "한로 감국꽃 아이 링클 케어 앰플",
   "type": "",
   "volume": "20ml",
   "price": 99000,
   "perMl": 4950,
   "origin": "",
   "popularity": "화해 리뷰 0",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EA%B0%90%EA%B5%AD"
  }
 ],
 "금은화": [
  {
   "brand": "웰더마",
   "hanbang": false,
   "name": "금은화 파하 밸런싱 토너",
   "type": "",
   "volume": "500ml",
   "price": 22000,
   "perMl": 44,
   "origin": "",
   "popularity": "화해 리뷰 0",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EA%B8%88%EC%9D%80%ED%99%94"
  }
 ],
 "상엽": [
  {
   "brand": "티키타카",
   "hanbang": false,
   "name": "뽕잎 크림수",
   "type": "",
   "volume": "",
   "price": null,
   "perMl": null,
   "origin": "",
   "popularity": "화해 리뷰 2",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EB%BD%95%EC%9E%8E"
  }
 ],
 "갈근": [],
 "치자": [
  {
   "brand": "아가페유니버셜",
   "hanbang": false,
   "name": "그린치자 모공 앰플",
   "type": "",
   "volume": "",
   "price": null,
   "perMl": null,
   "origin": "",
   "popularity": "화해 리뷰 0",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EC%B9%98%EC%9E%90"
  }
 ],
 "황금": [],
 "황백": [],
 "대추": [],
 "두충": [],
 "자근": [],
 "목단피": [],
 "하수오": [],
 "백수오": [],
 "사삼": [],
 "삼백초": [
  {
   "brand": "라벨영",
   "hanbang": false,
   "name": "푹끓인삼백초토너77",
   "type": "",
   "volume": "155ml",
   "price": 30000,
   "perMl": 194,
   "origin": "",
   "popularity": "화해 리뷰 15",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EC%82%BC%EB%B0%B1%EC%B4%88"
  },
  {
   "brand": "하늘체코스메틱",
   "hanbang": false,
   "name": "삼백초 진정 수분크림",
   "type": "",
   "volume": "50g",
   "price": 59000,
   "perMl": 1180,
   "origin": "",
   "popularity": "화해 리뷰 4",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EC%82%BC%EB%B0%B1%EC%B4%88"
  },
  {
   "brand": "라벨영",
   "hanbang": false,
   "name": "푹끓인삼백초크림77",
   "type": "",
   "volume": "100ml",
   "price": 32000,
   "perMl": 320,
   "origin": "",
   "popularity": "화해 리뷰 11",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EC%82%BC%EB%B0%B1%EC%B4%88"
  }
 ],
 "우슬": [],
 "천마": [
  {
   "brand": "돌크",
   "hanbang": false,
   "name": "천마 돌크 리프팅 크림",
   "type": "",
   "volume": "50g",
   "price": 100000,
   "perMl": 2000,
   "origin": "",
   "popularity": "화해 리뷰 6",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EC%B2%9C%EB%A7%88"
  },
  {
   "brand": "돌크",
   "hanbang": false,
   "name": "천마 화이트닝 앰플",
   "type": "",
   "volume": "30ml",
   "price": 65000,
   "perMl": 2167,
   "origin": "",
   "popularity": "화해 리뷰 1",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EC%B2%9C%EB%A7%88"
  },
  {
   "brand": "돌크",
   "hanbang": false,
   "name": "천마 리프팅 크림",
   "type": "",
   "volume": "50g",
   "price": 68000,
   "perMl": 1360,
   "origin": "",
   "popularity": "화해 리뷰 4",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EC%B2%9C%EB%A7%88"
  }
 ],
 "고삼": [],
 "단삼": [
  {
   "brand": "순야",
   "hanbang": false,
   "name": "야생화10™ 단삼 크림",
   "type": "",
   "volume": "50ml",
   "price": 36000,
   "perMl": 720,
   "origin": "",
   "popularity": "화해 리뷰 0",
   "src": "화해 검색 (2026-12-01)",
   "url": "https://www.hwahae.co.kr/search?q=%EB%8B%A8%EC%82%BC"
  }
 ],
 "현삼": [],
 "자소엽": [],
 "오가피": []
};
