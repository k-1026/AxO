/* 수요 자료: 네이버 데이터랩 검색어 트렌드 (MEJ 2026-12-02)
   네이버 개발자센터(developers.naver.com) 애플리케이션의 Client ID·Secret 으로 불러요 (데이터랩 '검색어트렌드' API 사용 설정 필요).
   데이터랩은 검색 '건수'가 아니라, 한 번 요청한 묶음 안에서 가장 많이 검색된 달을 100으로 둔 '상대 관심도'를 줘요.
   그래서 두 가지를 비교로 재요.
   1) 원료 관심도: '{원료} 화장품·크림·토너·세럼'을 '어성초 …'(이미 잘 팔리는 원료)와 같은 요청에 넣어 평균을 비교
   2) 계절 관심도: 목적 키워드(예: 보습크림·수분크림)의 최근 12개월 중 이 계절 평균 ÷ 12개월 평균 */

export const DATALAB_URL = "https://openapi.naver.com/v1/datalab/search";
/* 2026년부터 새 키는 네이버 클라우드 'NAVER API HUB'에서 발급돼요. 주소·헤더 이름이 달라서 이쪽을 먼저 부르고, 인증이 안 되면 예전 개발자센터 주소로 다시 불러요 */
export const DATALAB_HUB_URL = "https://naverapihub.apigw.ntruss.com/search-trend/v1/search";

/** Vercel 에 넣은 이름이 조금 달라도 읽어요 (Naver_client_ID · Naver_client_secrete 포함) */
export function naverKeys(env = {}) {
  const pick = names => names.map(n => env[n]).find(v => typeof v === "string" && v.trim());
  const id = pick(["NAVER_CLIENT_ID", "Naver_client_ID", "NAVER_CLIENT_Id", "Naver_Client_ID", "naver_client_id"]);
  const secret = pick(["NAVER_CLIENT_SECRET", "Naver_client_secret", "Naver_client_secrete", "Naver_Client_Secret", "naver_client_secret"]);
  return id && secret ? { id: id.trim(), secret: secret.trim() } : null;
}

/* 원료를 사람들이 화장품으로 찾을 때 쓰는 이름 (화해 검색과 같은 이름) */
const SEARCH_NAME = { 의이인: "율무", 진피: "귤피", 하엽: "연잎", 산약: "참마", 상백피: "뽕나무", 길경: "도라지", 백지: "구릿대", 금은화: "인동초", 상엽: "뽕잎", 갈근: "칡", 황금: "황금추출물", 자근: "자초", 사삼: "잔대", 자소엽: "차조기", 병풀: "시카" };
export const herbName = herb => SEARCH_NAME[herb] || herb;
const herbGroup = name => ({ groupName: name, keywords: [`${name} 화장품`, `${name} 크림`, `${name} 토너`, `${name} 세럼`].map(k => k.replace(/\s+/g, "")) });

/* 피부 목적 → 사람들이 실제로 검색하는 말 */
export const PURPOSE_KEYWORDS = {
  보습: ["보습크림", "수분크림"], 진정: ["진정크림", "진정토너"], "민감·장벽": ["장벽크림", "민감성크림"], "미백(톤)": ["미백크림", "톤업크림"],
  영양: ["영양크림", "고보습크림"], 탄력: ["탄력크림", "주름크림"], 쿨링: ["쿨링토너", "수분젤"], "모공·피지": ["모공토너", "피지관리"]
};
const SEASON_MONTHS = { 봄: [3, 4, 5], 여름: [6, 7, 8], 가을: [9, 10, 11], 겨울: [12, 1, 2] };

const band = (v, cuts) => { for (const [min, s] of cuts) if (v >= min) return s; return 1; };
const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const ymd = d => d.toISOString().slice(0, 10);

/** 최근 12개 '다 지난' 달 */
export function lastYear(now) {
  const d = new Date(now);
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0));           // 지난달 말일
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 11, 1)); // 12개월 전 1일
  return { startDate: ymd(start), endDate: ymd(end) };
}

const ENDPOINTS = [
  { name: "API HUB", url: DATALAB_HUB_URL, headers: k => ({ "X-NCP-APIGW-API-KEY-ID": k.id, "X-NCP-APIGW-API-KEY": k.secret }) },
  { name: "개발자센터", url: DATALAB_URL, headers: k => ({ "X-Naver-Client-Id": k.id, "X-Naver-Client-Secret": k.secret }) }
];
async function datalab(body, keys, fetchImpl) {
  const errors = [];
  for (const ep of ENDPOINTS) {
    let res, json;
    try {
      res = await fetchImpl(ep.url, {
        method: "POST",
        headers: { ...ep.headers(keys), "Content-Type": "application/json" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(15000)
      });
      json = await res.json().catch(() => ({}));
    } catch (e) { errors.push(`${ep.name} 연결 실패 (${e?.message || e})`); continue; }
    if (res.ok) return json;
    const msg = `${ep.name} ${res.status}${json?.errorMessage || json?.error?.message ? ` · ${json.errorMessage || json.error.message}` : ""}`;
    errors.push(msg);
    if (![401, 403, 404].includes(res.status)) break; // 키 문제가 아닌 오류(한도 초과 등)는 다른 주소로 넘어가지 않아요
  }
  throw new Error(`네이버 데이터랩 ${errors.join(" / ")}`);
}

/** 원료 관심도: 어성초(어성초면 쑥)와 비교한 화장품 검색 관심도 → 1~5점 */
export function interestScore(herbRatio, anchorRatio, name, anchor) {
  if (!(herbRatio > 0)) return { score: 1, why: `'${name} 화장품·크림·토너·세럼' 검색이 최근 12개월 거의 없음 (네이버 데이터랩)` };
  const r = anchorRatio > 0 ? herbRatio / anchorRatio : 1;
  const score = band(r, [[0.5, 5], [0.2, 4], [0.05, 3], [0.01, 2]]);
  return { score, why: `'${name}' 화장품 검색 관심도가 ${anchor}의 ${(r * 100).toFixed(r < 0.1 ? 1 : 0)}% (최근 12개월 평균, 네이버 데이터랩)` };
}

/** 계절 관심도: 목적 키워드의 이 계절 평균 ÷ 12개월 평균 → 1~5점 */
export function seasonScore(series, season, purpose) {
  const months = SEASON_MONTHS[season] || [];
  const all = series.map(p => p.ratio), inSeason = series.filter(p => months.includes(Number(String(p.period).slice(5, 7)))).map(p => p.ratio);
  if (!all.length || !inSeason.length || !(avg(all) > 0)) return null;
  const r = avg(inSeason) / avg(all);
  const score = band(r, [[1.2, 5], [1.1, 4], [0.95, 3], [0.85, 2]]);
  return { score, why: `'${(PURPOSE_KEYWORDS[purpose] || []).join("·")}' 검색이 ${season}에 평소의 ${r.toFixed(2)}배 (최근 12개월, 네이버 데이터랩)` };
}

/**
 * 기획안 1건의 수요 자료. 요청 2번 (원료 관심도 1번 + 계절 관심도 1번).
 * @returns {{ interest, season, confirmed, checkedAt, range }}
 */
export async function fetchDemand({ herb, purpose, season, keys, fetchImpl = fetch, now = Date.now() }) {
  if (!keys) throw new Error("네이버 Client ID·Secret 이 없어요");
  const range = lastYear(now);
  const name = herbName(herb), anchor = herb === "어성초" ? "쑥" : "어성초";
  const a = await datalab({ ...range, timeUnit: "month", keywordGroups: [herbGroup(name), herbGroup(anchor)] }, keys, fetchImpl);
  const ratioOf = g => avg(((a.results || []).find(x => x.title === g)?.data || []).map(p => p.ratio));
  const interest = interestScore(ratioOf(name), ratioOf(anchor), name, anchor);
  let seasonPart = null;
  const words = PURPOSE_KEYWORDS[purpose];
  if (words) {
    const b = await datalab({ ...range, timeUnit: "month", keywordGroups: [{ groupName: purpose, keywords: words }] }, keys, fetchImpl);
    seasonPart = seasonScore(b.results?.[0]?.data || [], season, purpose);
  }
  return { interest, season: seasonPart, confirmed: interest.score >= 3, checkedAt: new Date(now).toISOString(), range };
}
