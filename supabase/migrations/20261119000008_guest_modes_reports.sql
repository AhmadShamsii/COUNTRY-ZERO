-- Country Zero: redesign rules (2026-11-19).
--   * Mode-specific starting points (World 50, Continents 25), stored per attempt.
--   * Daily World progression: the next challenge unlocks only after a WIN.
--   * Final round must leave exactly one country; the survivor must be the hidden country to win.
--   * Unlimited Continents Mode (attempt kind 'continent'), no World cooldown.
--   * Guest players (Supabase anonymous auth), sign-in reminder state, guest-to-account claims.
--   * Question reports and player feedback.
-- Backward compatible: existing attempts keep their data (kind 'daily', starting_points 100).

-- ------------------------------------------------------------------ configuration
insert into public.game_config (key, value, is_public, description) values
  ('world_mistake_budget', '50', true, 'Starting points for World Daily challenges'),
  ('continent_mistake_budget', '25', true, 'Starting points for Continents Mode challenges'),
  ('signin_prompt_interval', '3', true, 'Guests see the sign-in reminder again after this many more completed challenges')
on conflict (key) do nothing;

create or replace function public.mode_budget(p_mode public.game_mode)
returns int language sql stable security definer set search_path = public, pg_temp as $fn$
  select case when p_mode = 'world' then public.cfg_int('world_mistake_budget', 50) else public.cfg_int('continent_mistake_budget', 25) end
$fn$;

create or replace function public.is_guest()
returns boolean language sql stable set search_path = public, pg_temp as $fn$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
$fn$;

-- ------------------------------------------------------------------ attempts: kind + starting points
alter table public.attempts add column if not exists kind text not null default 'daily';
alter table public.attempts add column if not exists starting_points int not null default 100;
alter table public.attempts add constraint attempts_kind_check check (kind in ('daily', 'continent'));
alter table public.attempts add constraint attempts_starting_points_check check (starting_points between 1 and 100);
alter table public.attempts alter column schedule_date drop not null;
alter table public.attempts alter column slot drop not null;
alter table public.attempts add constraint attempts_kind_schedule check ((kind = 'daily') = (schedule_date is not null and slot is not null));
alter table public.attempts drop constraint if exists attempts_user_id_challenge_id_key;
create unique index if not exists attempts_daily_unique on public.attempts (user_id, challenge_id) where kind = 'daily';
drop index if exists public.attempts_one_active_per_user;
create unique index if not exists attempts_one_active_per_kind on public.attempts (user_id, kind) where status = 'in_progress';
create index if not exists attempts_user_kind_idx on public.attempts (user_id, kind, challenge_id);

-- ------------------------------------------------------------------ player state: reminder
alter table public.player_state add column if not exists signin_prompt_mark int;

-- Guests get a readable name.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_name text := left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
    case when coalesce(new.is_anonymous, false) then 'Guest ' || upper(left(replace(new.id::text, '-', ''), 4)) end,
    split_part(coalesce(new.email, 'player'), '@', 1)), 32);
  v_lang text := coalesce(new.raw_user_meta_data ->> 'language', 'en');
  v_tz text := coalesce(new.raw_user_meta_data ->> 'timezone', 'UTC');
  v_src text := left(new.raw_user_meta_data ->> 'acquisition_source', 64);
begin
  if char_length(v_name) < 2 then v_name := 'Player'; end if;
  if v_name ~ '[<>]' then v_name := 'Player'; end if;
  if v_lang not in ('en', 'es', 'fr', 'de', 'pt', 'ar') then v_lang := 'en'; end if;
  if not public.valid_timezone(v_tz) then v_tz := 'UTC'; end if;
  insert into public.profiles (user_id, display_name, language, timezone, acquisition_source)
  values (new.id, v_name, v_lang, v_tz, v_src) on conflict do nothing;
  insert into public.player_state (user_id) values (new.id) on conflict do nothing;
  return new;
end $fn$;

-- ------------------------------------------------------------------ progression: next slot needs a win
create or replace function public.slot_block_reason(p_user uuid, p_date date, p_slot int)
returns text language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_today date := public.player_today(p_user);
  v_att public.attempts;
  v_prev public.attempts;
  v_state public.player_state;
  v_window int := public.cfg_int('recovery_days', 7);
  v_cid uuid;
begin
  select s.challenge_id into v_cid from public.schedule_slots s join public.schedule_days d using (schedule_date)
  where s.schedule_date = p_date and s.slot = p_slot and d.status = 'published';
  if v_cid is null then return 'not_published'; end if;
  select * into v_att from public.attempts where user_id = p_user and challenge_id = v_cid and kind = 'daily';
  if v_att.id is not null then return case when v_att.status = 'in_progress' then 'resume' else 'already_attempted' end; end if;
  if p_date > v_today then return 'not_yet_available'; end if;
  if p_date < v_today - (v_window - 1) then return 'expired'; end if;
  -- Cooldown wins over every other block, so the player always sees when they can play next.
  select * into v_state from public.player_state where user_id = p_user;
  if v_state.cooldown_until is not null and v_state.cooldown_until > now() then return 'cooldown_active'; end if;
  if p_slot > 1 then
    select a.* into v_prev from public.attempts a join public.schedule_slots s on s.challenge_id = a.challenge_id
    where a.user_id = p_user and a.kind = 'daily' and s.schedule_date = p_date and s.slot = p_slot - 1;
    if v_prev.id is null or v_prev.status = 'in_progress' then return 'locked'; end if;
    if v_prev.status = 'lost' then return 'locked_after_loss'; end if;
  end if;
  if exists (select 1 from public.attempts where user_id = p_user and kind = 'daily' and status = 'in_progress') then return 'other_attempt_in_progress'; end if;
  return null;
end $fn$;

-- ------------------------------------------------------------------ attempt view
-- Player-facing source links: repository links are not informational pages, so they are hidden.
create or replace function public.public_source_url(p_url text)
returns text language sql immutable set search_path = public, pg_temp as $fn$
  select case when p_url is null or p_url !~* '^https://' or p_url ~* '^https://(www\.)?(github\.com|raw\.githubusercontent\.com|gitlab\.com)/' then null else p_url end
$fn$;

create or replace function public.attempt_view(p_attempt_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_a public.attempts;
  v_c public.challenges;
  v_cur jsonb;
  v_hist jsonb;
  v_remaining jsonb;
  v_last_active text[];
  v_last_elim text[];
begin
  select * into v_a from public.attempts where id = p_attempt_id and user_id = auth.uid();
  if v_a.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into v_c from public.challenges where id = v_a.challenge_id;

  if v_a.status = 'in_progress' then
    select jsonb_build_object('round_no', cr.round_no, 'statement', qv.statement, 'statement_i18n', qv.statement_i18n,
      'category_id', qv.category_id, 'difficulty', qv.difficulty, 'active_ids', to_jsonb(cr.active_before),
      'is_final', cr.round_no = v_a.round_count)
    into v_cur
    from public.challenge_rounds cr join public.question_versions qv on qv.id = cr.question_version_id
    where cr.challenge_id = v_a.challenge_id and cr.round_no = v_a.current_round;
  end if;

  -- Only rounds the player has submitted are described (their answers are already revealed).
  select coalesce(jsonb_agg(jsonb_build_object('round_no', ar.round_no, 'question_id', qv.question_id, 'statement', qv.statement, 'statement_i18n', qv.statement_i18n,
      'category_id', qv.category_id, 'difficulty', qv.difficulty, 'explanation', qv.explanation, 'explanation_i18n', qv.explanation_i18n,
      'source_name', qv.source_name, 'source_url', public.public_source_url(qv.source_url), 'reference_period', qv.reference_period,
      'selected', to_jsonb(ar.selected_ids), 'correct', to_jsonb(ar.correct_ids), 'missed', to_jsonb(ar.missed_ids),
      'incorrect', to_jsonb(ar.incorrect_ids), 'eliminated', to_jsonb(cr.eliminated_ids),
      'active_before_count', cardinality(cr.active_before),
      'remaining_count', cardinality(cr.active_before) - cardinality(cr.eliminated_ids),
      'points_lost', ar.points_lost, 'remaining_after', ar.remaining_after) order by ar.round_no), '[]')
  into v_hist
  from public.attempt_rounds ar
  join public.challenge_rounds cr on cr.challenge_id = v_a.challenge_id and cr.round_no = ar.round_no
  join public.question_versions qv on qv.id = cr.question_version_id
  where ar.attempt_id = v_a.id;

  if v_a.status <> 'in_progress' then
    select cr.active_before, cr.eliminated_ids into v_last_active, v_last_elim
    from public.challenge_rounds cr
    where cr.challenge_id = v_a.challenge_id
      and cr.round_no = (select max(round_no) from public.attempt_rounds where attempt_id = v_a.id);
    select to_jsonb(coalesce(array_agg(x order by x), '{}')) into v_remaining
    from unnest(v_last_active) x where not (x = any (v_last_elim));
  end if;

  return jsonb_build_object(
    'id', v_a.id, 'challenge_id', v_a.challenge_id, 'kind', v_a.kind, 'schedule_date', v_a.schedule_date, 'slot', v_a.slot,
    'mode', v_c.mode, 'continent', v_c.continent, 'initial_count', cardinality(v_c.initial_country_ids),
    'status', v_a.status, 'is_recovery', v_a.is_recovery, 'current_round', v_a.current_round, 'round_count', v_a.round_count,
    'starting_points', v_a.starting_points,
    'mistakes_remaining', v_a.mistakes_remaining, 'correct_count', v_a.correct_count, 'missed_count', v_a.missed_count,
    'incorrect_count', v_a.incorrect_count, 'score', v_a.score, 'started_at', v_a.started_at, 'finished_at', v_a.finished_at,
    'completion_ms', v_a.completion_ms, 'current', v_cur, 'history', v_hist,
    'remaining_ids', v_remaining,
    'hidden_country_id', case when v_a.status = 'won' then v_c.hidden_country_id end,
    'last_slot', coalesce(public.last_slot_of(v_a.schedule_date), 0),
    'server_now', now());
end $fn$;

-- ------------------------------------------------------------------ start (daily)
create or replace function public.start_attempt(p_challenge_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_slot public.schedule_slots;
  v_existing public.attempts;
  v_reason text;
  v_c public.challenges;
  v_id uuid;
  v_today date;
  v_budget int;
begin
  perform public.hit_rate_limit('start:' || v_user, 20, 60);
  -- Serialize all progression changes for this player (multiple tabs/devices).
  perform 1 from public.player_state where user_id = v_user for update;
  if not found then insert into public.player_state (user_id) values (v_user); end if;

  select s.* into v_slot from public.schedule_slots s join public.schedule_days d using (schedule_date)
  where s.challenge_id = p_challenge_id and d.status = 'published';
  if v_slot.challenge_id is null then raise exception 'not_published'; end if;

  select * into v_existing from public.attempts where user_id = v_user and challenge_id = p_challenge_id and kind = 'daily';
  if v_existing.id is not null then
    if v_existing.status = 'in_progress' then return public.attempt_view(v_existing.id); end if;
    raise exception 'already_attempted';
  end if;

  v_reason := public.slot_block_reason(v_user, v_slot.schedule_date, v_slot.slot);
  if v_reason is not null then raise exception '%', v_reason; end if;

  select * into v_c from public.challenges where id = p_challenge_id;
  v_today := public.player_today(v_user);
  v_budget := public.mode_budget(v_c.mode);
  insert into public.attempts (user_id, challenge_id, kind, schedule_date, slot, is_recovery, round_count, starting_points, mistakes_remaining)
  values (v_user, p_challenge_id, 'daily', v_slot.schedule_date, v_slot.slot, v_slot.schedule_date < v_today, v_c.round_count, v_budget, v_budget)
  returning id into v_id;
  update public.player_state set active_attempt_id = v_id, updated_at = now() where user_id = v_user;
  perform public.log_event('challenge_started', jsonb_build_object('mode', v_c.mode, 'kind', 'daily', 'slot', v_slot.slot, 'recovery', v_slot.schedule_date < v_today, 'guest', public.is_guest()));
  if v_slot.schedule_date < v_today then
    perform public.log_event('recovered_challenge_started', jsonb_build_object('days_ago', v_today - v_slot.schedule_date));
  end if;
  return public.attempt_view(v_id);
end $fn$;

-- ------------------------------------------------------------------ start (continents, unlimited)
create or replace function public.start_continent_attempt(p_continent public.continent_group)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_existing public.attempts;
  v_existing_cont public.continent_group;
  v_c public.challenges;
  v_id uuid;
  v_budget int := public.mode_budget('continent');
begin
  if p_continent is null then raise exception 'continent_invalid'; end if;
  perform public.hit_rate_limit('start:' || v_user, 20, 60);
  perform 1 from public.player_state where user_id = v_user for update;
  if not found then insert into public.player_state (user_id) values (v_user); end if;

  select a.* into v_existing from public.attempts a where a.user_id = v_user and a.kind = 'continent' and a.status = 'in_progress';
  if v_existing.id is not null then
    select continent into v_existing_cont from public.challenges where id = v_existing.challenge_id;
    if v_existing_cont = p_continent then return public.attempt_view(v_existing.id); end if;
    raise exception 'continent_in_progress';
  end if;

  -- Least-played challenge for this player first, then the one played longest ago, then random.
  select c.* into v_c from public.challenges c
  where c.mode = 'continent' and c.continent = p_continent and c.status = 'published'
  order by (select count(*) from public.attempts a where a.user_id = v_user and a.challenge_id = c.id),
           (select max(a.started_at) from public.attempts a where a.user_id = v_user and a.challenge_id = c.id) nulls first,
           random()
  limit 1;
  if v_c.id is null then raise exception 'no_challenge_available'; end if;

  insert into public.attempts (user_id, challenge_id, kind, schedule_date, slot, is_recovery, round_count, starting_points, mistakes_remaining)
  values (v_user, v_c.id, 'continent', null, null, false, v_c.round_count, v_budget, v_budget)
  returning id into v_id;
  perform public.log_event('challenge_started', jsonb_build_object('mode', 'continent', 'kind', 'continent', 'continent', p_continent, 'guest', public.is_guest()));
  return public.attempt_view(v_id);
end $fn$;

-- ------------------------------------------------------------------ submit (authoritative scoring)
create or replace function public.submit_round(p_attempt_id uuid, p_round_no int, p_selected text[], p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_a public.attempts;
  v_cr public.challenge_rounds;
  v_prev public.attempt_rounds;
  v_hidden text;
  v_sel text[];
  v_correct text[];
  v_missed text[];
  v_incorrect text[];
  v_survivors text[];
  v_points int;
  v_remaining int;
  v_status public.attempt_status := 'in_progress';
  v_now timestamptz := now();
  v_cool boolean := false;
  v_final boolean;
begin
  if p_request_id is null then raise exception 'request_id_required'; end if;
  if p_round_no is null or p_round_no < 1 then raise exception 'round_out_of_order'; end if;
  if p_selected is null then p_selected := '{}'; end if;
  if cardinality(p_selected) > 250 then raise exception 'invalid_selection'; end if;

  select * into v_a from public.attempts where id = p_attempt_id and user_id = v_user for update;
  if v_a.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;

  -- Idempotent replay: the same request id returns the stored outcome without rescoring.
  select * into v_prev from public.attempt_rounds where attempt_id = v_a.id and request_id = p_request_id;
  if v_prev.attempt_id is not null then
    select * into v_cr from public.challenge_rounds where challenge_id = v_a.challenge_id and round_no = v_prev.round_no;
    return jsonb_build_object('replayed', true, 'outcome', jsonb_build_object('round_no', v_prev.round_no, 'correct', to_jsonb(v_prev.correct_ids),
      'missed', to_jsonb(v_prev.missed_ids), 'incorrect', to_jsonb(v_prev.incorrect_ids), 'points_lost', v_prev.points_lost,
      'eliminated', to_jsonb(v_cr.eliminated_ids), 'remaining_count', cardinality(v_cr.active_before) - cardinality(v_cr.eliminated_ids),
      'remaining_after', v_prev.remaining_after),
      'attempt', public.attempt_view(v_a.id));
  end if;

  if v_a.status <> 'in_progress' then raise exception 'attempt_finished'; end if;
  if p_round_no <> v_a.current_round then raise exception 'round_out_of_order'; end if;

  select * into v_cr from public.challenge_rounds where challenge_id = v_a.challenge_id and round_no = p_round_no;
  if v_cr.challenge_id is null then raise exception 'round_out_of_order'; end if;

  select coalesce(array_agg(distinct x order by x), '{}') into v_sel from unnest(p_selected) x;
  if cardinality(v_sel) <> cardinality(p_selected) then raise exception 'invalid_selection'; end if;
  if exists (select 1 from unnest(v_sel) x where not (x = any (v_cr.active_before))) then raise exception 'invalid_selection'; end if;

  -- Final round: the player must leave exactly one country. Rejected before anything is recorded or scored.
  v_final := p_round_no = v_a.round_count;
  if v_final then
    select coalesce(array_agg(x order by x), '{}') into v_survivors from unnest(v_cr.active_before) x where not (x = any (v_sel));
    if cardinality(v_survivors) <> 1 then raise exception 'final_must_leave_one'; end if;
  end if;

  perform public.hit_rate_limit('submit:' || v_user, 30, 60);

  select coalesce(array_agg(x order by x), '{}') into v_correct from unnest(v_sel) x where x = any (v_cr.eliminated_ids);
  select coalesce(array_agg(x order by x), '{}') into v_incorrect from unnest(v_sel) x where not (x = any (v_cr.eliminated_ids));
  select coalesce(array_agg(x order by x), '{}') into v_missed from unnest(v_cr.eliminated_ids) x where not (x = any (v_sel));
  v_points := cardinality(v_missed) + cardinality(v_incorrect);
  v_remaining := greatest(0, v_a.mistakes_remaining - v_points);

  insert into public.attempt_rounds (attempt_id, round_no, request_id, selected_ids, correct_ids, missed_ids, incorrect_ids, points_lost, remaining_after)
  values (v_a.id, p_round_no, p_request_id, v_sel, v_correct, v_missed, v_incorrect, v_points, v_remaining);

  if v_remaining = 0 then
    v_status := 'lost';
  elsif v_final then
    select hidden_country_id into v_hidden from public.challenges where id = v_a.challenge_id;
    -- Points left are not enough: the one country left standing must be the hidden one.
    v_status := case when v_survivors[1] = v_hidden then 'won' else 'lost' end;
  end if;
  if v_a.kind = 'daily' then
    v_cool := v_status = 'lost' or (v_status = 'won' and v_a.slot >= public.last_slot_of(v_a.schedule_date));
  end if;

  update public.attempts set
    mistakes_remaining = v_remaining,
    correct_count = correct_count + cardinality(v_correct),
    missed_count = missed_count + cardinality(v_missed),
    incorrect_count = incorrect_count + cardinality(v_incorrect),
    current_round = case when v_status = 'in_progress' then current_round + 1 else current_round end,
    status = v_status,
    score = case when v_status = 'won' then v_remaining when v_status = 'lost' then 0 end,
    finished_at = case when v_status <> 'in_progress' then v_now end,
    completion_ms = case when v_status <> 'in_progress' then (extract(epoch from (v_now - started_at)) * 1000)::bigint end
  where id = v_a.id;

  if v_status <> 'in_progress' then
    update public.player_state set
      active_attempt_id = case when v_a.kind = 'daily' then null else active_attempt_id end,
      cooldown_until = case when v_cool then v_now + make_interval(hours => public.cfg_int('cooldown_hours', 12)) else cooldown_until end,
      cooldown_reason = case when v_cool then (case when v_status = 'lost' then 'loss' else 'set_complete' end) else cooldown_reason end,
      updated_at = v_now
    where user_id = v_user;
    perform public.log_event(case when v_status = 'won' then 'challenge_won' else 'challenge_lost' end,
      jsonb_build_object('score', v_remaining, 'rounds', p_round_no, 'slot', v_a.slot, 'kind', v_a.kind));
  end if;
  perform public.log_event('round_submitted', jsonb_build_object('round', p_round_no, 'points_lost', v_points, 'kind', v_a.kind));

  return jsonb_build_object('replayed', false,
    'outcome', jsonb_build_object('round_no', p_round_no, 'correct', to_jsonb(v_correct), 'missed', to_jsonb(v_missed),
      'incorrect', to_jsonb(v_incorrect), 'points_lost', v_points, 'eliminated', to_jsonb(v_cr.eliminated_ids),
      'remaining_count', cardinality(v_cr.active_before) - cardinality(v_cr.eliminated_ids), 'remaining_after', v_remaining),
    'attempt', public.attempt_view(v_a.id));
end $fn$;

-- ------------------------------------------------------------------ home, calendar, day (daily attempts only)
create or replace function public.signin_prompt_due(p_user uuid)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_done int;
  v_mark int;
begin
  if not public.is_guest() then return false; end if;
  select count(*) into v_done from public.attempts where user_id = p_user and status <> 'in_progress';
  select signin_prompt_mark into v_mark from public.player_state where user_id = p_user;
  return v_done >= 1 and (v_mark is null or v_done - v_mark >= public.cfg_int('signin_prompt_interval', 3));
end $fn$;

create or replace function public.dismiss_signin_prompt()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_done int;
begin
  select count(*) into v_done from public.attempts where user_id = v_user and status <> 'in_progress';
  insert into public.player_state (user_id, signin_prompt_mark) values (v_user, v_done)
  on conflict (user_id) do update set signin_prompt_mark = excluded.signin_prompt_mark, updated_at = now();
  return jsonb_build_object('completed', v_done, 'due', false);
end $fn$;

create or replace function public.get_home()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_today date := public.player_today(v_user);
  v_state public.player_state;
  v_next jsonb;
  v_active jsonb;
  v_active_cont jsonb;
  v_slots jsonb;
begin
  select * into v_state from public.player_state where user_id = v_user;
  select jsonb_build_object('id', a.id, 'challenge_id', a.challenge_id, 'schedule_date', a.schedule_date, 'slot', a.slot, 'current_round', a.current_round, 'round_count', a.round_count)
  into v_active from public.attempts a where a.user_id = v_user and a.kind = 'daily' and a.status = 'in_progress';
  select jsonb_build_object('id', a.id, 'continent', c.continent, 'current_round', a.current_round, 'round_count', a.round_count)
  into v_active_cont from public.attempts a join public.challenges c on c.id = a.challenge_id
  where a.user_id = v_user and a.kind = 'continent' and a.status = 'in_progress';

  select coalesce(jsonb_agg(jsonb_build_object('slot', s.slot, 'challenge_id', s.challenge_id, 'mode', c.mode, 'continent', c.continent,
      'round_count', c.round_count, 'initial_count', cardinality(c.initial_country_ids),
      'attempt_status', a.status, 'score', a.score, 'attempt_id', a.id,
      'block_reason', public.slot_block_reason(v_user, v_today, s.slot)) order by s.slot), '[]')
  into v_slots
  from public.schedule_slots s join public.schedule_days d using (schedule_date)
  join public.challenges c on c.id = s.challenge_id
  left join public.attempts a on a.challenge_id = s.challenge_id and a.user_id = v_user and a.kind = 'daily'
  where s.schedule_date = v_today and d.status = 'published';

  select x into v_next from jsonb_array_elements(v_slots) x where x ->> 'block_reason' is null or x ->> 'block_reason' = 'resume' order by (x ->> 'slot')::int limit 1;

  return jsonb_build_object('server_now', now(), 'today', v_today, 'timezone', public.player_timezone(v_user),
    'cooldown_until', case when v_state.cooldown_until > now() then v_state.cooldown_until end,
    'cooldown_reason', case when v_state.cooldown_until > now() then v_state.cooldown_reason end,
    'active_attempt', v_active, 'active_continent_attempt', v_active_cont, 'today_slots', v_slots, 'next', v_next,
    'recovery_days', public.cfg_int('recovery_days', 7),
    'is_guest', public.is_guest(),
    'signin_prompt_due', public.signin_prompt_due(v_user),
    'budgets', jsonb_build_object('world', public.mode_budget('world'), 'continent', public.mode_budget('continent')));
end $fn$;

create or replace function public.get_calendar(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
begin
  if p_to < p_from or p_to - p_from > 62 then raise exception 'range_invalid'; end if;
  return jsonb_build_object('today', public.player_today(v_user), 'recovery_days', public.cfg_int('recovery_days', 7), 'days', coalesce((
    select jsonb_agg(jsonb_build_object('date', d.schedule_date, 'challenge_count', (select count(*) from public.schedule_slots s where s.schedule_date = d.schedule_date),
      'attempts', coalesce((select jsonb_agg(jsonb_build_object('slot', a.slot, 'status', a.status, 'score', a.score) order by a.slot)
        from public.attempts a where a.user_id = v_user and a.kind = 'daily' and a.schedule_date = d.schedule_date), '[]')) order by d.schedule_date)
    from public.schedule_days d where d.status = 'published' and d.schedule_date between p_from and p_to), '[]'));
end $fn$;

create or replace function public.get_day(p_date date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_today date := public.player_today(v_user);
begin
  if not exists (select 1 from public.schedule_days where schedule_date = p_date and status = 'published') then
    return jsonb_build_object('date', p_date, 'today', v_today, 'published', false, 'slots', '[]'::jsonb);
  end if;
  return jsonb_build_object('date', p_date, 'today', v_today, 'published', true,
    'cooldown_until', (select cooldown_until from public.player_state where user_id = v_user and cooldown_until > now()),
    'slots', (select coalesce(jsonb_agg(jsonb_build_object('slot', s.slot, 'challenge_id', s.challenge_id, 'mode', c.mode, 'continent', c.continent,
      'round_count', c.round_count, 'initial_count', cardinality(c.initial_country_ids),
      'attempt', case when a.id is null then null else jsonb_build_object('id', a.id, 'status', a.status, 'score', a.score,
        'mistakes_remaining', a.mistakes_remaining, 'starting_points', a.starting_points, 'is_recovery', a.is_recovery, 'finished_at', a.finished_at,
        'correct_count', a.correct_count, 'missed_count', a.missed_count, 'incorrect_count', a.incorrect_count) end,
      'block_reason', public.slot_block_reason(v_user, p_date, s.slot)) order by s.slot), '[]')
      from public.schedule_slots s join public.challenges c on c.id = s.challenge_id
      left join public.attempts a on a.challenge_id = s.challenge_id and a.user_id = v_user and a.kind = 'daily'
      where s.schedule_date = p_date));
end $fn$;

-- Leaderboards count official daily results only (Continents Mode is unlimited practice).
create or replace function public.get_leaderboard(p_kind text, p_date date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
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
      from public.attempts a where a.kind = 'daily' and a.schedule_date between v_from and v_to and a.status <> 'in_progress'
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
end $fn$;

create or replace function public.get_my_stats()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_streak int := 0;
  v_d date := public.player_today(v_user);
begin
  if not exists (select 1 from public.attempts where user_id = v_user and kind = 'daily' and schedule_date = v_d and status = 'won') then v_d := v_d - 1; end if;
  while exists (select 1 from public.attempts where user_id = v_user and kind = 'daily' and schedule_date = v_d and status = 'won') loop
    v_streak := v_streak + 1;
    v_d := v_d - 1;
  end loop;
  return (select jsonb_build_object('played', count(*), 'won', count(*) filter (where status = 'won'), 'lost', count(*) filter (where status = 'lost'),
    'best_score', max(score), 'average_score', round(avg(score) filter (where status <> 'in_progress'), 1), 'streak', v_streak,
    'perfect_games', count(*) filter (where status = 'won' and score = starting_points),
    'continent_played', count(*) filter (where kind = 'continent' and status <> 'in_progress'))
    from public.attempts where user_id = v_user);
end $fn$;

-- ------------------------------------------------------------------ guest -> account claims
create table if not exists public.guest_claims (
  token_hash text primary key,
  guest_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '2 hours'
);
alter table public.guest_claims enable row level security; -- no policies: only definer functions touch it

-- Called by the guest session right before signing in. Only that session can obtain the token.
create or replace function public.create_guest_claim()
returns text language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if not public.is_guest() then raise exception 'not_guest'; end if;
  perform public.hit_rate_limit('claim:' || v_user, 10, 600);
  delete from public.guest_claims where guest_id = v_user or expires_at < now();
  insert into public.guest_claims (token_hash, guest_id) values (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_user);
  return v_token;
end $fn$;

-- Called by the signed-in account. Moves the guest's results without creating duplicates and keeps the later cooldown.
create or replace function public.claim_guest_progress(p_token text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_guest uuid;
  v_moved int := 0;
  v_gs public.player_state;
begin
  if public.is_guest() then raise exception 'still_guest'; end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'claim_invalid'; end if;
  perform public.hit_rate_limit('claim:' || v_user, 10, 600);
  delete from public.guest_claims where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') and expires_at > now()
  returning guest_id into v_guest;
  if v_guest is null then raise exception 'claim_invalid'; end if;
  if v_guest = v_user then return jsonb_build_object('moved', 0); end if;

  -- Lock both players in a fixed order to avoid deadlocks with concurrent starts/submits.
  insert into public.player_state (user_id) values (v_user) on conflict do nothing;
  perform 1 from public.player_state where user_id in (v_user, v_guest) order by user_id for update;

  update public.attempts a set user_id = v_user
  where a.user_id = v_guest
    and not (a.kind = 'daily' and exists (select 1 from public.attempts b where b.user_id = v_user and b.kind = 'daily' and b.challenge_id = a.challenge_id))
    and not (a.status = 'in_progress' and exists (select 1 from public.attempts b where b.user_id = v_user and b.kind = a.kind and b.status = 'in_progress'));
  get diagnostics v_moved = row_count;

  select * into v_gs from public.player_state where user_id = v_guest;
  update public.player_state p set
    cooldown_until = case when v_gs.cooldown_until is not null and (p.cooldown_until is null or v_gs.cooldown_until > p.cooldown_until) then v_gs.cooldown_until else p.cooldown_until end,
    cooldown_reason = case when v_gs.cooldown_until is not null and (p.cooldown_until is null or v_gs.cooldown_until > p.cooldown_until) then v_gs.cooldown_reason else p.cooldown_reason end,
    active_attempt_id = coalesce(p.active_attempt_id, (select id from public.attempts where user_id = v_user and kind = 'daily' and status = 'in_progress')),
    updated_at = now()
  where p.user_id = v_user;
  update public.player_state set active_attempt_id = null where user_id = v_guest;
  perform public.log_event('guest_claimed', jsonb_build_object('moved', v_moved));
  return jsonb_build_object('moved', v_moved);
end $fn$;

-- ------------------------------------------------------------------ question reports
create table if not exists public.question_reports (
  id bigint generated always as identity primary key,
  question_id uuid not null references public.questions (id),
  question_version_id uuid references public.question_versions (id),
  challenge_id uuid references public.challenges (id),
  attempt_id uuid references public.attempts (id) on delete set null,
  round_no int,
  suggested_country_ids text[] not null default '{}',
  explanation text not null check (char_length(explanation) between 10 and 1000),
  supporting_source_url text check (supporting_source_url is null or (char_length(supporting_source_url) <= 500 and supporting_source_url ~ '^https?://[^\s<>"'']+$')),
  reporter_id uuid references auth.users (id) on delete set null,
  reporter_is_guest boolean not null default false,
  status text not null default 'pending_review' check (status in ('pending_review', 'accepted', 'rejected', 'needs_investigation')),
  admin_notes text not null default '' check (char_length(admin_notes) <= 2000),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null,
  unique (reporter_id, attempt_id, round_no)
);
alter table public.question_reports enable row level security;
create policy question_reports_admin_read on public.question_reports for select to authenticated using (public.is_admin());
create index if not exists question_reports_status_idx on public.question_reports (status, created_at desc);

create or replace function public.submit_question_report(p_attempt_id uuid, p_round_no int, p_country_ids text[], p_explanation text, p_source_url text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_a public.attempts;
  v_qv public.question_versions;
  v_ids text[];
  v_expl text := trim(coalesce(p_explanation, ''));
  v_url text := nullif(trim(coalesce(p_source_url, '')), '');
  v_id bigint;
begin
  select * into v_a from public.attempts where id = p_attempt_id and user_id = v_user;
  if v_a.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  -- Only rounds the player has already submitted can be reported.
  if not exists (select 1 from public.attempt_rounds where attempt_id = v_a.id and round_no = p_round_no) then raise exception 'not_found' using errcode = 'P0002'; end if;
  select qv.* into v_qv from public.challenge_rounds cr join public.question_versions qv on qv.id = cr.question_version_id
  where cr.challenge_id = v_a.challenge_id and cr.round_no = p_round_no;

  select coalesce(array_agg(distinct x order by x), '{}') into v_ids from unnest(coalesce(p_country_ids, '{}')) x;
  if cardinality(v_ids) > 25 then raise exception 'report_invalid'; end if;
  if exists (select 1 from unnest(v_ids) x where not exists (select 1 from public.countries c where c.id = x)) then raise exception 'report_invalid'; end if;
  if char_length(v_expl) < 10 or char_length(v_expl) > 1000 then raise exception 'report_explanation_invalid'; end if;
  if v_url is not null and (char_length(v_url) > 500 or v_url !~ '^https?://[^\s<>"'']+$') then raise exception 'report_url_invalid'; end if;
  perform public.hit_rate_limit('report:' || v_user, 5, 600);

  insert into public.question_reports (question_id, question_version_id, challenge_id, attempt_id, round_no, suggested_country_ids, explanation, supporting_source_url, reporter_id, reporter_is_guest)
  values (v_qv.question_id, v_qv.id, v_a.challenge_id, v_a.id, p_round_no, v_ids, v_expl, v_url, v_user, public.is_guest())
  on conflict (reporter_id, attempt_id, round_no) do nothing
  returning id into v_id;
  if v_id is null then raise exception 'already_reported'; end if;
  return jsonb_build_object('id', v_id, 'status', 'pending_review');
end $fn$;

create or replace function public.admin_list_question_reports(p_status text default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id, 'status', r.status, 'created_at', r.created_at, 'reviewed_at', r.reviewed_at,
      'question_id', r.question_id, 'question_version_id', r.question_version_id, 'version', qv.version,
      'statement', qv.statement, 'question_status', q.status, 'round_no', r.round_no, 'challenge_id', r.challenge_id,
      'suggested_country_ids', to_jsonb(r.suggested_country_ids), 'explanation', r.explanation,
      'supporting_source_url', r.supporting_source_url, 'admin_notes', r.admin_notes,
      'reporter', coalesce(p.display_name, '—'), 'reporter_is_guest', r.reporter_is_guest) order by r.created_at desc)
    from public.question_reports r
    join public.questions q on q.id = r.question_id
    left join public.question_versions qv on qv.id = r.question_version_id
    left join public.profiles p on p.user_id = r.reporter_id
    where p_status is null or r.status = p_status), '[]');
end $fn$;

-- Changes review fields only. A report never edits a question or a challenge.
create or replace function public.admin_update_question_report(p_id bigint, p_status text, p_notes text)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  if p_status not in ('pending_review', 'accepted', 'rejected', 'needs_investigation') then raise exception 'status_invalid'; end if;
  if char_length(coalesce(p_notes, '')) > 2000 then raise exception 'notes_too_long'; end if;
  update public.question_reports set status = p_status, admin_notes = coalesce(p_notes, ''),
    reviewed_at = case when p_status = 'pending_review' then null else now() end,
    reviewed_by = case when p_status = 'pending_review' then null else auth.uid() end
  where id = p_id;
  if not found then raise exception 'not_found'; end if;
end $fn$;

-- ------------------------------------------------------------------ feedback
create table if not exists public.feedback (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete set null,
  kind text not null default 'feedback' check (kind in ('feedback', 'contact')),
  message text not null check (char_length(message) between 5 and 2000),
  contact text check (contact is null or char_length(contact) <= 200),
  created_at timestamptz not null default now()
);
alter table public.feedback enable row level security;
create policy feedback_admin_read on public.feedback for select to authenticated using (public.is_admin());

create or replace function public.submit_feedback(p_kind text, p_message text, p_contact text)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_msg text := trim(coalesce(p_message, ''));
begin
  if coalesce(p_kind, 'feedback') not in ('feedback', 'contact') then raise exception 'feedback_invalid'; end if;
  if char_length(v_msg) < 5 or char_length(v_msg) > 2000 then raise exception 'feedback_invalid'; end if;
  if p_contact is not null and char_length(p_contact) > 200 then raise exception 'feedback_invalid'; end if;
  perform public.hit_rate_limit('feedback:' || v_user, 5, 600);
  insert into public.feedback (user_id, kind, message, contact) values (v_user, coalesce(p_kind, 'feedback'), v_msg, nullif(trim(coalesce(p_contact, '')), ''));
end $fn$;

create or replace function public.admin_list_feedback()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'message', f.message, 'contact', f.contact,
    'created_at', f.created_at, 'author', coalesce(p.display_name, '—')) order by f.created_at desc)
    from (select * from public.feedback order by created_at desc limit 200) f left join public.profiles p on p.user_id = f.user_id), '[]');
end $fn$;

-- Analytics: allow the new client events.
create or replace function public.track_event(p_event text, p_props jsonb default '{}', p_anon_id text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := auth.uid();
  v_bucket text := coalesce(v_user::text, left(coalesce(p_anon_id, 'anon'), 64));
begin
  if p_event not in ('landing_viewed', 'registration_completed', 'archive_opened', 'result_shared', 'language_changed', 'how_to_play_opened',
                     'signin_prompt_shown', 'signin_prompt_later', 'continent_selected', 'sound_toggled') then
    raise exception 'event_invalid';
  end if;
  if p_props is null then p_props := '{}'; end if;
  if jsonb_typeof(p_props) <> 'object' or octet_length(p_props::text) > 1024 then raise exception 'props_invalid'; end if;
  if p_anon_id is not null and p_anon_id !~ '^[A-Za-z0-9-]{8,64}$' then raise exception 'anon_id_invalid'; end if;
  perform public.hit_rate_limit('event:' || v_bucket, 60, 60);
  perform public.hit_rate_limit('event:global', 5000, 60);
  insert into public.analytics_events (event, user_id, anon_id, props) values (p_event, v_user, case when v_user is null then p_anon_id end, p_props);
end $fn$;

-- Player-facing data sources: informational pages instead of repositories.
alter table public.data_sources alter column url drop not null;
update public.data_sources set url = 'https://ourworldindata.org/energy' where id = 'owid_energy' and url ~* 'github\.com';
update public.data_sources set url = 'https://ourworldindata.org/co2-and-greenhouse-gas-emissions' where id = 'owid_co2' and url ~* 'github\.com';
update public.data_sources set url = null where id in ('mledoze', 'derived') and url ~* 'github\.com';

-- ------------------------------------------------------------------ privileges
revoke all on public.guest_claims, public.question_reports, public.feedback from anon, authenticated;
grant select on public.question_reports, public.feedback to authenticated; -- admin-only via RLS
revoke execute on all functions in schema public from public, anon;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.track_event(text, jsonb, text), public.get_challenge_public(uuid) to anon, authenticated;
grant execute on function public.start_continent_attempt(public.continent_group), public.dismiss_signin_prompt(),
  public.create_guest_claim(), public.claim_guest_progress(text),
  public.submit_question_report(uuid, int, text[], text, text), public.submit_feedback(text, text, text) to authenticated;
grant execute on function public.admin_list_question_reports(text), public.admin_update_question_report(bigint, text, text),
  public.admin_list_feedback() to authenticated;
-- Internal helpers are not callable from the API.
revoke execute on function public.mode_budget(public.game_mode), public.signin_prompt_due(uuid), public.public_source_url(text),
  public.slot_block_reason(uuid, date, int), public.attempt_view(uuid) from authenticated;
