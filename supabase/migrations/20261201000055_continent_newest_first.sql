-- Continent challenges are served newest-first per player (2026-12-01, Ahmad):
-- a player gets the newest published challenge they have played the fewest times, so a new player
-- starts with the latest one, then the next latest, and a newly published challenge is served next.
-- Once every challenge is played, the cycle starts again from the newest.
create or replace function public.start_continent_attempt(p_continent continent_group)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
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

  -- Fewest plays by this player first, then the newest (published, else created), then id for a stable order.
  select c.* into v_c from public.challenges c
  where c.mode = 'continent' and c.continent = p_continent and c.status = 'published'
  order by (select count(*) from public.attempts a where a.user_id = v_user and a.challenge_id = c.id),
           coalesce(c.published_at, c.created_at) desc,
           c.id
  limit 1;
  if v_c.id is null then raise exception 'no_challenge_available'; end if;

  insert into public.attempts (user_id, challenge_id, kind, schedule_date, slot, is_recovery, round_count, starting_points, mistakes_remaining)
  values (v_user, v_c.id, 'continent', null, null, false, v_c.round_count, v_budget, v_budget)
  returning id into v_id;
  perform public.log_event('challenge_started', jsonb_build_object('mode', 'continent', 'kind', 'continent', 'continent', p_continent, 'guest', public.is_guest()));
  return public.attempt_view(v_id);
end $function$;
