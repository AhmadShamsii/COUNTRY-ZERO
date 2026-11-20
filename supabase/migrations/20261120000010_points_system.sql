-- Country Zero: finalized points system (2026-11-20).
--   * World Mode starts with 50 points (game_config world_mistake_budget, unchanged).
--   * Continents Mode starts with ceil(playable countries in the continent / 4), computed from the
--     country registry (public.countries, playable only) when a game starts and stored on the attempt.
--   * Deductions are unchanged: -1 per missed matching country, -1 per wrong selection, never below 0,
--     no time penalty. Attempts already started keep the starting points they were created with.
-- Backward compatible: no table changes; continent_mistake_budget stays in game_config but is no longer read.

insert into public.game_config (key, value, is_public, description) values
  ('continent_points_divisor', '4', true, 'Continents Mode starts with one point per this many playable countries in the continent, rounded up')
on conflict (key) do nothing;
update public.game_config set description = 'No longer used: Continents starting points come from continent_points_divisor and the registry'
  where key = 'continent_mistake_budget';

create or replace function public.continent_starting_points(p_continent public.continent_group)
returns int language sql stable security definer set search_path = public, pg_temp as $fn$
  select greatest(1, ceil(count(*)::numeric / greatest(1, public.cfg_int('continent_points_divisor', 4)))::int)
  from public.countries where playable and continent = p_continent
$fn$;

-- Public, read-only: the starting points for every mode, for the lobby, How to Play and the continent picker.
create or replace function public.starting_points_info()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $fn$
  select jsonb_build_object(
    'world', public.mode_budget('world'),
    'continent_divisor', public.cfg_int('continent_points_divisor', 4),
    'continents', (select jsonb_object_agg(c, public.continent_starting_points(c)) from unnest(enum_range(null::public.continent_group)) c))
$fn$;

create or replace function public.start_continent_attempt(p_continent public.continent_group)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_existing public.attempts;
  v_existing_cont public.continent_group;
  v_c public.challenges;
  v_id uuid;
  v_budget int := public.continent_starting_points(p_continent);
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
    'budgets', public.starting_points_info());
end $fn$;

revoke execute on function public.continent_starting_points(public.continent_group) from public, anon, authenticated;
grant execute on function public.starting_points_info() to anon, authenticated;
