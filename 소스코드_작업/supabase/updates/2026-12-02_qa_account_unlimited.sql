-- 테스트 계정(Claude가 실제 사이트를 시험할 때 쓰는 계정)에 횟수 제한 없음 이용권 (MEJ 2026-12-02)
-- Supabase → SQL Editor 에서 한 번 실행하세요. 데모가 끝나면 아래 맨 끝 delete 줄로 지울 수 있어요.
insert into public.entitlements (user_id, kind)
select id, 'unlimited' from auth.users
where email = 'herbhub.qa.1796115626367@example.com'
  and not exists (select 1 from public.entitlements e where e.user_id = auth.users.id and e.kind = 'unlimited');

-- 확인: 1 이 나오면 성공
select count(*) as "테스트 계정 이용권" from public.entitlements e join auth.users u on u.id = e.user_id
where u.email = 'herbhub.qa.1796115626367@example.com' and e.kind = 'unlimited';

-- 나중에 지울 때: delete from public.entitlements where kind = 'unlimited' and user_id = (select id from auth.users where email = 'herbhub.qa.1796115626367@example.com');
