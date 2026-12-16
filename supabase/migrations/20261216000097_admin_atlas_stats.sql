-- 097: "Learn about countries" (atlas) on the admin dashboard (Ahmad 2026-12-16).
-- The atlas now sends atlas_opened (one per visit, sid) and atlas_ping (sid, visible seconds) events.
-- Idempotent, so the Live database workflow can re-run it safely.

-- 1. Allow the two new client events.
do $m$
declare
  d text := pg_get_functiondef('public.track_event(text, jsonb, text)'::regprocedure);
  o text := $q$'page_ping') then$q$;
  n text := $q$'page_ping', 'atlas_opened', 'atlas_ping') then$q$;
begin
  if position('''atlas_ping''' in d) > 0 then return; end if;
  if position(o in d) = 0 then raise exception '097: track_event allowlist not found'; end if;
  execute replace(d, o, n);
end $m$;

-- 2. Atlas stats for a date range. Same audience rules as admin_live_stats (no admins, test accounts or bots).
create or replace function public.admin_atlas_stats(p_from date, p_to date, p_tz text default 'UTC')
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
  ev as (
    select e.*, coalesce(e.anon_id, e.user_id::text) vkey from public.analytics_events e
    left join aud a on a.user_id = e.user_id
    where e.event in ('atlas_opened', 'atlas_ping') and e.created_at >= v_from and e.created_at < v_to
      and not e.automated and a.excluded is null and (e.anon_id is null or e.anon_id not in (select anon_id from bad_dev))),
  visits as (
    select props ->> 'sid' sid, min(vkey) vkey, max(user_id::text) user_id,
      coalesce(sum(least(greatest(coalesce((props ->> 'sec')::int, 0), 0), 60)) filter (where event = 'atlas_ping'), 0) secs
    from ev where props ? 'sid' group by 1),
  per_visitor as (select vkey, count(*) visits, sum(secs) secs from visits group by 1),
  ex as (
    select x.* from public.atlas_explored x join aud a on a.user_id = x.user_id
    where a.excluded is null and x.explored_at >= v_from and x.explored_at < v_to),
  places as (select user_id, count(*) n from public.atlas_explored x where x.user_id in (select user_id from aud where excluded is null) group by 1)
  select jsonb_build_object(
    'visitors', (select count(*) from per_visitor),
    'players', (select count(distinct user_id) from visits where user_id is not null),
    'visits', (select count(*) from visits),
    'total_sec', (select coalesce(sum(secs), 0) from visits),
    'avg_visit_sec', (select round(avg(secs)) from visits),
    'median_visit_sec', (select round(percentile_cont(0.5) within group (order by secs)) from visits),
    'avg_visitor_sec', (select round(avg(secs)) from per_visitor),
    'returning', (select count(*) from per_visitor where visits > 1),
    'places_opened', (select count(*) from ex),
    'explorers', (select count(distinct user_id) from ex),
    'avg_places', (select round(avg(n), 1) from places where user_id in (select user_id from ex)),
    'cartographers', (select count(*) from places where n >= (select count(*) from public.countries)),
    'visit_lengths', (select coalesce(jsonb_agg(jsonb_build_object('bucket', b, 'visits', n) order by o), '[]') from (
        select case when secs < 30 then '< 30 s' when secs < 60 then '30 s - 1 min' when secs < 180 then '1-3 min'
                    when secs < 600 then '3-10 min' else '10+ min' end b, min(secs) o, count(*) n from visits group by 1) x),
    'top_places', (select coalesce(jsonb_agg(jsonb_build_object('id', place_id, 'players', n) order by n desc, place_id), '[]') from (
        select place_id, count(*) n from ex group by 1 order by 2 desc, 1 limit 10) x)
  ) into v_res;
  return v_res;
end $$;
revoke all on function public.admin_atlas_stats(date, date, text) from public, anon;
grant execute on function public.admin_atlas_stats(date, date, text) to authenticated;

-- 3. One player's atlas use (for the player profile on the dashboard). Device events before sign-in count too.
create or replace function public.admin_player_atlas(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_res jsonb;
begin
  perform public.require_admin();
  with devs as (select distinct anon_id from public.analytics_events where user_id = p_user and anon_id is not null),
  de as (select * from public.analytics_events
         where event in ('atlas_opened', 'atlas_ping') and (user_id = p_user or anon_id in (select anon_id from devs))),
  visits as (select props ->> 'sid' sid, min(created_at) at,
               coalesce(sum(least(greatest(coalesce((props ->> 'sec')::int, 0), 0), 60)) filter (where event = 'atlas_ping'), 0) secs
             from de where props ? 'sid' group by 1)
  select jsonb_build_object(
    'visits', (select count(*) from visits),
    'total_sec', (select coalesce(sum(secs), 0) from visits),
    'avg_sec', (select round(avg(secs)) from visits),
    'last_visit', (select max(at) from visits),
    'places', (select count(*) from public.atlas_explored where user_id = p_user)
  ) into v_res;
  return v_res;
end $$;
revoke all on function public.admin_player_atlas(uuid) from public, anon;
grant execute on function public.admin_player_atlas(uuid) to authenticated;
