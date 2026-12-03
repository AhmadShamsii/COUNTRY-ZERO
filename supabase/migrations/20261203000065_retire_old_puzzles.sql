-- Kliminate rework, Phase 4 (2026-12-03): retire every puzzle made before the rework.
--   * Old challenges lose their rounds, schedule days and slots. The challenge row stays as an empty record
--     (retired_at set, status archived) so finished attempts, player stats, streaks and badges keep working.
--   * Finished attempts stay and show as "Retired puzzle"; unfinished ones on old puzzles are removed.
--   * Old links (/c/<id>, /play/<id>, /results/<id>) answer puzzle_retired, which the app turns into
--     "This puzzle was retired. Try today's!".
--   * The cut-off is stored once in game_config retired_before, so re-running retires nothing new.

alter table public.challenges add column if not exists retired_at timestamptz;

insert into public.game_config (key, value, is_public, description)
values ('retired_before', to_jsonb(now()::text), false, 'Puzzles created before this time were retired in the 2026-12 rework')
on conflict (key) do nothing;

create temp table p4_old on commit drop as
select id from public.challenges
where retired_at is null and created_at < (select (value #>> '{}')::timestamptz from public.game_config where key = 'retired_before');

delete from public.attempts where status = 'in_progress' and challenge_id in (select id from p4_old);
delete from public.schedule_slots where challenge_id in (select id from p4_old);
delete from public.schedule_days d where not exists (select 1 from public.schedule_slots s where s.schedule_date = d.schedule_date);
update public.generation_runs set challenge_id = null where challenge_id in (select id from p4_old);
alter table public.challenge_rounds disable trigger user;
delete from public.challenge_rounds where challenge_id in (select id from p4_old);
alter table public.challenge_rounds enable trigger user;
update public.challenges set retired_at = now(), status = 'archived' where id in (select id from p4_old);

CREATE OR REPLACE FUNCTION public.get_attempt(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public.require_user();
  if exists (select 1 from public.attempts a join public.challenges c on c.id = a.challenge_id where a.id = p_attempt_id and c.retired_at is not null) then
    raise exception 'puzzle_retired';
  end if;
  return public.attempt_view(p_attempt_id);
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
end $function$;

CREATE OR REPLACE FUNCTION public.get_my_history(p_offset integer DEFAULT 0, p_limit integer DEFAULT 10)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user uuid := public.require_user();
  v_limit int := least(greatest(coalesce(p_limit, 10), 1), 50);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
begin
  return (
    with a as (
      select x.id, x.kind, x.status, x.score, x.starting_points, x.schedule_date, x.slot, x.finished_at,
             x.correct_count, x.missed_count, x.incorrect_count, c.mode::text as mode, c.continent::text as continent,
             c.retired_at is not null as retired
      from public.attempts x join public.challenges c on c.id = x.challenge_id
      where x.user_id = v_user and x.status <> 'in_progress'
    )
    select jsonb_build_object(
      'total', (select count(*) from a),
      'items', coalesce((
        select jsonb_agg(h order by h.finished_at desc nulls last, h.attempt_id) from (
          select id as attempt_id, kind, mode, continent, schedule_date, slot, status, score, starting_points, finished_at,
                 correct_count, missed_count, incorrect_count, retired
          from a order by finished_at desc nulls last, id limit v_limit offset v_offset) h), '[]'::jsonb))
  );
end $function$;

CREATE OR REPLACE FUNCTION public.ensure_daily(p_date date)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_due jsonb := public.daily_due(p_date);
  v_day public.schedule_days;
  v_pick uuid;
begin
  perform pg_advisory_xact_lock(hashtext('ensure_daily:' || p_date));
  select * into v_day from public.schedule_days where schedule_date = p_date;
  if v_day.status = 'published' then return false; end if;
  if v_day.schedule_date is null or not exists (select 1 from public.schedule_slots where schedule_date = p_date) then
    select c.id into v_pick from public.challenges c
    where c.reused_from is null and c.retired_at is null and c.status in ('validated', 'published')
      and c.mode::text = v_due ->> 'mode' and coalesce(c.continent::text, '') = coalesce(v_due ->> 'continent', '')
    order by (select count(*) from public.schedule_slots s join public.challenges x on x.id = s.challenge_id where coalesce(x.reused_from, x.id) = c.id),
      c.created_at desc
    limit 1;
    if v_pick is null then return false; end if;
    perform public.set_schedule_internal(p_date, array[v_pick], 'Picked automatically (nothing was scheduled)', null);
  end if;
  perform public.publish_schedule_internal(p_date);
  return true;
end $function$;

-- Published days with their puzzle numbers, for the crawlable archive and sitemap: {"2026-12-03": 1, ...}.
create or replace function public.public_published_days(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(schedule_date::text, public.puzzle_number(schedule_date)), '{}'::jsonb)
  from public.schedule_days
  where status = 'published' and schedule_date between p_from and p_to and p_to - p_from <= 31;
$$;
grant execute on function public.public_published_days(date, date) to anon, authenticated;
