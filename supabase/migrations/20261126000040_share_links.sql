-- Share loop (2026-11-26, P0 of the growth spec).
-- 1. Every finished game can get a short share id (/c/<share_id>). The link shows the sharer's
--    score and round grid (never the hidden country) and lets anyone play the same challenge.
-- 2. A running puzzle number: 2026-11-22 (the first published day) is #1.
-- 3. A challenge opened from a link can be played straight away, as a guest, even when the
--    player has not finished the earlier challenges of that day, is on cooldown or the day is
--    outside the recovery window. Each daily challenge is still played once per player.
-- 4. The daily cooldown starts when every challenge of the day is finished (not just the last
--    slot), so playing a friend's Challenge 3 first does not lock Challenges 1 and 2.

alter table public.attempts add column if not exists share_id text;
create unique index if not exists attempts_share_id_key on public.attempts (share_id) where share_id is not null;

create or replace function public.puzzle_number(p_date date)
returns int language sql immutable set search_path = public, pg_temp as $$
  select case when p_date is null then null else (p_date - date '2026-11-21') end
$$;

create or replace function public.new_share_id()
returns text language plpgsql volatile set search_path = public, pg_temp as $$
declare
  v_chars constant text := 'abcdefghijkmnpqrstuvwxyz23456789';
  v_id text;
begin
  loop
    select string_agg(substr(v_chars, 1 + floor(random() * 32)::int, 1), '') into v_id from generate_series(1, 7);
    exit when not exists (select 1 from public.attempts where share_id = v_id);
  end loop;
  return v_id;
end $$;

-- Owner of a finished attempt gets (or creates) its share id, plus what the share text needs.
create or replace function public.share_attempt(p_attempt_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
  v_a public.attempts;
  v_streak int := 0;
begin
  select * into v_a from public.attempts where id = p_attempt_id and user_id = v_user for update;
  if v_a.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_a.status = 'in_progress' then raise exception 'attempt_not_finished'; end if;
  if v_a.share_id is null then
    v_a.share_id := public.new_share_id();
    update public.attempts set share_id = v_a.share_id where id = v_a.id;
  end if;
  begin
    v_streak := coalesce((public.get_my_stats() ->> 'streak')::int, 0);
  exception when others then v_streak := 0;
  end;
  return jsonb_build_object('share_id', v_a.share_id, 'puzzle_no', public.puzzle_number(v_a.schedule_date),
    'last_slot', coalesce(public.last_slot_of(v_a.schedule_date), 0), 'streak', v_streak);
end $$;

-- What a shared link shows. p_id is a share id, or (old links) a daily challenge uuid.
-- Public: no hidden country, no answers, no statements.
create or replace function public.get_share_public(p_id text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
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
    select c.* into v_c from public.challenges c join public.schedule_slots s on s.challenge_id = c.id
      join public.schedule_days d using (schedule_date) where c.id = p_id::uuid and d.status = 'published';
    if v_c.id is null then return null; end if;
    select s.schedule_date, s.slot into v_date, v_slot from public.schedule_slots s where s.challenge_id = v_c.id;
  else
    return null;
  end if;
  if v_c.id is null then return null; end if;
  return jsonb_build_object(
    'share_id', v_a.share_id, 'challenge_id', v_c.id, 'kind', coalesce(v_a.kind::text, 'daily'), 'mode', v_c.mode, 'continent', v_c.continent,
    'schedule_date', v_date, 'slot', v_slot, 'last_slot', coalesce(public.last_slot_of(v_date), 0), 'puzzle_no', public.puzzle_number(v_date),
    'round_count', v_c.round_count, 'initial_count', cardinality(v_c.initial_country_ids),
    'sharer', case when v_a.id is null then null else jsonb_build_object('name', v_name, 'status', v_a.status, 'score', coalesce(v_a.score, 0),
      'starting_points', v_a.starting_points, 'rounds_played', jsonb_array_length(v_strip), 'strip', v_strip) end);
end $$;

-- Plays the challenge behind a shared link (share id or daily challenge uuid) for the current player.
create or replace function public.start_link_attempt(p_id text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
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

  if v_c.mode = 'continent' then
    if v_c.status <> 'published' then raise exception 'not_published'; end if;
    select a.* into v_existing from public.attempts a where a.user_id = v_user and a.kind = 'continent' and a.status = 'in_progress' for update;
    perform 1 from public.player_state where user_id = v_user for update;
    if not found then insert into public.player_state (user_id) values (v_user); end if;
    if v_existing.id is not null then
      if v_existing.challenge_id = v_c.id then return public.attempt_view(v_existing.id); end if;
      select continent into v_cont from public.challenges where id = v_existing.challenge_id;
      update public.attempts set status = 'lost', score = 0, finished_at = v_now,
        completion_ms = (extract(epoch from (v_now - started_at)) * 1000)::bigint
      where id = v_existing.id;
      perform public.log_event('challenge_abandoned', jsonb_build_object('kind', 'continent', 'continent', v_cont, 'rounds', v_existing.current_round - 1));
    end if;
    v_budget := public.continent_starting_points(v_c.continent);
    insert into public.attempts (user_id, challenge_id, kind, schedule_date, slot, is_recovery, round_count, starting_points, mistakes_remaining)
    values (v_user, v_c.id, 'continent', null, null, false, v_c.round_count, v_budget, v_budget)
    returning id into v_id;
    perform public.log_event('challenge_started', jsonb_build_object('mode', 'continent', 'kind', 'continent', 'continent', v_c.continent, 'guest', public.is_guest(), 'from_link', true));
    return public.attempt_view(v_id);
  end if;

  perform 1 from public.player_state where user_id = v_user for update;
  if not found then insert into public.player_state (user_id) values (v_user); end if;
  select s.* into v_slot from public.schedule_slots s join public.schedule_days d using (schedule_date)
  where s.challenge_id = v_c.id and d.status = 'published';
  if v_slot.challenge_id is null then raise exception 'not_published'; end if;
  v_today := public.player_today(v_user);
  if v_slot.schedule_date > v_today then raise exception 'not_yet_available'; end if;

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
end $$;

-- Cooldown only once every challenge of that day is finished (patched in place so the rest of
-- submit_round stays exactly as deployed).
do $patch$
declare
  v_def text := pg_get_functiondef('public.submit_round(uuid, integer, text[], uuid)'::regprocedure);
  v_old text := 'v_cool := v_status <> ''in_progress'' and v_a.slot >= public.last_slot_of(v_a.schedule_date);';
  v_new text := 'v_cool := v_status <> ''in_progress'' and not exists (select 1 from public.schedule_slots s where s.schedule_date = v_a.schedule_date and s.challenge_id <> v_a.challenge_id and not exists (select 1 from public.attempts x where x.user_id = v_user and x.challenge_id = s.challenge_id and x.kind = ''daily'' and x.status <> ''in_progress''));';
begin
  if position(v_old in v_def) = 0 then
    if position('not exists (select 1 from public.schedule_slots s where s.schedule_date = v_a.schedule_date' in v_def) > 0 then return; end if;
    raise exception 'submit_round cooldown line not found';
  end if;
  execute replace(v_def, v_old, v_new);
end $patch$;

revoke all on function public.puzzle_number(date), public.new_share_id(), public.share_attempt(uuid),
  public.get_share_public(text), public.start_link_attempt(text) from public, anon, authenticated;
grant execute on function public.share_attempt(uuid), public.start_link_attempt(text) to authenticated;
grant execute on function public.get_share_public(text) to anon, authenticated;
grant execute on function public.puzzle_number(date) to anon, authenticated;
