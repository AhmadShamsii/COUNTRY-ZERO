-- Country Zero: challenges (immutable snapshots), generation log, daily schedule.

create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  mode public.game_mode not null,
  continent public.continent_group,
  hidden_country_id text not null references public.countries (id),
  initial_country_ids text[] not null,
  round_count int not null check (round_count between 1 and 20),
  status public.challenge_status not null default 'validated',
  seed text not null default '',
  generator_version text not null default '',
  score numeric,
  report jsonb not null default '{}',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  constraint continent_mode check ((mode = 'world') = (continent is null))
);
alter table public.challenges enable row level security;

create table public.challenge_rounds (
  challenge_id uuid not null references public.challenges (id),
  round_no int not null check (round_no >= 1),
  question_version_id uuid not null references public.question_versions (id),
  active_before text[] not null,
  eliminated_ids text[] not null check (cardinality(eliminated_ids) > 0),
  primary key (challenge_id, round_no)
);
alter table public.challenge_rounds enable row level security;
create trigger challenge_rounds_immutable before update or delete on public.challenge_rounds
  for each row execute function public.forbid_mutation();

-- Hidden country and snapshot fields never change once created.
create or replace function public.challenges_guard()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'immutable_record' using errcode = '42501'; end if;
  if new.hidden_country_id <> old.hidden_country_id or new.initial_country_ids <> old.initial_country_ids
     or new.mode <> old.mode or new.continent is distinct from old.continent or new.round_count <> old.round_count then
    raise exception 'immutable_record' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger challenges_guard before update or delete on public.challenges
  for each row execute function public.challenges_guard();

create table public.generation_runs (
  id bigint generated always as identity primary key,
  params jsonb not null,
  ok boolean not null,
  failure_reasons jsonb not null default '[]',
  report jsonb not null default '{}',
  challenge_id uuid references public.challenges (id),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.generation_runs enable row level security;

create table public.schedule_days (
  schedule_date date primary key,
  status text not null default 'draft' check (status in ('draft', 'published')),
  notes text not null default '',
  updated_at timestamptz not null default now(),
  published_at timestamptz
);
alter table public.schedule_days enable row level security;

create table public.schedule_slots (
  schedule_date date not null references public.schedule_days (schedule_date) on delete cascade,
  slot int not null check (slot between 1 and 3),
  challenge_id uuid not null unique references public.challenges (id),
  primary key (schedule_date, slot)
);
alter table public.schedule_slots enable row level security;

create policy challenges_admin_read on public.challenges for select to authenticated using (public.is_admin());
create policy challenge_rounds_admin_read on public.challenge_rounds for select to authenticated using (public.is_admin());
create policy generation_runs_admin_read on public.generation_runs for select to authenticated using (public.is_admin());
create policy schedule_days_admin_read on public.schedule_days for select to authenticated using (public.is_admin());
create policy schedule_slots_admin_read on public.schedule_slots for select to authenticated using (public.is_admin());

-- ------------------------------------------------------------------ challenge validation + save
create or replace function public.difficulty_progression_ok(p_d int[])
returns boolean language plpgsql immutable set search_path = public, pg_temp as $$
declare
  n int := cardinality(p_d);
  h int;
  i int;
  a numeric := 0;
  b numeric := 0;
begin
  if n = 0 then return false; end if;
  if p_d[1] > public.cfg_int('first_round_max_difficulty', 3) then return false; end if;
  for i in 2..n loop
    if p_d[i] < p_d[i - 1] - 1 then return false; end if;
  end loop;
  if p_d[n] < public.cfg_int('final_min_difficulty', 4) then return false; end if;
  h := n / 2;
  if h > 0 then
    select avg(x) into a from unnest(p_d) with ordinality t(x, o) where o <= h;
    select avg(x) into b from unnest(p_d) with ordinality t(x, o) where o > h;
    if b < a then return false; end if;
  end if;
  return true;
end $$;

-- Recomputes a challenge from question version ids and validates every rule.
-- Never trusts client-provided eliminations. Returns {ok, errors, rounds[]}.
create or replace function public.compute_challenge(p_mode public.game_mode, p_continent public.continent_group, p_hidden text, p_version_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_pool text[];
  v_active text[];
  v_errors text[] := '{}';
  v_rounds jsonb := '[]';
  v_qv public.question_versions;
  v_q public.questions;
  v_elim text[];
  v_fams text[] := '{}';
  v_diffs int[] := '{}';
  v_n int := cardinality(p_version_ids);
  v_min int;
  v_max int;
  i int;
  v_never jsonb := coalesce((select value from public.game_config where key = 'never_hidden'), '["ISR"]');
begin
  if (p_mode = 'world') <> (p_continent is null) then return jsonb_build_object('ok', false, 'errors', jsonb_build_array('continent_mode_mismatch')); end if;
  select coalesce(array_agg(id order by id), '{}') into v_pool from public.countries
  where playable and (p_mode = 'world' or continent = p_continent);
  v_active := v_pool;
  if not (p_hidden = any (v_pool)) then v_errors := array_append(v_errors, 'hidden_not_playable_in_pool'); end if;
  if v_never ? p_hidden then v_errors := array_append(v_errors, 'hidden_forbidden'); end if;
  v_min := public.cfg_int(p_mode::text || '_min_rounds', case when p_mode = 'world' then 8 else 5 end);
  v_max := public.cfg_int(p_mode::text || '_max_rounds', case when p_mode = 'world' then 10 else 7 end);
  if v_n < v_min or v_n > v_max then v_errors := array_append(v_errors, 'round_count_out_of_range'); end if;

  for i in 1..coalesce(v_n, 0) loop
    select * into v_qv from public.question_versions where id = p_version_ids[i];
    if v_qv.id is null then v_errors := v_errors || format('round_%s_question_missing', i); continue; end if;
    select * into v_q from public.questions where id = v_qv.question_id;
    if v_q.status <> 'published' or v_q.current_version <> v_qv.version then v_errors := v_errors || format('round_%s_question_not_current_published', i); end if;
    if v_qv.leakage_risk = 'high' then v_errors := v_errors || format('round_%s_leakage_high', i); end if;
    if v_qv.family = any (v_fams) then v_errors := v_errors || format('round_%s_family_repeated', i); end if;
    v_fams := v_fams || v_qv.family;
    v_diffs := v_diffs || v_qv.difficulty;
    if v_qv.unknown_country_ids && v_active then v_errors := v_errors || format('round_%s_missing_data_in_pool', i); end if;
    select coalesce(array_agg(x order by x), '{}') into v_elim from unnest(v_active) x where x = any (v_qv.matching_country_ids);
    if cardinality(v_elim) = 0 then v_errors := v_errors || format('round_%s_eliminates_zero', i); end if;
    if p_hidden = any (v_elim) then v_errors := v_errors || format('round_%s_eliminates_hidden', i); end if;
    if i = v_n then
      if cardinality(v_active) < public.cfg_int('final_pool_min', 5) then v_errors := array_append(v_errors, 'final_pool_too_small'); end if;
      if cardinality(v_active) > public.cfg_int('final_pool_max', 8) then v_errors := array_append(v_errors, 'final_pool_too_large'); end if;
    end if;
    v_rounds := v_rounds || jsonb_build_object('round_no', i, 'question_version_id', v_qv.id, 'active_before', to_jsonb(v_active), 'eliminated', to_jsonb(v_elim));
    select coalesce(array_agg(x order by x), '{}') into v_active from unnest(v_active) x where not (x = any (v_elim));
  end loop;

  if not (cardinality(v_active) = 1 and v_active[1] = p_hidden) then v_errors := array_append(v_errors, 'final_not_single_hidden'); end if;
  if exists (select 1 from jsonb_array_elements_text(v_never) n where n = any (v_pool) and n = any (v_active)) then
    v_errors := array_append(v_errors, 'never_hidden_not_eliminated');
  end if;
  if cardinality(v_diffs) = v_n and not public.difficulty_progression_ok(v_diffs) then v_errors := array_append(v_errors, 'difficulty_progression_invalid'); end if;
  return jsonb_build_object('ok', cardinality(v_errors) = 0, 'errors', to_jsonb(v_errors), 'rounds', v_rounds, 'pool', to_jsonb(v_pool));
end $$;

create or replace function public.save_challenge_internal(p jsonb, p_actor uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_mode public.game_mode := (p ->> 'mode')::public.game_mode;
  v_cont public.continent_group := nullif(p ->> 'continent', '')::public.continent_group;
  v_hidden text := p ->> 'hidden_country_id';
  v_ids uuid[] := (select array_agg(x::uuid order by o) from jsonb_array_elements_text(p -> 'question_version_ids') with ordinality t(x, o));
  v_res jsonb;
  v_id uuid;
  r jsonb;
begin
  v_res := public.compute_challenge(v_mode, v_cont, v_hidden, v_ids);
  if not (v_res ->> 'ok')::boolean then
    insert into public.generation_runs (params, ok, failure_reasons, report, created_by)
    values (p - 'report', false, v_res -> 'errors', coalesce(p -> 'report', '{}'), p_actor);
    raise exception 'challenge_invalid: %', (select string_agg(x, ',') from jsonb_array_elements_text(v_res -> 'errors') x);
  end if;
  insert into public.challenges (mode, continent, hidden_country_id, initial_country_ids, round_count, seed, generator_version, score, report, created_by)
  values (v_mode, v_cont, v_hidden, (select array_agg(x) from jsonb_array_elements_text(v_res -> 'pool') x), cardinality(v_ids),
    coalesce(p ->> 'seed', ''), coalesce(p ->> 'generator_version', ''), (p ->> 'score')::numeric, coalesce(p -> 'report', '{}'), p_actor)
  returning id into v_id;
  for r in select * from jsonb_array_elements(v_res -> 'rounds') loop
    insert into public.challenge_rounds (challenge_id, round_no, question_version_id, active_before, eliminated_ids)
    values (v_id, (r ->> 'round_no')::int, (r ->> 'question_version_id')::uuid,
      (select array_agg(x) from jsonb_array_elements_text(r -> 'active_before') x),
      (select array_agg(x) from jsonb_array_elements_text(r -> 'eliminated') x));
  end loop;
  insert into public.generation_runs (params, ok, report, challenge_id, created_by) values (p - 'report', true, coalesce(p -> 'report', '{}'), v_id, p_actor);
  return v_id;
end $$;

-- Returns {ok: true, id} or {ok: false, errors}. Failures are logged in generation_runs.
create or replace function public.admin_save_challenge(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_res jsonb;
  v_ids uuid[];
begin
  perform public.require_admin();
  begin
    v_ids := (select array_agg(x::uuid order by o) from jsonb_array_elements_text(p -> 'question_version_ids') with ordinality t(x, o));
    v_res := public.compute_challenge((p ->> 'mode')::public.game_mode, nullif(p ->> 'continent', '')::public.continent_group, p ->> 'hidden_country_id', v_ids);
  exception when others then
    v_res := jsonb_build_object('ok', false, 'errors', jsonb_build_array('payload_invalid'));
  end;
  if not (v_res ->> 'ok')::boolean then
    insert into public.generation_runs (params, ok, failure_reasons, report, created_by)
    values (p - 'report', false, v_res -> 'errors', coalesce(p -> 'report', '{}'), auth.uid());
    return jsonb_build_object('ok', false, 'errors', v_res -> 'errors');
  end if;
  return jsonb_build_object('ok', true, 'id', public.save_challenge_internal(p, auth.uid()));
end $$;

create or replace function public.admin_log_generation_failure(p_params jsonb, p_reasons jsonb, p_report jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.require_admin();
  insert into public.generation_runs (params, ok, failure_reasons, report, created_by)
  values (p_params, false, coalesce(p_reasons, '[]'), coalesce(p_report, '{}'), auth.uid());
end $$;

-- Data the admin generator needs: latest published versions with answer sets.
create or replace function public.admin_generator_pool()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.require_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'versionId', v.id, 'questionId', v.question_id, 'statement', v.statement, 'category', v.category_id, 'difficulty', v.difficulty,
      'family', v.family, 'leakageRisk', v.leakage_risk, 'sourceQuality', v.source_quality,
      'matching', to_jsonb(v.matching_country_ids), 'unknown', to_jsonb(v.unknown_country_ids),
      'usage', (select count(*) from public.challenge_rounds cr join public.question_versions v2 on v2.id = cr.question_version_id where v2.question_id = v.question_id)))
    from public.question_versions v join public.questions q on q.id = v.question_id
    where q.status = 'published' and v.version = q.current_version), '[]');
end $$;

create or replace function public.admin_set_challenge_status(p_id uuid, p_status public.challenge_status)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_c public.challenges;
begin
  perform public.require_admin();
  select * into v_c from public.challenges where id = p_id for update;
  if v_c.id is null then raise exception 'not_found'; end if;
  if p_status in ('unpublished', 'archived', 'validated') and exists (
    select 1 from public.schedule_slots s join public.schedule_days d using (schedule_date) where s.challenge_id = p_id and d.status = 'published') then
    raise exception 'challenge_in_published_schedule';
  end if;
  update public.challenges set status = p_status, published_at = case when p_status = 'published' then coalesce(published_at, now()) else published_at end
  where id = p_id;
end $$;

-- ------------------------------------------------------------------ scheduling
create or replace function public.admin_set_schedule(p_date date, p_challenge_ids uuid[], p_notes text default '')
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_day public.schedule_days;
  i int;
begin
  perform public.require_admin();
  if cardinality(p_challenge_ids) > 3 then raise exception 'max_three_challenges'; end if;
  if (select count(distinct x) from unnest(p_challenge_ids) x) <> cardinality(p_challenge_ids) then raise exception 'duplicate_challenge'; end if;
  select * into v_day from public.schedule_days where schedule_date = p_date for update;
  if v_day.status = 'published' then raise exception 'schedule_published'; end if;
  if exists (select 1 from unnest(p_challenge_ids) x left join public.challenges c on c.id = x where c.id is null or c.status = 'archived') then
    raise exception 'challenge_invalid';
  end if;
  if exists (select 1 from public.schedule_slots s where s.challenge_id = any (p_challenge_ids) and s.schedule_date <> p_date) then
    raise exception 'challenge_already_scheduled';
  end if;
  insert into public.schedule_days (schedule_date, notes) values (p_date, coalesce(p_notes, ''))
  on conflict (schedule_date) do update set notes = excluded.notes, updated_at = now();
  delete from public.schedule_slots where schedule_date = p_date;
  for i in 1..coalesce(cardinality(p_challenge_ids), 0) loop
    insert into public.schedule_slots (schedule_date, slot, challenge_id) values (p_date, i, p_challenge_ids[i]);
  end loop;
end $$;

create or replace function public.publish_schedule_internal(p_date date)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.schedule_slots where schedule_date = p_date) then raise exception 'schedule_empty'; end if;
  update public.challenges set status = 'published', published_at = coalesce(published_at, now())
  where id in (select challenge_id from public.schedule_slots where schedule_date = p_date) and status in ('validated', 'unpublished');
  update public.schedule_days set status = 'published', published_at = now(), updated_at = now() where schedule_date = p_date;
end $$;

create or replace function public.admin_publish_schedule(p_date date)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.require_admin();
  perform public.publish_schedule_internal(p_date);
end $$;

create or replace function public.admin_unpublish_schedule(p_date date)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.require_admin();
  if exists (select 1 from public.attempts where schedule_date = p_date) then raise exception 'schedule_has_attempts'; end if;
  update public.schedule_days set status = 'draft', updated_at = now() where schedule_date = p_date;
end $$;
