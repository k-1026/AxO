/* Vercel 서버 함수: GET /api/image-queue  →  이미지 대기열 처리 (vercel.json 의 crons 가 매일 00:10 UTC = 오전 9시 10분에 불러요)
   - 하루 예산이 다 차서 못 만든 이미지를 먼저 들어온 순서대로, 그날 예산 안에서 만들어요 (server/visuals/image-queue.js).
   - Authorization: Bearer {CRON_SECRET} 이 맞을 때만 실행해요 (남이 불러 예산을 쓰지 못하게).
   - 대기열 줄의 주인 대신 기록하려고 SUPABASE_SERVICE_ROLE_KEY 를 써요. 이 키는 Vercel 환경변수에만 있고 브라우저로 가지 않아요.
   - CLOUDFLARE_IMAGE_ENABLED=true 가 아니면 아무것도 하지 않아요. */
import { authorized } from "./trend-collect.js";
import { withDeps } from "../server/http.js";
import * as store from "../server/store.js";
import { processQueue } from "../server/visuals/image-queue.js";
import { storyOn } from "../server/visuals/story-agent.js";

export default async function handler(req, res) {
  const env = process.env;
  if (!authorized(req, env.CRON_SECRET)) return res.status(401).json({ error: "권한이 없어요." });
  if (!storyOn(env)) return res.status(200).json({ skipped: "off" });
  if (!(env.SUPABASE_URL || env.VITE_SUPABASE_URL) || !env.SUPABASE_SERVICE_ROLE_KEY) return res.status(500).json({ error: "서버 설정(환경변수)이 빠졌어요." });

  const deps = withDeps({ serviceClient: userId => store.serviceClientFor(env, userId) }, env);
  try {
    const result = await processQueue({ env, deps });
    console.log("[image-queue]", JSON.stringify(result));
    return res.status(200).json(result);
  } catch (e) {
    console.error("[image-queue] 실패", e?.message || e);
    return res.status(500).json({ error: "이미지 대기열 처리에 실패했어요." });
  }
}
