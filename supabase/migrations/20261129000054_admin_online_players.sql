-- Admin live stats: total active players (online now, today, 7 and 30 days) and an online flag per recent player.
-- Online = any non-automated event in the last 2 minutes (the page_ping heartbeat fires every 30 s while the tab is visible).

create or replace function public.admin_live_stats(p_from date, p_to date, p_tz text default 'UTC')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_from timestamptz; v_to timestamptz; v_res jsonb;
begin
  perform public.require_admin();
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'range_invalid'; end if;
  v_from := p_from::timestamp at time zone p_tz;
  v_to := (p_to + 1)::timestamp at time zone p_tz;

  with aud as (select * from public.admin_audience()),
  bad_dev as (
    select distinct e.anon_id from public.analytics_events e join aud a on a.user_id = e.user_id
    where a.excluded is not null and e.anon_id is not null),
  ev_all as (
    select e.*, coalesce(e.anon_id, e.user_id::text) vkey from public.analytics_events e
    left join aud a on a.user_id = e.user_id
    where not e.automated and a.excluded is null and (e.anon_id is null or e.anon_id not in (select anon_id from bad_dev))),
  ev as (select *, (created_at at time zone p_tz)::date d from ev_all where created_at >= v_from and created_at < v_to),
  -- First source per visitor and per player (first non-empty src, else direct).
  vsrc as (
    select distinct on (vkey) vkey, public.traffic_label(props ->> 'src') src, props ->> 'utm_campaign' campaign
    from ev_all order by vkey, (coalesce(props ->> 'src', '') = '') , created_at),
  usrc as (
    select distinct on (user_id) user_id, public.traffic_label(props ->> 'src') src
    from ev_all where user_id is not null order by user_id, (coalesce(props ->> 'src', '') = ''), created_at),
  att_all as (
    select t.*, a.kind acct from public.attempts t join aud a on a.user_id = t.user_id where a.excluded is null),
  att as (select *, (started_at at time zone p_tz)::date d from att_all where started_at >= v_from and started_at < v_to),
  firstg as (select user_id, min(started_at) f, min(acct) acct from att_all group by 1),
  newp as (select user_id, acct, (f at time zone p_tz)::date d from firstg where f >= v_from and f < v_to),
  signups as (select user_id, (joined_at at time zone p_tz)::date d from aud where kind = 'registered' and excluded is null and joined_at >= v_from and joined_at < v_to),
  first_seen as (select vkey, min(created_at) f from ev_all group by 1),
  sess as (
    select vkey, props ->> 'sid' sid, min(d) d, sum(least(greatest(coalesce((props ->> 'sec')::int, 0), 0), 60)) secs
    from ev where event = 'page_ping' and props ? 'sid' group by 1, 2),
  per_player as (select user_id, count(*) games from att group by 1),
  days as (select generate_series(p_from, p_to, interval '1 day')::date d)
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'tz', p_tz, 'today', (now() at time zone p_tz)::date,
    'kpis', jsonb_build_object(
      'visitors', (select count(distinct vkey) from ev),
      'new_visitors', (select count(*) from first_seen where f >= v_from and f < v_to),
      'players', (select count(distinct user_id) from att),
      'registered_players', (select count(distinct user_id) from att where acct = 'registered'),
      'guest_players', (select count(distinct user_id) from att where acct = 'guest'),
      'new_players', (select count(*) from newp),
      'new_registered', (select count(*) from newp where acct = 'registered'),
      'new_guests', (select count(*) from newp where acct = 'guest'),
      'signups', (select count(*) from signups),
      'returning_players', (select count(*) from (select user_id from att group by 1 having count(distinct d) >= 2) r),
      'games', (select count(*) from att),
      'finished', (select count(*) from att where status <> 'in_progress'),
      'won', (select count(*) from att where status = 'won'),
      'games_per_player', (select round(avg(games), 2) from per_player),
      'sessions_tracked', (select count(*) from sess),
      'avg_session_sec', (select round(avg(secs)) from sess),
      'median_session_sec', (select percentile_cont(0.5) within group (order by secs) from sess),
      'avg_game_sec', (select round(avg(extract(epoch from finished_at - started_at))) from att
                       where finished_at is not null and finished_at - started_at < interval '3 hours'),
      'shares', (select count(*) from ev where event = 'result_shared'),
      'link_opens', (select count(*) from ev where event = 'share_link_opened'),
      'tracking_since', (select min(created_at) from public.analytics_events where event = 'page_ping')),
    -- Live activity, independent of the chosen range. Online = any event (page_ping every 30 s) in the last 2 minutes.
    'live', jsonb_build_object(
      'online_visitors', (select count(distinct vkey) from ev_all where created_at >= now() - interval '2 minutes'),
      'online_players', (select count(distinct e.user_id) from ev_all e where e.created_at >= now() - interval '2 minutes'
                          and e.user_id in (select user_id from att_all)),
      'active_today', (select count(distinct user_id) from att_all where started_at >= (now() at time zone p_tz)::date::timestamp at time zone p_tz),
      'active_7d', (select count(distinct user_id) from att_all where started_at >= now() - interval '7 days'),
      'active_30d', (select count(distinct user_id) from att_all where started_at >= now() - interval '30 days')),
    'all_time', jsonb_build_object(
      'registered', (select count(*) from aud where kind = 'registered' and excluded is null),
      'players', (select count(*) from firstg),
      'registered_players', (select count(*) from firstg where acct = 'registered'),
      'guest_players', (select count(*) from firstg where acct = 'guest'),
      'excluded', (select coalesce(jsonb_object_agg(excluded, n), '{}') from (select excluded, count(*) n from aud where excluded is not null group by 1) x),
      'automated_events', (select count(*) from public.analytics_events where automated)),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object(
        'day', days.d,
        'visitors', (select count(distinct vkey) from ev where ev.d = days.d),
        'active_players', (select count(distinct user_id) from att where att.d = days.d),
        'new_registered', (select count(*) from newp where newp.d = days.d and acct = 'registered'),
        'new_guests', (select count(*) from newp where newp.d = days.d and acct = 'guest'),
        'signups', (select count(*) from signups where signups.d = days.d),
        'games', (select count(*) from att where att.d = days.d),
        'avg_session_sec', (select round(avg(secs)) from sess where sess.d = days.d)) order by days.d), '[]') from days),
    'games_per_player', (select coalesce(jsonb_agg(jsonb_build_object('bucket', b, 'players', n) order by o), '[]') from (
        select case when games = 1 then '1' when games = 2 then '2' when games <= 5 then '3-5' when games <= 10 then '6-10' else '11+' end b,
               min(games) o, count(*) n from per_player group by 1) x),
    'session_lengths', (select coalesce(jsonb_agg(jsonb_build_object('bucket', b, 'sessions', n) order by o), '[]') from (
        select case when secs < 60 then '< 1 min' when secs < 180 then '1-3 min' when secs < 600 then '3-10 min' when secs < 1800 then '10-30 min' else '30+ min' end b,
               min(secs) o, count(*) n from sess group by 1) x),
    'sources', (select coalesce(jsonb_agg(x order by x.visitors desc), '[]') from (
        select v.src source, count(distinct v.vkey) visitors,
          (select count(distinct att.user_id) from att join usrc u on u.user_id = att.user_id where u.src = v.src) players,
          (select count(*) from att join usrc u on u.user_id = att.user_id where u.src = v.src) games
        from vsrc v where v.vkey in (select vkey from ev) group by v.src limit 20) x),
    'campaigns', (select coalesce(jsonb_agg(x order by x.visitors desc), '[]') from (
        select campaign, count(*) visitors from vsrc where campaign is not null and campaign <> '' and vkey in (select vkey from ev) group by 1 limit 20) x),
    'modes', (select coalesce(jsonb_agg(x order by x.games desc), '[]') from (
        select kind mode, count(*) games, count(distinct user_id) players, count(*) filter (where status = 'won') won,
          count(*) filter (where status <> 'in_progress') finished from att group by 1) x),
    'countries', (select coalesce(jsonb_agg(x order by x.players desc), '[]') from (
        select coalesce(nullif(p.country, ''), '—') country, count(distinct att.user_id) players
        from att left join public.profiles p on p.user_id = att.user_id group by 1 order by 2 desc limit 15) x),
    'recent_players', (select coalesce(jsonb_agg(x order by x.last_active desc), '[]') from (
        select a.user_id, a.kind, coalesce(p.display_name, 'Player') display_name, p.country, p.avatar, a.joined_at,
          (select count(*) from att_all t where t.user_id = a.user_id) games,
          (select count(*) from att_all t where t.user_id = a.user_id and t.status = 'won') won,
          (select src from usrc u where u.user_id = a.user_id) source,
          greatest((select max(started_at) from att_all t where t.user_id = a.user_id),
                   (select max(created_at) from ev_all e where e.user_id = a.user_id)) last_active,
          exists (select 1 from ev_all e where e.user_id = a.user_id and e.created_at >= now() - interval '2 minutes') online
        from aud a left join public.profiles p on p.user_id = a.user_id
        where a.excluded is null
          and (exists (select 1 from att where att.user_id = a.user_id)
               or (a.kind = 'registered' and a.joined_at >= v_from and a.joined_at < v_to))
        order by last_active desc nulls last limit 200) x)
  ) into v_res;
  return v_res;
end $$;
revoke all on function public.admin_live_stats(date, date, text) from public, anon;
grant execute on function public.admin_live_stats(date, date, text) to authenticated;
