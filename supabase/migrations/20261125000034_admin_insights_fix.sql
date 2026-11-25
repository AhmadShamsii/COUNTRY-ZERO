-- Admin dashboard fixes: "players" now means people who played at least one game (every guest browser
-- session is its own anonymous account, so raw account counts overstate players); per-mode stats for
-- World and Continents; challenges grouped by World day+slot or by continent (continent games each get
-- a freshly generated challenge, so grouping by challenge id split them).

create or replace function public.admin_insights(p_days int default 30, p_tz text default 'UTC')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_days int := least(greatest(coalesce(p_days, 30), 7), 365);
  v_tz text := case when public.valid_timezone(p_tz) then p_tz else 'UTC' end;
  v_today date;
  v_from date;
begin
  perform public.require_admin();
  v_today := (now() at time zone v_tz)::date;
  v_from := v_today - (v_days - 1);
  return (
    with a as (
      select a.user_id, a.kind, a.status, a.started_at, a.completion_ms, a.challenge_id, a.schedule_date, a.slot, c.continent::text as continent,
        case when a.kind = 'continent' then 'continent' else 'world' end as mode,
        (a.started_at at time zone v_tz)::date as d,
        case when a.status = 'in_progress' then null when a.correct_count + a.missed_count + a.incorrect_count = 0 then 1
          else a.correct_count::numeric / (a.correct_count + a.missed_count + a.incorrect_count) end as acc,
        coalesce(u.is_anonymous, false) as guest
      from public.attempts a join public.challenges c on c.id = a.challenge_id left join auth.users u on u.id = a.user_id
      where not exists (select 1 from public.user_roles r where r.user_id = a.user_id and r.role = 'admin')
    ),
    p as (
      select pr.user_id, (pr.created_at at time zone v_tz)::date as joined, coalesce(u.is_anonymous, false) as guest
      from public.profiles pr left join auth.users u on u.id = pr.user_id
      where not exists (select 1 from public.user_roles r where r.user_id = pr.user_id and r.role = 'admin')
    ),
    per_player as (
      select user_id, bool_or(guest) guest, count(*) games, count(distinct d) days_played,
        count(*) filter (where status = 'won') wins, count(*) filter (where status = 'lost') losses,
        avg(acc) acc, max(started_at) last_played
      from a group by user_id
    )
    select jsonb_build_object(
      'tz', v_tz, 'today', v_today, 'window_days', v_days,
      'players', jsonb_build_object(
        'total', (select count(*) from per_player),
        'registered', (select count(*) from per_player where not guest),
        'guests', (select count(*) from per_player where guest),
        'new_today', (select count(*) from per_player pp where (select min(d) from a where a.user_id = pp.user_id) = v_today),
        'new_in_window', (select count(*) from per_player pp where (select min(d) from a where a.user_id = pp.user_id) >= v_from),
        'accounts', (select count(*) from p),
        'guest_accounts', (select count(*) from p where guest),
        'never_played', (select count(*) from p where not exists (select 1 from per_player x where x.user_id = p.user_id)),
        'never_played_registered', (select count(*) from p where not guest and not exists (select 1 from per_player x where x.user_id = p.user_id)),
        'repeat', (select count(*) from per_player where days_played >= 2),
        'repeat_rate', (select round(avg(case when days_played >= 2 then 1 else 0 end)::numeric, 3) from per_player)),
      'modes', (select coalesce(jsonb_object_agg(m.mode, jsonb_build_object(
          'games', (select count(*) from a where a.mode = m.mode),
          'games_today', (select count(*) from a where a.mode = m.mode and d = v_today),
          'players', (select count(distinct user_id) from a where a.mode = m.mode),
          'players_today', (select count(distinct user_id) from a where a.mode = m.mode and d = v_today),
          'repeat_players', (select count(*) from (select user_id from a where a.mode = m.mode group by user_id having count(distinct d) >= 2) r),
          'won', (select count(*) from a where a.mode = m.mode and status = 'won'),
          'lost', (select count(*) from a where a.mode = m.mode and status = 'lost'),
          'in_progress', (select count(*) from a where a.mode = m.mode and status = 'in_progress'),
          'win_rate', (select round(avg(case when status = 'won' then 1 else 0 end)::numeric, 3) from a where a.mode = m.mode and status <> 'in_progress'),
          'accuracy', (select round(avg(acc), 3) from a where a.mode = m.mode),
          'median_minutes', (select round((percentile_cont(0.5) within group (order by completion_ms) / 60000.0)::numeric, 1) from a where a.mode = m.mode and completion_ms is not null and status <> 'in_progress'))), '{}')
        from (values ('world'), ('continent')) m(mode)),
      'active', jsonb_build_object(
        'today', (select count(distinct user_id) from a where d = v_today),
        'yesterday', (select count(distinct user_id) from a where d = v_today - 1),
        'last_7', (select count(distinct user_id) from a where d > v_today - 7),
        'last_30', (select count(distinct user_id) from a where d > v_today - 30),
        'returning_today', (select count(distinct user_id) from a where d = v_today
          and exists (select 1 from a b where b.user_id = a.user_id and b.d < v_today))),
      'games', jsonb_build_object(
        'total', (select count(*) from a),
        'today', (select count(*) from a where d = v_today),
        'in_window', (select count(*) from a where d >= v_from),
        'finished', (select count(*) from a where status <> 'in_progress'),
        'won', (select count(*) from a where status = 'won'),
        'lost', (select count(*) from a where status = 'lost'),
        'in_progress', (select count(*) from a where status = 'in_progress'),
        'win_rate', (select round(avg(case when status = 'won' then 1 else 0 end)::numeric, 3) from a where status <> 'in_progress'),
        'avg_accuracy', (select round(avg(acc), 3) from a),
        'median_minutes', (select round((percentile_cont(0.5) within group (order by completion_ms) / 60000.0)::numeric, 1) from a where completion_ms is not null and status <> 'in_progress')),
      'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', s.day, 'active', coalesce(x.active, 0), 'games', coalesce(x.games, 0),
            'won', coalesce(x.won, 0), 'new_players', coalesce(np.n, 0)) order by s.day), '[]')
        from (select generate_series(v_from, v_today, interval '1 day')::date as day) s
        left join (select d, count(distinct user_id) active, count(*) games, count(*) filter (where status = 'won') won from a where d >= v_from group by d) x on x.d = s.day
        left join (select f, count(*) n from (select min(d) f from a group by user_id) fp where f >= v_from group by f) np on np.f = s.day),
      'loyalty', (select coalesce(jsonb_agg(jsonb_build_object('bucket', b, 'players', n) order by o), '[]') from (
          select case when days_played = 1 then '1 day' when days_played <= 3 then '2–3 days' when days_played <= 7 then '4–7 days' else '8+ days' end b,
            min(days_played) o, count(*) n from per_player group by 1) l),
      'hours', (select coalesce(jsonb_agg(jsonb_build_object('hour', h, 'games', coalesce(n, 0)) order by h), '[]')
        from generate_series(0, 23) h left join (select extract(hour from started_at at time zone v_tz)::int hr, count(*) n from a where d >= v_from group by 1) x on x.hr = h),
      'top_players', (select coalesce(jsonb_agg(row_to_json(t)), '[]') from (
          select pr.display_name, left(pp.user_id::text, 8) as user_ref, pp.guest, pp.games, pp.days_played, pp.wins, pp.losses,
            round(pp.acc, 3) as accuracy, pp.last_played
          from per_player pp join public.profiles pr on pr.user_id = pp.user_id
          order by pp.games desc, pp.last_played desc limit 15) t),
      'challenges', (select coalesce(jsonb_agg(row_to_json(t) order by t.mode desc, t.games desc), '[]') from (
          select mode, case when mode = 'world' then null else continent end as continent,
            case when mode = 'world' then min(schedule_date) end as day, case when mode = 'world' then min(slot) end as slot,
            count(*) as games, count(distinct user_id) as players, count(*) filter (where status <> 'in_progress') as finished,
            count(*) filter (where status = 'won') as wins,
            round(avg(case when status = 'won' then 1 else 0 end) filter (where status <> 'in_progress')::numeric, 3) as win_rate,
            round(avg(acc), 3) as accuracy
          from a where d >= v_from
          group by mode, case when mode = 'world' then challenge_id end, case when mode = 'world' then null else continent end) t)
    ));
end $fn$;

revoke all on function public.admin_insights(int, text) from public, anon;
grant execute on function public.admin_insights(int, text) to authenticated;
