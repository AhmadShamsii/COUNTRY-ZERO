-- Country Zero: attempts, authoritative scoring, progression, cooldown, calendar.

create table public.attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  challenge_id uuid not null references public.challenges (id),
  schedule_date date not null,
  slot int not null check (slot between 1 and 3),
  status public.attempt_status not null default 'in_progress',
  is_recovery boolean not null default false,
  current_round int not null default 1,
  round_count int not null,
  mistakes_remaining int not null check (mistakes_remaining between 0 and 100),
  correct_count int not null default 0 check (correct_count >= 0),
  missed_count int not null default 0 check (missed_count >= 0),
  incorrect_count int not null default 0 check (incorrect_count >= 0),
  score int check (score between 0 and 100),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  completion_ms bigint,
  unique (user_id, challenge_id),
  constraint finished_consistency check ((status = 'in_progress') = (finished_at is null))
);
alter table public.attempts enable row level security;
create index attempts_user_date_idx on public.attempts (user_id, schedule_date);
create index attempts_date_idx on public.attempts (schedule_date, status);
create unique index attempts_one_active_per_user on public.attempts (user_id) where status = 'in_progress';
create policy attempts_select_own on public.attempts for select to authenticated using (user_id = auth.uid());

create table public.attempt_rounds (
  attempt_id uuid not null references public.attempts (id) on delete cascade,
  round_no int not null,
  request_id uuid not null,
  selected_ids text[] not null,
  correct_ids text[] not null,
  missed_ids text[] not null,
  incorrect_ids text[] not null,
  points_lost int not null check (points_lost >= 0),
  remaining_after int not null check (remaining_after between 0 and 100),
  submitted_at timestamptz not null default now(),
  primary key (attempt_id, round_no),
  unique (attempt_id, request_id)
);
alter table public.attempt_rounds enable row level security;
create policy attempt_rounds_select_own on public.attempt_rounds for select to authenticated
  using (exists (select 1 from public.attempts a where a.id = attempt_id and a.user_id = auth.uid()));
create trigger attempt_rounds_immutable before update on public.attempt_rounds
  for each row execute function public.forbid_mutation();

-- ------------------------------------------------------------------ analytics (written by RPCs)
create table public.analytics_events (
  id bigint generated always as identity primary key,
  event text not null,
  user_id uuid references auth.users (id) on delete set null,
  anon_id text,
  props jsonb not null default '{}',
  created_at timestamptz not null default now()
);
alter table public.analytics_events enable row level security;
create index analytics_events_event_idx on public.analytics_events (event, created_at);
create policy analytics_admin_read on public.analytics_events for select to authenticated using (public.is_admin());

create or replace function public.log_event(p_event text, p_props jsonb default '{}')
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.analytics_events (event, user_id, props) values (p_event, auth.uid(), coalesce(p_props, '{}'))
$$;

-- ------------------------------------------------------------------ helpers
create or replace function public.require_user()
returns uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  return v;
end $$;

create or replace function public.player_timezone(p_user uuid)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select timezone from public.profiles where user_id = p_user), 'UTC')
$$;

-- "Today" for a player is computed on the server from the server clock and the stored timezone.
create or replace function public.player_today(p_user uuid default auth.uid())
returns date language sql stable security definer set search_path = public, pg_temp as $$
  select (now() at time zone public.player_timezone(p_user))::date
$$;

create or replace function public.last_slot_of(p_date date)
returns int language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(max(slot), 0) from public.schedule_slots where schedule_date = p_date
$$;

-- Why a slot can or cannot be started now (null = can start).
create or replace function public.slot_block_reason(p_user uuid, p_date date, p_slot int)
returns text language plpgsql stable security definer set search_path = public, pg_temp as $$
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
  select * into v_att from public.attempts where user_id = p_user and challenge_id = v_cid;
  if v_att.id is not null then return case when v_att.status = 'in_progress' then 'resume' else 'already_attempted' end; end if;
  if p_date > v_today then return 'not_yet_available'; end if;
  if p_date < v_today - (v_window - 1) then return 'expired'; end if;
  if p_slot > 1 then
    select a.* into v_prev from public.attempts a join public.schedule_slots s on s.challenge_id = a.challenge_id
    where a.user_id = p_user and s.schedule_date = p_date and s.slot = p_slot - 1;
    if v_prev.id is null or v_prev.status = 'in_progress' then return 'locked'; end if;
  end if;
  select * into v_state from public.player_state where user_id = p_user;
  if exists (select 1 from public.attempts where user_id = p_user and status = 'in_progress') then return 'other_attempt_in_progress'; end if;
  if v_state.cooldown_until is not null and v_state.cooldown_until > now() then return 'cooldown_active'; end if;
  return null;
end $$;

-- ------------------------------------------------------------------ attempt view (never reveals unrevealed answers)
create or replace function public.attempt_view(p_attempt_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_a public.attempts;
  v_c public.challenges;
  v_cur jsonb;
  v_hist jsonb;
  v_remaining jsonb;
begin
  select * into v_a from public.attempts where id = p_attempt_id and user_id = auth.uid();
  if v_a.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into v_c from public.challenges where id = v_a.challenge_id;

  if v_a.status = 'in_progress' then
    select jsonb_build_object('round_no', cr.round_no, 'statement', qv.statement, 'statement_i18n', qv.statement_i18n,
      'category_id', qv.category_id, 'difficulty', qv.difficulty, 'active_ids', to_jsonb(cr.active_before))
    into v_cur
    from public.challenge_rounds cr join public.question_versions qv on qv.id = cr.question_version_id
    where cr.challenge_id = v_a.challenge_id and cr.round_no = v_a.current_round;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('round_no', ar.round_no, 'statement', qv.statement, 'statement_i18n', qv.statement_i18n,
      'category_id', qv.category_id, 'difficulty', qv.difficulty, 'explanation', qv.explanation, 'explanation_i18n', qv.explanation_i18n,
      'source_name', qv.source_name, 'source_url', qv.source_url, 'reference_period', qv.reference_period,
      'selected', to_jsonb(ar.selected_ids), 'correct', to_jsonb(ar.correct_ids), 'missed', to_jsonb(ar.missed_ids),
      'incorrect', to_jsonb(ar.incorrect_ids), 'points_lost', ar.points_lost, 'remaining_after', ar.remaining_after) order by ar.round_no), '[]')
  into v_hist
  from public.attempt_rounds ar
  join public.challenge_rounds cr on cr.challenge_id = v_a.challenge_id and cr.round_no = ar.round_no
  join public.question_versions qv on qv.id = cr.question_version_id
  where ar.attempt_id = v_a.id;

  -- Countries still in play after the last submitted round (already revealed by elimination).
  if v_a.status <> 'in_progress' then
    select to_jsonb(coalesce(array_agg(x order by x), '{}')) into v_remaining
    from unnest((select active_before from public.challenge_rounds where challenge_id = v_a.challenge_id and round_no =
      (select max(round_no) from public.attempt_rounds where attempt_id = v_a.id))) x
    where not (x = any ((select eliminated_ids from public.challenge_rounds where challenge_id = v_a.challenge_id and round_no =
      (select max(round_no) from public.attempt_rounds where attempt_id = v_a.id))));
  end if;

  return jsonb_build_object(
    'id', v_a.id, 'challenge_id', v_a.challenge_id, 'schedule_date', v_a.schedule_date, 'slot', v_a.slot,
    'mode', v_c.mode, 'continent', v_c.continent, 'initial_count', cardinality(v_c.initial_country_ids),
    'status', v_a.status, 'is_recovery', v_a.is_recovery, 'current_round', v_a.current_round, 'round_count', v_a.round_count,
    'mistakes_remaining', v_a.mistakes_remaining, 'correct_count', v_a.correct_count, 'missed_count', v_a.missed_count,
    'incorrect_count', v_a.incorrect_count, 'score', v_a.score, 'started_at', v_a.started_at, 'finished_at', v_a.finished_at,
    'completion_ms', v_a.completion_ms, 'current', v_cur, 'history', v_hist,
    'remaining_ids', v_remaining,
    'hidden_country_id', case when v_a.status = 'won' then v_c.hidden_country_id end,
    'last_slot', public.last_slot_of(v_a.schedule_date),
    'server_now', now());
end $$;

create or replace function public.get_attempt(p_attempt_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.require_user();
  return public.attempt_view(p_attempt_id);
end $$;

-- ------------------------------------------------------------------ start / resume
create or replace function public.start_attempt(p_challenge_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
  v_slot public.schedule_slots;
  v_existing public.attempts;
  v_reason text;
  v_c public.challenges;
  v_id uuid;
  v_today date;
begin
  perform public.hit_rate_limit('start:' || v_user, 20, 60);
  -- Serialize all progression changes for this player (multiple tabs/devices).
  perform 1 from public.player_state where user_id = v_user for update;
  if not found then insert into public.player_state (user_id) values (v_user); end if;

  select s.* into v_slot from public.schedule_slots s join public.schedule_days d using (schedule_date)
  where s.challenge_id = p_challenge_id and d.status = 'published';
  if v_slot.challenge_id is null then raise exception 'not_published'; end if;

  select * into v_existing from public.attempts where user_id = v_user and challenge_id = p_challenge_id;
  if v_existing.id is not null then
    if v_existing.status = 'in_progress' then return public.attempt_view(v_existing.id); end if;
    raise exception 'already_attempted';
  end if;

  v_reason := public.slot_block_reason(v_user, v_slot.schedule_date, v_slot.slot);
  if v_reason is not null then raise exception '%', v_reason; end if;

  select * into v_c from public.challenges where id = p_challenge_id;
  v_today := public.player_today(v_user);
  insert into public.attempts (user_id, challenge_id, schedule_date, slot, is_recovery, round_count, mistakes_remaining)
  values (v_user, p_challenge_id, v_slot.schedule_date, v_slot.slot, v_slot.schedule_date < v_today, v_c.round_count, public.cfg_int('mistake_budget', 100))
  returning id into v_id;
  update public.player_state set active_attempt_id = v_id, updated_at = now() where user_id = v_user;
  perform public.log_event('challenge_started', jsonb_build_object('mode', v_c.mode, 'slot', v_slot.slot, 'recovery', v_slot.schedule_date < v_today));
  if v_slot.schedule_date < v_today then
    perform public.log_event('recovered_challenge_started', jsonb_build_object('days_ago', v_today - v_slot.schedule_date));
  end if;
  return public.attempt_view(v_id);
end $$;

-- ------------------------------------------------------------------ submit (authoritative scoring)
create or replace function public.submit_round(p_attempt_id uuid, p_round_no int, p_selected text[], p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
  v_a public.attempts;
  v_cr public.challenge_rounds;
  v_prev public.attempt_rounds;
  v_sel text[];
  v_correct text[];
  v_missed text[];
  v_incorrect text[];
  v_points int;
  v_remaining int;
  v_status public.attempt_status := 'in_progress';
  v_now timestamptz := now();
  v_cool boolean := false;
begin
  if p_request_id is null then raise exception 'request_id_required'; end if;
  if p_round_no is null or p_round_no < 1 then raise exception 'round_out_of_order'; end if;
  if p_selected is null then p_selected := '{}'; end if;
  if cardinality(p_selected) > 200 then raise exception 'invalid_selection'; end if;

  select * into v_a from public.attempts where id = p_attempt_id and user_id = v_user for update;
  if v_a.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;

  -- Idempotent replay: the same request id returns the stored outcome without rescoring.
  select * into v_prev from public.attempt_rounds where attempt_id = v_a.id and request_id = p_request_id;
  if v_prev.attempt_id is not null then
    return jsonb_build_object('replayed', true, 'outcome', jsonb_build_object('round_no', v_prev.round_no, 'correct', to_jsonb(v_prev.correct_ids),
      'missed', to_jsonb(v_prev.missed_ids), 'incorrect', to_jsonb(v_prev.incorrect_ids), 'points_lost', v_prev.points_lost),
      'attempt', public.attempt_view(v_a.id));
  end if;

  perform public.hit_rate_limit('submit:' || v_user, 30, 60);
  if v_a.status <> 'in_progress' then raise exception 'attempt_finished'; end if;
  if p_round_no <> v_a.current_round then raise exception 'round_out_of_order'; end if;

  select * into v_cr from public.challenge_rounds where challenge_id = v_a.challenge_id and round_no = p_round_no;
  if v_cr.challenge_id is null then raise exception 'round_out_of_order'; end if;

  select coalesce(array_agg(distinct x order by x), '{}') into v_sel from unnest(p_selected) x;
  if cardinality(v_sel) <> cardinality(p_selected) then raise exception 'invalid_selection'; end if;
  if exists (select 1 from unnest(v_sel) x where not (x = any (v_cr.active_before))) then raise exception 'invalid_selection'; end if;

  select coalesce(array_agg(x order by x), '{}') into v_correct from unnest(v_sel) x where x = any (v_cr.eliminated_ids);
  select coalesce(array_agg(x order by x), '{}') into v_incorrect from unnest(v_sel) x where not (x = any (v_cr.eliminated_ids));
  select coalesce(array_agg(x order by x), '{}') into v_missed from unnest(v_cr.eliminated_ids) x where not (x = any (v_sel));
  v_points := cardinality(v_missed) + cardinality(v_incorrect);
  v_remaining := greatest(0, v_a.mistakes_remaining - v_points);

  insert into public.attempt_rounds (attempt_id, round_no, request_id, selected_ids, correct_ids, missed_ids, incorrect_ids, points_lost, remaining_after)
  values (v_a.id, p_round_no, p_request_id, v_sel, v_correct, v_missed, v_incorrect, v_points, v_remaining);

  if v_remaining = 0 then
    v_status := 'lost';
    v_cool := true;
  elsif p_round_no = v_a.round_count then
    v_status := 'won';
    v_cool := v_a.slot >= public.last_slot_of(v_a.schedule_date);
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
    update public.player_state set active_attempt_id = null,
      cooldown_until = case when v_cool then v_now + make_interval(hours => public.cfg_int('cooldown_hours', 12)) else cooldown_until end,
      cooldown_reason = case when v_cool then (case when v_status = 'lost' then 'loss' else 'set_complete' end) else cooldown_reason end,
      updated_at = v_now
    where user_id = v_user;
    perform public.log_event(case when v_status = 'won' then 'challenge_won' else 'challenge_lost' end,
      jsonb_build_object('score', v_remaining, 'rounds', p_round_no, 'slot', v_a.slot));
  end if;
  perform public.log_event('round_submitted', jsonb_build_object('round', p_round_no, 'points_lost', v_points));

  return jsonb_build_object('replayed', false,
    'outcome', jsonb_build_object('round_no', p_round_no, 'correct', to_jsonb(v_correct), 'missed', to_jsonb(v_missed),
      'incorrect', to_jsonb(v_incorrect), 'points_lost', v_points),
    'attempt', public.attempt_view(v_a.id));
end $$;

-- ------------------------------------------------------------------ home, calendar, day detail
create or replace function public.get_home()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
  v_today date := public.player_today(v_user);
  v_state public.player_state;
  v_next jsonb;
  v_active jsonb;
  v_slots jsonb;
begin
  select * into v_state from public.player_state where user_id = v_user;
  select jsonb_build_object('id', a.id, 'challenge_id', a.challenge_id, 'schedule_date', a.schedule_date, 'slot', a.slot, 'current_round', a.current_round, 'round_count', a.round_count)
  into v_active from public.attempts a where a.user_id = v_user and a.status = 'in_progress';

  select coalesce(jsonb_agg(jsonb_build_object('slot', s.slot, 'challenge_id', s.challenge_id, 'mode', c.mode, 'continent', c.continent,
      'round_count', c.round_count, 'initial_count', cardinality(c.initial_country_ids),
      'attempt_status', a.status, 'score', a.score, 'attempt_id', a.id,
      'block_reason', public.slot_block_reason(v_user, v_today, s.slot)) order by s.slot), '[]')
  into v_slots
  from public.schedule_slots s join public.schedule_days d using (schedule_date)
  join public.challenges c on c.id = s.challenge_id
  left join public.attempts a on a.challenge_id = s.challenge_id and a.user_id = v_user
  where s.schedule_date = v_today and d.status = 'published';

  select x into v_next from jsonb_array_elements(v_slots) x where x ->> 'block_reason' is null or x ->> 'block_reason' = 'resume' order by (x ->> 'slot')::int limit 1;

  return jsonb_build_object('server_now', now(), 'today', v_today, 'timezone', public.player_timezone(v_user),
    'cooldown_until', case when v_state.cooldown_until > now() then v_state.cooldown_until end,
    'cooldown_reason', case when v_state.cooldown_until > now() then v_state.cooldown_reason end,
    'active_attempt', v_active, 'today_slots', v_slots, 'next', v_next,
    'recovery_days', public.cfg_int('recovery_days', 7));
end $$;

create or replace function public.get_calendar(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
begin
  if p_to < p_from or p_to - p_from > 62 then raise exception 'range_invalid'; end if;
  return jsonb_build_object('today', public.player_today(v_user), 'recovery_days', public.cfg_int('recovery_days', 7), 'days', coalesce((
    select jsonb_agg(jsonb_build_object('date', d.schedule_date, 'challenge_count', (select count(*) from public.schedule_slots s where s.schedule_date = d.schedule_date),
      'attempts', coalesce((select jsonb_agg(jsonb_build_object('slot', a.slot, 'status', a.status, 'score', a.score) order by a.slot)
        from public.attempts a where a.user_id = v_user and a.schedule_date = d.schedule_date), '[]')) order by d.schedule_date)
    from public.schedule_days d where d.status = 'published' and d.schedule_date between p_from and p_to), '[]'));
end $$;

create or replace function public.get_day(p_date date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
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
        'mistakes_remaining', a.mistakes_remaining, 'is_recovery', a.is_recovery, 'finished_at', a.finished_at,
        'correct_count', a.correct_count, 'missed_count', a.missed_count, 'incorrect_count', a.incorrect_count) end,
      'block_reason', public.slot_block_reason(v_user, p_date, s.slot)) order by s.slot), '[]')
      from public.schedule_slots s join public.challenges c on c.id = s.challenge_id
      left join public.attempts a on a.challenge_id = s.challenge_id and a.user_id = v_user
      where s.schedule_date = p_date));
end $$;

-- Public, spoiler-free info for a shared challenge link.
create or replace function public.get_challenge_public(p_id uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('challenge_id', c.id, 'schedule_date', s.schedule_date, 'slot', s.slot, 'mode', c.mode, 'continent', c.continent,
    'round_count', c.round_count, 'initial_count', cardinality(c.initial_country_ids))
  from public.challenges c join public.schedule_slots s on s.challenge_id = c.id join public.schedule_days d using (schedule_date)
  where c.id = p_id and d.status = 'published'
$$;

-- ------------------------------------------------------------------ profile
create or replace function public.update_profile(p_display_name text, p_language text, p_timezone text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
  v_p public.profiles;
  v_name text := trim(p_display_name);
begin
  perform public.hit_rate_limit('profile:' || v_user, 20, 60);
  select * into v_p from public.profiles where user_id = v_user for update;
  if v_p.user_id is null then raise exception 'not_found'; end if;
  if v_name is null or char_length(v_name) not between 2 and 32 or v_name ~ '[<>]' then raise exception 'display_name_invalid'; end if;
  if p_language not in ('en', 'es', 'fr', 'de', 'pt', 'ar') then raise exception 'language_invalid'; end if;
  if not public.valid_timezone(p_timezone) then raise exception 'timezone_invalid'; end if;
  if p_timezone <> v_p.timezone then
    if v_p.timezone_changed_at is not null and v_p.timezone_changed_at > now() - interval '24 hours' then
      raise exception 'timezone_change_too_soon';
    end if;
    update public.profiles set timezone = p_timezone, timezone_changed_at = now() where user_id = v_user;
  end if;
  if p_language <> v_p.language then
    perform public.log_event('language_changed', jsonb_build_object('from', v_p.language, 'to', p_language));
  end if;
  update public.profiles set display_name = v_name, language = p_language where user_id = v_user;
  return (select to_jsonb(p) from public.profiles p where user_id = v_user);
end $$;
