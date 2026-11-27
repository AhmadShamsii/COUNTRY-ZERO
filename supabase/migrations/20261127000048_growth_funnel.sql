-- 2026-11-27 (P3 item 16): growth analytics.
-- 1. track_event accepts the funnel events the app now sends. Every event carries props.src (ref/utm).
-- 2. admin_growth_funnel(days): share -> link open -> guest start -> finished game, plus the K-factor.
create or replace function public.track_event(p_event text, p_props jsonb default '{}', p_anon_id text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := auth.uid();
  v_bucket text := coalesce(v_user::text, left(coalesce(p_anon_id, 'anon'), 64));
begin
  if p_event not in ('landing_viewed', 'registration_completed', 'archive_opened', 'result_shared', 'language_changed', 'how_to_play_opened',
                     'signin_prompt_shown', 'signin_prompt_later', 'continent_selected', 'sound_toggled', 'theme_changed', 'audio_changed',
                     'game_started', 'round_completed', 'game_finished', 'share_link_opened', 'guest_started_from_link', 'returned_next_day') then
    raise exception 'event_invalid';
  end if;
  if p_props is null then p_props := '{}'; end if;
  if jsonb_typeof(p_props) <> 'object' or octet_length(p_props::text) > 1024 then raise exception 'props_invalid'; end if;
  if p_anon_id is not null and p_anon_id !~ '^[A-Za-z0-9-]{8,64}$' then raise exception 'anon_id_invalid'; end if;
  perform public.hit_rate_limit('event:' || v_bucket, 60, 60);
  perform public.hit_rate_limit('event:global', 5000, 60);
  insert into public.analytics_events (event, user_id, anon_id, props) values (p_event, v_user, case when v_user is null then p_anon_id end, p_props);
end $fn$;

create or replace function public.admin_growth_funnel(p_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_since timestamptz := now() - make_interval(days => least(greatest(p_days, 1), 365));
  v_players int; v_sharers int; v_shares int; v_opens int; v_openers int; v_link_starts int; v_link_finishes int; v_returns int;
begin
  perform public.require_admin();
  select count(distinct coalesce(user_id::text, anon_id)) into v_players from public.analytics_events where event = 'game_finished' and created_at >= v_since;
  select count(*), count(distinct coalesce(user_id::text, anon_id)) into v_shares, v_sharers from public.analytics_events where event = 'result_shared' and created_at >= v_since;
  select count(*), count(distinct coalesce(user_id::text, anon_id)) into v_opens, v_openers from public.analytics_events where event = 'share_link_opened' and created_at >= v_since;
  select count(distinct coalesce(user_id::text, anon_id)) into v_link_starts from public.analytics_events where event = 'guest_started_from_link' and created_at >= v_since;
  select count(distinct coalesce(user_id::text, anon_id)) into v_link_finishes from public.analytics_events
    where event = 'game_finished' and created_at >= v_since and props ->> 'from_link' = 'true';
  select count(distinct coalesce(user_id::text, anon_id)) into v_returns from public.analytics_events where event = 'returned_next_day' and created_at >= v_since;
  return jsonb_build_object(
    'window_days', p_days,
    'players', v_players, 'sharers', v_sharers, 'shares', v_shares,
    'link_opens', v_opens, 'link_openers', v_openers, 'link_guest_starts', v_link_starts, 'link_finishes', v_link_finishes,
    'returned_next_day', v_returns,
    'share_rate', case when v_players > 0 then round(v_sharers::numeric / v_players, 3) end,
    'open_to_start', case when v_openers > 0 then round(v_link_starts::numeric / v_openers, 3) end,
    -- K-factor: new players brought in by shared links per player in the window.
    'k_factor', case when v_players > 0 then round(v_link_starts::numeric / v_players, 3) end,
    'sources', (select coalesce(jsonb_object_agg(src, n), '{}') from (
      select coalesce(nullif(props ->> 'src', ''), 'direct') src, count(distinct coalesce(user_id::text, anon_id)) n
      from public.analytics_events where event = 'game_started' and created_at >= v_since group by 1 order by 2 desc limit 12) x),
    'rounds', (select coalesce(jsonb_agg(jsonb_build_object('round', r, 'completed', n) order by r), '[]') from (
      select (props ->> 'round')::int r, count(*) n from public.analytics_events
      where event = 'round_completed' and created_at >= v_since and props ->> 'round' ~ '^[0-9]+$' group by 1) y));
end $$;
revoke all on function public.admin_growth_funnel(int) from public, anon;
grant execute on function public.admin_growth_funnel(int) to authenticated;

-- Published daily dates (no content), so the crawlable archive pages and sitemap list only real puzzles.
create or replace function public.public_published_dates(p_from date, p_to date)
returns date[] language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(schedule_date order by schedule_date desc), '{}')
  from public.schedule_days
  where status = 'published' and schedule_date between p_from and p_to and p_to - p_from <= 31;
$$;
revoke all on function public.public_published_dates(date, date) from public;
grant execute on function public.public_published_dates(date, date) to anon, authenticated;
