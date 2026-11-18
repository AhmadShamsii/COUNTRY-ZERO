-- Country Zero: leaderboards, analytics, admin stats, configuration defaults, and privileges.

-- ------------------------------------------------------------------ leaderboards (verified server results only)
create or replace function public.get_leaderboard(p_kind text, p_date date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
  v_from date;
  v_to date;
begin
  if p_kind = 'daily' then v_from := p_date; v_to := p_date;
  elsif p_kind = 'weekly' then v_from := date_trunc('week', p_date)::date; v_to := v_from + 6;
  else raise exception 'kind_invalid'; end if;
  return (
    with totals as (
      select a.user_id, sum(coalesce(a.score, 0))::int as total, count(*) filter (where a.status = 'won')::int as wins,
             count(*)::int as played
      from public.attempts a where a.schedule_date between v_from and v_to and a.status <> 'in_progress'
      group by a.user_id
    ), ranked as (
      select t.*, rank() over (order by t.total desc, t.wins desc) as rnk, p.display_name
      from totals t join public.profiles p on p.user_id = t.user_id
    )
    select jsonb_build_object('kind', p_kind, 'from', v_from, 'to', v_to,
      'rows', coalesce((select jsonb_agg(jsonb_build_object('rank', rnk, 'display_name', display_name, 'total', total, 'wins', wins,
        'played', played, 'is_me', user_id = v_user) order by rnk, display_name) from (select * from ranked order by rnk limit 50) r), '[]'),
      'me', (select jsonb_build_object('rank', rnk, 'total', total, 'wins', wins, 'played', played) from ranked where user_id = v_user))
  );
end $$;

-- Player statistics + streak foundation (consecutive scheduled dates with a win).
create or replace function public.get_my_stats()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
  v_streak int := 0;
  v_d date := public.player_today(v_user);
begin
  -- Streak: count back from today (or yesterday if today has no win yet) while each day has at least one win.
  if not exists (select 1 from public.attempts where user_id = v_user and schedule_date = v_d and status = 'won') then v_d := v_d - 1; end if;
  while exists (select 1 from public.attempts where user_id = v_user and schedule_date = v_d and status = 'won') loop
    v_streak := v_streak + 1;
    v_d := v_d - 1;
  end loop;
  return (select jsonb_build_object('played', count(*), 'won', count(*) filter (where status = 'won'), 'lost', count(*) filter (where status = 'lost'),
    'best_score', max(score), 'average_score', round(avg(score) filter (where status <> 'in_progress'), 1), 'streak', v_streak,
    'perfect_games', count(*) filter (where status = 'won' and score = 100))
    from public.attempts where user_id = v_user);
end $$;

-- ------------------------------------------------------------------ client analytics (allow-listed, rate-limited, no PII)
create or replace function public.track_event(p_event text, p_props jsonb default '{}', p_anon_id text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := auth.uid();
  v_bucket text := coalesce(v_user::text, left(coalesce(p_anon_id, 'anon'), 64));
begin
  if p_event not in ('landing_viewed', 'registration_completed', 'archive_opened', 'result_shared', 'language_changed', 'how_to_play_opened') then
    raise exception 'event_invalid';
  end if;
  if p_props is null then p_props := '{}'; end if;
  if jsonb_typeof(p_props) <> 'object' or octet_length(p_props::text) > 1024 then raise exception 'props_invalid'; end if;
  if p_anon_id is not null and p_anon_id !~ '^[A-Za-z0-9-]{8,64}$' then raise exception 'anon_id_invalid'; end if;
  perform public.hit_rate_limit('event:' || v_bucket, 60, 60);
  perform public.hit_rate_limit('event:global', 5000, 60);
  insert into public.analytics_events (event, user_id, anon_id, props) values (p_event, v_user, case when v_user is null then p_anon_id end, p_props);
end $$;

-- ------------------------------------------------------------------ admin reporting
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
    'players', (select count(*) from public.profiles),
    'attempts', (select count(*) from public.attempts),
    'generation_failures', (select count(*) from public.generation_runs where not ok));
end $$;

create or replace function public.admin_analytics(p_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_since timestamptz := now() - make_interval(days => least(greatest(p_days, 1), 365));
begin
  perform public.require_admin();
  return jsonb_build_object(
    'window_days', p_days,
    'registered_players', (select count(*) from public.profiles),
    'new_players', (select count(*) from public.profiles where created_at >= v_since),
    'daily_active', (select coalesce(jsonb_agg(jsonb_build_object('day', d, 'players', n) order by d), '[]') from (
      select date_trunc('day', created_at)::date d, count(distinct user_id) n from public.analytics_events
      where created_at >= v_since and user_id is not null group by 1) x),
    'challenge_starts', (select count(*) from public.attempts where started_at >= v_since),
    'completed', (select count(*) from public.attempts where started_at >= v_since and status <> 'in_progress'),
    'completion_rate', (select round(avg(case when status <> 'in_progress' then 1 else 0 end)::numeric, 3) from public.attempts where started_at >= v_since),
    'win_rate', (select round(avg(case when status = 'won' then 1 else 0 end)::numeric, 3) from public.attempts where started_at >= v_since and status <> 'in_progress'),
    'average_score', (select round(avg(score)::numeric, 1) from public.attempts where started_at >= v_since and status <> 'in_progress'),
    'returning_players', (select count(*) from (select user_id from public.attempts where started_at >= v_since group by user_id having count(distinct schedule_date) >= 2) r),
    'language_distribution', (select coalesce(jsonb_object_agg(language, n), '{}') from (select language, count(*) n from public.profiles group by language) l),
    'acquisition_sources', (select coalesce(jsonb_object_agg(src, n), '{}') from (select coalesce(acquisition_source, 'direct') src, count(*) n from public.profiles group by 1) a),
    'events', (select coalesce(jsonb_object_agg(event, n), '{}') from (select event, count(*) n from public.analytics_events where created_at >= v_since group by event) e),
    'sample_size_note', 'Small samples are not statistically meaningful.');
end $$;

create or replace function public.admin_player_stats(p_limit int default 100)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.require_admin();
  return coalesce((select jsonb_agg(row_to_json(x)) from (
    select p.display_name, left(p.user_id::text, 8) as user_ref, p.language, p.timezone, p.created_at,
      count(a.id) as attempts, count(a.id) filter (where a.status = 'won') as wins, count(a.id) filter (where a.status = 'lost') as losses,
      round(avg(a.score) filter (where a.status <> 'in_progress'), 1) as avg_score, max(a.started_at) as last_played,
      exists (select 1 from public.user_roles r where r.user_id = p.user_id and r.role = 'admin') as is_admin
    from public.profiles p left join public.attempts a on a.user_id = p.user_id
    group by p.user_id order by max(a.started_at) desc nulls last, p.created_at desc limit least(greatest(p_limit, 1), 500)) x), '[]');
end $$;

-- ------------------------------------------------------------------ configuration defaults
insert into public.game_config (key, value, is_public, description) values
  ('mistake_budget', '100', true, 'Starting mistake points'),
  ('cooldown_hours', '12', true, 'Shared cooldown after a loss or after winning the last challenge of a date'),
  ('recovery_days', '7', true, 'Archive recovery window: today plus previous 6 calendar days'),
  ('schedule_timezone', '"UTC"', true, 'Canonical timezone for admin schedule views'),
  ('world_min_rounds', '8', false, null), ('world_max_rounds', '10', false, null),
  ('continent_min_rounds', '5', false, null), ('continent_max_rounds', '7', false, null),
  ('final_pool_min', '5', false, null), ('final_pool_max', '8', false, null),
  ('final_min_difficulty', '4', false, null), ('first_round_max_difficulty', '3', false, null),
  ('never_hidden', '["ISR"]', false, 'Countries that can never be the hidden country')
on conflict (key) do nothing;

-- ------------------------------------------------------------------ privileges
-- Supabase grants broad default privileges to anon/authenticated. Lock everything
-- down and re-grant only what the client needs; RLS still applies on top.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

grant select on public.countries, public.question_categories, public.game_config to anon, authenticated;
grant select on public.profiles, public.player_state, public.user_roles, public.attempts, public.attempt_rounds to authenticated;
grant select on public.questions, public.question_versions, public.question_events, public.data_sources, public.fact_attributes,
  public.country_facts, public.challenges, public.challenge_rounds, public.generation_runs, public.schedule_days,
  public.schedule_slots, public.analytics_events to authenticated; -- admin-only via RLS

-- Needed by RLS policy expressions
grant execute on function public.is_admin() to anon, authenticated;

-- Player RPCs
grant execute on function public.get_home(), public.get_calendar(date, date), public.get_day(date), public.start_attempt(uuid),
  public.get_attempt(uuid), public.submit_round(uuid, int, text[], uuid), public.update_profile(text, text, text),
  public.get_leaderboard(text, date), public.get_my_stats() to authenticated;
grant execute on function public.track_event(text, jsonb, text), public.get_challenge_public(uuid) to anon, authenticated;

-- Admin RPCs (each checks require_admin internally)
grant execute on function public.admin_save_question(uuid, jsonb), public.admin_duplicate_question(uuid),
  public.admin_set_question_status(uuid, public.question_status, text), public.admin_publish_question(uuid),
  public.admin_unpublish_question(uuid), public.admin_validate_question(uuid), public.admin_preview_rule(jsonb),
  public.admin_save_challenge(jsonb), public.admin_log_generation_failure(jsonb, jsonb, jsonb), public.admin_generator_pool(),
  public.admin_set_challenge_status(uuid, public.challenge_status), public.admin_set_schedule(date, uuid[], text),
  public.admin_publish_schedule(date), public.admin_unpublish_schedule(date), public.admin_dashboard(),
  public.admin_analytics(int), public.admin_player_stats(int) to authenticated;

alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
