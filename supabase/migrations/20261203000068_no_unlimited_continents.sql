-- Follow-up 2026-12 (Ahmad): unlimited Continents play is removed and old share links expire.
--   * start_continent_attempt refuses with mode_unavailable. Finished Continents games, their stats
--     and badges stay; a game already in progress can still be finished.
--   * Share links work only for daily puzzles of the last 7 days. Links to retired (pre-rework)
--     puzzles, to unlimited Continents games and to older days say "This link has expired".
--     The app already shows that for puzzle_retired / {"retired":true}.
-- Idempotent: only create or replace.

create or replace function public.start_continent_attempt(p_continent continent_group)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  perform public.require_user();
  raise exception 'mode_unavailable';
end $function$;

CREATE OR REPLACE FUNCTION public.get_share_public(p_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_a public.attempts;
  v_c public.challenges;
  v_date date;
  v_slot int;
  v_name text;
  v_strip jsonb;
begin
  if p_id is null or length(p_id) > 64 then return null; end if;
  select * into v_a from public.attempts where share_id = lower(p_id);
  if v_a.id is not null then
    select * into v_c from public.challenges where id = v_a.challenge_id;
    v_date := v_a.schedule_date;
    v_slot := v_a.slot;
    select case when coalesce(u.is_anonymous, false) then null else nullif(p.display_name, '') end into v_name
    from auth.users u left join public.profiles p on p.user_id = u.id where u.id = v_a.user_id;
    select coalesce(jsonb_agg(ar.points_lost order by ar.round_no), '[]') into v_strip from public.attempt_rounds ar where ar.attempt_id = v_a.id;
  elsif p_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    if exists (select 1 from public.challenges where id = p_id::uuid and retired_at is not null) then return jsonb_build_object('retired', true); end if;
    select c.* into v_c from public.challenges c join public.schedule_slots s on s.challenge_id = c.id
      join public.schedule_days d using (schedule_date) where c.id = p_id::uuid and d.status = 'published';
    if v_c.id is null then return null; end if;
    select s.schedule_date, s.slot into v_date, v_slot from public.schedule_slots s where s.challenge_id = v_c.id;
  else
    return null;
  end if;
  if v_c.id is null then return null; end if;
  if v_c.retired_at is not null then return jsonb_build_object('retired', true); end if;
  -- Only daily puzzles of the last week can be shared: unlimited Continents games and older days are expired.
  if coalesce(v_a.kind::text, 'daily') <> 'daily' or v_date is null or v_date < (now() at time zone 'utc')::date - public.cfg_int('recovery_days', 7) then
    return jsonb_build_object('retired', true);
  end if;
  return jsonb_build_object(
    'share_id', v_a.share_id, 'challenge_id', v_c.id, 'kind', coalesce(v_a.kind::text, 'daily'), 'mode', v_c.mode, 'continent', v_c.continent,
    'schedule_date', v_date, 'slot', v_slot, 'last_slot', coalesce(public.last_slot_of(v_date), 0), 'puzzle_no', public.puzzle_number(v_date),
    'round_count', v_c.round_count, 'initial_count', cardinality(v_c.initial_country_ids),
    'sharer', case when v_a.id is null then null else jsonb_build_object('name', v_name, 'status', v_a.status, 'score', coalesce(v_a.score, 0),
      'starting_points', v_a.starting_points, 'rounds_played', jsonb_array_length(v_strip), 'strip', v_strip) end);
end $function$;

CREATE OR REPLACE FUNCTION public.start_link_attempt(p_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user uuid := public.require_user();
  v_cid uuid;
  v_c public.challenges;
  v_slot public.schedule_slots;
  v_existing public.attempts;
  v_cont public.continent_group;
  v_today date;
  v_budget int;
  v_id uuid;
  v_now timestamptz := now();
begin
  perform public.hit_rate_limit('start:' || v_user, 20, 60);
  select challenge_id into v_cid from public.attempts where share_id = lower(p_id);
  if v_cid is null and p_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v_cid := p_id::uuid; end if;
  select * into v_c from public.challenges where id = v_cid;
  if v_c.id is null then raise exception 'not_published'; end if;
  if v_c.retired_at is not null then raise exception 'puzzle_retired'; end if;

  -- Unlimited Continents was removed (2026-12): links to those games have expired.
  if not exists (select 1 from public.schedule_slots s where s.challenge_id = v_c.id) then raise exception 'puzzle_retired'; end if;

  perform 1 from public.player_state where user_id = v_user for update;
  if not found then insert into public.player_state (user_id) values (v_user); end if;
  select s.* into v_slot from public.schedule_slots s join public.schedule_days d using (schedule_date)
  where s.challenge_id = v_c.id and d.status = 'published';
  if v_slot.challenge_id is null then raise exception 'not_published'; end if;
  v_today := public.player_today(v_user);
  if v_slot.schedule_date > v_today then raise exception 'not_yet_available'; end if;
  -- The archive keeps the last 7 days; an older puzzle's link has expired.
  if v_slot.schedule_date < v_today - (public.cfg_int('recovery_days', 7) - 1) then raise exception 'puzzle_retired'; end if;

  select * into v_existing from public.attempts where user_id = v_user and challenge_id = v_c.id and kind = 'daily';
  if v_existing.id is not null then
    if v_existing.status = 'in_progress' then return public.attempt_view(v_existing.id); end if;
    raise exception 'already_attempted';
  end if;
  if exists (select 1 from public.attempts where user_id = v_user and kind = 'daily' and status = 'in_progress') then
    raise exception 'other_attempt_in_progress';
  end if;

  v_budget := public.mode_budget(v_c.mode);
  insert into public.attempts (user_id, challenge_id, kind, schedule_date, slot, is_recovery, round_count, starting_points, mistakes_remaining)
  values (v_user, v_c.id, 'daily', v_slot.schedule_date, v_slot.slot, v_slot.schedule_date < v_today, v_c.round_count, v_budget, v_budget)
  returning id into v_id;
  update public.player_state set active_attempt_id = v_id, updated_at = now() where user_id = v_user;
  perform public.log_event('challenge_started', jsonb_build_object('mode', v_c.mode, 'kind', 'daily', 'slot', v_slot.slot,
    'recovery', v_slot.schedule_date < v_today, 'guest', public.is_guest(), 'from_link', true));
  return public.attempt_view(v_id);
end $function$;
