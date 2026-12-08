/* 네이버 검색광고 키워드도구 → 계절별 '검색 많은 피부 키워드' (MEJ 2026-11-30)
   searchad.naver.com 화면은 로그인한 광고주만 볼 수 있어서 주소(URL)만으로는 읽을 수 없어요.
   대신 공식 '검색광고 API'의 키워드도구(/keywordstool)를 써요. 필요한 값 3개 (검색광고 → 도구 → API 사용 관리):
     NAVER_AD_API_KEY(액세스라이선스) · NAVER_AD_SECRET_KEY(비밀키) · NAVER_AD_CUSTOMER_ID(고객 ID)
   요청마다 '시간.GET./keywordstool'을 비밀키로 서명(HMAC-SHA256)해서 헤더에 붙여요.
   흐름: 계절별 씨앗 키워드(최대 5개) → 연관 키워드 + 월간 검색수(PC+모바일) → 피부·화장품 낱말만 남김 → 검색수 순 상위 10개 */
import { createHmac } from "node:crypto";

export const AD_BASE = "https://api.searchad.naver.com";
const PATH = "/keywordstool";

/* 계절별 씨앗 키워드: 계절 피부 고민(src/data/fallback.js SEASONS)을 사람들이 실제로 검색할 말로 바꾼 것. 띄어쓰기 없이 (API 규칙) */
export const SEASON_SEEDS = {
  봄: ["진정크림", "수분크림", "각질제거", "민감성토너", "미세먼지클렌징"],
  여름: ["수분젤크림", "쿨링토너", "피지관리", "모공토너", "진정패드"],
  가을: ["보습크림", "장벽크림", "수분앰플", "각질케어", "환절기화장품"],
  겨울: ["고보습크림", "장벽크림", "건조피부", "보습세럼", "각질제거"]
};

/* 피부·화장품과 관련된 낱말이 들어간 키워드만 남겨요 (연관 키워드에는 브랜드·쇼핑몰·관계없는 말이 섞여 와요) */
const SKIN = /크림|토너|스킨|세럼|앰플|에센스|로션|미스트|패드|마스크|팩|클렌|세안|선크림|보습|수분|진정|장벽|각질|모공|피지|건조|민감|트러블|탄력|주름|미백|톤업|쿨링|피부|화장품/;

/** 요청 서명: base64(HMAC-SHA256(비밀키, "시간.메서드.경로")) */
export function signature(timestamp, method, path, secretKey) {
  return createHmac("sha256", secretKey).update(`${timestamp}.${method}.${path}`).digest("base64");
}

/** "< 10" 같은 값은 10 미만이라 5로, 숫자는 그대로 */
export const toCount = v => (typeof v === "number" ? v : /</.test(String(v)) ? 5 : Number(String(v).replace(/[^\d]/g, "")) || 0);

/** 키워드도구 답 → 피부 키워드 상위 n개 [{ keyword, monthly }] */
export function cleanKeywords(raw, n = 10) {
  const seen = new Set();
  return (Array.isArray(raw?.keywordList) ? raw.keywordList : [])
    .map(k => ({ keyword: String(k?.relKeyword || "").trim(), monthly: toCount(k?.monthlyPcQcCnt) + toCount(k?.monthlyMobileQcCnt) }))
    .filter(k => k.keyword && SKIN.test(k.keyword) && !seen.has(k.keyword) && seen.add(k.keyword))
    .sort((a, b) => b.monthly - a.monthly)
    .slice(0, n);
}

/**
 * 한 계절의 키워드 받기. fetchFn 은 테스트에서 바꿔 끼워요.
 * @param {{ apiKey: string, secretKey: string, customerId: string }} keys
 */
export async function fetchSeasonKeywords(season, keys, { fetchFn = fetch, now = Date.now } = {}) {
  const seeds = SEASON_SEEDS[season];
  if (!seeds) throw new Error(`모르는 계절: ${season}`);
  const ts = String(now());
  const url = `${AD_BASE}${PATH}?hintKeywords=${encodeURIComponent(seeds.join(","))}&showDetail=1`;
  const res = await fetchFn(url, {
    headers: { "X-Timestamp": ts, "X-API-KEY": keys.apiKey, "X-Customer": String(keys.customerId), "X-Signature": signature(ts, "GET", PATH, keys.secretKey) },
    signal: AbortSignal.timeout(15000)
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`네이버 검색광고 API ${res.status}: ${data?.title || data?.message || "응답 오류"}`);
  return cleanKeywords(data);
}

/** 네 계절 모두 → { checkedAt, source, seasons: { 봄: [...], … } } (실패한 계절은 빼요) */
export async function collectSearchKeywords(keys, opts = {}) {
  const seasons = {}, errors = [];
  for (const s of Object.keys(SEASON_SEEDS)) {
    try { seasons[s] = await fetchSeasonKeywords(s, keys, opts); }
    catch (e) { errors.push(`${s}: ${e.message}`); }
  }
  const checkedAt = new Date((opts.now || Date.now)()).toISOString().replace(/\.\d+Z$/, "Z");
  return { checkedAt, source: "네이버 검색광고 키워드도구", seasons, errors };
}

/** 환경변수에 키 3개가 다 있을 때만 키 묶음, 아니면 null */
export function naverKeysFrom(env) {
  const apiKey = env?.NAVER_AD_API_KEY, secretKey = env?.NAVER_AD_SECRET_KEY, customerId = env?.NAVER_AD_CUSTOMER_ID;
  return apiKey && secretKey && customerId ? { apiKey, secretKey, customerId } : null;
}
