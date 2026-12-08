/* 네이버 검색광고 키워드 미리보기 (직접 실행용)
   키를 사이트에 넣기 전에, 계절별로 어떤 키워드가 나오는지 내 컴퓨터에서 먼저 확인해요.
   1) .env 에 NAVER_AD_API_KEY, NAVER_AD_SECRET_KEY, NAVER_AD_CUSTOMER_ID 를 넣고
   2) node --env-file=.env scripts/naver-keywords.mjs        (네 계절 모두)
      node --env-file=.env scripts/naver-keywords.mjs 겨울   (한 계절만)
   키 값은 화면에 찍지 않아요. */
import { SEASON_SEEDS, fetchSeasonKeywords, naverKeysFrom } from "../server/trends/naver-keywords.js";

const keys = naverKeysFrom(process.env);
if (!keys) {
  console.error("NAVER_AD_API_KEY · NAVER_AD_SECRET_KEY · NAVER_AD_CUSTOMER_ID 세 값이 필요해요 (.env 에 넣고 --env-file=.env 로 실행).");
  process.exit(1);
}
const only = process.argv[2];
for (const season of Object.keys(SEASON_SEEDS).filter(s => !only || s === only)) {
  console.log(`\n■ ${season}  (씨앗: ${SEASON_SEEDS[season].join(", ")})`);
  try {
    const list = await fetchSeasonKeywords(season, keys);
    if (!list.length) console.log("  피부 관련 키워드가 없어요.");
    list.forEach((k, i) => console.log(`  ${String(i + 1).padStart(2)}. ${k.keyword.padEnd(16)} 월 ${k.monthly.toLocaleString("ko-KR")}회`));
  } catch (e) {
    console.log(`  실패: ${e.message}`);
  }
}
