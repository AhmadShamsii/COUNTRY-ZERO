-- Ahmad 2026-12-04 (live): Continents games start with 30 points and World games with 80 (were 25 and 100).
-- Games already started keep the points stored on them. Daily puzzle #1 is Friday 4 December 2026; earlier days
-- have no number. Idempotent.

update public.game_config set value = '80'::jsonb where key = 'world_mistake_budget' and value is distinct from '80'::jsonb;
update public.game_config set value = '30'::jsonb where key = 'continent_mistake_budget' and value is distinct from '30'::jsonb;
update public.game_config set value = '"2026-12-04"'::jsonb where key = 'puzzle_epoch' and value is distinct from '"2026-12-04"'::jsonb;

create or replace function public.puzzle_number(p_date date)
returns int language sql stable set search_path = public, pg_temp as $$
  select case when p_date is null then null
    else nullif(greatest((p_date - coalesce((select (value #>> '{}')::date from public.game_config where key = 'puzzle_epoch'), date '2026-12-04')) + 1, 0), 0) end
$$;
