-- 스토리 비주얼 에이전트(제품 샘플 → 패키징 → 팝업, Cloudflare FLUX.2 klein 4B) 작업 기록·예산 예약
-- (2026-12-01 디자인 에이전트 v1 의 표·함수 규칙을 그대로 써요. idx: 0 제품 샘플 · 1 제품 패키징 · 2 브랜드 팝업)
-- ⚠️ 아직 실제 Supabase 에 적용하지 않았어요. 적용은 HSJ 승인 후 SQL Editor 에서 한 번 실행해요. (다시 실행해도 안전하게 썼어요)
--
-- 1) image_budget_config: 하루 예산(자체 추정 Neurons). 관리자만 SQL 로 바꿔요. 사용자·브라우저는 읽기·쓰기 불가.
--    이 값은 '이 앱이 쓰기로 한 상한'이에요. 같은 Cloudflare 계정을 쓰는 다른 앱의 사용량은 모르기 때문에
--    계정 전체 무료 한도(하루 10,000 Neurons)가 남아 있다고 보장하지 않아요.
-- 2) image_jobs: 기획안 버전·이미지 번호·시도 번호마다 한 줄. 같은 시도는 한 번만 예약돼요(중복 클릭·동시 요청).
--    estimated_neurons = 자체 추정치, actual_neurons = 실제 사용량(공식 API로 얻을 수 없어 기본 비어 있음).
-- 3) reserve_image_job: 예산 확인 + 예약을 잠금 안에서 한 번에 (동시에 눌러도 예산을 두 번 쓰지 않아요).
-- 4) set_image_job_state: 정해진 순서로만 상태를 바꿔요. 호출이 나간 뒤(generating 이후)에는 예약을 풀 수 없어요.
--    unusable = 다시 쓰지 않는 이미지 (제품 샘플에서 제품 수가 맞지 않음 · 배경에 제품 놓을 자리 없음) (사용량은 추정치에 그대로 남아요).

create table if not exists public.image_budget_config (
  id                  boolean primary key default true check (id),
  daily_neurons       numeric(10,2) not null default 3000 check (daily_neurons >= 0),
  user_daily_neurons  numeric(10,2) not null default 1000 check (user_daily_neurons >= 0)
);
insert into public.image_budget_config (id) values (true) on conflict (id) do nothing;
alter table public.image_budget_config enable row level security;
revoke all on public.image_budget_config from anon, authenticated;

create table if not exists public.image_jobs (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users(id) on delete cascade,
  plan_id            uuid not null references public.plans(id) on delete cascade,
  version_id         uuid not null references public.plan_versions(id) on delete cascade,
  idx                int  not null check (idx between 0 and 2),
  attempt            int  not null check (attempt >= 0),
  engine             text not null default 'cloudflare-flux-2-klein-4b',
  -- background_path: 받은 원본 이미지 (제품 샘플 원본 또는 패키징·팝업 배경)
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

-- 예약: 예산(관리자 설정과 서버가 넘긴 상한 중 작은 값) 안에서만 새 줄을 만들어요.
-- 돌려주는 status: reserved(새로 예약) | exists(이미 있는 시도, 그 줄 그대로) | over_budget | over_user_budget | not_found
create or replace function public.reserve_image_job(
  p_version_id uuid, p_idx int, p_attempt int, p_estimated numeric, p_cap numeric, p_manifest jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_plan uuid;
  v_day  date := (now() at time zone 'utc')::date;
  v_cfg  public.image_budget_config;
  v_cap  numeric;
  v_used numeric;
  v_mine numeric;
  v_job  public.image_jobs;
begin
  if v_user is null or p_estimated is null or p_estimated <= 0 or p_attempt < 0 or p_idx not between 0 and 2 then
    return jsonb_build_object('status', 'not_found');
  end if;
  select v.plan_id into v_plan from public.plan_versions v join public.plans p on p.id = v.plan_id
   where v.id = p_version_id and p.user_id = v_user;
  if v_plan is null then return jsonb_build_object('status', 'not_found'); end if;

  -- 하루 예산 계산을 한 줄로 세워요 (동시에 들어와도 차례로)
  perform pg_advisory_xact_lock(hashtext('image_budget:' || v_day::text));

  select * into v_job from public.image_jobs where version_id = p_version_id and idx = p_idx and attempt = p_attempt;
  if found and v_job.state <> 'released' then
    return jsonb_build_object('status', 'exists', 'job', to_jsonb(v_job));
  end if;

  select * into v_cfg from public.image_budget_config where id;
  v_cap := least(coalesce(v_cfg.daily_neurons, 0), greatest(coalesce(p_cap, 0), 0));
  select coalesce(sum(estimated_neurons), 0) into v_used from public.image_jobs where usage_day = v_day and state <> 'released';
  select coalesce(sum(estimated_neurons), 0) into v_mine from public.image_jobs where usage_day = v_day and state <> 'released' and user_id = v_user;
  if v_used + p_estimated > v_cap then
    return jsonb_build_object('status', 'over_budget', 'used', v_used, 'cap', v_cap);
  end if;
  if v_mine + p_estimated > coalesce(v_cfg.user_daily_neurons, 0) then
    return jsonb_build_object('status', 'over_user_budget', 'used', v_mine, 'cap', v_cfg.user_daily_neurons);
  end if;

  if found then
    update public.image_jobs set state = 'reserved', usage_day = v_day, estimated_neurons = p_estimated,
           product_manifest = coalesce(p_manifest, '[]'::jsonb), error_code = null, updated_at = now()
     where id = v_job.id returning * into v_job;
  else
    insert into public.image_jobs (user_id, plan_id, version_id, idx, attempt, estimated_neurons, product_manifest)
    values (v_user, v_plan, p_version_id, p_idx, p_attempt, p_estimated, coalesce(p_manifest, '[]'::jsonb))
    returning * into v_job;
  end if;
  return jsonb_build_object('status', 'reserved', 'job', to_jsonb(v_job), 'used', v_used + p_estimated, 'cap', v_cap);
end;
$$;
revoke all on function public.reserve_image_job(uuid, int, int, numeric, numeric, jsonb) from public, anon;
grant execute on function public.reserve_image_job(uuid, int, int, numeric, numeric, jsonb) to authenticated;

-- 상태 바꾸기: 지금 상태가 p_from 일 때만 바꿔요 (둘이 동시에 같은 작업을 진행하지 못해요). 허용 순서 밖이면 null.
create or replace function public.set_image_job_state(
  p_job_id uuid, p_from text, p_to text, p_background_path text default null, p_output_path text default null,
  p_error_code text default null, p_checks jsonb default null
) returns public.image_jobs
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_job public.image_jobs;
begin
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
   where id = p_job_id and user_id = auth.uid() and state = p_from
         and (p_background_path is null or split_part(p_background_path, '/', 1) = auth.uid()::text)
         and (p_output_path is null or split_part(p_output_path, '/', 1) = auth.uid()::text)
  returning * into v_job;
  return v_job;
end;
$$;
revoke all on function public.set_image_job_state(uuid, text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.set_image_job_state(uuid, text, text, text, text, text, jsonb) to authenticated;
