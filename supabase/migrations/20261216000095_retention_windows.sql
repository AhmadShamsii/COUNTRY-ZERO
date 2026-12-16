-- 095: dashboard retention fixes (Codex review on PR 128/129).
-- 1. A first game still in progress counts as a quit only after a day without finishing (until then "playing").
-- 2. D1 and D7 count a player only once the return window has fully closed: D1 after the day after the first game
--    has ended, D7 after the seventh day has ended (before, players who returned later that day counted as gone).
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
      count(*) filter (where status = 'in_progress' and started_at < now() - interval '1 day') quit,
      count(*) filter (where status = 'in_progress' and started_at >= now() - interval '1 day') playing,
      count(*) filter (where d <= v_today - 2) d1_n, count(*) filter (where d <= v_today - 2 and d1) d1,
      count(*) filter (where d <= v_today - 8) d7_n, count(*) filter (where d <= v_today - 8 and d7) d7
    from coh group by grouping sets ((src), ()))
  select jsonb_build_object(
    'total', (select to_jsonb(t) - 'src' from agg t where src is null),
    'registered_return', (select jsonb_build_object(
        'registered', count(*) filter (where kind = 'registered' and d <= v_today - 8),
        'registered_d7', count(*) filter (where kind = 'registered' and d <= v_today - 8 and d7),
        'guests', count(*) filter (where kind = 'guest' and d <= v_today - 8),
        'guests_d7', count(*) filter (where kind = 'guest' and d <= v_today - 8 and d7)) from coh),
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
