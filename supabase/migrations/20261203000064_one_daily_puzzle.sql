-- Kliminate rework, Phase 3 (2026-12-03): one daily puzzle with a weekly continent schedule.
--   * One puzzle per day. Monday Europe, Tuesday Africa, Wednesday Asia, Thursday the Americas & Oceania, Friday and
--     Saturday a mystery continent (seeded by the week, never the same twice in a row), Sunday World
--     (game_config sunday_mode = 'world') or a third mystery continent (sunday_mode = 'mystery').
--   * Puzzle numbers count from game_config puzzle_epoch (#1 on that date). On live it is one week before launch.
--   * A day nobody scheduled picks a puzzle by itself the first time a player opens Home (ensure_today).
--   * Streaks count one won daily puzzle per day, played on its own day (archive replays don't extend a streak).
-- Idempotent: functions are replaced, config rows only inserted when missing.

insert into public.game_config (key, value, is_public, description) values
  ('puzzle_epoch', to_jsonb((current_date - 7)::text), true, 'Date of daily puzzle #1 (one week before launch)'),
  ('sunday_mode', '"mystery"', true, 'Sunday daily puzzle: world or mystery (a third mystery continent)')
on conflict (key) do nothing;

create or replace function public.puzzle_number(p_date date)
returns int language sql stable set search_path = public, pg_temp as $$
  select case when p_date is null then null
    else (p_date - coalesce((select (value #>> '{}')::date from public.game_config where key = 'puzzle_epoch'), date '2026-11-21')) + 1 end
$$;

-- Which puzzle is due on a date: {mode, continent, mystery}.
create or replace function public.daily_due(p_date date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_conts text[] := array['europe', 'africa', 'asia', 'americas_oceania'];
  v_dow int := extract(isodow from p_date);
  v_seed bigint := abs(hashtext('kliminate-week:' || to_char(date_trunc('week', p_date), 'IYYY-IW'))::bigint);
  v_fri int := (v_seed % 4)::int;
  v_sat int := ((v_seed % 4) + 1 + (v_seed / 4) % 3)::int % 4;
  v_rest int[];
begin
  if v_dow between 1 and 4 then return jsonb_build_object('mode', 'continent', 'continent', v_conts[v_dow], 'mystery', false); end if;
  if v_dow = 5 then return jsonb_build_object('mode', 'continent', 'continent', v_conts[v_fri + 1], 'mystery', true); end if;
  if v_dow = 6 then return jsonb_build_object('mode', 'continent', 'continent', v_conts[v_sat + 1], 'mystery', true); end if;
  if coalesce((select value #>> '{}' from public.game_config where key = 'sunday_mode'), 'mystery') = 'world' then
    return jsonb_build_object('mode', 'world', 'continent', null, 'mystery', false);
  end if;
  v_rest := array(select i from generate_series(0, 3) i where i <> v_fri and i <> v_sat order by i);
  return jsonb_build_object('mode', 'continent', 'continent', v_conts[v_rest[1 + ((v_seed / 12) % 2)::int] + 1], 'mystery', true);
end $fn$;
grant execute on function public.daily_due(date) to anon, authenticated;

-- Admin schedule overview: what is due and what is scheduled, with a mismatch flag.
create or replace function public.admin_schedule_due(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  if p_to < p_from or p_to - p_from > 120 then raise exception 'range_invalid'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('date', d, 'puzzle_no', public.puzzle_number(d), 'due', public.daily_due(d),
      'scheduled', (select jsonb_build_object('challenge_id', c.id, 'mode', c.mode, 'continent', c.continent, 'status', sd.status)
                    from public.schedule_slots s join public.schedule_days sd using (schedule_date) join public.challenges c on c.id = s.challenge_id
                    where s.schedule_date = d and s.slot = 1),
      'mismatch', exists (select 1 from public.schedule_slots s join public.challenges c on c.id = s.challenge_id
                          where s.schedule_date = d and (c.mode::text <> public.daily_due(d) ->> 'mode'
                            or coalesce(c.continent::text, '') <> coalesce(public.daily_due(d) ->> 'continent', ''))))
      order by d)
    from (select g::date d from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g) dd), '[]');
end $fn$;

-- Scheduling body shared by the admin page and the automatic pick. One challenge per day.
create or replace function public.set_schedule_internal(p_date date, p_challenge_ids uuid[], p_notes text, p_actor uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_day public.schedule_days;
  v_root uuid;
  v_id uuid;
begin
  if cardinality(p_challenge_ids) > 1 then raise exception 'one_challenge_per_day'; end if;
  select * into v_day from public.schedule_days where schedule_date = p_date for update;
  if v_day.status = 'published' then raise exception 'schedule_published'; end if;
  if exists (select 1 from unnest(p_challenge_ids) x left join public.challenges c on c.id = x where c.id is null or c.status = 'archived') then
    raise exception 'challenge_invalid';
  end if;
  if cardinality(p_challenge_ids) = 1 then
    select coalesce(c.reused_from, c.id) into v_root from public.challenges c where c.id = p_challenge_ids[1];
    -- 1. Already on this date (the original or a copy). 2. The original is free. 3. A spare copy. 4. A new copy.
    select s.challenge_id into v_id from public.schedule_slots s join public.challenges c on c.id = s.challenge_id
    where s.schedule_date = p_date and coalesce(c.reused_from, c.id) = v_root limit 1;
    if v_id is null and not exists (select 1 from public.schedule_slots s where s.challenge_id = v_root) then v_id := v_root; end if;
    if v_id is null then
      select c.id into v_id from public.challenges c
      where c.reused_from = v_root and c.status <> 'archived' and not exists (select 1 from public.schedule_slots s where s.challenge_id = c.id)
      order by c.created_at limit 1;
    end if;
    if v_id is null then
      insert into public.challenges (mode, continent, hidden_country_id, initial_country_ids, round_count, status, seed, generator_version, score, report, created_by, reused_from)
      select mode, continent, hidden_country_id, initial_country_ids, round_count, 'validated', seed, generator_version, score, report, p_actor, id
      from public.challenges where id = v_root
      returning id into v_id;
      insert into public.challenge_rounds (challenge_id, round_no, question_version_id, active_before, eliminated_ids)
      select v_id, round_no, question_version_id, active_before, eliminated_ids from public.challenge_rounds where challenge_id = v_root;
    end if;
  end if;
  insert into public.schedule_days (schedule_date, notes) values (p_date, coalesce(p_notes, ''))
  on conflict (schedule_date) do update set notes = excluded.notes, updated_at = now();
  delete from public.schedule_slots where schedule_date = p_date;
  if v_id is not null then insert into public.schedule_slots (schedule_date, slot, challenge_id) values (p_date, 1, v_id); end if;
end $fn$;
revoke execute on function public.set_schedule_internal(date, uuid[], text, uuid) from public, anon, authenticated;

create or replace function public.admin_set_schedule(p_date date, p_challenge_ids uuid[], p_notes text default '')
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  perform public.set_schedule_internal(p_date, p_challenge_ids, p_notes, auth.uid());
end $fn$;

-- An empty day picks its own puzzle: a draft with a challenge is published as it is; otherwise the due mode and
-- continent's least-scheduled challenge is used (new ones first), copied when it already ran on another day.
create or replace function public.ensure_daily(p_date date)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_due jsonb := public.daily_due(p_date);
  v_day public.schedule_days;
  v_pick uuid;
begin
  perform pg_advisory_xact_lock(hashtext('ensure_daily:' || p_date));
  select * into v_day from public.schedule_days where schedule_date = p_date;
  if v_day.status = 'published' then return false; end if;
  if v_day.schedule_date is null or not exists (select 1 from public.schedule_slots where schedule_date = p_date) then
    select c.id into v_pick from public.challenges c
    where c.reused_from is null and c.status in ('validated', 'published')
      and c.mode::text = v_due ->> 'mode' and coalesce(c.continent::text, '') = coalesce(v_due ->> 'continent', '')
    order by (select count(*) from public.schedule_slots s join public.challenges x on x.id = s.challenge_id where coalesce(x.reused_from, x.id) = c.id),
      c.created_at desc
    limit 1;
    if v_pick is null then return false; end if;
    perform public.set_schedule_internal(p_date, array[v_pick], 'Picked automatically (nothing was scheduled)', null);
  end if;
  perform public.publish_schedule_internal(p_date);
  return true;
end $fn$;
revoke execute on function public.ensure_daily(date) from public, anon, authenticated;

-- Called by Home before it loads: makes sure the player's today has a puzzle.
create or replace function public.ensure_today()
returns boolean language plpgsql security definer set search_path = public, pg_temp as $fn$
declare v_user uuid := public.require_user();
begin
  return public.ensure_daily(public.player_today(v_user));
end $fn$;
grant execute on function public.ensure_today() to authenticated;

-- Streak: one won daily puzzle per day, played on its own day.
create or replace function public.player_streak(p_user uuid)
returns integer language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_streak int := 0;
  v_d date := public.player_today(p_user);
  v_frozen date[] := '{}';
begin
  if not exists (select 1 from public.attempts where user_id = p_user and kind = 'daily' and schedule_date = v_d and status = 'won' and not is_recovery) then v_d := v_d - 1; end if;
  loop
    if exists (select 1 from public.attempts where user_id = p_user and kind = 'daily' and schedule_date = v_d and status = 'won' and not is_recovery) then
      v_streak := v_streak + 1;
    elsif not (date_trunc('week', v_d)::date = any (v_frozen))
      and exists (select 1 from public.attempts where user_id = p_user and kind = 'daily' and schedule_date = v_d - 1 and status = 'won' and not is_recovery) then
      v_frozen := v_frozen || date_trunc('week', v_d)::date;
    else
      exit;
    end if;
    v_d := v_d - 1;
  end loop;
  return v_streak;
end $fn$;

-- Patch the read functions: puzzle number and due puzzle in Home, Day, Calendar and the attempt view; get_my_stats
-- uses the same streak rule as player_streak.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.get_home()'::regprocedure);
  if position('''puzzle_no''' in d) = 0 then
    d := replace(d, $x$'round_count', c.round_count, 'initial_count', cardinality(c.initial_country_ids),
      'attempt_status'$x$, $x$'round_count', c.round_count, 'initial_count', cardinality(c.initial_country_ids),
      'puzzle_no', public.puzzle_number(s.schedule_date), 'mystery', coalesce((public.daily_due(s.schedule_date) ->> 'mystery')::boolean, false),
      'attempt_status'$x$);
    d := replace(d, $x$'budgets', public.starting_points_info());$x$,
      $x$'budgets', public.starting_points_info(), 'puzzle_no', public.puzzle_number(v_today), 'due', public.daily_due(v_today));$x$);
    if position('''puzzle_no''' in d) = 0 then raise exception 'get_home patch failed'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('public.get_day(date)'::regprocedure);
  if position('''puzzle_no''' in d) = 0 then
    d := replace(d, $x$return jsonb_build_object('date', p_date, 'today', v_today, 'published', true,$x$,
      $x$return jsonb_build_object('date', p_date, 'today', v_today, 'published', true, 'puzzle_no', public.puzzle_number(p_date), 'due', public.daily_due(p_date),$x$);
    if position('''puzzle_no''' in d) = 0 then raise exception 'get_day patch failed'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('public.get_calendar(date,date)'::regprocedure);
  if position('''puzzle_no''' in d) = 0 then
    d := replace(d, $x$jsonb_build_object('date', d.schedule_date, 'challenge_count'$x$,
      $x$jsonb_build_object('date', d.schedule_date, 'puzzle_no', public.puzzle_number(d.schedule_date),
        'mode', (select c.mode from public.schedule_slots s join public.challenges c on c.id = s.challenge_id where s.schedule_date = d.schedule_date and s.slot = 1),
        'continent', (select c.continent from public.schedule_slots s join public.challenges c on c.id = s.challenge_id where s.schedule_date = d.schedule_date and s.slot = 1),
        'challenge_count'$x$);
    if position('''puzzle_no''' in d) = 0 then raise exception 'get_calendar patch failed'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('public.attempt_view(uuid)'::regprocedure);
  if position('''puzzle_no''' in d) = 0 then
    d := replace(d, $x$'last_slot', coalesce(public.last_slot_of(v_a.schedule_date), 0),$x$,
      $x$'last_slot', coalesce(public.last_slot_of(v_a.schedule_date), 0), 'puzzle_no', public.puzzle_number(v_a.schedule_date),
      'mystery', coalesce(v_a.kind = 'daily' and (public.daily_due(v_a.schedule_date) ->> 'mystery')::boolean, false),$x$);
    if position('''puzzle_no''' in d) = 0 then raise exception 'attempt_view patch failed'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('public.get_my_stats()'::regprocedure);
  if position('not is_recovery' in d) = 0 then
    d := replace(d, $x$and schedule_date = v_d and status = 'won') then v_d := v_d - 1;$x$, $x$and schedule_date = v_d and status = 'won' and not is_recovery) then v_d := v_d - 1;$x$);
    d := replace(d, $x$and schedule_date = v_d and status = 'won') then
      v_streak$x$, $x$and schedule_date = v_d and status = 'won' and not is_recovery) then
      v_streak$x$);
    d := replace(d, $x$and schedule_date = v_d - 1 and status = 'won') then$x$, $x$and schedule_date = v_d - 1 and status = 'won' and not is_recovery) then$x$);
    execute d;
  end if;
end $$;

-- Achievements: "three daily wins on one day" no longer exists. Triple Triumph is now a daily win on all four
-- continents; Triple Crown is 30 daily wins.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.achievement_metrics(uuid)'::regprocedure);
  if position('''daily_regions''' in d) = 0 then
    d := replace(d, $x$'days_played',$x$, $x$'daily_wins', count(*) filter (where kind = 'daily' and status = 'won'),
    'daily_regions', count(distinct continent) filter (where kind = 'daily' and status = 'won' and mode = 'continent'),
    'days_played',$x$);
    if position('''daily_regions''' in d) = 0 then raise exception 'achievement_metrics patch failed'; end if;
    execute d;
  end if;
end $$;
update public.achievements set metric = 'daily_regions', target = 4 where id = 'triple_triumph' and metric is distinct from 'daily_regions';
update public.achievements set metric = 'daily_wins', target = 30 where id = 'triple_crown' and metric is distinct from 'daily_wins';
