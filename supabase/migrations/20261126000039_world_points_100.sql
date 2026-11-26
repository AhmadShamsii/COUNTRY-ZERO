-- World Mode starts with 100 points (was 80 since migration 36). Continents regions stay at 25.
-- Attempts store their starting points when they begin, so games already started keep 80.
-- The World round cap stays at 75 matching countries (question_eligibility is unchanged).
update public.game_config set value = '100'::jsonb, description = 'Starting points for World Daily challenges (fixed)'
  where key = 'world_mistake_budget';

create or replace function public.mode_budget(p_mode public.game_mode)
returns int language sql stable security definer set search_path = public, pg_temp as $fn$
  select case when p_mode = 'world' then public.cfg_int('world_mistake_budget', 100) else public.cfg_int('continent_mistake_budget', 25) end
$fn$;
