-- 앱 전체 하루 이미지 예산(자체 추정 Neurons)을 9,500 → 9,999 로 올려요 (HSJ 12/4).
-- Supabase SQL 편집기에서 한 번 실행해요. 서버 코드 기본값(server/visuals/jobs.js DEFAULT_APP_DAILY_CAP)도 9,999 예요.
-- 실제 하루 상한 = 이 값과 서버 값(Vercel 환경변수 CLOUDFLARE_DAILY_NEURON_BUDGET, 없으면 9,999) 중 작은 값이에요.
alter table public.image_budget_config alter column daily_neurons set default 9999;
update public.image_budget_config set daily_neurons = 9999 where id;
select daily_neurons from public.image_budget_config;
