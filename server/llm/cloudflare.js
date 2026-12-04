/* Cloudflare Workers AI 어댑터 (서버 전용): FLUX.2 klein 4B 로 이미지를 만들어요 (스토리 비주얼 에이전트: 제품 샘플·패키징 배경·팝업 배경).
   공식 문서(2026-12-01 확인): REST POST /accounts/{id}/ai/run/@cf/black-forest-labs/flux-2-klein-4b,
   multipart/form-data (prompt·width·height·seed·guidance·input_image_0~3), width/height 256~1920, 추론 4단계 고정,
   입력 사진은 512×512보다 작아야 하고, 응답은 { image: base64 } 예요.
   - 토큰·계정 ID는 서버 환경변수에서만 읽고, 로그·오류 문구·응답에 넣지 않아요.
   - 자동 재시도는 하지 않아요 (무료 사용량을 두 번 쓰지 않게). 실패하면 호출한 쪽이 상태를 기록하고 멈춰요.
   - 응답에는 실제 Neurons 사용량이 없어요. 사용량은 호출하는 쪽이 '추정치'로만 기록해요. */

export const CF_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";
export const CF_LIMITS = { minSide: 256, maxSide: 1920, maxInputImages: 4, maxInputSide: 511 };
export const CF_TIMEOUT_MS = 120000;
const API = "https://api.cloudflare.com/client/v4/accounts";

/** code: missing_config | bad_request | auth | quota | rate_limit | timeout | network | upstream | bad_response
 *  sent: 요청이 Cloudflare 에 도착했을 수 있는지 (사용량이 쓰였을 수 있으면 true) */
export class CloudflareImageError extends Error {
  constructor(message, code, { status = null, sent = false } = {}) {
    super(message); this.name = "CloudflareImageError"; this.code = code; this.httpStatus = status; this.sent = sent;
  }
}

/* 하루 무료 사용량을 다 쓴 응답만 quota 예요 (오류 코드 4006 "you have used up your daily free allocation of 10,000 neurons").
   잠깐 붐빈 응답(3040 "Capacity temporarily exceeded", 429 등)은 rate_limit — 잠시 뒤 다시 하면 돼요.
   HSJ 12/4: 예전에는 'exceeded'·'neuron' 낱말만 있어도 quota 로 봐서, 사용량이 남았는데 "내일 다시"로 멈췄어요 (12/4 11:31·11:55 실패 2건). */
const QUOTA_RE = /\b4006\b|daily (free )?(allocation|limit)|free (tier )?allocation|used up/i;
const BUSY_RE = /\b3040\b|capacity|temporarily|try again|rate.?limit|too many requests/i;
/** Cloudflare 오류 응답(상태·오류 문구) → 오류 종류 */
export function classifyCloudflareError(status, detail) {
  if (status === 401 || status === 403) return "auth";
  if (QUOTA_RE.test(detail)) return "quota";
  if (status === 429 || BUSY_RE.test(detail)) return "rate_limit";
  if (status === 400 || status === 413 || status === 422) return "bad_request";
  return "upstream";
}
const ERROR_TEXT = {
  auth: "Cloudflare 인증에 실패했어요. 토큰과 권한(Workers AI)을 확인해 주세요.",
  quota: "Cloudflare Workers AI 무료 사용량을 다 썼어요. 내일(오전 9시, 00:00 UTC) 다시 시도해 주세요.",
  rate_limit: "Cloudflare 가 잠시 붐벼요. 잠시 후 다시 시도해 주세요.",
  bad_request: "Cloudflare 가 요청 형식을 받지 않았어요.",
  upstream: "Cloudflare 이미지 생성이 실패했어요."
};

function safeSnippet(text, secrets) {
  let s = String(text || "").slice(0, 300);
  for (const k of secrets) if (k) s = s.split(k).join("[secret]");
  return s;
}

/**
 * req: { prompt, width, height, seed?, guidance?, images?: [{bytes, mime, name}] }
 * cfg: { accountId, apiToken, fetchImpl?, timeoutMs? }
 * → { bytes: Uint8Array, model }
 */
export async function generateImage(req, { accountId, apiToken, fetchImpl = globalThis.fetch, timeoutMs = CF_TIMEOUT_MS } = {}) {
  if (!accountId || !apiToken) throw new CloudflareImageError("Cloudflare 계정 ID 또는 API 토큰이 서버에 설정되지 않았어요.", "missing_config");
  if (!/^[0-9a-f]{32}$/i.test(accountId)) throw new CloudflareImageError("Cloudflare 계정 ID 형식이 맞지 않아요.", "missing_config");
  const { prompt, width, height, seed, guidance, images = [] } = req || {};
  const sideOk = v => Number.isInteger(v) && v >= CF_LIMITS.minSide && v <= CF_LIMITS.maxSide;
  if (typeof prompt !== "string" || !prompt.trim()) throw new CloudflareImageError("지시문이 비어 있어요.", "bad_request");
  if (!sideOk(width) || !sideOk(height)) throw new CloudflareImageError(`출력 크기는 ${CF_LIMITS.minSide}~${CF_LIMITS.maxSide}px 여야 해요.`, "bad_request");
  if (images.length > CF_LIMITS.maxInputImages) throw new CloudflareImageError("참고 사진은 4장까지예요.", "bad_request");

  const form = new FormData();
  form.append("prompt", prompt);
  form.append("width", String(width));
  form.append("height", String(height));
  if (Number.isInteger(seed)) form.append("seed", String(seed));
  if (typeof guidance === "number") form.append("guidance", String(guidance));
  images.forEach((img, i) => {
    if (!img?.bytes?.length) throw new CloudflareImageError("참고 사진이 비어 있어요.", "bad_request");
    form.append(`input_image_${i}`, new Blob([img.bytes], { type: img.mime || "image/jpeg" }), img.name || `ref-${i}.jpg`);
  });

  let res;
  try {
    res = await fetchImpl(`${API}/${accountId}/ai/run/${CF_MODEL}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiToken}` }, // Content-Type 은 FormData 가 경계값과 함께 정해요
      body: form,
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (e) {
    // 시간 초과는 Cloudflare 가 이미 처리했을 수 있어요 → 결과 불확실(sent:true). 연결 자체 실패도 보수적으로 sent:true.
    const timeout = e?.name === "TimeoutError" || e?.name === "AbortError";
    throw new CloudflareImageError(timeout ? "Cloudflare 응답이 제한 시간 안에 오지 않았어요." : "Cloudflare 에 연결하지 못했어요.", timeout ? "timeout" : "network", { sent: true });
  }
  const text = await res.text().catch(() => "");
  let body = null;
  try { body = JSON.parse(text); } catch { /* 아래에서 처리 */ }
  if (!res.ok) {
    const detail = safeSnippet(JSON.stringify(body?.errors ?? text), [apiToken, accountId]);
    console.error("[cloudflare] 오류", res.status, detail);
    const code = classifyCloudflareError(res.status, detail);
    throw new CloudflareImageError(ERROR_TEXT[code], code, { status: res.status, sent: true });
  }
  const b64 = body?.result?.image ?? body?.image;
  if (body?.success === false || typeof b64 !== "string" || !b64.trim()) {
    // 원인을 알 수 있게 응답 '형태'만 남겨요 (이미지·토큰 내용은 남기지 않아요)
    const shape = body ? { keys: Object.keys(body), resultKeys: body.result && typeof body.result === "object" ? Object.keys(body.result) : typeof body.result,
      success: body.success, errors: safeSnippet(JSON.stringify(body.errors ?? null), [apiToken, accountId]), messages: safeSnippet(JSON.stringify(body.messages ?? null), [apiToken, accountId]) }
      : { notJson: true, contentType: res.headers?.get?.("content-type") ?? null, length: text.length };
    console.error("[cloudflare] 이미지 없는 응답", res.status, JSON.stringify(shape));
    throw new CloudflareImageError("Cloudflare 응답에 이미지가 없어요.", "bad_response", { status: res.status, sent: true });
  }
  const bytes = new Uint8Array(Buffer.from(b64, "base64"));
  if (bytes.length < 100) throw new CloudflareImageError("Cloudflare 응답 이미지가 비어 있어요.", "bad_response", { status: res.status, sent: true });
  return { bytes, model: CF_MODEL };
}
