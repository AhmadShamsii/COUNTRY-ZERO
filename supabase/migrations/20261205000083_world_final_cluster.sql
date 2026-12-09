-- Ahmad 2026-12-05: the last World round must be genuinely hard. The countries left for the final question must be one
-- confusable cluster, never e.g. Bangladesh left with seven European countries. World final pools must:
--   1. be all from the hidden country's zone (Europe, Africa, Asia, the Americas or Oceania, by countries.area), and
--   2. give every country in the pool (the hidden one included) at least one other country of its own area.
-- Same rule as worldFinalScattered() in src/lib/engine/areas.ts. compute_challenge refuses a World puzzle that breaks it
-- ('final_pool_scattered'). Future World days after 2026-12-06 whose puzzle breaks it are cleared and the puzzle is
-- archived; scripts/live-puzzles.ts then builds new World puzzles and schedules them. Idempotent.

create or replace function public.area_zone(p_area text)
returns text language sql immutable set search_path = public, pg_temp as $fn$
  select case
    when p_area in ('north_europe', 'west_europe', 'south_europe', 'east_europe') then 'europe'
    when p_area in ('north_africa', 'west_africa', 'central_africa', 'east_africa', 'southern_africa') then 'africa'
    when p_area in ('west_asia', 'south_asia', 'southeast_asia', 'central_east_asia') then 'asia'
    when p_area in ('caribbean', 'north_central_america', 'south_america') then 'americas'
    when p_area = 'oceania' then 'oceania'
  end
$fn$;

create or replace function public.world_final_scattered(p_pool text[], p_hidden text)
returns boolean language sql stable set search_path = public, pg_temp as $fn$
  with pool as (select c.id, c.area, public.area_zone(c.area) zone from unnest(p_pool) u(id) left join public.countries c on c.id = u.id),
       h as (select zone from pool where id = p_hidden)
  select not exists (select 1 from h where zone is not null)
      or exists (select 1 from pool, h where pool.zone is distinct from h.zone)
      or exists (select 1 from pool group by area having count(*) < 2)
$fn$;
revoke all on function public.world_final_scattered(text[], text) from public, anon, authenticated;

do $$
declare d text; o text;
begin
  d := pg_get_functiondef('public.compute_challenge(game_mode, continent_group, text, uuid[])'::regprocedure);
  if position('final_pool_scattered' in d) = 0 then
    o := d;
    d := replace(d, $x$        v_errors := array_append(v_errors, 'final_hidden_stands_out');
      end if;$x$,
      $x$        v_errors := array_append(v_errors, 'final_hidden_stands_out');
      end if;
      -- World: the final pool must be one confusable cluster (migration 083).
      if p_mode = 'world' and public.world_final_scattered(v_active::text[], p_hidden) then
        v_errors := array_append(v_errors, 'final_pool_scattered');
      end if;$x$);
    if d = o then raise exception 'compute_challenge patch failed'; end if;
    execute d;
  end if;
end $$;

-- Clear future World days (after 2026-12-06, which stays as it is) whose final round breaks the rule.
with bad as (
  select s.schedule_date, c.id
  from public.schedule_slots s
  join public.challenges c on c.id = s.challenge_id
  join public.challenge_rounds r on r.challenge_id = c.id and r.round_no = c.round_count
  where c.mode = 'world' and s.schedule_date > date '2026-12-06'
    and coalesce((select d.status::text from public.schedule_days d where d.schedule_date = s.schedule_date), 'draft') <> 'published'
    and public.world_final_scattered(r.active_before::text[], c.hidden_country_id::text)
), gone as (
  delete from public.schedule_slots s using bad where s.schedule_date = bad.schedule_date returning bad.id
)
update public.challenges c set status = 'archived' from gone where c.id = gone.id;

-- Unscheduled World puzzles that break the rule are archived too, so nothing schedules them later.
update public.challenges c set status = 'archived'
from public.challenge_rounds r
where r.challenge_id = c.id and r.round_no = c.round_count and c.mode = 'world' and c.status in ('validated', 'published')
  and c.retired_at is null
  and not exists (select 1 from public.schedule_slots s join public.challenges x on x.id = s.challenge_id where coalesce(x.reused_from, x.id) = c.id)
  and public.world_final_scattered(r.active_before::text[], c.hidden_country_id::text);
