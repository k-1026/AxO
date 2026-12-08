/* 기획안 저장소: 사용자 로그인 토큰으로 Supabase를 불러요. 서비스 키는 쓰지 않아서 RLS가 그대로 적용돼요.
 * (예외: 이미지 대기열 Cron 만 serviceClientFor 로 서비스 키를 써요 — 아래 '이미지 대기열' 참고)
 * userClient 말고는 모두 client를 첫 인자로 받아요 (테스트에서 가짜 client를 넣을 수 있게). */
import { createClient } from "@supabase/supabase-js";

export const BUCKET = "plan-images";
const SIGNED_URL_SECONDS = 60 * 60;
const KST_MS = 9 * 60 * 60 * 1000;

export class ConflictError extends Error {
  constructor(message = "다른 곳에서 먼저 새 버전이 저장됐어요. 최신 버전을 다시 불러와 주세요.") {
    super(message);
    this.name = "ConflictError";
    this.status = 409;
  }
}

export class NotFoundError extends Error {
  constructor(message = "기획안을 찾지 못했어요.") {
    super(message);
    this.name = "NotFoundError";
    this.status = 404;
  }
}

export class StoreError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = "StoreError";
    this.status = 500;
    this.cause = cause;
  }
}

/* 조회 결과에 에러가 있으면 던지고, 없으면 그대로 돌려줘요 */
function check(res, what) {
  if (res?.error) {
    if (res.error.code === "23505") throw new ConflictError();
    throw new StoreError(`${what}에 실패했어요: ${res.error.message ?? "알 수 없는 오류"}`, res.error);
  }
  return res;
}

export function userClient(token) {
  return createClient(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
    process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false }
    }
  );
}

/** 로그인 사용자 {id}, 아니면 null */
export async function getUser(client) {
  try {
    const { data, error } = await client.auth.getUser();
    if (error || !data?.user?.id) return null;
    return { id: data.user.id };
  } catch {
    return null;
  }
}

/** 한국 시간으로 이번 달 1일 0시를 UTC ISO 문자열로 돌려줘요 */
export function monthStartKst(now) {
  const k = new Date(new Date(now ?? Date.now()).getTime() + KST_MS);
  return new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), 1) - KST_MS).toISOString();
}

/**
 * 기획안과 버전 1을 DB 함수 create_plan 으로 한 번에(같은 트랜잭션) 넣어요.
 * 사용자는 plans 를 직접 넣거나 지울 수 없어요(schema.sql). 과정 기록(log)은 버전 내용 안에 같이 남겨요.
 */
export async function createPlan(client, { season, herb, purpose, title, content, log }) {
  const body = log === undefined ? content : { ...content, log };
  const r = check(
    await client.rpc("create_plan", { p_season: season, p_herb: herb, p_purpose: purpose, p_title: title, p_content: body }),
    "기획안 저장"
  ).data;
  if (!r?.plan_id) throw new StoreError("기획안 저장에 실패했어요: 응답에 기획안 번호가 없어요.");
  return { plan_id: r.plan_id, version_no: 1 };
}

/* 그 기획안의 최신 버전 번호. 기획안이 없거나 남의 것이면(RLS) null */
async function latestVersionNo(client, planId) {
  const rows = check(
    await client.from("plan_versions").select("version_no").eq("plan_id", planId)
      .order("version_no", { ascending: false }).limit(1),
    "버전 조회"
  ).data;
  return rows?.[0]?.version_no ?? null;
}

/** 그 기획안의 버전 번호 전체 (큰 번호부터). 없거나 남의 것이면 빈 목록 */
export async function listVersionNos(client, planId) {
  const rows = check(
    await client.from("plan_versions").select("version_no").eq("plan_id", planId).order("version_no", { ascending: false }),
    "버전 목록 조회"
  ).data ?? [];
  return rows.map(r => r.version_no);
}

/** 내 기획안 한 줄(계절·원료·목적·이미지 다시 만들기 횟수). 없거나 남의 것이면(RLS) null */
export async function getPlan(client, planId) {
  const rows = check(
    await client.from("plans").select("id, season, herb, purpose, image_regens").eq("id", planId).limit(1),
    "기획안 조회"
  ).data;
  return rows?.[0] ?? null;
}

/** 버전 하나와 그 이미지들. versionNo가 없으면 최신 버전. 없으면 null */
export async function getVersion(client, planId, versionNo) {
  let q = client.from("plan_versions")
    .select("id, version_no, content, source, edit_request, created_at")
    .eq("plan_id", planId);
  q = versionNo == null ? q.order("version_no", { ascending: false }) : q.eq("version_no", versionNo);
  const rows = check(await q.limit(1), "버전 조회").data;
  const v = rows?.[0];
  if (!v) return null;
  const images = check(
    await client.from("plan_images").select("idx, path").eq("version_id", v.id).order("idx", { ascending: true }),
    "이미지 조회"
  ).data ?? [];
  return { ...v, images: images.filter(i => isImagePath(i.path)).map(({ idx, path }) => ({ idx, path })) };
}

/**
 * 새 버전을 "최신 번호 + 1"로 넣어요.
 * baseNo가 최신이 아니거나, 동시에 저장해 유일 제약(23505)에 걸리면 ConflictError(409).
 * copyImagesFrom = {versionId, idx: number[]} 이면 그 이미지 행을 새 버전으로 복사해요.
 */
export async function insertVersion(client, planId, baseNo, { content, source, edit_request, copyImagesFrom } = {}) {
  const latest = await latestVersionNo(client, planId);
  if (latest === null) throw new NotFoundError();
  if (latest !== Number(baseNo)) throw new ConflictError();

  const ver = check(
    await client.from("plan_versions")
      .insert({ plan_id: planId, version_no: latest + 1, content, source, edit_request: edit_request ?? null })
      .select("id, version_no").single(),
    "새 버전 저장"
  ).data;

  const idx = copyImagesFrom?.idx ?? [];
  if (copyImagesFrom?.versionId && idx.length) {
    const rows = check(
      await client.from("plan_images").select("idx, path").eq("version_id", copyImagesFrom.versionId).in("idx", idx),
      "이미지 조회"
    ).data?.filter(r => isImagePath(r.path)) ?? [];
    if (rows.length) {
      check(
        await client.from("plan_images").insert(rows.map(r => ({ version_id: ver.id, idx: r.idx, path: r.path }))),
        "이미지 복사"
      );
    }
  }

  check(await client.from("plans").update({ updated_at: new Date().toISOString() }).eq("id", planId), "기획안 수정일 저장");
  return { id: ver.id, version_no: ver.version_no };
}

/* 예전 이미지 생성 기능이 남긴 자리 표시(경로가 "{user_id}/pending:{시각}" 또는 "{user_id}/failed:{시각}")는 "이미지 없음"으로 봐요.
   (이미지 생성은 새 디자인 에이전트로 바꾸며 지웠어요, 2026-12-02. 저장된 이미지는 계속 보여 줘요) */
const markerOf = path => String(path ?? "").split("/")[1] ?? "";
export const isImagePath = path => {
  const m = markerOf(path);
  return Boolean(m) && !m.startsWith("pending:") && !m.startsWith("failed:");
};

/** 경로 → 서명 URL (1시간) */
export async function signedUrls(client, paths) {
  const list = [...new Set((paths ?? []).filter(Boolean))];
  if (!list.length) return {};
  const data = check(await client.storage.from(BUCKET).createSignedUrls(list, SIGNED_URL_SECONDS), "이미지 주소 만들기").data ?? [];
  const out = {};
  for (const d of data) if (d?.path && d.signedUrl && !d.error) out[d.path] = d.signedUrl;
  return out;
}

/** 내 기획안 목록 (최근 수정 순). latest_version은 가장 큰 버전 번호예요. */
export async function listPlans(client) {
  const rows = check(
    await client.from("plans")
      .select("id, season, herb, purpose, title, created_at, updated_at, plan_versions(version_no)")
      .order("updated_at", { ascending: false }),
    "기획안 목록 조회"
  ).data ?? [];
  return rows.map(({ plan_versions, ...p }) => ({
    ...p,
    latest_version: (plan_versions ?? []).reduce((m, v) => Math.max(m, v.version_no ?? 0), 0) || null
  }));
}

/** 내 사용량: 전체 기획안 수, 이번 달(한국 시간) 기획안 수 */
export async function usage(client, now) {
  const total = check(await client.from("plans").select("id", { count: "exact", head: true }), "사용량 조회");
  const month = check(
    await client.from("plans").select("id", { count: "exact", head: true }).gte("created_at", monthStartKst(now)),
    "사용량 조회"
  );
  return { totalPlans: total.count ?? 0, plansThisMonth: month.count ?? 0 };
}

/** 그 기획안의 수정(source='edit') 버전 수 */
export async function editCount(client, planId) {
  const res = check(
    await client.from("plan_versions").select("id", { count: "exact", head: true }).eq("plan_id", planId).eq("source", "edit"),
    "수정 횟수 조회"
  );
  return res.count ?? 0;
}

/** 내 이용권 목록 */
export async function entitlements(client) {
  return check(
    await client.from("entitlements").select("kind, remaining, period_start, period_end, created_at"),
    "이용권 조회"
  ).data ?? [];
}

/* ── 스토리 비주얼 에이전트 (제품 샘플 → 패키징 → 팝업, Cloudflare) 작업 기록·파일 ──────────────
   supabase/migrations/2026-12-02_story_image_jobs.sql 의 표·함수를 써요 (적용 전에는 CLOUDFLARE_IMAGE_ENABLED 를 켜지 않아요).
   버튼으로 만들 때는 사용자 로그인 토큰(client)으로 불러서 RLS·소유권 검사가 그대로 적용돼요.
   예외: 대기열 처리 Cron(api/image-queue.js)만 serviceClientFor 로 대기열 줄의 주인 대신 불러요 (*_as 함수, service_role 전용). */

/** 대기열 처리용 서비스 클라이언트. actAs = 대기열 줄의 주인 (예약·상태 바꾸기를 그 사용자로 기록해요). 서버 Cron 에서만 써요. */
export function serviceClientFor(env, userId) {
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  if (!url || !env.SUPABASE_SERVICE_ROLE_KEY) throw new StoreError("서버 설정(환경변수)이 빠졌어요.");
  const client = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  client.actAs = userId ?? null;
  return client;
}

/** 그 버전·이미지 번호의 작업 기록 (시도 번호 큰 순) */
export async function imageJobs(client, versionId, idx) {
  return check(
    await client.from("image_jobs").select("*").eq("version_id", versionId).eq("idx", idx).order("attempt", { ascending: false }),
    "이미지 작업 조회"
  ).data ?? [];
}

/** 한 버전의 작업 기록 전체 (화면에 멈춘 이미지 이유를 보여 줄 때) */
export async function versionJobs(client, versionId) {
  return check(
    await client.from("image_jobs").select("idx, attempt, state, error_code, created_at, updated_at").eq("version_id", versionId),
    "이미지 작업 조회"
  ).data ?? [];
}

/** 화면의 제품 샘플 이미지를 만든 작업 기록 (오려 낸 제품 목록이 checks.cutouts 에 있어요). 버전을 복사해도 경로가 같아서 찾을 수 있어요. */
export async function sampleJob(client, planId, outputPath) {
  const rows = check(
    await client.from("image_jobs").select("*").eq("plan_id", planId).eq("idx", 0).eq("state", "done").eq("output_path", outputPath).limit(1),
    "제품 샘플 작업 조회"
  ).data ?? [];
  return rows[0] ?? null;
}

/** 예산 확인 + 예약 (DB 함수가 잠금 안에서 한 번에). → {status, job?, used?, cap?} */
/*  예산을 넘으면 관리자 알림(image_budget_alerts)을 남기고, 버튼으로 부른 경우 대기열(image_queue)에 넣어요 → {status:"over_budget", queued:true} */
export async function reserveImageJob(client, { versionId, idx, attempt, estimated, cap, manifest, regenerate = false }) {
  const args = { p_version_id: versionId, p_idx: idx, p_attempt: attempt, p_estimated: estimated, p_cap: cap, p_manifest: manifest };
  const data = check(client.actAs
    ? await client.rpc("reserve_image_job_as", { p_user: client.actAs, ...args })
    : await client.rpc("reserve_image_job", { ...args, p_regenerate: regenerate }), "이미지 예산 예약").data;
  return data ?? { status: "not_found" };
}

/** 상태 바꾸기 (지금 상태가 from 일 때만). 바뀐 줄 또는 null */
export async function setImageJobState(client, jobId, from, to, { background_path = null, output_path = null, error_code = null, checks = null } = {}) {
  const args = { p_job_id: jobId, p_from: from, p_to: to, p_background_path: background_path, p_output_path: output_path, p_error_code: error_code, p_checks: checks };
  const data = check(client.actAs
    ? await client.rpc("set_image_job_state_as", { p_user: client.actAs, ...args })
    : await client.rpc("set_image_job_state", args), "이미지 작업 상태 저장").data;
  return data && data.id ? data : null;
}

const MAX_READ_BYTES = 12 * 1024 * 1024;
/** plan-images 버킷의 내 파일 읽기 (받은 이미지·오려 낸 제품) */
export async function readFile(client, path) {
  const blob = check(await client.storage.from(BUCKET).download(path), "파일 읽기").data;
  if (!blob) throw new NotFoundError("파일을 찾지 못했어요.");
  if (blob.size > MAX_READ_BYTES) throw new StoreError("파일 읽기: 파일이 너무 커요.");
  return new Uint8Array(await blob.arrayBuffer());
}

/** plan-images 버킷에 파일 올리기 (기본: 덮어쓰지 않아요) */
export async function uploadFile(client, path, bytes, contentType, { upsert = false } = {}) {
  check(await client.storage.from(BUCKET).upload(path, bytes, { contentType, upsert }), "파일 올리기");
  return path;
}

/** 스토리 이미지 저장 + 그 버전의 이미지 행 연결 (같은 번호는 새 경로로 바꿔요) */
export async function saveStoryImage(client, versionId, idx, path, bytes) {
  if (!Number.isInteger(idx) || idx < 0 || idx > 2) throw new StoreError(`이미지 번호가 올바르지 않아요: ${idx}`);
  check(await client.storage.from(BUCKET).upload(path, bytes, { contentType: "image/png", upsert: true }), "이미지 업로드");
  check(await client.from("plan_images").upsert({ version_id: versionId, idx, path }, { onConflict: "version_id,idx" }), "이미지 경로 저장");
  return path;
}

/* ── 이미지 대기열 (하루 예산이 다 차서 못 만든 이미지 · HSJ 12/3) ──────────────── */

/** 그 버전에서 대기 중인 이미지 번호 [idx…] (사용자 client, 본인 줄만 보여요) */
export async function queuedImages(client, versionId) {
  const rows = check(
    await client.from("image_queue").select("idx").eq("version_id", versionId).in("state", ["waiting", "running"]),
    "이미지 대기열 조회"
  ).data ?? [];
  return [...new Set(rows.map(r => r.idx))].sort();
}

/** (Cron·서비스 client) 오래 멈춘 running 줄을 다시 waiting 으로 (함수가 중간에 끊긴 경우) */
export async function requeueStale(db, olderThanIso) {
  check(await db.from("image_queue").update({ state: "waiting", updated_at: new Date().toISOString() }).eq("state", "running").lt("updated_at", olderThanIso), "대기열 되돌리기");
}

/** (Cron·서비스 client) 대기 중인 줄, 먼저 들어온 순서 · 같은 시각이면 이미지 번호 순 */
export async function waitingQueue(db, limit = 50) {
  return check(
    await db.from("image_queue").select("*").eq("state", "waiting").order("created_at", { ascending: true }).order("idx", { ascending: true }).limit(limit),
    "대기열 읽기"
  ).data ?? [];
}

/** (Cron·서비스 client) 줄 하나 상태 바꾸기 (지금 상태가 from 일 때만). 바뀐 줄 또는 null */
export async function setQueueState(db, id, from, to, { error = null, tries } = {}) {
  const patch = { state: to, updated_at: new Date().toISOString(), last_error: error };
  if (tries != null) patch.tries = tries;
  const rows = check(await db.from("image_queue").update(patch).eq("id", id).eq("state", from).select("*"), "대기열 상태 저장").data ?? [];
  return rows[0] ?? null;
}
