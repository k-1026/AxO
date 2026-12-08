/* 이미지 대기열 처리 (HSJ 12/3): 하루 예산이 다 차서 못 만든 이미지를, 예산이 초기화된 뒤(00:00 UTC = 오전 9시)
   Vercel Cron(api/image-queue.js)이 먼저 들어온 순서대로 그날 예산 안에서 만들어요.
   - 예산이 다시 차면(over_budget) 그 자리에서 멈추고, 남은 줄은 다음 날로 넘어가요.
   - Cloudflare 한도(429)에 걸려도 멈추고 다음 날로 넘겨요. Gemini·다른 유료 모델로 바꾸지 않아요.
   - 최신 버전이 아니게 된 줄은 cancelled, 이미 이미지가 있으면(다시 만들기가 아니면) done 으로 끝내요.
   - 시간 한도(Vercel maxDuration 300초) 전에 멈춰요 (기본 240초).
   deps: { store, serviceClient(userId|null), loadData, generateImage, now } */
import { HttpError } from "../http.js";
import { storyOn, storyImages, runStoryImage } from "./story-agent.js";

export const STALE_MS = 15 * 60 * 1000;
export const TIME_LIMIT_MS = 240 * 1000;

const short = e => String(e?.message || e || "알 수 없는 오류").slice(0, 300);

export async function processQueue({ env = {}, deps, timeLimitMs = TIME_LIMIT_MS, limit = 50 }) {
  if (!storyOn(env)) return { skipped: "off" };
  const { store } = deps;
  const now = () => deps.now?.() ?? Date.now();
  const start = now();
  const db = deps.serviceClient(null);
  await store.requeueStale(db, new Date(start - STALE_MS).toISOString());
  const rows = await store.waitingQueue(db, limit);
  const out = { seen: rows.length, done: 0, failed: 0, cancelled: 0, stopped: null };

  for (const row of rows) {
    if (now() - start > timeLimitMs) { out.stopped = "time"; break; }
    const claimed = await store.setQueueState(db, row.id, "waiting", "running", { tries: (row.tries ?? 0) + 1 });
    if (!claimed) continue; // 다른 실행이 먼저 가져감
    const finish = async (to, error = null) => { await store.setQueueState(db, row.id, "running", to, { error }); out[to] += 1; };
    const client = deps.serviceClient(row.user_id);
    try {
      const latest = await store.getVersion(client, row.plan_id);
      if (!latest || latest.id !== row.version_id) { await finish("cancelled", "최신 버전이 아니에요."); continue; }
      if (storyImages(latest.images ?? [])?.[row.idx] && !row.regenerate) { await finish("done"); continue; }
      const data = await deps.loadData(client);
      await runStoryImage({ client, user: { id: row.user_id }, planId: row.plan_id, version: latest, idx: row.idx, regenerate: !!row.regenerate, data, env, deps });
      await finish("done");
    } catch (e) {
      const code = e?.extra?.code;
      if (e instanceof HttpError && e.status === 429 && (code === "over_budget" || code === "quota" || code === "rate_limit")) {
        // 줄은 그대로 대기 (시도 횟수도 되돌려요) → 다음 날 다시
        await store.setQueueState(db, row.id, "running", "waiting", { error: null, tries: row.tries ?? 0 });
        out.stopped = code === "over_budget" ? "budget" : "cloudflare";
        break;
      }
      console.error("[image-queue] 실패", row.id, row.idx, short(e));
      await finish("failed", short(e));
    }
  }
  return out;
}
