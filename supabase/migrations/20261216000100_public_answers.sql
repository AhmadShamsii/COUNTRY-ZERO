-- 100: public data for the /answers pages ("Kliminate answer today / yesterday").
--
-- A daily puzzle's answer (its hidden country and every round's clue and eliminated countries) is
-- returned only once that date is over everywhere on Earth: puzzles follow the player's local date,
-- and the last time zone (UTC-12) finishes a date at 12:00 UTC the next day. Until then the
-- function returns null, so the page cannot spoil a puzzle someone can still play as "today".
-- The /answers page itself warns that the puzzle stays playable in the 7-day archive.
create or replace function public.public_answer_days(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(d.schedule_date::text, public.puzzle_number(d.schedule_date) order by d.schedule_date), '{}'::jsonb)
  from public.schedule_days d
  where d.status = 'published'
    and d.schedule_date between p_from and p_to
    and p_to - p_from <= 62
    and now() >= ((d.schedule_date + 1)::timestamp + interval '12 hours') at time zone 'UTC';
$$;

create or replace function public.public_answer(p_date date)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'date', ss.schedule_date,
    'puzzle_no', public.puzzle_number(ss.schedule_date),
    'mode', c.mode,
    'continent', c.continent,
    'hidden', jsonb_build_object('name', h.name, 'iso2', lower(h.iso2)),
    'start_count', cardinality(c.initial_country_ids),
    'rounds', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'no', cr.round_no,
          's', qv.statement,
          'n', (select coalesce(jsonb_agg(x.name order by x.name), '[]'::jsonb) from public.countries x where x.id = any (cr.eliminated_ids))
        ) order by cr.round_no), '[]'::jsonb)
      from public.challenge_rounds cr
      join public.question_versions qv on qv.id = cr.question_version_id
      where cr.challenge_id = c.id)
  )
  from public.schedule_days d
  join public.schedule_slots ss on ss.schedule_date = d.schedule_date and ss.slot = 1
  join public.challenges c on c.id = ss.challenge_id
  join public.countries h on h.id = c.hidden_country_id
  where d.schedule_date = p_date
    and d.status = 'published'
    and now() >= ((p_date + 1)::timestamp + interval '12 hours') at time zone 'UTC';
$$;

revoke all on function public.public_answer_days(date, date) from public;
revoke all on function public.public_answer(date) from public;
grant execute on function public.public_answer_days(date, date) to anon, authenticated;
grant execute on function public.public_answer(date) to anon, authenticated;
