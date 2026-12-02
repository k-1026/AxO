/* POST /api/plan-get: {plan_id?, version_no?}
   plan_id 가 없으면 내 기획안 목록 {plans}, 있으면 {plan, version, versions, latest_version_no, image_urls}를 돌려줘요.
   내부 점수·이미지 프롬프트·작업 기록은 화면에 필요 없어서 여기서 빼고 보내요. */
import { HttpError } from "../http.js";

const isText = v => typeof v === "string" && v.trim() !== "";

const pick = (o, keys) => Object.fromEntries(keys.filter(k => o && k in o).map(k => [k, o[k]]));

/* 화면에 필요한 칸만 허용 목록으로 남겨요. 새 내부 칸이 생겨도 새어 나가지 않아요. (후보 점수 칸은 화면에 안 쓰여서 candidate는 통째로 뺐어요) */
export function publicContent(c) {
  const p = c?.plan ?? {};
  return {
    ...pick(c, ["season", "herb", "purpose"]),
    plan: {
      ...pick(p, ["concept_name", "concept", "target", "key_claims", "notes", "cautions", "review_notes"]),
      products: Array.isArray(p.products) ? p.products.map(x => pick(x, ["type", "name", "ml", "price", "role", "status"])) : []
    },
    scenarios: Array.isArray(c?.scenarios)
      ? c.scenarios.map(s => ({
        ...pick(s, ["title", "concept", "target", "channel"]),
        cuts: Array.isArray(s?.cuts) ? s.cuts.map(x => pick(x, ["scene", "copy"])) : []
      }))
      : [],
    /* 제품 패키징·오프라인 팝업 디자인 (이미지 프롬프트는 빼요) */
    designs: Array.isArray(c?.designs) ? c.designs.map(d => pick(d, ["kind", "title", "description"])) : [],
    /* 리서치 에이전트가 찾은 자료 (출처 링크 포함) */
    ...(c?.research && Array.isArray(c.research.findings) ? { research: { findings: c.research.findings.map(f => pick(f, ["topic", "fact", "tier", "sources"])), missing: c.research.missing || [], searchedAt: c.research.searchedAt } } : {}),
    /* 수요 자료 (네이버 데이터랩). 못 받았으면 그 이유 */
    ...(typeof c?.demandNote === "string" && c.demandNote ? { demandNote: c.demandNote } : {}),
    ...(c?.demand?.interest ? { demand: { interest: pick(c.demand.interest, ["score", "why"]), season: c.demand.season ? pick(c.demand.season, ["score", "why"]) : null, confirmed: !!c.demand.confirmed, checkedAt: c.demand.checkedAt } } : {}),
    /* 챗봇 방향 수정의 출시 방향·변경 이유 (MEJ 2026-11-30) */
    ...(c?.redesign && typeof c.redesign === "object" ? { redesign: pick(c.redesign, ["direction", "customer", "items", "numbers"]) } : {})
  };
}

/* 수요 칸이 빈 예전 기획안: 볼 때 네이버 데이터랩으로 채워 보여 줘요 (MEJ 2026-12-02).
   기획안 버전은 고치지 않는 기록이라 저장하지 않고, 같은 원료·목적·계절·달은 서버 메모리에 담아 데이터랩 호출을 아껴요. */
const demandCache = new Map();
export async function fillDemand(content, demand, now = Date.now()) {
  if (content?.demand?.interest || !content?.herb) return content;
  if (!demand) return { ...content, demandNote: "서버에서 네이버 키를 찾지 못했어요 (Vercel 환경 변수의 네이버 Client ID · Secret 확인 후 Redeploy)" };
  const key = [content.herb, content.purpose, content.season, new Date(now).toISOString().slice(0, 7)].join("|");
  try {
    if (!demandCache.has(key)) demandCache.set(key, demand({ herb: content.herb, purpose: content.purpose, season: content.season, now }));
    const d = await demandCache.get(key);
    const { demandNote, ...rest } = content;
    return { ...rest, demand: d };
  } catch (e) {
    demandCache.delete(key);
    const why = String(e?.message || e);
    console.warn("[demand] 지난 기획안 수요 채우기 실패:", why);
    return { ...content, demandNote: `네이버 데이터랩 조회 실패 (원인: ${why})${/40[13]/.test(why) ? " · 개발자센터 애플리케이션에서 '데이터랩(검색어트렌드)' API 선택·키 확인 필요" : ""}` };
  }
}

export default async function planGet(body, { token, deps }) {
  if (!token) throw new HttpError(401, "로그인이 필요해요.");
  const { store } = deps;
  const client = store.userClient(token);
  const user = await store.getUser(client);
  if (!user) throw new HttpError(401, "로그인이 필요해요. 다시 로그인해 주세요.");

  const { plan_id, version_no } = body ?? {};
  if (plan_id == null) return { plans: await store.listPlans(client) };
  if (!isText(plan_id)) throw new HttpError(400, "기획안 번호를 확인해 주세요.");
  if (version_no != null && !Number.isInteger(version_no)) throw new HttpError(400, "버전 번호를 확인해 주세요.");

  const plan = await store.getPlan(client, plan_id);
  if (!plan) throw new HttpError(404, "기획안을 찾지 못했어요.");
  const [version, versions] = await Promise.all([
    store.getVersion(client, plan_id, version_no ?? undefined),
    store.listVersionNos(client, plan_id)
  ]);
  if (!version) throw new HttpError(404, "기획안 버전을 찾지 못했어요.");

  const urls = await store.signedUrls(client, version.images.map(i => i.path));
  const image_urls = [0, 1, 2].map(idx => {
    const img = version.images.find(i => i.idx === idx);
    return (img && urls[img.path]) || null;
  });
  const { images, ...v } = version;
  v.content = await fillDemand({ herb: plan.herb, purpose: plan.purpose, season: plan.season, ...v.content }, deps.demand, deps.now?.() ?? Date.now());
  return {
    plan: { id: plan.id, season: plan.season, herb: plan.herb, purpose: plan.purpose },
    version: { ...v, content: publicContent(v.content) },
    versions,
    latest_version_no: versions[0] ?? version.version_no,
    image_urls
  };
}
