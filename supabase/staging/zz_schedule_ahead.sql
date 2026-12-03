-- Staging only (2026-12-03, Ahmad): schedule the rebuilt puzzles on the coming days, following the weekly plan
-- (daily_due: Monday Europe, Tuesday Africa, Wednesday Asia, Thursday the Americas & Oceania, Friday and Saturday a
-- mystery continent, Sunday World). Each puzzle is used once, oldest seed first; scheduling stops at the first day
-- with no puzzle left. Days that already have a puzzle are kept. Days stay drafts (editable in Admin) and publish
-- themselves when the day comes. Runs last (zz_). Idempotent.
do $$
declare
  v_day date := current_date + 1;
  v_due jsonb;
  v_pick uuid;
begin
  for i in 1..400 loop
    if not exists (select 1 from public.schedule_slots where schedule_date = v_day) then
      v_due := public.daily_due(v_day);
      select c.id into v_pick from public.challenges c
      where c.reused_from is null and c.retired_at is null and c.status in ('validated', 'published')
        and (c.seed like 'stg4-%' or c.seed like 'stg3-world-%')
        and c.mode::text = v_due ->> 'mode' and coalesce(c.continent::text, '') = coalesce(v_due ->> 'continent', '')
        and not exists (select 1 from public.schedule_slots s join public.challenges x on x.id = s.challenge_id where coalesce(x.reused_from, x.id) = c.id)
      order by length(c.seed), c.seed
      limit 1;
      exit when v_pick is null;
      perform public.set_schedule_internal(v_day, array[v_pick], 'Scheduled ahead (staging)', null);
      update public.challenges set status = 'published', published_at = coalesce(published_at, now()) where id = v_pick;
    end if;
    v_day := v_day + 1;
  end loop;
end $$;
