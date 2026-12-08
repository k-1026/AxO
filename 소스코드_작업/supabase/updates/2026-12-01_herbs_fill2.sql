-- 원료 자료 채우기 2차 (2026-12-01, MEJ): 진피·병풀 경북 산지, 병풀 한자
-- Supabase → SQL Editor 에서 한 번 실행해요.
update public.herbs set gb_score = 1, gb_note = '원료 감귤은 대부분 제주에서 생산 (경북 생산 거의 없음)' where name = '진피';
update public.herbs set gb_score = 1, gb_note = '국내 재배가 적고 주로 동남아·아프리카에서 수입 (농촌진흥청 2022)', hanja = '積雪草' where name = '병풀';

-- 확인: 두 줄이 보이고 gb_score 가 1 이면 성공이에요.
select name, hanja, gb_score, gb_note from public.herbs where name in ('진피', '병풀');
