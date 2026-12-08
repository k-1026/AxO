-- 오가피 원료 근거 점수 채우기 (2026-12-01, MEJ)
-- 실제 사이트는 원료 자료를 Supabase herbs 표에서 읽어요. Supabase → SQL Editor 에서 한 번 실행하면 바로 반영돼요.
-- 조사 방법: 웹 검색으로 오가피(가시오갈피·Acanthopanax)를 제품 이름이나 대표 성분으로 내세운 국내 스킨케어를 찾음 → 찾지 못함.
--   시크릿키 스타팅 트리트먼트 에센스, 설화수 남성 리차징 세럼은 전성분에만 들어 있고 대표 성분으로 내세우지 않음.
--   팀 기준(올리브영 판매순 상위 20개)은 자동 접근이 막혀 있어 재확인이 필요해요.
update public.herbs set
  preempt_score = 5, preempt_note = '선점 약함 · 오가피를 내세운 국내 스킨케어 제품 찾지 못함 (웹 검색 12.01 · 올리브영 판매순 재확인 필요)',
  hanbang_score = 5, hanbang_note = '한방 브랜드 대표 제품 없음 (설화수 남성 세럼 전성분에만 포함)',
  rival_score   = 5, rival_note   = '경쟁 제품 없음',
  origin_score  = 5, origin_note  = '경쟁 제품 없음'
where name = '오가피';

-- 확인: 아래 결과에 오가피 한 줄과 점수 5 네 개가 보이면 성공이에요.
select name, preempt_score, hanbang_score, rival_score, origin_score from public.herbs where name = '오가피';
