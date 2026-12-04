-- Admin dashboard for the reworked game (Ahmad 2026-12-04): one row per daily puzzle (#, continent or World,
-- players, wins, accuracy), plays split by the new kinds (daily World, daily Continents, archive practice, older
-- formats), and daily reminders: how many players have them on and by which channel, plus a per-player map for the
-- player lists. Test and admin accounts are left out as on the rest of the dashboard. Idempotent.
create or replace function public.admin_daily_stats(p_from date, p_to date, p_tz text default 'UTC')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_from timestamptz; v_to timestamptz; v_res jsonb;
begin
  perform public.require_admin();
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'range_invalid'; end if;
  v_from := p_from::timestamp at time zone p_tz;
  v_to := (p_to + 1)::timestamp at time zone p_tz;

  with aud as (select user_id from public.admin_audience() where excluded is null),
  att as (
    select t.*, c.mode cmode from public.attempts t join aud a on a.user_id = t.user_id
    left join public.challenges c on c.id = t.challenge_id
    where t.started_at >= v_from and t.started_at < v_to),
  datt as (
    select t.* from public.attempts t join aud a on a.user_id = t.user_id
    -- Only the one-puzzle-a-day format (puzzle #1 onwards); older days had up to three daily puzzles.
    where t.kind = 'daily' and not t.is_recovery and t.schedule_date between p_from and p_to
      and public.puzzle_number(t.schedule_date) is not null),
  rem as (
    select p.user_id, p.remind_daily on_,
      exists (select 1 from auth.users u where u.id = p.user_id and u.email is not null and not coalesce(u.is_anonymous, false)) has_email,
      (select count(*) from public.push_subscriptions s where s.user_id = p.user_id)::int push
    from public.profiles p join aud a on a.user_id = p.user_id)
  select jsonb_build_object(
    'modes', (select coalesce(jsonb_agg(x order by x.games desc), '[]') from (
        select case when is_recovery then 'archive'
                    when kind = 'daily' and public.puzzle_number(schedule_date) is null then 'old_daily'
                    when kind = 'daily' and cmode = 'world' then 'daily_world'
                    when kind = 'daily' and cmode = 'continent' then 'daily_continent'
                    else 'old_' || kind end mode,
          count(*) games, count(distinct user_id) players, count(*) filter (where status = 'won') won,
          count(*) filter (where status <> 'in_progress') finished
        from att group by 1) x),
    'days', (select coalesce(jsonb_agg(x order by x.date desc), '[]') from (
        select d.schedule_date date, public.puzzle_number(d.schedule_date) puzzle_no, public.daily_due(d.schedule_date) due,
          count(distinct d.user_id) players, count(*) filter (where d.status <> 'in_progress') finished,
          count(*) filter (where d.status = 'won') won,
          round(100.0 * sum(d.correct_count) filter (where d.status <> 'in_progress')
            / nullif(sum(d.correct_count + d.missed_count + d.incorrect_count) filter (where d.status <> 'in_progress'), 0)) accuracy
        from datt d group by d.schedule_date) x),
    'reminders', (select jsonb_build_object(
        'on', count(*) filter (where on_),
        'email_only', count(*) filter (where on_ and has_email and push = 0),
        'push_only', count(*) filter (where on_ and push > 0 and not has_email),
        'both', count(*) filter (where on_ and push > 0 and has_email),
        'browsers', coalesce(sum(push) filter (where on_), 0)) from rem),
    'players', (select coalesce(jsonb_object_agg(user_id, jsonb_build_object('on', on_, 'email', on_ and has_email, 'push', case when on_ then push else 0 end)), '{}')
        from rem where on_)
  ) into v_res;
  return v_res;
end $$;
revoke all on function public.admin_daily_stats(date, date, text) from public, anon;
grant execute on function public.admin_daily_stats(date, date, text) to authenticated;

-- Overview: the next 14 days (puzzle number, which challenge is due, whether a puzzle is scheduled) and how far
-- ahead puzzles are scheduled. One puzzle a day replaces the old three slots.
create or replace function public.admin_upcoming_days(p_today date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.require_admin();
  return jsonb_build_object(
    'days', (select coalesce(jsonb_agg(jsonb_build_object(
        'date', g.d, 'puzzle_no', public.puzzle_number(g.d), 'due', public.daily_due(g.d),
        'status', sd.status,
        'scheduled', exists (select 1 from public.schedule_slots s where s.schedule_date = g.d)) order by g.d), '[]')
      from (select x::date d from generate_series(p_today, p_today + 13, interval '1 day') x) g
      left join public.schedule_days sd on sd.schedule_date = g.d),
    'scheduled_ahead', (select count(distinct s.schedule_date) from public.schedule_slots s where s.schedule_date >= p_today),
    'last_scheduled', (select max(s.schedule_date) from public.schedule_slots s),
    'gaps', (select count(*) from generate_series(p_today, coalesce((select max(schedule_date) from public.schedule_slots), p_today), interval '1 day') x(d)
             where not exists (select 1 from public.schedule_slots s where s.schedule_date = x.d::date)));
end $$;
revoke all on function public.admin_upcoming_days(date) from public, anon;
grant execute on function public.admin_upcoming_days(date) to authenticated;
