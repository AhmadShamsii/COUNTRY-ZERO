-- 091 (Ahmad 2026-12-16): first-game outcomes, D1/D7 return and retention by traffic source on the admin
-- dashboard; the Recent players list is paged on the server so the dashboard's first load stays small.
-- Idempotent (create or replace / guarded updates), so the Live database workflow can re-run it safely.

-- 1. Keep each player's first traffic source on their profile too (guests now send it when their account is
--    created). Backfill from the first event that carried a source.
update public.profiles p set acquisition_source = left(s.src, 64)
from (
  select distinct on (user_id) user_id, props ->> 'src' src
  from public.analytics_events
  where user_id is not null and not automated and coalesce(props ->> 'src', '') <> ''
  order by user_id, created_at
) s
where s.user_id = p.user_id and p.acquisition_source is null;

-- 2. Player source used by the dashboard: first event source, else the profile's, else direct.
create or replace function public.admin_player_sources()
returns table (user_id uuid, src text) language sql stable security definer set search_path = public, pg_temp as $$
  select a.user_id, public.traffic_label(coalesce(
    (select e.props ->> 'src' from public.analytics_events e
      where e.user_id = a.user_id and not e.automated and coalesce(e.props ->> 'src', '') <> ''
      order by e.created_at limit 1),
    p.acquisition_source))
  from public.admin_audience() a left join public.profiles p on p.user_id = a.user_id
  where a.excluded is null
$$;
revoke all on function public.admin_player_sources() from public, anon, authenticated;

-- 3. Retention: players whose first game ever was in the range (a cohort), how that first game ended,
--    and whether they came back. D1 = played again the next day; D7 = played again within 7 days.
--    A player only counts toward D1/D7 once enough days have passed to know.
create or replace function public.admin_retention(p_from date, p_to date, p_tz text default 'UTC')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_from timestamptz; v_to timestamptz; v_today date; v_res jsonb;
begin
  perform public.require_admin();
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'range_invalid'; end if;
  v_from := p_from::timestamp at time zone p_tz;
  v_to := (p_to + 1)::timestamp at time zone p_tz;
  v_today := (now() at time zone p_tz)::date;

  with aud as (select * from public.admin_audience() where excluded is null),
  att as (
    select t.user_id, t.status, t.started_at, (t.started_at at time zone p_tz)::date d
    from public.attempts t join aud a on a.user_id = t.user_id),
  firstg as (
    select distinct on (user_id) user_id, status, started_at, d from att order by user_id, started_at),
  coh as (
    select f.user_id, f.status, f.d, a.kind, coalesce(s.src, 'direct') src,
      exists (select 1 from att x where x.user_id = f.user_id and x.d = f.d + 1) d1,
      exists (select 1 from att x where x.user_id = f.user_id and x.d between f.d + 1 and f.d + 7) d7
    from firstg f join aud a on a.user_id = f.user_id
    left join public.admin_player_sources() s on s.user_id = f.user_id
    where f.started_at >= v_from and f.started_at < v_to),
  agg as (
    select src, count(*) n,
      count(*) filter (where status = 'won') won, count(*) filter (where status = 'lost') lost,
      count(*) filter (where status = 'in_progress') quit,
      count(*) filter (where d <= v_today - 1) d1_n, count(*) filter (where d <= v_today - 1 and d1) d1,
      count(*) filter (where d <= v_today - 7) d7_n, count(*) filter (where d <= v_today - 7 and d7) d7
    from coh group by grouping sets ((src), ()))
  select jsonb_build_object(
    'total', (select to_jsonb(t) - 'src' from agg t where src is null),
    'registered_return', (select jsonb_build_object(
        'registered', count(*) filter (where kind = 'registered' and d <= v_today - 7),
        'registered_d7', count(*) filter (where kind = 'registered' and d <= v_today - 7 and d7),
        'guests', count(*) filter (where kind = 'guest' and d <= v_today - 7),
        'guests_d7', count(*) filter (where kind = 'guest' and d <= v_today - 7 and d7)) from coh),
    'by_source', (select coalesce(jsonb_agg(to_jsonb(t) order by t.n desc, t.src), '[]') from agg t where src is not null),
    'shares', (select coalesce(jsonb_agg(jsonb_build_object('method', m, 'shares', n) order by n desc), '[]') from (
        select coalesce(nullif(e.props ->> 'method', ''), 'unknown') m, count(*) n
        from public.analytics_events e left join public.admin_audience() a on a.user_id = e.user_id
        where e.event = 'result_shared' and not e.automated and a.excluded is null
          and e.created_at >= v_from and e.created_at < v_to group by 1) x)
  ) into v_res;
  return v_res;
end $$;
revoke all on function public.admin_retention(date, date, text) from public, anon;
grant execute on function public.admin_retention(date, date, text) to authenticated;

-- 4. Recent players, one page at a time (p_kind: all | registered | guest).
create or replace function public.admin_recent_players(p_from date, p_to date, p_tz text default 'UTC',
  p_kind text default 'all', p_offset int default 0, p_limit int default 10)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_from timestamptz; v_to timestamptz; v_res jsonb;
begin
  perform public.require_admin();
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'range_invalid'; end if;
  v_from := p_from::timestamp at time zone p_tz;
  v_to := (p_to + 1)::timestamp at time zone p_tz;
  p_limit := least(greatest(coalesce(p_limit, 10), 1), 100);
  p_offset := greatest(coalesce(p_offset, 0), 0);

  with aud as (select * from public.admin_audience() where excluded is null and (p_kind = 'all' or kind = p_kind)),
  pl as (
    select a.user_id, a.kind, a.joined_at,
      greatest((select max(t.started_at) from public.attempts t where t.user_id = a.user_id),
               (select max(e.created_at) from public.analytics_events e where e.user_id = a.user_id and not e.automated)) last_active
    from aud a
    where exists (select 1 from public.attempts t where t.user_id = a.user_id and t.started_at >= v_from and t.started_at < v_to)
       or (a.kind = 'registered' and a.joined_at >= v_from and a.joined_at < v_to)),
  pg as (select * from pl order by last_active desc nulls last, user_id offset p_offset limit p_limit)
  select jsonb_build_object(
    'total', (select count(*) from pl),
    'rows', (select coalesce(jsonb_agg(x order by x.last_active desc nulls last, x.user_id), '[]') from (
      select g.user_id, g.kind, coalesce(p.display_name, 'Player') display_name, p.country, p.avatar, g.joined_at, g.last_active,
        (select count(*) from public.attempts t where t.user_id = g.user_id) games,
        (select count(*) from public.attempts t where t.user_id = g.user_id and t.status = 'won') won,
        public.traffic_label(coalesce(
          (select e.props ->> 'src' from public.analytics_events e
            where e.user_id = g.user_id and not e.automated and coalesce(e.props ->> 'src', '') <> '' order by e.created_at limit 1),
          p.acquisition_source)) source,
        exists (select 1 from public.analytics_events e where e.user_id = g.user_id and not e.automated
                and e.created_at >= now() - interval '2 minutes') online
      from pg g left join public.profiles p on p.user_id = g.user_id) x)
  ) into v_res;
  return v_res;
end $$;
revoke all on function public.admin_recent_players(date, date, text, text, int, int) from public, anon;
grant execute on function public.admin_recent_players(date, date, text, text, int, int) to authenticated;

-- 5. admin_live_stats no longer sends the full player list (the dashboard pages it with admin_recent_players).
do $m$
declare d text;
begin
  d := pg_get_functiondef('public.admin_live_stats(date, date, text)'::regprocedure);
  if position('limit 5000) x)' in d) > 0 then
    execute replace(d, 'limit 5000) x)', 'limit 0) x)');
  elsif position('limit 0) x)' in d) = 0 then
    raise exception '091: admin_live_stats recent_players block not found';
  end if;
end $m$;
