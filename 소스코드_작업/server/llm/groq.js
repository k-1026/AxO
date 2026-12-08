/* Groq 호출 (서버 전용). 단순 작업(자료 정리)을 무료 모델로 먼저 불러요. 실패하면 부르는 쪽(http.js)이 Gemini로 넘겨요.
   API 키는 브라우저로 절대 보내지 않아요. (11/27 회의: 단순 작업은 Groq 무료 모델 먼저, 그다음 Gemini) */
import { LlmError } from "./gemini.js";

const ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
/* 바꾸려면 환경변수 GROQ_MODEL 을 넣어요. llama-3.3-70b-versatile 은 무료 플랜에서 2026-08-16에 종료돼서
   Groq 가 권하는 대체 모델을 써요 (https://console.groq.com/docs/deprecations) */
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
const REQUEST_TIMEOUT_MS = 20000; // 빨리 포기하고 Gemini로 넘어가야 전체 시간이 덜 늘어요

/**
 * 프롬프트를 보내 JSON 객체를 받아요. schema 는 Gemini 형식 그대로 받아서, 답 모양 안내로 프롬프트에 붙여요.
 * @param {string} prompt
 * @param {object} schema Gemini responseSchema
 * @param {{ apiKey?: string, model?: string }} [env]
 * @returns {Promise<object>}
 */
export async function generateJsonGroq(prompt, schema, { apiKey = process.env.GROQ_API_KEY, model = process.env.GROQ_MODEL } = {}) {
  if (!apiKey) throw new LlmError("서버에 GROQ_API_KEY 가 설정되지 않았어요.", 500);
  const useModel = model || DEFAULT_GROQ_MODEL;
  let res;
  try {
    res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: useModel,
        messages: [
          { role: "system", content: `JSON 객체 하나로만 답해 주세요. 이 JSON 스키마 모양을 따라요: ${JSON.stringify(schema)}` },
          { role: "user", content: prompt },
        ],
        response_format: { type: "json_object" },
        temperature: 0.4,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (e) {
    if (e?.name === "TimeoutError" || e?.name === "AbortError") throw new LlmError("Groq 응답이 너무 오래 걸려요.", 504);
    throw new LlmError(`Groq에 연결하지 못했어요. (${e?.message || "연결 오류"})`, 502);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.error?.message || `HTTP ${res.status}`;
    const busy = res.status === 429 || res.status === 503;
    throw new LlmError(`Groq 응답을 받지 못했어요. (${useModel}: ${msg})`, busy ? 503 : 502);
  }
  const text = (data?.choices?.[0]?.message?.content || "").trim();
  if (!text) throw new LlmError("Groq가 답하지 않았어요.", 502);
  let out;
  try { out = JSON.parse(text); } catch { throw new LlmError("Groq 응답을 JSON으로 해석하지 못했어요.", 502); }
  if (!out || typeof out !== "object" || Array.isArray(out)) throw new LlmError("Groq 응답이 JSON 객체가 아니에요.", 502);
  /* 스키마와 달리 필수 항목이 빠지면 실패로 봐요 (부르는 쪽이 Gemini로 넘겨요) */
  const missing = (schema?.required || []).filter(k => !(k in out));
  if (missing.length) throw new LlmError(`Groq 응답에 ${missing.join(", ")} 항목이 없어요.`, 502);
  return out;
}
