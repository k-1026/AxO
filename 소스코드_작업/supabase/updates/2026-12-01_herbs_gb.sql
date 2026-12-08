-- 경북 산지 비중 정리 (2026-12-01, MEJ) · 출처: 농림축산식품부 「2024년도 특용작물 생산실적」
-- 하수오 점수 바로잡기(경북 13.2% → 3점), 통계가 없는 원료는 이유를 적어 '자료 없음'으로 표시
begin;
update public.herbs set gb_score = 3, gb_note = '경북 13.2% (4위, 1위 경남 21.1%) · 2024 특용작물 생산실적' where name = '하수오';
update public.herbs set gb_score = null, gb_note = '인삼은 별도 인삼 통계로 집계 (2024 특용작물 생산실적에서 제외) · 시도별 비율 자료 없음' where name = '인삼';
update public.herbs set gb_score = null, gb_note = '홍삼은 인삼 가공품이라 생산 통계 없음 (원료 인삼은 별도 인삼 통계로 집계)' where name = '홍삼';
update public.herbs set gb_score = null, gb_note = '대추는 산림청 임산물 통계로 집계 (2024 특용작물 생산실적에서 제외) · 시도별 비율 자료 없음' where name = '대추';
update public.herbs set gb_score = null, gb_note = '2024 특용작물 생산실적(농식품부)에 없는 작물이라 시도별 생산 통계 없음' where name = '녹두';
update public.herbs set gb_score = null, gb_note = '2024 특용작물 생산실적(농식품부)에 없는 작물이라 시도별 생산 통계 없음' where name = '감국';
update public.herbs set gb_score = null, gb_note = '2024 특용작물 생산실적(농식품부)에 없는 작물이라 시도별 생산 통계 없음' where name = '구절초';
update public.herbs set gb_score = null, gb_note = '2024 특용작물 생산실적(농식품부)에 없는 작물이라 시도별 생산 통계 없음' where name = '고삼';
update public.herbs set gb_score = null, gb_note = '2024 특용작물 생산실적(농식품부)에 없는 작물이라 시도별 생산 통계 없음' where name = '황백';
update public.herbs set gb_score = null, gb_note = '2024 특용작물 생산실적(농식품부)에 없는 작물이라 시도별 생산 통계 없음' where name = '자근';
update public.herbs set gb_score = null, gb_note = '2024 특용작물 생산실적(농식품부)에 없는 작물이라 시도별 생산 통계 없음' where name = '금은화';
update public.herbs set gb_score = null, gb_note = '2024 특용작물 생산실적(농식품부)에 없는 작물이라 시도별 생산 통계 없음' where name = '상백피';
update public.herbs set gb_score = null, gb_note = '2024 특용작물 생산실적(농식품부)에 없는 작물이라 시도별 생산 통계 없음' where name = '상엽';
update public.herbs set gb_score = null, gb_note = '2024 특용작물 생산실적(농식품부)에 없는 작물이라 시도별 생산 통계 없음' where name = '하엽';
commit;

-- 확인: 하수오 3점, 나머지는 note 에 이유가 보이면 성공이에요.
select name, gb_score, gb_note from public.herbs where name in ('하수오', '인삼', '홍삼', '대추', '녹두', '감국', '구절초', '고삼', '황백', '자근', '금은화', '상백피', '상엽', '하엽');

-- ── 추가 (다른 공식 통계로 채움) ─────────────────────────────
update public.herbs set gb_score = 5, gb_note = '경북 56.3% (1위, 2위 충북 17.4%) · 산림청 2024 임산물생산조사 (농업전망 단기임산물 자료)' where name = '대추';
update public.herbs set gb_score = 4, gb_note = '경북이 전국 잠업(뽕나무 재배) 농가의 41.5% (2016) · 뽕나무 생산 통계가 없어 잠업 농가 비중으로 대신 봄' where name in ('상백피', '상엽');
