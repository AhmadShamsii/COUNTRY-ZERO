-- Country Zero: Ahmad's 2026-11-22 play rules.
-- 1. Starting a game on another continent ends the unfinished Continents game (it counts as lost) instead of
--    refusing with 'continent_in_progress'. The same continent still resumes the unfinished game.
-- 2. A loss no longer locks the rest of the day: Challenge 2 and 3 open once the one before is finished, won or lost.
-- 3. A loss no longer starts the cooldown. The cooldown starts only when the last challenge of the day is finished.
--    Cooldowns already running because of a loss are cleared.

create or replace function public.slot_block_reason(p_user uuid, p_date date, p_slot integer)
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
    -- The challenge before must be finished. Won or lost does not matter (2026-11-22).
    select a.* into v_prev from public.attempts a join public.schedule_slots s on s.challenge_id = a.challenge_id
    where a.user_id = p_user and a.kind = 'daily' and s.schedule_date = p_date and s.slot = p_slot - 1;
    if v_prev.id is null or v_prev.status = 'in_progress' then return 'locked'; end if;
  end if;
  if exists (select 1 from public.attempts where user_id = p_user and kind = 'daily' and status = 'in_progress') then return 'other_attempt_in_progress'; end if;
  return null;
end $fn$;

create or replace function public.start_continent_attempt(p_continent continent_group)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_existing public.attempts;
  v_existing_cont public.continent_group;
  v_c public.challenges;
  v_id uuid;
  v_budget int := public.continent_starting_points(p_continent);
  v_now timestamptz := now();
begin
  if p_continent is null then raise exception 'continent_invalid'; end if;
  perform public.hit_rate_limit('start:' || v_user, 20, 60);
  -- Lock order matches submit_round (attempt first, then player_state), so the two never deadlock.
  select a.* into v_existing from public.attempts a where a.user_id = v_user and a.kind = 'continent' and a.status = 'in_progress' for update;
  perform 1 from public.player_state where user_id = v_user for update;
  if not found then insert into public.player_state (user_id) values (v_user); end if;

  if v_existing.id is not null then
    select continent into v_existing_cont from public.challenges where id = v_existing.challenge_id;
    if v_existing_cont = p_continent then return public.attempt_view(v_existing.id); end if;
    -- Another continent: the unfinished game ends as lost so the new one can start (2026-11-22).
    update public.attempts set status = 'lost', score = 0, finished_at = v_now,
      completion_ms = (extract(epoch from (v_now - started_at)) * 1000)::bigint
    where id = v_existing.id;
    perform public.log_event('challenge_abandoned', jsonb_build_object('kind', 'continent', 'continent', v_existing_cont, 'rounds', v_existing.current_round - 1));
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

create or replace function public.submit_round(p_attempt_id uuid, p_round_no integer, p_selected text[], p_request_id uuid)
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
  -- The cooldown starts only when the last challenge of the day is finished, won or lost (2026-11-22).
  if v_a.kind = 'daily' then
    v_cool := v_status <> 'in_progress' and v_a.slot >= public.last_slot_of(v_a.schedule_date);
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
      cooldown_reason = case when v_cool then 'set_complete' else cooldown_reason end,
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

-- Cooldowns running because of a loss end now, so those players can go on to the next challenge.
update public.player_state set cooldown_until = null, cooldown_reason = null, updated_at = now()
where cooldown_reason = 'loss' and cooldown_until > now();
