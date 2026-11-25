-- Admin dashboard: one server-side aggregation for players, activity, games and challenges.
-- Admin-only (require_admin); never callable by anon or the public role.
create index if not exists attempts_started_at_idx on public.attempts (started_at);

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
      select a.user_id, a.kind, a.status, a.started_at, a.completion_ms, a.challenge_id, a.schedule_date, a.slot,
        (a.started_at at time zone v_tz)::date as d,
        case when a.status = 'in_progress' then null when a.correct_count + a.missed_count + a.incorrect_count = 0 then 1
          else a.correct_count::numeric / (a.correct_count + a.missed_count + a.incorrect_count) end as acc,
        coalesce(u.is_anonymous, false) as guest
      from public.attempts a left join auth.users u on u.id = a.user_id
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
        'total', (select count(*) from p),
        'registered', (select count(*) from p where not guest),
        'guests', (select count(*) from p where guest),
        'new_today', (select count(*) from p where joined = v_today),
        'new_in_window', (select count(*) from p where joined >= v_from),
        'ever_played', (select count(*) from per_player),
        'never_played', (select count(*) from p where not exists (select 1 from per_player x where x.user_id = p.user_id)),
        'repeat', (select count(*) from per_player where days_played >= 2),
        'repeat_rate', (select round(avg(case when days_played >= 2 then 1 else 0 end)::numeric, 3) from per_player)),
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
        'median_minutes', (select round((percentile_cont(0.5) within group (order by completion_ms) / 60000.0)::numeric, 1) from a where completion_ms is not null and status <> 'in_progress'),
        'by_kind', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'games', n, 'won', w, 'win_rate', wr) order by n desc), '[]')
          from (select kind, count(*) n, count(*) filter (where status = 'won') w,
            round(avg(case when status = 'won' then 1 else 0 end) filter (where status <> 'in_progress')::numeric, 3) wr from a group by kind) k)),
      'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', s.day, 'active', coalesce(x.active, 0), 'games', coalesce(x.games, 0),
            'won', coalesce(x.won, 0), 'new_players', coalesce(np.n, 0)) order by s.day), '[]')
        from (select generate_series(v_from, v_today, interval '1 day')::date as day) s
        left join (select d, count(distinct user_id) active, count(*) games, count(*) filter (where status = 'won') won from a where d >= v_from group by d) x on x.d = s.day
        left join (select joined, count(*) n from p where joined >= v_from group by joined) np on np.joined = s.day),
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
      'challenges', (select coalesce(jsonb_agg(row_to_json(t)), '[]') from (
          select c.mode::text as mode, c.continent::text as continent, min(a.schedule_date) as day, min(a.slot) as slot, count(*) as plays,
            count(distinct a.user_id) as players, count(*) filter (where a.status = 'won') as wins,
            round(avg(case when a.status = 'won' then 1 else 0 end) filter (where a.status <> 'in_progress')::numeric, 3) as win_rate,
            round(avg(a.acc), 3) as accuracy, c.round_count as rounds
          from a join public.challenges c on c.id = a.challenge_id
          where a.d >= v_from
          group by c.id order by count(*) desc limit 15) t)
    ));
end $fn$;

revoke all on function public.admin_insights(int, text) from public, anon;
grant execute on function public.admin_insights(int, text) to authenticated;
