/* Gemini 호출 (서버 전용). 기획 에이전트들이 generateJson 으로 JSON 답을 받아요. (이미지 생성 editImage 는 새 디자인 에이전트로 바꾸며 지웠어요, 2026-12-02)
   API 키는 브라우저로 절대 보내지 않아요. */

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
export const DEFAULT_MODEL = "gemini-3.8-flash"; // 바꾸려면 환경변수 GEMINI_MODEL 을 넣어요
/* 기본 모델이 붐비거나 하루 무료 한도(모델마다 20번)를 다 쓰면 차례로 대신 쓸 모델이에요.
   무료 한도는 모델마다 따로라서, 여러 개를 두면 하루에 쓸 수 있는 횟수가 그만큼 늘어요.
   뒤쪽 lite 모델은 빠르고(1초 안팎) 한도에 여유가 있어서 마지막 안전망이에요. */
const FALLBACK_MODELS = ["gemini-3.5-flash", "gemini-3.7-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-flash-lite-latest"];
/* 단순 작업(자료 정리: 후보 정보를 근거 메모 몇 줄로 요약)에 쓰는 빠른 모델이에요. 바꾸려면 환경변수 GEMINI_FAST_MODEL 을 넣어요.
   기본 모델과 무료 한도가 따로라서 기본 모델의 하루 한도도 덜 써요. 실패하면 위 대신 쓸 모델 목록으로 넘어가요. (HSJ 결정 2026-11-27) */
export const DEFAULT_FAST_MODEL = "gemini-3.5-flash-lite";

const REQUEST_TIMEOUT_MS = 90000;  // Gemini 한 번 호출 기본 최대 대기 시간
const JSON_REQUEST_TIMEOUT_MS = 60000; // 기획 에이전트: 한 번 호출 최대 대기 시간
const TOTAL_TIMEOUT_MS = 110000;   // 다시 시도까지 합친 최대 시간 (vercel.json 의 maxDuration 보다 짧게)

/** 에이전트용 AI 호출(Gemini 글·이미지)이 실패했을 때 던지는 오류예요. status 는 화면에 돌려줄 HTTP 상태예요. */
export class LlmError extends Error {
  constructor(message, status = 502) { super(message); this.name = "LlmError"; this.status = status; }
}

/** JSON 호출이 쓰는 호출부예요: 붐빌 때(503) 한 번 더 시도하고, 그래도 안 되면 다른 모델로 바꿔요.
 *  ErrorClass 는 던질 오류 종류예요(LlmError). */
/* 기본 모델이 붐벼서(503·429·시간 초과) 실패하면 잠시 그 모델을 건너뛰어요.
   기획안 1건은 AI를 4~6번 이어 부르는데, 매번 붐비는 모델을 기다리면 그만큼 느려지기 때문이에요. */
/* 대신 쓸 모델이 있을 때 기본 모델을 기다리는 최대 시간. 정상 응답은 길어야 8초쯤이라(12/1 측정)
   12초면 충분하고, 붐빌 때 25초씩 기다리던 낭비를 줄여요. 마지막 모델은 requestTimeoutMs 만큼 기다려요. */
const PRIMARY_TRY_MS = 12000;
const BUSY_COOLDOWN_MS = 5 * 60000; // 붐빈 모델을 건너뛰는 시간
const DAILY_COOLDOWN_MS = 60 * 60000; // 하루 한도를 다 쓴 모델을 건너뛰는 시간 (한 시간마다 다시 확인)
const dailyLimit = msg => /per ?day|PerDay/i.test(msg || "");
const busyUntil = new Map();        // 모델 → 이 시각까지 건너뜀

async function callGemini(payload, apiKey, model, ErrorClass, { requestTimeoutMs = REQUEST_TIMEOUT_MS, totalTimeoutMs = TOTAL_TIMEOUT_MS, primaryTryMs = PRIMARY_TRY_MS } = {}) {
  const primary = model || DEFAULT_MODEL;
  const all = [primary, ...FALLBACK_MODELS.filter(m => m !== primary)];
  const fresh = all.filter(m => !(busyUntil.get(m) > Date.now()));
  const tries = fresh.length ? fresh : all;
  const deadline = Date.now() + totalTimeoutMs;
  const timeoutError = () => new ErrorClass("AI 응답이 너무 오래 걸려요. 잠시 후 다시 시도해 주세요.", 504);
  let res = null, data, useModel;
  for (let i = 0; i < tries.length; i++) {
    useModel = tries[i];
    const left = deadline - Date.now();
    if (left < 3000) break;
    const hasNext = i < tries.length - 1;
    let timedOut = false;
    try {
      res = await fetch(`${ENDPOINT}/${encodeURIComponent(useModel)}:generateContent`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey }, body: payload,
        signal: AbortSignal.timeout(Math.min(hasNext ? primaryTryMs : requestTimeoutMs, left)),
      });
    } catch (e) {
      if (e?.name !== "TimeoutError" && e?.name !== "AbortError") {
        if (ErrorClass === LlmError) throw new LlmError(`AI에 연결하지 못했어요. (${e?.message || "연결 오류"})`, 502);
        throw e;
      }
      timedOut = true;
      res = null;
    }
    if (!timedOut) {
      data = await res.json().catch(() => null);
      if (res.status !== 503 && res.status !== 429) break;
    }
    // 붐비거나 너무 오래 걸리면 이 모델은 잠시 건너뛰고 다음 모델로 바꿔요.
    if (all.length > 1) busyUntil.set(useModel, Date.now() + (dailyLimit(data?.error?.message) ? DAILY_COOLDOWN_MS : BUSY_COOLDOWN_MS));
    console.warn("[gemini]", timedOut ? "시간 초과" : res.status, useModel, hasNext ? "→ 다른 모델로" : "");
  }
  if (!res) throw timeoutError();
  if (!res.ok) {
    const msg = data?.error?.message || `HTTP ${res.status}`;
    console.error("[gemini]", res.status, msg);
    const busy = res.status === 429 || res.status === 503;
    const err = new ErrorClass(busy ? "AI 사용량이 많아요. 잠시 후 다시 시도해 주세요." : `AI 응답을 받지 못했어요. (${msg})`, busy ? 503 : 502);
    err.detail = `${useModel} HTTP ${res.status}: ${String(msg).slice(0, 160)}`; // 원인 기록용 (화면 문구는 그대로)
    throw err;
  }
  return { data, model: useModel };
}

/**
 * 에이전트가 주입받아 쓰는 호출 함수 모양이에요.
 * @typedef {(prompt: string, schema: object) => Promise<object>} GenerateJson
 */

/**
 * 프롬프트를 보내 스키마에 맞는 JSON 객체를 받아요. 키·모델은 안 넘기면 환경변수(GEMINI_API_KEY, GEMINI_MODEL)를 써요.
 * @param {string} prompt
 * @param {object} schema Gemini responseSchema
 * @param {{ apiKey?: string, model?: string }} [env]
 * @returns {Promise<object>}
 */
export async function generateJson(prompt, schema, { apiKey = process.env.GEMINI_API_KEY, model = process.env.GEMINI_MODEL, files = [] } = {}) {
  if (!apiKey) throw new LlmError("서버에 GEMINI_API_KEY 가 설정되지 않았어요.", 500);
  // files: 함께 읽을 문서(예: 트렌드 보고서 PDF) [{ mimeType, bytes }]
  const fileParts = (files || []).map(f => ({ inlineData: { mimeType: f.mimeType, data: Buffer.from(f.bytes).toString("base64") } }));
  const payload = JSON.stringify({
    contents: [{ role: "user", parts: [...fileParts, { text: prompt }] }],
    generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0.4, thinkingConfig: { thinkingLevel: "low" } },
  });
  const { data } = await callGemini(payload, apiKey, model, LlmError, { requestTimeoutMs: JSON_REQUEST_TIMEOUT_MS });
  const cand = data?.candidates?.[0];
  const text = (cand?.content?.parts || []).map(p => p.text || "").join("").trim();
  if (!text) throw new LlmError(`AI가 답하지 않았어요. (${data?.promptFeedback?.blockReason || cand?.finishReason || "빈 응답"})`, 502);
  try {
    return JSON.parse(text);
  } catch {
    throw new LlmError("AI 응답을 JSON으로 해석하지 못했어요.", 502);
  }
}

/**
 * 리서치 에이전트용: Gemini 의 Google 검색(grounding)으로 실제 웹을 검색해서 답을 받아요.
 * 검색한 페이지 목록(sources)과, 답의 어느 문장이 어느 페이지에 근거하는지(supports)는 Google 이 돌려준 그대로예요.
 * (AI 가 출처 주소를 지어낼 수 없게, 출처는 이 목록에서만 골라 써요)
 * @returns {Promise<{ text: string, sources: { title: string, uri: string }[], supports: { start: number, end: number, sources: number[] }[], queries: string[] }>}
 */
export async function searchGrounded(prompt, { apiKey = process.env.GEMINI_API_KEY, model = process.env.GEMINI_MODEL } = {}) {
  if (!apiKey) throw new LlmError("서버에 GEMINI_API_KEY 가 설정되지 않았어요.", 500);
  const payload = JSON.stringify({
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    tools: [{ google_search: {} }],
    /* 생각은 짧게 (다른 AI 호출과 같게) · MEJ 12/4: 검색은 12초 안에 끝나지 않는 경우가 많아,
       기본 모델을 12초만 기다리고 넘기면 모든 모델을 돌다 실패했어요. 검색은 모델마다 40초까지 기다리고, 전체 60초 안에 끝내요 */
    generationConfig: { temperature: 0.2, thinkingConfig: { thinkingLevel: "low" } }
  });
  const { data } = await callGemini(payload, apiKey, model, LlmError, { requestTimeoutMs: 40000, primaryTryMs: 40000, totalTimeoutMs: 60000 });
  const cand = data?.candidates?.[0];
  const text = (cand?.content?.parts || []).map(p => p.text || "").join("");
  const meta = cand?.groundingMetadata || {};
  const sources = (meta.groundingChunks || []).map(c => ({ title: String(c?.web?.title || ""), uri: String(c?.web?.uri || "") }));
  // Google 이 주는 위치는 UTF-8 바이트 기준이라, 글자 위치로 바꿔요
  const bytes = Buffer.from(text, "utf8");
  const charAt = b => bytes.subarray(0, Math.max(0, Math.min(b, bytes.length))).toString("utf8").length;
  const supports = (meta.groundingSupports || []).map(s => ({
    start: charAt(s?.segment?.startIndex ?? 0), end: charAt(s?.segment?.endIndex ?? 0),
    sources: (s?.groundingChunkIndices || []).filter(i => Number.isInteger(i) && i >= 0 && i < sources.length)
  })).filter(s => s.end > s.start && s.sources.length);
  return { text, sources, supports, queries: meta.webSearchQueries || [] };
}
