-- Go-live (Ahmad 2026-12-03): Sunday's daily puzzle is World on live too, and schedule_ahead_internal schedules
-- saved puzzles on the coming days by the weekly plan (used by scripts/live-puzzles.ts). Idempotent.

update public.game_config set value = '"world"'::jsonb where key = 'sunday_mode' and value is distinct from '"world"'::jsonb;

/**
 * Schedules unused, published puzzles whose seed matches p_seed_like on the coming days (from tomorrow, up to 180
 * days), following daily_due. Each puzzle once, oldest seed first; days that already have a puzzle are kept; a day
 * with nothing left is skipped (the daily job fills it). Days stay drafts and publish themselves on the day.
 * Returns {scheduled, last, gaps}: new days, the last scheduled date, and empty days up to that date.
 */
create or replace function public.schedule_ahead_internal(p_seed_like text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_day date := current_date + 1;
  v_due jsonb;
  v_pick uuid;
  v_new int := 0;
  v_last date;
begin
  for i in 1..180 loop
    if not exists (select 1 from public.schedule_slots where schedule_date = v_day)
       and coalesce((select status::text from public.schedule_days where schedule_date = v_day), 'draft') <> 'published' then
      v_due := public.daily_due(v_day);
      select c.id into v_pick from public.challenges c
      where c.reused_from is null and c.retired_at is null and c.status in ('validated', 'published') and c.seed like p_seed_like
        and c.mode::text = v_due ->> 'mode' and coalesce(c.continent::text, '') = coalesce(v_due ->> 'continent', '')
        and not exists (select 1 from public.schedule_slots s join public.challenges x on x.id = s.challenge_id where coalesce(x.reused_from, x.id) = c.id)
      order by length(c.seed), c.seed
      limit 1;
      if v_pick is not null then
        perform public.set_schedule_internal(v_day, array[v_pick], 'Scheduled ahead at go-live', null);
        v_new := v_new + 1;
      end if;
    end if;
    if exists (select 1 from public.schedule_slots where schedule_date = v_day) then v_last := v_day; end if;
    v_day := v_day + 1;
  end loop;
  return jsonb_build_object('scheduled', v_new, 'last', v_last,
    'gaps', (select count(*) from generate_series(current_date + 1, coalesce(v_last, current_date), interval '1 day') d
             where not exists (select 1 from public.schedule_slots s where s.schedule_date = d::date)));
end $fn$;
revoke all on function public.schedule_ahead_internal(text) from public, anon, authenticated;
