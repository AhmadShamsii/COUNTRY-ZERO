-- Admin dashboard v2: every section filtered by an explicit date range, plus launch/marketing stats
-- (new vs returning, day-1/day-7 retention, funnel, drop-off by round, traffic sources, key events).
-- Admin-only. The older admin_insights(int, text) stays for already-loaded pages.
create or replace function public.admin_insights_range(p_from date, p_to date, p_tz text default 'UTC')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_tz text := case when public.valid_timezone(p_tz) then p_tz else 'UTC' end;
  v_today date;
  v_from date;
  v_to date;
begin
  perform public.require_admin();
  v_today := (now() at time zone v_tz)::date;
  v_to := least(coalesce(p_to, v_today), v_today);
  v_from := greatest(coalesce(p_from, v_to - 29), v_to - 365);
  if v_from > v_to then v_from := v_to; end if;
  return (
    with admins as (select user_id from public.user_roles where role = 'admin'),
    a_all as (
      select a.user_id, a.status, a.started_at, a.completion_ms, a.challenge_id, a.schedule_date, a.slot, a.current_round, a.round_count,
        c.continent::text as continent, case when a.kind = 'continent' then 'continent' else 'world' end as mode,
        (a.started_at at time zone v_tz)::date as d,
        case when a.status = 'in_progress' then null when a.correct_count + a.missed_count + a.incorrect_count = 0 then 1
          else a.correct_count::numeric / (a.correct_count + a.missed_count + a.incorrect_count) end as acc,
        coalesce(u.is_anonymous, false) as guest
      from public.attempts a join public.challenges c on c.id = a.challenge_id left join auth.users u on u.id = a.user_id
      where a.user_id not in (select user_id from admins)
    ),
    first_game as (select user_id, min(d) f from a_all group by user_id),
    a as (select * from a_all where d between v_from and v_to),
    acc_new as (
      select pr.user_id, coalesce(u.is_anonymous, false) guest
      from public.profiles pr left join auth.users u on u.id = pr.user_id
      where pr.user_id not in (select user_id from admins) and (pr.created_at at time zone v_tz)::date between v_from and v_to
    ),
    ev as (
      select e.event, e.props, coalesce(e.user_id::text, e.anon_id) who, (e.created_at at time zone v_tz)::date d
      from public.analytics_events e
      where (e.created_at at time zone v_tz)::date between v_from and v_to
        and (e.user_id is null or e.user_id not in (select user_id from admins))
    ),
    per_player as (
      select a.user_id, bool_or(guest) guest, count(*) games, count(distinct d) days_played,
        count(*) filter (where status = 'won') wins, count(*) filter (where status = 'lost') losses, avg(acc) acc, max(started_at) last_played,
        min(fg.f) f
      from a join first_game fg using (user_id) group by a.user_id
    ),
    cohort as (select user_id, f from first_game where f between v_from and v_to)
    select jsonb_build_object(
      'tz', v_tz, 'today', v_today, 'from', v_from, 'to', v_to, 'days', v_to - v_from + 1,
      'snapshot', jsonb_build_object(
        'active_today', (select count(distinct user_id) from a_all where d = v_today),
        'games_today', (select count(*) from a_all where d = v_today),
        'new_today', (select count(*) from first_game where f = v_today),
        'visitors_today', (select count(distinct coalesce(e.user_id::text, e.anon_id)) from public.analytics_events e
          where e.event = 'landing_viewed' and (e.created_at at time zone v_tz)::date = v_today)),
      'players', jsonb_build_object(
        'total', (select count(*) from per_player),
        'registered', (select count(*) from per_player where not guest),
        'guests', (select count(*) from per_player where guest),
        'new', (select count(*) from per_player where f >= v_from),
        'returning', (select count(*) from per_player where f < v_from),
        'repeat', (select count(*) from per_player where days_played >= 2),
        'repeat_rate', (select round(avg(case when days_played >= 2 then 1 else 0 end)::numeric, 3) from per_player),
        'avg_games', (select round(avg(games), 1) from per_player),
        'avg_daily_active', (select round(avg(n), 1) from (select s.day, (select count(distinct user_id) from a where a.d = s.day) n
          from generate_series(v_from, v_to, interval '1 day') s(day)) x)),
      'retention', jsonb_build_object(
        'd1_eligible', (select count(*) from cohort where f + 1 <= v_today),
        'd1', (select count(*) from cohort c where f + 1 <= v_today and exists (select 1 from a_all x where x.user_id = c.user_id and x.d = c.f + 1)),
        'd7_eligible', (select count(*) from cohort where f + 7 <= v_today),
        'd7', (select count(*) from cohort c where f + 7 <= v_today and exists (select 1 from a_all x where x.user_id = c.user_id and x.d between c.f + 1 and c.f + 7)),
        'came_back', (select count(*) from cohort c where exists (select 1 from a_all x where x.user_id = c.user_id and x.d > c.f))),
      'funnel', jsonb_build_object(
        'visitors', (select count(distinct who) from ev where event = 'landing_viewed'),
        'accounts', (select count(*) from acc_new),
        'played', (select count(*) from acc_new n where exists (select 1 from a_all x where x.user_id = n.user_id)),
        'finished', (select count(*) from acc_new n where exists (select 1 from a_all x where x.user_id = n.user_id and x.status <> 'in_progress')),
        'won', (select count(*) from acc_new n where exists (select 1 from a_all x where x.user_id = n.user_id and x.status = 'won')),
        'returned', (select count(*) from acc_new n where (select count(distinct d) from a_all x where x.user_id = n.user_id) >= 2),
        'registered', (select count(*) from acc_new where not guest),
        'guest_upgrades', (select count(*) from ev where event = 'guest_claimed')),
      'games', jsonb_build_object(
        'total', (select count(*) from a),
        'finished', (select count(*) from a where status <> 'in_progress'),
        'won', (select count(*) from a where status = 'won'),
        'lost', (select count(*) from a where status = 'lost'),
        'in_progress', (select count(*) from a where status = 'in_progress'),
        'abandoned', (select count(*) from a where status = 'in_progress' and started_at < now() - interval '1 hour'),
        'completion_rate', (select round(avg(case when status <> 'in_progress' then 1 else 0 end)::numeric, 3) from a),
        'win_rate', (select round(avg(case when status = 'won' then 1 else 0 end)::numeric, 3) from a where status <> 'in_progress'),
        'avg_accuracy', (select round(avg(acc), 3) from a),
        'median_minutes', (select round((percentile_cont(0.5) within group (order by completion_ms) / 60000.0)::numeric, 1) from a where completion_ms is not null and status <> 'in_progress')),
      'modes', (select jsonb_object_agg(m.mode, jsonb_build_object(
          'games', (select count(*) from a where a.mode = m.mode),
          'players', (select count(distinct user_id) from a where a.mode = m.mode),
          'repeat_players', (select count(*) from (select user_id from a where a.mode = m.mode group by user_id having count(distinct d) >= 2) r),
          'won', (select count(*) from a where a.mode = m.mode and status = 'won'),
          'lost', (select count(*) from a where a.mode = m.mode and status = 'lost'),
          'in_progress', (select count(*) from a where a.mode = m.mode and status = 'in_progress'),
          'win_rate', (select round(avg(case when status = 'won' then 1 else 0 end)::numeric, 3) from a where a.mode = m.mode and status <> 'in_progress'),
          'accuracy', (select round(avg(acc), 3) from a where a.mode = m.mode),
          'median_minutes', (select round((percentile_cont(0.5) within group (order by completion_ms) / 60000.0)::numeric, 1) from a where a.mode = m.mode and completion_ms is not null and status <> 'in_progress')))
        from (values ('world'), ('continent')) m(mode)),
      'daily', (select jsonb_agg(jsonb_build_object('day', s.day,
            'new', (select count(*) from first_game where f = s.day),
            'returning', (select count(distinct a.user_id) from a join first_game fg using (user_id) where a.d = s.day and fg.f < s.day),
            'games', (select count(*) from a where a.d = s.day),
            'won', (select count(*) from a where a.d = s.day and status = 'won'),
            'visitors', (select count(distinct who) from ev where ev.d = s.day and event = 'landing_viewed')) order by s.day)
        from (select generate_series(v_from, v_to, interval '1 day')::date as day) s),
      'dropoff', (select coalesce(jsonb_agg(jsonb_build_object('round', r, 'unfinished', u, 'lost', l) order by r), '[]') from (
          select current_round r, count(*) filter (where status = 'in_progress' and started_at < now() - interval '1 hour') u,
            count(*) filter (where status = 'lost') l
          from a where status <> 'won' group by current_round) x where u + l > 0),
      'sources', (select coalesce(jsonb_agg(jsonb_build_object('source', s, 'visitors', n) order by n desc), '[]') from (
          select coalesce(nullif(props ->> 'source', ''), nullif(props ->> 'referrer', ''), 'direct / unknown') s, count(distinct who) n
          from ev where event = 'landing_viewed' group by 1 order by 2 desc limit 10) x),
      'events', (select coalesce(jsonb_object_agg(event, n), '{}') from (select event, count(*) n from ev group by event) x),
      'loyalty', (select coalesce(jsonb_agg(jsonb_build_object('bucket', b, 'players', n) order by o), '[]') from (
          select case when days_played = 1 then '1 day' when days_played <= 3 then '2–3 days' when days_played <= 7 then '4–7 days' else '8+ days' end b,
            min(days_played) o, count(*) n from per_player group by 1) l),
      'hours', (select jsonb_agg(jsonb_build_object('hour', h, 'games', (select count(*) from a where extract(hour from started_at at time zone v_tz) = h)) order by h)
        from generate_series(0, 23) h),
      'top_players', (select coalesce(jsonb_agg(row_to_json(t)), '[]') from (
          select pr.display_name, left(pp.user_id::text, 8) as user_ref, pp.guest, pp.games, pp.days_played, pp.wins, pp.losses,
            round(pp.acc, 3) as accuracy, pp.last_played, pp.f as first_played
          from per_player pp join public.profiles pr on pr.user_id = pp.user_id
          order by pp.games desc, pp.last_played desc limit 15) t),
      'challenges', (select coalesce(jsonb_agg(row_to_json(t) order by t.mode desc, t.games desc), '[]') from (
          select mode, case when mode = 'world' then null else continent end as continent,
            case when mode = 'world' then min(schedule_date) end as day, case when mode = 'world' then min(slot) end as slot,
            count(*) as games, count(distinct user_id) as players, count(*) filter (where status <> 'in_progress') as finished,
            count(*) filter (where status = 'won') as wins,
            round(avg(case when status = 'won' then 1 else 0 end) filter (where status <> 'in_progress')::numeric, 3) as win_rate,
            round(avg(acc), 3) as accuracy
          from a group by mode, case when mode = 'world' then challenge_id end, case when mode = 'world' then null else continent end) t)
    ));
end $fn$;

revoke all on function public.admin_insights_range(date, date, text) from public, anon;
grant execute on function public.admin_insights_range(date, date, text) to authenticated;
