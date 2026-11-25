-- Kliminate: four Continents Mode regions and fixed starting points (2026-11-25).
--   * Regions: Asia, Europe, Africa, Americas & Oceania. The enum values are renamed in place
--     (asia_oceania -> asia, americas -> americas_oceania), so every stored row keeps its reference,
--     and the 14 playable Oceania countries move from Asia to Americas & Oceania.
--   * Starting points are fixed: World 80, every region 25 (game_config world_mistake_budget and
--     continent_mistake_budget). continent_points_divisor is no longer read.
--   * Deductions, the World daily limit and cooldown, and unlimited Continents play are unchanged.
--   * Attempts keep the starting_points stored when they started, so finished and running games are not
--     rescored. Question eligibility per region is recomputed from the registry, and the published
--     Continents challenges built on the old Asia & Oceania and Americas pools are archived (kept for history).

alter type public.continent_group rename value 'asia_oceania' to 'asia';
alter type public.continent_group rename value 'americas' to 'americas_oceania';

update public.countries set continent = 'americas_oceania'
where continent = 'asia'
  and id in ('AUS', 'FJI', 'FSM', 'KIR', 'MHL', 'NRU', 'NZL', 'PLW', 'PNG', 'SLB', 'TON', 'TUV', 'VUT', 'WSM');

update public.game_config set value = '80'::jsonb, description = 'Starting points for World Daily challenges (fixed)'
  where key = 'world_mistake_budget';
insert into public.game_config (key, value, is_public, description) values
  ('continent_mistake_budget', '25'::jsonb, true, 'Starting points for every Continents Mode region (fixed)')
on conflict (key) do update set value = excluded.value, description = excluded.description;
update public.game_config set description = 'No longer used: every Continents region starts with continent_mistake_budget'
  where key = 'continent_points_divisor';

create or replace function public.mode_budget(p_mode public.game_mode)
returns int language sql stable security definer set search_path = public, pg_temp as $fn$
  select case when p_mode = 'world' then public.cfg_int('world_mistake_budget', 80) else public.cfg_int('continent_mistake_budget', 25) end
$fn$;

-- Same signature as before (start_continent_attempt and question_eligibility call it); now one fixed value.
create or replace function public.continent_starting_points(p_continent public.continent_group)
returns int language sql stable security definer set search_path = public, pg_temp as $fn$
  select public.mode_budget('continent')
$fn$;

create or replace function public.starting_points_info()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $fn$
  select jsonb_build_object(
    'world', public.mode_budget('world'),
    'continents', (select jsonb_object_agg(c, public.continent_starting_points(c)) from unnest(enum_range(null::public.continent_group)) c))
$fn$;

-- Region eligibility follows the new regions and the new 25-point round cap. Curated final-round regions
-- are kept only where the question still has enough matches in that region.
update public.questions q set
  eligible_continents = e.continents,
  final_continents = coalesce((select array_agg(x order by x) from unnest(q.final_continents) x where x = any (e.final_continents_possible)), '{}')
from public.question_versions v
cross join lateral public.question_eligibility(v.matching_country_ids) e
where v.question_id = q.id and v.version = q.current_version
  and (q.eligible_continents is distinct from e.continents
       or not (q.final_continents <@ e.final_continents_possible));

-- Their country pools no longer match the regions. Running attempts finish normally; new games use new challenges.
update public.challenges set status = 'archived'
where mode = 'continent' and continent in ('asia', 'americas_oceania') and status in ('published', 'validated');
