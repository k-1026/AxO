-- 경북 산지: 산림청 「임산물생산조사」 2023~2025 반영 (2026-12-01, MEJ)
-- 구절초 = 2024 경북 5.1%, 나머지 5개는 품목이 따로 없어 '통계 없음'으로 기록. Supabase → SQL Editor 에서 한 번 실행하세요.
begin;
update public.herbs set gb_score = 1, gb_note = '경북 5.1% (2위, 1위 전북 90.8%) · 산림청 2024 임산물생산조사 · 3년(2023~2025) 합계로도 경북 6.5%' where name = '구절초';
update public.herbs set gb_score = null, gb_note = '통계 없음 · 산림청 「임산물생산조사」(2023~2025)와 농식품부 「특용작물 생산실적」(2024)에 따로 품목이 없음 (''기타약용식물''로 묶임) · 조사한 곳을 기록해 둠' where name = '황백';
update public.herbs set gb_score = null, gb_note = '통계 없음 · 산림청 「임산물생산조사」(2023~2025)와 농식품부 「특용작물 생산실적」(2024)에 따로 품목이 없음 (''기타약용식물''로 묶임) · 조사한 곳을 기록해 둠' where name = '금은화';
update public.herbs set gb_score = null, gb_note = '통계 없음 · 산림청 「임산물생산조사」(2023~2025)와 농식품부 「특용작물 생산실적」(2024)에 따로 품목이 없음 (''기타약용식물''로 묶임) · 조사한 곳을 기록해 둠' where name = '감국';
update public.herbs set gb_score = null, gb_note = '통계 없음 · 산림청 「임산물생산조사」(2023~2025)와 농식품부 「특용작물 생산실적」(2024)에 따로 품목이 없음 (''기타약용식물''로 묶임) · 조사한 곳을 기록해 둠' where name = '자근';
update public.herbs set gb_score = null, gb_note = '통계 없음 · 산림청 「임산물생산조사」(2023~2025)와 농식품부 「특용작물 생산실적」(2024)에 따로 품목이 없음 (''기타약용식물''로 묶임) · 조사한 곳을 기록해 둠' where name = '고삼';
commit;
