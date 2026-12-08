-- 기획안 저장(PDF·HTML)은 버전마다 한 번만 (MEJ 결정 2026-12-02)
-- Supabase → SQL Editor 에 붙여 넣고 한 번 실행하세요. 여러 번 실행해도 괜찮아요.
create table if not exists public.plan_downloads (
  plan_id     uuid not null references public.plans(id) on delete cascade,
  version_no  int  not null check (version_no >= 1),
  user_id     uuid not null default auth.uid(),
  kind        text not null check (kind in ('pdf','html')),
  created_at  timestamptz not null default now(),
  primary key (plan_id, version_no)            -- 같은 버전은 한 줄만 → 두 번째 저장은 막혀요
);
alter table public.plan_downloads enable row level security;
drop policy if exists "본인 저장 기록 읽기" on public.plan_downloads;
create policy "본인 저장 기록 읽기" on public.plan_downloads for select to authenticated using (user_id = auth.uid());
drop policy if exists "본인 저장 기록 쓰기" on public.plan_downloads;
create policy "본인 저장 기록 쓰기" on public.plan_downloads for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.plans p where p.id = plan_downloads.plan_id and p.user_id = auth.uid()));
revoke all on public.plan_downloads from anon, authenticated;
grant select, insert on public.plan_downloads to authenticated;

-- 확인: 0 이 나오면 표가 만들어진 거예요
select count(*) as "저장 기록 수" from public.plan_downloads;
