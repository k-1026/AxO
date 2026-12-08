-- 대추 경북 산지: 산림청 2024 임산물생산조사 원문으로 확인 (MEJ 2026-12-01). 실제 사이트에 이 한 줄만 빠져 있어요.
update public.herbs set gb_score = 5, gb_note = '경북 56.3% (1위, 2위 충북 17.4%) · 산림청 2024 임산물생산조사 원문 (전국 7,665,677kg 중 경북 4,317,618kg)' where name = '대추';
select count(*) filter (where gb_score is not null) as "경북 산지 점수 있는 원료 (37이면 성공)" from public.herbs;
