-- Admin live stats: one honest definition of "player" for the whole admin area.
--
-- Why the old numbers were wrong: every browser that starts a game gets its own anonymous (guest) account,
-- and automated browsers (test runs and bots) created ~500 of them in bursts on 26-27 Nov, all reporting the
-- time zone "UTC". The old Analytics tab counted every profile (528) and the Dashboard counted every account
-- with a game (486). Both included those automated guests plus the admin and test accounts.
--
-- Definitions used from here on (admin_audience):
--   registered  = a signed-up account (email or Google)
--   guest       = an anonymous account made when someone plays without signing up
--   excluded    = admin accounts, test e-mail domains, and automated guests (time zone UTC / unknown, or a
--                 browser that reports itself as automated). They are counted separately, never as players.
--   player      = a registered or guest account that is not excluded and has started at least one game
--   visitor     = one browser (device id) with at least one non-automated event
--
-- Also: track_event keeps the device id for signed-in events too (links visits to players), accepts the
-- page_ping heartbeat used for time on site, and flags automated events.

alter table public.analytics_events add column if not exists automated boolean not null default false;
create index if not exists analytics_events_anon_idx on public.analytics_events (anon_id) where anon_id is not null;
create index if not exists analytics_events_user_idx on public.analytics_events (user_id, created_at) where user_id is not null;

-- Hours in which automated browsers created 10+ guest accounts (before events carried a bot flag).
create table if not exists public.analytics_bot_hours (hour timestamptz primary key);
alter table public.analytics_bot_hours enable row level security;
revoke all on public.analytics_bot_hours from anon, authenticated;
insert into public.analytics_bot_hours (hour)
select date_trunc('hour', created_at) from auth.users
where is_anonymous and coalesce(raw_user_meta_data ->> 'timezone', 'UTC') in ('UTC', 'Etc/UTC', 'Etc/Unknown', 'GMT')
group by 1 having count(*) >= 10
on conflict do nothing;

create or replace function public.admin_audience()
returns table (user_id uuid, kind text, excluded text, joined_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select u.id,
    case when u.is_anonymous then 'guest' else 'registered' end,
    case
      when exists (select 1 from public.user_roles r where r.user_id = u.id) then 'admin'
      when not u.is_anonymous and split_part(lower(coalesce(u.email, '')), '@', 2) in ('test.com', 'example.com', 'mailinator.com') then 'test'
      when u.is_anonymous and (coalesce(u.raw_user_meta_data ->> 'timezone', 'UTC') in ('UTC', 'Etc/UTC', 'Etc/Unknown', 'GMT')
                               or u.raw_user_meta_data ->> 'automated' = 'true') then 'automated'
    end,
    u.created_at
  from auth.users u
$$;
revoke all on function public.admin_audience() from public, anon, authenticated;

-- Backfill: signed-out events in the bot hours, and every event of an automated guest.
update public.analytics_events e set automated = true
where not e.automated and (
  (e.user_id is null and date_trunc('hour', e.created_at) in (select hour from public.analytics_bot_hours))
  or e.user_id in (select a.user_id from public.admin_audience() a where a.excluded = 'automated'));

create or replace function public.track_event(p_event text, p_props jsonb default '{}', p_anon_id text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := auth.uid();
  v_bucket text := coalesce(v_user::text, left(coalesce(p_anon_id, 'anon'), 64));
  v_auto boolean;
begin
  if p_event not in ('landing_viewed', 'registration_completed', 'archive_opened', 'result_shared', 'language_changed', 'how_to_play_opened',
                     'signin_prompt_shown', 'signin_prompt_later', 'continent_selected', 'sound_toggled', 'theme_changed', 'audio_changed',
                     'game_started', 'round_completed', 'game_finished', 'share_link_opened', 'guest_started_from_link', 'returned_next_day',
                     'page_ping') then
    raise exception 'event_invalid';
  end if;
  if p_props is null then p_props := '{}'; end if;
  if jsonb_typeof(p_props) <> 'object' or octet_length(p_props::text) > 1024 then raise exception 'props_invalid'; end if;
  if p_anon_id is not null and p_anon_id !~ '^[A-Za-z0-9-]{8,64}$' then raise exception 'anon_id_invalid'; end if;
  perform public.hit_rate_limit('event:' || v_bucket, 60, 60);
  perform public.hit_rate_limit('event:global', 5000, 60);
  v_auto := p_props ->> 'bot' = 'true' or coalesce(p_props ->> 'tz', '') in ('UTC', 'Etc/UTC', 'Etc/Unknown', 'GMT');
  insert into public.analytics_events (event, user_id, anon_id, props, automated) values (p_event, v_user, p_anon_id, p_props - 'bot', coalesce(v_auto, false));
end $fn$;

-- Normalised traffic source label.
create or replace function public.traffic_label(p_src text)
returns text language sql immutable set search_path = public, pg_temp as $$
  select coalesce(nullif(regexp_replace(lower(coalesce(p_src, '')), '^(www|l|m|lm|mobile)\.', ''), ''), 'direct')
$$;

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
                   (select max(created_at) from ev_all e where e.user_id = a.user_id)) last_active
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

create or replace function public.admin_player_detail(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_res jsonb;
begin
  perform public.require_admin();
  with a as (select * from public.admin_audience() where user_id = p_user),
  t as (select t.*, c.continent from public.attempts t left join public.challenges c on c.id = t.challenge_id where t.user_id = p_user),
  e as (select * from public.analytics_events where user_id = p_user),
  devs as (select distinct anon_id from e where anon_id is not null),
  -- Device events before sign-in belong to the same person.
  de as (select * from public.analytics_events where anon_id in (select anon_id from devs) or user_id = p_user),
  sess as (select props ->> 'sid' sid, min(created_at) started, sum(least(greatest(coalesce((props ->> 'sec')::int, 0), 0), 60)) secs
           from de where event = 'page_ping' and props ? 'sid' group by 1)
  select jsonb_build_object(
    'user_id', p_user,
    'kind', (select kind from a), 'excluded', (select excluded from a), 'joined_at', (select joined_at from a),
    'profile', (select jsonb_build_object('display_name', display_name, 'public_id', public_id, 'avatar', avatar, 'country', country,
                  'language', language, 'timezone', timezone, 'acquisition_source', acquisition_source, 'created_at', created_at)
                from public.profiles where user_id = p_user),
    'stats', (select jsonb_build_object(
        'games', count(*), 'won', count(*) filter (where status = 'won'), 'lost', count(*) filter (where status = 'lost'),
        'in_progress', count(*) filter (where status = 'in_progress'),
        'avg_score', round(avg(score) filter (where status <> 'in_progress'), 1),
        'best_score', max(score) filter (where status <> 'in_progress'),
        'accuracy', round(sum(correct_count)::numeric / nullif(sum(correct_count + missed_count + incorrect_count), 0), 3),
        'play_sec', round(sum(extract(epoch from finished_at - started_at)) filter (where finished_at - started_at < interval '3 hours')),
        'avg_game_sec', round(avg(extract(epoch from finished_at - started_at)) filter (where finished_at - started_at < interval '3 hours')),
        'days_played', count(distinct started_at::date), 'first_game', min(started_at), 'last_game', max(started_at)) from t),
    'time_on_site', (select jsonb_build_object('sessions', count(*), 'total_sec', coalesce(sum(secs), 0), 'avg_sec', round(avg(secs))) from sess),
    'first_seen', (select min(created_at) from de), 'last_seen', (select max(created_at) from de),
    'devices', (select count(*) from devs),
    'source', (select public.traffic_label(props ->> 'src') from de order by (coalesce(props ->> 'src', '') = ''), created_at limit 1),
    'campaign', (select props ->> 'utm_campaign' from de where props ? 'utm_campaign' order by created_at limit 1),
    'sources', (select coalesce(jsonb_agg(distinct public.traffic_label(props ->> 'src')), '[]') from de where coalesce(props ->> 'src', '') <> ''),
    'events', (select coalesce(jsonb_object_agg(event, n), '{}') from (select event, count(*) n from de where event <> 'page_ping' group by 1) x),
    'achievements', (select coalesce(jsonb_agg(jsonb_build_object('id', achievement_id, 'at', unlocked_at) order by unlocked_at desc), '[]')
                     from public.player_achievements where user_id = p_user),
    'games', (select coalesce(jsonb_agg(jsonb_build_object('started_at', started_at, 'kind', kind, 'continent', continent, 'date', schedule_date,
                'status', status, 'score', score, 'round', current_round, 'rounds', round_count, 'correct', correct_count, 'missed', missed_count,
                'incorrect', incorrect_count, 'sec', case when finished_at - started_at < interval '3 hours' then round(extract(epoch from finished_at - started_at)) end)
                order by started_at desc), '[]') from (select * from t order by started_at desc limit 200) g)
  ) into v_res;
  return v_res;
end $$;
revoke all on function public.admin_player_detail(uuid) from public, anon;
grant execute on function public.admin_player_detail(uuid) to authenticated;

-- Overview "Players" uses the same definition.
create or replace function public.admin_dashboard()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.require_admin();
  return jsonb_build_object(
    'questions', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.questions group by status) s),
    'published_questions', (select count(*) from public.questions where status = 'published'),
    'challenges', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.challenges group by status) s),
    'scheduled_days', (select count(*) from public.schedule_days where status = 'published'),
    'upcoming_days', (select coalesce(jsonb_agg(jsonb_build_object('date', schedule_date, 'status', status, 'slots', (select count(*) from public.schedule_slots s where s.schedule_date = d.schedule_date)) order by schedule_date), '[]')
      from public.schedule_days d where schedule_date >= (now() at time zone public.cfg_text('schedule_timezone', 'UTC'))::date - 1 limit 14),
    'players', (select count(distinct t.user_id) from public.attempts t join public.admin_audience() a on a.user_id = t.user_id where a.excluded is null),
    'attempts', (select count(*) from public.attempts t join public.admin_audience() a on a.user_id = t.user_id where a.excluded is null),
    'generation_failures', (select count(*) from public.generation_runs where not ok));
end $$;
