/* 디자인 에이전트 6단계: 요청 중복·예산·진행 상태 규칙 (순수 함수, 저장은 store.js + DB 함수).
   - 사용량은 자체 '추정치'예요. Cloudflare 응답에는 실제 Neurons 가 없어서 actual 은 비워 둬요.
   - 같은 Cloudflare 계정을 다른 앱이 쓸 수 있어서, 자체 예산으로 계정 전체 남은 무료 한도를 확정하지 않아요. */

/* 공식 요금표(2026-12-01): FLUX.2 klein 4B 출력 512×512 칸당 26.05, 입력 512×512 칸당 5.37 Neurons.
   칸 수는 면적 비율(가로×세로 ÷ 512²)로 계산돼요 — 12/2 대시보드 실제 값으로 확인 (3장 824 = 3 × 274.75, 안내 그림 포함 1장 279). */
export const NEURONS = { outputTile: 26.05, inputTile: 5.37, tile: 512 };
export const FREE_DAILY_NEURONS = 10000; // Cloudflare 계정 전체 무료량 (참고값, 이 앱만의 것이 아님)
export const DEFAULT_APP_DAILY_CAP = 9500; // 이 앱이 하루에 쓰기로 한 상한 기본값 (HSJ 12/3: 3000 → 9500, 계정 무료 10,000 중 여유 500). 환경변수로 더 낮출 수 있어요

const tiles = (w, h) => (w * h) / (NEURONS.tile * NEURONS.tile);
export function estimateNeurons({ width, height }, inputs = []) {
  const n = tiles(width, height) * NEURONS.outputTile + inputs.reduce((a, i) => a + tiles(i.width, i.height) * NEURONS.inputTile, 0);
  return Math.ceil(Math.round(n * 1e6) / 1e4) / 100; // 소수 둘째 자리 올림 (부동소수 오차 제거 후)
}

/** 서버가 넘기는 하루 상한: 환경변수 값이 있으면 그 값(기본값보다 클 수 없음은 DB 설정이 보장) */
export function appDailyCap(env = {}) {
  const v = Number(env.CLOUDFLARE_DAILY_NEURON_BUDGET);
  return Number.isFinite(v) && v >= 0 ? v : DEFAULT_APP_DAILY_CAP;
}

export const STALE_MS = 10 * 60 * 1000; // generating 이 10분 넘게 그대로면 결과 불확실로 봐요
/* 쓸 수 없는 배경(제품 놓을 자리 없음) 때문에 다시 만들 때는 다시 만들기 횟수를 차감하지 않아요 (HSJ 12/2, 시스템 쪽 실패).
   같은 기획안 버전·이미지 번호에서 이렇게 공짜로 다시 만드는 건 FREE_RETRY 번까지만이에요 (무료 사용량 보호). */
export const FREE_RETRY = 2;
/** 다시 만들기 요청 → { attempt(새 시도 번호), free(횟수 차감 안 함) } */
export function nextAttempt(jobs) {
  const list = jobs || [];
  const latest = list.reduce((m, j) => (!m || j.attempt > m.attempt ? j : m), null);
  const unusable = list.filter(j => j.state === "unusable").length;
  return { attempt: latest ? latest.attempt + 1 : 1, free: !!latest && latest.state === "unusable" && unusable <= FREE_RETRY };
}

/**
 * 이 버전·이미지 번호의 작업 기록을 보고 다음 행동을 정해요.
 * → { action: "new" } 새 시도 예약 · { action: "resume", job } 예약만 된 작업 이어서(호출 전)
 *   { action: "reuse", job } 받은 배경으로 다시 합성(재호출 없음) · { action: "busy" } · { action: "stop", job, reason }
 *   { action: "done", job }
 */
export function decideJob(jobs, { attempt, now = Date.now() }) {
  const job = (jobs || []).filter(j => j.attempt === attempt)[0];
  if (!job || job.state === "released") return { action: "new", job };
  const age = now - Date.parse(job.updated_at || job.created_at || 0);
  switch (job.state) {
    case "done": return { action: "done", job };
    case "background_saved": case "composite_failed": return { action: "reuse", job };
    case "reserved": return { action: "resume", job };
    case "generating": return age > STALE_MS ? { action: "stop", job, reason: "stale" } : { action: "busy", job };
    case "failed": return { action: "stop", job, reason: job.error_code || "failed" };
    case "uncertain": return { action: "stop", job, reason: "uncertain" };
    case "unusable": return { action: "stop", job, reason: "unusable" };
    default: return { action: "stop", job, reason: "unknown_state" };
  }
}

export const STOP_MESSAGE = {
  uncertain: "지난 이미지 생성 결과를 확인하지 못했어요 (시간 초과 등). 사용량이 이미 쓰였을 수 있어 자동으로 다시 만들지 않아요. 필요하면 [다시 만들기]를 눌러 주세요.",
  stale: "지난 이미지 생성이 끝나지 않은 채 멈췄어요. 자동으로 다시 만들지 않아요. 필요하면 [다시 만들기]를 눌러 주세요.",
  quota: "Cloudflare 무료 사용량을 다 써서 멈췄어요. 내일(오전 9시, 00:00 UTC) 이후 [다시 만들기]로 시도해 주세요.",
  auth: "Cloudflare 인증 오류로 멈췄어요. 관리자가 토큰 설정을 확인한 뒤 [다시 만들기]를 눌러 주세요.",
  bg_dims: "Cloudflare 가 정해진 크기와 다른 이미지를 보내 멈췄어요. 작은 이미지를 키워서 쓰지 않아요.",
  unusable: "이 이미지는 쓰지 않아요. [다시 만들기]를 누르면 새로 만들어요 (이 경우 다시 만들기 횟수는 줄지 않아요).",
  default: "지난 이미지 생성이 실패해서 자동으로 다시 만들지 않아요. 필요하면 [다시 만들기]를 눌러 주세요."
};

/* 화면용 짧은 이유 (HSJ 12/3): 마지막 시도가 멈춘 이미지 칸에 이유와 [다시 만들기] 버튼을 보여 줘요. */
const STOP_NOTE = {
  count: "제품 수가 기획안과 달라 쓰지 않았어요.",
  raw_upload: "받은 이미지를 저장하지 못했어요.",
  uncertain: "지난 생성 결과를 확인하지 못했어요 (시간 초과 등).",
  stale: "지난 생성이 끝나지 않은 채 멈췄어요.",
  quota: "Cloudflare 무료 사용량을 다 써서 멈췄어요.",
  rate_limit: "Cloudflare 요청이 많아 멈췄어요.",
  auth: "Cloudflare 인증 오류로 멈췄어요. 관리자 확인이 필요해요.",
  bg_dims: "정해진 크기와 다른 이미지가 와서 쓰지 않았어요."
};
export function stopNote(job, reason) {
  if (reason === "unusable") return STOP_NOTE[job?.error_code] ?? "받은 이미지를 쓸 수 없어 쓰지 않았어요.";
  return STOP_NOTE[reason] ?? STOP_NOTE[job?.error_code] ?? "지난 이미지 생성이 실패했어요.";
}

/** 한 버전의 작업 기록 → 마지막 시도가 멈춘 이미지 번호별 짧은 이유 { idx: 문구 } */
export function stoppedImages(jobs, now = Date.now()) {
  const out = {};
  for (const idx of [0, 1, 2]) {
    const list = (jobs || []).filter(j => j.idx === idx);
    if (!list.length) continue;
    const latest = list.reduce((m, j) => (j.attempt > m.attempt ? j : m));
    const d = decideJob(list, { attempt: latest.attempt, now });
    if (d.action === "stop") out[idx] = stopNote(d.job, d.reason);
  }
  return out;
}

