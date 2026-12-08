-- 스토리 비주얼 에이전트(제품 샘플 → 패키징 → 팝업, Cloudflare FLUX.2 klein 4B) 작업 기록·예산 예약·대기열
-- (2026-12-01 디자인 에이전트 v1 의 표·함수 규칙을 그대로 써요. idx: 0 제품 샘플 · 1 제품 패키징 · 2 브랜드 팝업)
-- ⚠️ 아직 실제 Supabase 에 적용하지 않았어요. 적용은 HSJ 승인 후 SQL Editor 에서 한 번 실행해요. (다시 실행해도 안전하게 썼어요)
--
-- 1) image_budget_config: 앱 전체 하루 예산(자체 추정 Neurons) 하나만 있어요. 사용자별 한도는 없어요 (HSJ 12/3).
--    관리자만 SQL 로 바꿔요:  update public.image_budget_config set daily_neurons = 9500 where id;  (HSJ 12/3: 9500)
--    이 값은 '이 앱이 쓰기로 한 상한'이에요. 같은 Cloudflare 계정을 쓰는 다른 앱의 사용량은 모르기 때문에
--    계정 전체 무료 한도(하루 10,000 Neurons)가 남아 있다고 보장하지 않아요.
-- 2) image_jobs: 기획안 버전·이미지 번호·시도 번호마다 한 줄. 같은 시도는 한 번만 예약돼요(중복 클릭·동시 요청).
--    estimated_neurons = 자체 추정치, actual_neurons = 실제 사용량(공식 API로 얻을 수 없어 기본 비어 있음).
-- 3) image_budget_alerts: 하루 예산이 다 차서 막힌 날마다 한 줄 (관리자 알림, HSJ 12/3). 사용자·브라우저는 볼 수 없어요.
--    관리자는 Supabase 대시보드 Table Editor 에서 봐요. blocked_count = 그날 막힌 요청 수.
-- 4) image_queue: 예산이 다 차서 못 만든 이미지 대기열. 하루 예산이 초기화된 뒤(00:00 UTC = 오전 9시)
--    Vercel Cron(/api/image-queue)이 먼저 들어온 순서대로 그날 예산 안에서 만들어요. 남은 건 다음 날로 넘어가요.
--    사용자는 자기 줄만 읽을 수 있어요 (화면에 '대기 중' 표시). 쓰기는 함수와 서버(service_role)만.
-- 5) reserve_image_job: 예산 확인 + 예약을 잠금 안에서 한 번에 (동시에 눌러도 예산을 두 번 쓰지 않아요).
--    예산을 넘으면 알림을 남기고 대기열에 넣어요.
-- 6) set_image_job_state: 정해진 순서로만 상태를 바꿔요. 호출이 나간 뒤(generating 이후)에는 예약을 풀 수 없어요.
--    unusable = 다시 쓰지 않는 이미지 (제품 샘플에서 제품 수가 맞지 않음 등) (사용량은 추정치에 그대로 남아요).
-- 7) *_as 함수: 대기열 처리용. 로그인한 사용자가 없는 Cron 이 대기열 줄의 주인(p_user) 대신 부르는 같은 함수예요.
--    service_role 에만 실행 권한을 줘요 (브라우저·로그인 사용자는 부를 수 없어요).

-- ── 1) 앱 전체 하루 예산 ──────────────────────────────────────────────
create table if not exists public.image_budget_config (
  id             boolean primary key default true check (id),
  daily_neurons  numeric(10,2) not null default 9500 check (daily_neurons >= 0)
);
alter table public.image_budget_config drop column if exists user_daily_neurons;
insert into public.image_budget_config (id) values (true) on conflict (id) do nothing;
alter table public.image_budget_config enable row level security;
revoke all on public.image_budget_config from anon, authenticated;

-- ── 2) 작업 기록 ──────────────────────────────────────────────────────
create table if not exists public.image_jobs (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users(id) on delete cascade,
  plan_id            uuid not null references public.plans(id) on delete cascade,
  version_id         uuid not null references public.plan_versions(id) on delete cascade,
  idx                int  not null check (idx between 0 and 2),
  attempt            int  not null check (attempt >= 0),
  engine             text not null default 'cloudflare-flux-2-klein-4b',
  -- background_path: 받은 원본 이미지 (제품 샘플 원본 또는 패키징·팝업 원본)
  state              text not null default 'reserved'
                     check (state in ('reserved','released','generating','failed','uncertain','background_saved','composite_failed','unusable','done')),
  usage_day          date not null default (now() at time zone 'utc')::date,
  estimated_neurons  numeric(10,2) not null check (estimated_neurons >= 0),
  actual_neurons     numeric(10,2),
  product_manifest   jsonb not null default '[]'::jsonb,
  background_path    text,
  output_path        text,
  error_code         text,
  checks             jsonb,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (version_id, idx, attempt)
);
create index if not exists image_jobs_day on public.image_jobs (usage_day);
alter table public.image_jobs enable row level security;
drop policy if exists "본인 이미지 작업 읽기" on public.image_jobs;
create policy "본인 이미지 작업 읽기" on public.image_jobs for select to authenticated using (user_id = auth.uid());
revoke all on public.image_jobs from anon, authenticated;
grant select on public.image_jobs to authenticated;

-- ── 3) 관리자 알림: 하루 예산이 다 찬 날 ─────────────────────────────
create table if not exists public.image_budget_alerts (
  usage_day         date primary key,
  cap               numeric(10,2) not null,
  used              numeric(10,2) not null,
  first_blocked_at  timestamptz not null default now(),
  last_blocked_at   timestamptz not null default now(),
  blocked_count     int not null default 1
);
alter table public.image_budget_alerts enable row level security;
revoke all on public.image_budget_alerts from anon, authenticated;

-- ── 4) 대기열 ─────────────────────────────────────────────────────────
create table if not exists public.image_queue (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  plan_id     uuid not null references public.plans(id) on delete cascade,
  version_id  uuid not null references public.plan_versions(id) on delete cascade,
  idx         int  not null check (idx between 0 and 2),
  regenerate  boolean not null default false,
  -- waiting(대기) → running(Cron 이 만드는 중) → done | failed | cancelled(최신 버전이 아니게 됨 등)
  state       text not null default 'waiting' check (state in ('waiting','running','done','failed','cancelled')),
  tries       int  not null default 0,
  last_error  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
-- 같은 버전·같은 이미지는 대기 중인 줄이 하나만 (여러 번 눌러도 한 번만 만들어요)
create unique index if not exists image_queue_open on public.image_queue (version_id, idx) where state in ('waiting','running');
create index if not exists image_queue_waiting on public.image_queue (created_at) where state = 'waiting';
alter table public.image_queue enable row level security;
drop policy if exists "본인 대기열 읽기" on public.image_queue;
create policy "본인 대기열 읽기" on public.image_queue for select to authenticated using (user_id = auth.uid());
revoke all on public.image_queue from anon, authenticated;
grant select on public.image_queue to authenticated;

grant all on public.image_budget_config, public.image_jobs, public.image_budget_alerts, public.image_queue to service_role;

-- ── 5) 예약 (공통 본체: 직접 부를 수 없어요) ─────────────────────────
-- 돌려주는 status: reserved(새로 예약) | exists(이미 있는 시도, 그 줄 그대로) | over_budget(+queued) | not_found
drop function if exists public.reserve_image_job(uuid, int, int, numeric, numeric, jsonb);
create or replace function public._reserve_image_job(
  p_user uuid, p_version_id uuid, p_idx int, p_attempt int, p_estimated numeric, p_cap numeric, p_manifest jsonb,
  p_regenerate boolean, p_enqueue boolean
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_plan   uuid;
  v_day    date := (now() at time zone 'utc')::date;
  v_cfg    public.image_budget_config;
  v_cap    numeric;
  v_used   numeric;
  v_job    public.image_jobs;
  v_queued boolean := false;
  v_exists boolean := false;
begin
  if p_user is null or p_estimated is null or p_estimated <= 0 or p_attempt < 0 or p_idx not between 0 and 2 then
    return jsonb_build_object('status', 'not_found');
  end if;
  select v.plan_id into v_plan from public.plan_versions v join public.plans p on p.id = v.plan_id
   where v.id = p_version_id and p.user_id = p_user;
  if v_plan is null then return jsonb_build_object('status', 'not_found'); end if;

  -- 하루 예산 계산을 한 줄로 세워요 (동시에 들어와도 차례로)
  perform pg_advisory_xact_lock(hashtext('image_budget:' || v_day::text));

  select * into v_job from public.image_jobs where version_id = p_version_id and idx = p_idx and attempt = p_attempt;
  -- found 는 다음 select 마다 바뀌어요. 같은 시도 줄이 있었는지는 여기서 따로 기억해요 (12/3 고침: 새 줄이 저장되지 않던 문제)
  v_exists := found;
  if v_exists and v_job.state <> 'released' then
    return jsonb_build_object('status', 'exists', 'job', to_jsonb(v_job));
  end if;

  select * into v_cfg from public.image_budget_config where id;
  v_cap := least(coalesce(v_cfg.daily_neurons, 0), greatest(coalesce(p_cap, 0), 0));
  select coalesce(sum(estimated_neurons), 0) into v_used from public.image_jobs where usage_day = v_day and state <> 'released';
  if v_used + p_estimated > v_cap then
    -- 관리자 알림 (그날 한 줄, 막힐 때마다 횟수만 늘어요)
    insert into public.image_budget_alerts as a (usage_day, cap, used) values (v_day, v_cap, v_used)
      on conflict (usage_day) do update set cap = excluded.cap, used = excluded.used,
         last_blocked_at = now(), blocked_count = a.blocked_count + 1;
    -- 대기열 (이미 대기 중이면 그대로)
    if p_enqueue then
      insert into public.image_queue (user_id, plan_id, version_id, idx, regenerate)
      values (p_user, v_plan, p_version_id, p_idx, coalesce(p_regenerate, false))
      on conflict (version_id, idx) where state in ('waiting','running') do nothing;
      v_queued := true;
    end if;
    return jsonb_build_object('status', 'over_budget', 'used', v_used, 'cap', v_cap, 'queued', v_queued);
  end if;

  if v_exists then
    update public.image_jobs set state = 'reserved', usage_day = v_day, estimated_neurons = p_estimated,
           product_manifest = coalesce(p_manifest, '[]'::jsonb), error_code = null, updated_at = now()
     where id = v_job.id returning * into v_job;
  else
    insert into public.image_jobs (user_id, plan_id, version_id, idx, attempt, estimated_neurons, product_manifest)
    values (p_user, v_plan, p_version_id, p_idx, p_attempt, p_estimated, coalesce(p_manifest, '[]'::jsonb))
    returning * into v_job;
  end if;
  return jsonb_build_object('status', 'reserved', 'job', to_jsonb(v_job), 'used', v_used + p_estimated, 'cap', v_cap);
end;
$$;
revoke all on function public._reserve_image_job(uuid, uuid, int, int, numeric, numeric, jsonb, boolean, boolean) from public, anon, authenticated;

-- 로그인한 사용자가 버튼으로 부를 때 (예산을 넘으면 대기열에 넣어요)
create or replace function public.reserve_image_job(
  p_version_id uuid, p_idx int, p_attempt int, p_estimated numeric, p_cap numeric, p_manifest jsonb, p_regenerate boolean default false
) returns jsonb
language sql
security definer
set search_path = public, pg_temp
as $$ select public._reserve_image_job(auth.uid(), p_version_id, p_idx, p_attempt, p_estimated, p_cap, p_manifest, p_regenerate, true) $$;
revoke all on function public.reserve_image_job(uuid, int, int, numeric, numeric, jsonb, boolean) from public, anon;
grant execute on function public.reserve_image_job(uuid, int, int, numeric, numeric, jsonb, boolean) to authenticated;

-- Cron 이 대기열 줄의 주인 대신 부를 때 (이미 대기열에 있으니 다시 넣지 않아요)
create or replace function public.reserve_image_job_as(
  p_user uuid, p_version_id uuid, p_idx int, p_attempt int, p_estimated numeric, p_cap numeric, p_manifest jsonb
) returns jsonb
language sql
security definer
set search_path = public, pg_temp
as $$ select public._reserve_image_job(p_user, p_version_id, p_idx, p_attempt, p_estimated, p_cap, p_manifest, false, false) $$;
revoke all on function public.reserve_image_job_as(uuid, uuid, int, int, numeric, numeric, jsonb) from public, anon, authenticated;
grant execute on function public.reserve_image_job_as(uuid, uuid, int, int, numeric, numeric, jsonb) to service_role;

-- ── 6) 상태 바꾸기 (공통 본체) ────────────────────────────────────────
-- 지금 상태가 p_from 일 때만 바꿔요 (둘이 동시에 같은 작업을 진행하지 못해요). 허용 순서 밖이면 null.
create or replace function public._set_image_job_state(
  p_user uuid, p_job_id uuid, p_from text, p_to text, p_background_path text, p_output_path text,
  p_error_code text, p_checks jsonb
) returns public.image_jobs
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_job public.image_jobs;
begin
  if p_user is null then return null; end if;
  if not ((p_from, p_to) in (
      ('reserved','released'), ('reserved','generating'),
      ('generating','failed'), ('generating','uncertain'), ('generating','background_saved'),
      ('background_saved','done'), ('background_saved','composite_failed'), ('background_saved','background_saved'),
      ('composite_failed','background_saved'), ('composite_failed','composite_failed'),
      ('background_saved','unusable'), ('composite_failed','unusable'))) then
    return null;
  end if;
  update public.image_jobs
     set state = p_to,
         background_path = coalesce(p_background_path, background_path),
         output_path = coalesce(p_output_path, output_path),
         error_code = case when p_to in ('failed','uncertain','composite_failed','unusable') then p_error_code else null end,
         checks = coalesce(p_checks, checks),
         updated_at = now()
   where id = p_job_id and user_id = p_user and state = p_from
         and (p_background_path is null or split_part(p_background_path, '/', 1) = p_user::text)
         and (p_output_path is null or split_part(p_output_path, '/', 1) = p_user::text)
  returning * into v_job;
  return v_job;
end;
$$;
revoke all on function public._set_image_job_state(uuid, uuid, text, text, text, text, text, jsonb) from public, anon, authenticated;

create or replace function public.set_image_job_state(
  p_job_id uuid, p_from text, p_to text, p_background_path text default null, p_output_path text default null,
  p_error_code text default null, p_checks jsonb default null
) returns public.image_jobs
language plpgsql
security definer
set search_path = public, pg_temp
as $$ begin return public._set_image_job_state(auth.uid(), p_job_id, p_from, p_to, p_background_path, p_output_path, p_error_code, p_checks); end; $$;
revoke all on function public.set_image_job_state(uuid, text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.set_image_job_state(uuid, text, text, text, text, text, jsonb) to authenticated;

create or replace function public.set_image_job_state_as(
  p_user uuid, p_job_id uuid, p_from text, p_to text, p_background_path text default null, p_output_path text default null,
  p_error_code text default null, p_checks jsonb default null
) returns public.image_jobs
language plpgsql
security definer
set search_path = public, pg_temp
as $$ begin return public._set_image_job_state(p_user, p_job_id, p_from, p_to, p_background_path, p_output_path, p_error_code, p_checks); end; $$;
revoke all on function public.set_image_job_state_as(uuid, uuid, text, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.set_image_job_state_as(uuid, uuid, text, text, text, text, text, jsonb) to service_role;
