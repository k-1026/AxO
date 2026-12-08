/* POST /api/plan-visual: {plan_id, version_no?, idx(0 제품 샘플 · 1 제품 패키징 · 2 브랜드 팝업), regenerate?} → {idx, url, usage, warnings}
   스토리 비주얼 에이전트(server/visuals/story-agent.js). 버튼을 눌렀을 때 불려요.
   하루 예산이 다 차면 429 + 대기열에 넣고, 예산이 초기화된 뒤 Cron(api/image-queue.js)이 자동으로 만들어요 (HSJ 12/3).
   - CLOUDFLARE_IMAGE_ENABLED=true 가 아니면 아무것도 읽거나 만들지 않고 503.
   - 최신 버전에서만 만들어요. 이미 있으면(다시 만들기가 아니면) 그대로 돌려줘서 두 번 만들지 않아요.
   - 실패해도 Gemini·다른 유료 모델로 바꾸지 않아요. */
import { HttpError } from "../http.js";
import { assertStoryLive, storyImages, runStoryImage } from "../visuals/story-agent.js";

const isText = v => typeof v === "string" && v.trim() !== "";

export default async function planVisual(body, { token, deps, env = {} }) {
  if (!token) throw new HttpError(401, "로그인이 필요해요.");
  assertStoryLive(env);
  const { store } = deps;
  const client = store.userClient(token);
  const user = await store.getUser(client);
  if (!user) throw new HttpError(401, "로그인이 필요해요. 다시 로그인해 주세요.");

  const { plan_id, version_no, idx } = body ?? {};
  const regenerate = body?.regenerate === true;
  if (!isText(plan_id) || !Number.isInteger(idx) || idx < 0 || idx > 2) throw new HttpError(400, "기획안과 이미지 번호를 확인해 주세요.");
  if (version_no != null && !Number.isInteger(version_no)) throw new HttpError(400, "버전 번호를 확인해 주세요.");

  const plan = await store.getPlan(client, plan_id);
  if (!plan) throw new HttpError(404, "기획안을 찾지 못했어요.");
  const latest = await store.getVersion(client, plan_id);
  if (!latest) throw new HttpError(404, "기획안 버전을 찾지 못했어요.");
  if (version_no != null && version_no !== latest.version_no) throw new HttpError(409, "최신 버전에서만 이미지를 만들 수 있어요. 최신 버전을 불러와 주세요.");

  const urlOf = async p => (await store.signedUrls(client, [p]))[p];
  const existing = storyImages(latest.images ?? [])?.[idx];
  if (existing && !regenerate) return { idx, url: await urlOf(existing) };

  const data = await deps.loadData(client);
  const r = await runStoryImage({ client, user, planId: plan_id, version: latest, idx, regenerate, data, env, deps });
  return { idx, url: await urlOf(r.path), usage: r.usage, warnings: r.warnings, reused: r.reused };
}
