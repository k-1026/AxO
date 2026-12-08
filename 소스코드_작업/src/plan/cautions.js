/* 주의사항: 원료 / 금지 표현 두 묶음으로 보여 줘요 (HSJ 결정 2026-11-27).
   새 기획안은 항목이 '[원료] ', '[표현] '으로 시작해요. 예전 기획안은 낱말로 나누고, 둘 다 아닌 항목(가격·일정 등)은 보여 주지 않아요. */
const TAG = /^\s*\[(원료|표현)\]\s*/;
const CLAIM_WORDS = /표현|문구|광고|기능성|심사|금지|단정|치료|효능|효과/;
const HERB_WORDS = /원료|향|자극|알레르기|함량|산지|추출|민감|패치/;
/* 원료 주의사항 기본 항목 (MEJ 2026-11-30): 화장품에는 주원료(한방 원료)만이 아니라 정제수·보습제·유화제·방부제·향료 같은
   베이스 원료가 반드시 들어가요. AI가 원료 항목을 빠뜨려도, 예전 기획안이어도 원료 정보가 비지 않게 코드가 채워요. */
const BASE_BY_TYPE = {
  toner: "토너: 정제수·보습제", mist: "미스트: 정제수·보습제", serum: "세럼: 정제수·보습제·점증제", lotion: "로션: 유분·유화제·보습제",
  cream: "크림: 유분·유화제·보습제", eye: "아이크림: 유분·유화제", cleanser: "클렌저: 세정 성분(계면활성제)",
  pad: "패드: 정제수·보습제·패드 원단", mask: "마스크: 정제수·보습제·시트 원단"
};
export function baseIngredientCautions(herb, types = []) {
  const bases = [...new Set(types)].map(t => BASE_BY_TYPE[t]).filter(Boolean);
  return [
    `${herb || "주원료"} 추출물: 산지·추출 방법·함량을 원료 규격서로 확인하고 전성분 표시명 확인`,
    `베이스 원료${bases.length ? `(${bases.join(" / ")})` : "(정제수·보습제·유화제 등)"}와 방부제·향료까지 모든 원료를 함량 많은 순으로 전성분 표시`,
    "향료를 쓰면 알레르기 유발 착향제 성분 표시 확인, 식물 추출물은 민감 피부를 위해 사용 전 패치 테스트 안내"
  ];
}
/* 기획안 주의사항에 원료 항목이 모자라면(주원료·베이스 원료) 기본 항목을 [원료]로 더해요 */
export function ensureIngredientCautions(cautions, herb, types) {
  const list = (cautions || []).filter(x => typeof x === "string" && x.trim());
  const herbItems = list.filter(t => /^\s*\[원료\]/.test(t));
  const [main, base, scent] = baseIngredientCautions(herb, types).map(t => `[원료] ${t}`);
  const add = [];
  if (!herbItems.some(t => herb && t.includes(herb))) add.push(main);
  if (!herbItems.some(t => /베이스|전성분|정제수|유화|방부/.test(t))) add.push(base);
  if (!herbItems.some(t => /향료|착향|패치/.test(t))) add.push(scent);
  return [...list, ...add];
}
export function splitCautions(arr) {
  const out = { herb: [], claim: [] };
  for (const t of (arr || []).filter(x => typeof x === "string" && x.trim())) {
    const m = TAG.exec(t);
    if (m) out[m[1] === "원료" ? "herb" : "claim"].push(t.replace(TAG, "").trim());
    else if (CLAIM_WORDS.test(t)) out.claim.push(t.trim());
    else if (HERB_WORDS.test(t)) out.herb.push(t.trim());
  }
  return out;
}
