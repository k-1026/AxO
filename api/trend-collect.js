/* Vercel 서버 함수: GET /api/trend-collect  →  트렌드 자동 수집 (vercel.json 의 crons 가 매일 한 번 불러요)
   - Vercel Cron 은 Authorization: Bearer {CRON_SECRET} 을 붙여 보내요. 값이 맞을 때만 실행해서, 남이 불러 AI 한도를 쓰지 못하게 해요.
   - 저장은 beauty_trend_snapshots 에 쓰기 권한이 있는 SUPABASE_SERVICE_ROLE_KEY 로만 해요. 이 키는 Vercel 환경변수에만 있고 브라우저로 가지 않아요. */
import { createClient } from "@supabase/supabase-js";
import { generateJson, searchGrounded } from "../server/llm/gemini.js";
import { collectTrends } from "../server/trends/collect.js";
import { collectSearchKeywords, naverKeysFrom } from "../server/trends/naver-keywords.js";

const UA = "HerbHub-trend-agent/1.0 (student project)";

export function authorized(req, secret) {
  const h = req?.headers?.authorization ?? req?.headers?.Authorization;
  return typeof secret === "string" && secret.length >= 16 && h === `Bearer ${secret}`;
}

export default async function handler(req, res) {
  const env = process.env;
  if (!authorized(req, env.CRON_SECRET)) return res.status(401).json({ error: "권한이 없어요." });
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  if (!url || !env.SUPABASE_SERVICE_ROLE_KEY || !env.GEMINI_API_KEY) return res.status(500).json({ error: "서버 설정(환경변수)이 빠졌어요." });

  const db = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const result = await collectTrends({
      fetchText: async u => {
        const r = await fetch(u, { headers: { "User-Agent": UA, Accept: "application/rss+xml, application/xml;q=0.9, text/html;q=0.8, */*;q=0.5" }, signal: AbortSignal.timeout(15000) });
        return { status: r.status, text: r.ok ? await r.text() : "" };
      },
      // 네이버 검색광고 키 3개가 Vercel 환경변수에 있을 때만 계절별 검색 키워드를 받아요
      ...(naverKeysFrom(env) ? { searchKeywords: () => collectSearchKeywords(naverKeysFrom(env)) } : {}),
      fetchBytes: async u => {
        const r = await fetch(u, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
        return { status: r.status, bytes: r.ok ? new Uint8Array(await r.arrayBuffer()) : new Uint8Array() };
      },
      // 팬톤 컬러 트렌드는 리서치 에이전트와 같은 Google 검색으로 찾아요 (RESEARCH_SEARCH=off 면 끔)
      ...(env.RESEARCH_SEARCH === "off" ? {} : { search: prompt => searchGrounded(prompt, { apiKey: env.GEMINI_API_KEY, model: env.GEMINI_SEARCH_MODEL || env.GEMINI_MODEL }) }),
      generate: (prompt, schema, opts) => generateJson(prompt, schema, { apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL, files: opts?.files }),
      loadLatest: async () => {
        const { data, error } = await db.from("beauty_trend_snapshots").select("payload").order("updated_at", { ascending: false }).limit(1);
        if (error) throw error;
        return data?.[0]?.payload ?? null;
      },
      save: async payload => {
        const { error } = await db.from("beauty_trend_snapshots").insert({ updated_at: payload.updatedAt, payload });
        if (error) throw error;
      }
    });
    console.log("[trend-collect]", JSON.stringify({ saved: result.saved, picked: result.picked, candidates: result.candidates, reportsUpdated: result.reportsUpdated, checks: result.checks.map(c => `${c.id}:${c.status}`) }));
    return res.status(200).json(result);
  } catch (e) {
    console.error("[trend-collect] 실패", e?.message || e);
    return res.status(500).json({ error: "트렌드 수집에 실패했어요." });
  }
}
