-- Country Zero: glossary terms, bulk unpublish, configurable future batches (2026-11-21).
--   * Questions carry a small glossary: hard words or phrases in the statement with a one-sentence meaning.
--     Players see them underlined and can tap them. Presentation only, so it can change without a new version.
--   * Admins can unpublish (suspend) many questions at once, and restore them.
--   * An edit to a suspended question sends it back through checks and republishing (it can no longer be
--     restored with stale content).
--   * Future batches take settings: size, category mix, difficulty mix, final-round share and notes for research.
--   * Research never accepts the question types Ahmad ruled out on 2026-11-21 (UNESCO listings, World Heritage
--     sites, CMS range states, submarine cables).
-- Backward compatible: nothing is deleted.

-- ------------------------------------------------------------------ glossary
alter table public.questions add column if not exists glossary jsonb not null default '[]';
do $$ begin
  alter table public.questions add constraint questions_glossary_chk check (jsonb_typeof(glossary) = 'array' and jsonb_array_length(glossary) <= 5);
exception when duplicate_object then null; end $$;

-- Normalises [{term, meaning}] or [[term, meaning]] into [{term, meaning}], dropping bad entries.
create or replace function public.normalize_glossary(p jsonb)
returns jsonb language sql immutable as $fn$
  select coalesce(jsonb_agg(jsonb_build_object('term', t, 'meaning', m) order by n), '[]')
  from (
    select n, btrim(case when jsonb_typeof(e) = 'array' then e ->> 0 else e ->> 'term' end) t,
              btrim(case when jsonb_typeof(e) = 'array' then e ->> 1 else e ->> 'meaning' end) m
    from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]' end) with ordinality as x(e, n)
  ) y
  where char_length(coalesce(t, '')) between 2 and 60 and char_length(coalesce(m, '')) between 5 and 240 and n <= 5
$fn$;

-- The glossary entries whose term appears in the given statement (case-insensitive).
create or replace function public.question_glossary(p_question uuid, p_statement text)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $fn$
  select coalesce(jsonb_agg(e), '[]') from public.questions q, jsonb_array_elements(q.glossary) e
  where q.id = p_question and position(lower(e ->> 'term') in lower(coalesce(p_statement, ''))) > 0
$fn$;

create or replace function public.admin_set_question_glossary(p_id uuid, p_glossary jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare v jsonb := public.normalize_glossary(p_glossary);
begin
  perform public.require_admin();
  update public.questions set glossary = v, updated_at = now() where id = p_id;
  if not found then raise exception 'not_found'; end if;
  perform public.log_question_event(p_id, 'glossary_updated', jsonb_build_object('terms', jsonb_array_length(v)));
  return v;
end $fn$;

-- attempt_view (from migration 9) now also returns each round's glossary.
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
  v_final_sel text[];
  v_final_active text[];
  v_final_left text;
  v_end text;
begin
  select * into v_a from public.attempts where id = p_attempt_id and user_id = auth.uid();
  if v_a.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into v_c from public.challenges where id = v_a.challenge_id;

  if v_a.status = 'in_progress' then
    select jsonb_build_object('round_no', cr.round_no, 'statement', qv.statement, 'statement_i18n', qv.statement_i18n,
      'category_id', qv.category_id, 'difficulty', qv.difficulty, 'active_ids', to_jsonb(cr.active_before),
      'is_final', cr.round_no = v_a.round_count, 'glossary', public.question_glossary(qv.question_id, qv.statement))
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
      'points_lost', ar.points_lost, 'remaining_after', ar.remaining_after,
      'glossary', public.question_glossary(qv.question_id, qv.statement)) order by ar.round_no), '[]')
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
    -- How the game ended, and (for a submitted final round) the one country the player left standing.
    select cr.active_before, ar.selected_ids into v_final_active, v_final_sel
    from public.attempt_rounds ar join public.challenge_rounds cr on cr.challenge_id = v_a.challenge_id and cr.round_no = ar.round_no
    where ar.attempt_id = v_a.id and ar.round_no = v_a.round_count;
    if v_final_active is not null then
      select x into v_final_left from unnest(v_final_active) x where not (x = any (v_final_sel)) limit 1;
    end if;
    v_end := case
      when v_a.status = 'won' then 'won'
      when v_a.mistakes_remaining = 0 then 'out_of_points'
      when v_final_left is not null then 'wrong_final_country'
      else 'lost' end;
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
    -- Revealed once the game is over, win or loss (never while it is in progress).
    'hidden_country_id', case when v_a.status <> 'in_progress' then v_c.hidden_country_id end,
    'end_reason', v_end,
    'final_country_id', v_final_left,
    'last_slot', coalesce(public.last_slot_of(v_a.schedule_date), 0),
    'server_now', now());
end $fn$;

-- ------------------------------------------------------------------ unpublish many, restore many
create or replace function public.admin_bulk_suspend(p_ids uuid[], p_reason text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare v uuid; n int := 0; v_err jsonb := '[]';
begin
  perform public.require_admin();
  if coalesce(trim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  if cardinality(p_ids) > 700 then raise exception 'too_many'; end if;
  foreach v in array coalesce(p_ids, '{}') loop
    begin
      perform public.admin_suspend_question(v, p_reason, false);
      n := n + 1;
    exception when others then v_err := v_err || jsonb_build_object('id', v, 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('done', n, 'errors', v_err);
end $fn$;

create or replace function public.admin_bulk_restore(p_ids uuid[])
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare v uuid; n int := 0; v_err jsonb := '[]';
begin
  perform public.require_admin();
  if cardinality(p_ids) > 700 then raise exception 'too_many'; end if;
  foreach v in array coalesce(p_ids, '{}') loop
    begin
      perform public.admin_restore_question(v);
      n := n + 1;
    exception when others then v_err := v_err || jsonb_build_object('id', v, 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('done', n, 'errors', v_err);
end $fn$;

-- ------------------------------------------------------------------ editing a suspended question needs republishing
create or replace function public.admin_edit_library_question(p_id uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  q public.questions;
  v_ids text[];
begin
  perform public.require_admin();
  select * into q from public.questions where id = p_id for update;
  if q.id is null then raise exception 'not_found'; end if;
  if q.status::text in ('discarded', 'archived') then raise exception 'read_only'; end if;
  if p_data ? 'difficulty' and (p_data ->> 'difficulty')::int not between 1 and 4 then raise exception 'difficulty_invalid'; end if;
  if p_data ? 'category_id' and not exists (select 1 from public.question_categories where id = p_data ->> 'category_id' and batch_target is not null) then
    raise exception 'category_invalid';
  end if;
  if p_data ? 'explicit_country_ids' then
    v_ids := coalesce((select array_agg(distinct x order by x) from jsonb_array_elements_text(p_data -> 'explicit_country_ids') x), '{}');
    if exists (select 1 from unnest(v_ids) x where not exists (select 1 from public.countries c where c.id = x)) then raise exception 'country_unknown'; end if;
  end if;
  update public.questions set
    statement = coalesce(left(btrim(p_data ->> 'statement'), 220), statement),
    statement_i18n = case when p_data ? 'statement' then jsonb_build_object('en', left(btrim(p_data ->> 'statement'), 220)) else statement_i18n end,
    definition = coalesce(p_data ->> 'definition', definition),
    inclusion_criteria = coalesce(p_data ->> 'inclusion_criteria', inclusion_criteria),
    exclusion_criteria = coalesce(p_data ->> 'exclusion_criteria', exclusion_criteria),
    explanation = coalesce(p_data ->> 'explanation', explanation),
    difficulty = coalesce((p_data ->> 'difficulty')::int, difficulty),
    category_id = coalesce(p_data ->> 'category_id', category_id),
    explicit_country_ids = coalesce(v_ids, explicit_country_ids),
    final_world = coalesce((p_data ->> 'final_world')::boolean, final_world),
    final_continents = case when p_data ? 'final_continents'
      then coalesce((select array_agg(x::public.continent_group) from jsonb_array_elements_text(p_data -> 'final_continents') x), '{}') else final_continents end,
    glossary = case when p_data ? 'glossary' then public.normalize_glossary(p_data -> 'glossary') else glossary end,
    answer_complete = case when v_ids is not null and v_ids <> explicit_country_ids then false else answer_complete end,
    completeness_status = case when v_ids is not null and v_ids <> explicit_country_ids then 'partial' else completeness_status end,
    revision = revision + 1, updated_by = auth.uid(), updated_at = now()
  where id = p_id;
  -- A suspended question is included: otherwise Restore would put it back live with its old, pre-edit version.
  if q.status::text in ('published', 'ready', 'suspended') then
    execute 'update public.questions set status = ''researching''::public.question_status where id = $1' using p_id;
  end if;
  perform public.log_question_event(p_id, 'edited', jsonb_build_object('previous_status', q.status, 'revision', q.revision + 1, 'fields',
    (select jsonb_agg(k) from jsonb_object_keys(p_data) k)));
  return public.run_question_checks(p_id);
end $fn$;

-- ------------------------------------------------------------------ configurable future batches
alter table public.question_batches drop constraint if exists question_batches_target_count_check;
do $$ begin
  alter table public.question_batches add constraint question_batches_target_count_check check (target_count between 10 and 400);
exception when duplicate_object then null; end $$;
alter table public.question_batches add column if not exists settings jsonb not null default '{}';

-- Publishing checks the batch's own size instead of a fixed 100.
create or replace function public.publish_batches_internal(p_batches uuid[], p_actor uuid)
returns int language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_b uuid;
  v_q uuid;
  v_n int := 0;
  v_in_batch int;
  v_size int;
begin
  foreach v_b in array p_batches loop
    select target_count into v_size from public.question_batches where id = v_b for update;
    if not public.batch_is_complete(v_b) then raise exception 'batch_incomplete'; end if;
    perform set_config('cz.publishing_batch', v_b::text, true);
    v_in_batch := 0;
    for v_q in select id from public.questions where batch_id = v_b and status::text = 'ready' order by category_id, created_at loop
      perform public.run_question_checks(v_q);
      if not public.question_checks_pass(v_q) then raise exception 'checks_failed_on_publish: %', v_q; end if;
      perform public.publish_question_internal(v_q, p_actor);
      v_in_batch := v_in_batch + 1;
    end loop;
    if v_in_batch <> v_size then raise exception 'batch_size_mismatch: %', v_in_batch; end if;
    update public.question_batches set status = 'published', published_at = now(), published_count = v_in_batch, completed_at = coalesce(completed_at, now()),
      approved_by = p_actor, approved_at = case when p_actor is null then null else now() end, last_activity_at = now(),
      publish_info = jsonb_build_object('published', v_in_batch, 'txid', txid_current(), 'at', now())
    where id = v_b;
    perform public.log_batch_event(v_b, 'published', jsonb_build_object('count', v_in_batch), p_actor);
    v_n := v_n + v_in_batch;
  end loop;
  perform set_config('cz.publishing_batch', '', true);
  return v_n;
end $fn$;

-- Splits p_count over weights with the largest-remainder method, so targets always add up to p_count.
create or replace function public.split_by_weights(p_count int, p_weights jsonb)
returns jsonb language sql immutable as $fn$
  with w as (select key, greatest(coalesce(value::numeric, 0), 0) wt from jsonb_each_text(p_weights)),
  t as (select sum(wt) s from w),
  b as (select key, wt, case when t.s > 0 then p_count * wt / t.s else 0 end raw from w, t),
  f as (select key, floor(raw)::int base, raw - floor(raw) frac from b),
  r as (select key, base, row_number() over (order by frac desc, key) rn from f),
  left_over as (select p_count - coalesce(sum(base), 0) n from f)
  select coalesce(jsonb_object_agg(key, base + case when rn <= (select n from left_over) then 1 else 0 end), '{}') from r
$fn$;

-- p_settings: {count: 10..400, categories: {category_id: weight}, difficulty: {"1".."4": weight},
--              final_round_pct: 0..100, notes: text}
-- Category weights are percentages or any relative numbers; targets are rounded so they add up to count exactly.
create or replace function public.admin_start_batch_v2(p_request_key text, p_settings jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_b public.question_batches;
  v_count int := coalesce((p_settings ->> 'count')::int, 100);
  v_weights jsonb;
  v_targets jsonb;
  v_settings jsonb;
begin
  perform public.require_admin();
  if p_request_key is null or char_length(p_request_key) not between 8 and 100 then raise exception 'request_key_invalid'; end if;
  if not public.initial_library_published() then raise exception 'initial_library_not_published'; end if;
  if v_count not between 10 and 400 then raise exception 'batch_size_invalid'; end if;
  select * into v_b from public.question_batches where request_key = p_request_key;
  if v_b.id is not null then return jsonb_build_object('id', v_b.id, 'batch_no', v_b.batch_no, 'created', false); end if;
  -- Only real, enabled library categories; default mix = the fixed category targets.
  select coalesce(jsonb_object_agg(c.id, w.value), '{}') into v_weights
  from jsonb_each_text(coalesce(p_settings -> 'categories', '{}')) w
  join public.question_categories c on c.id = w.key and c.batch_target is not null
  where coalesce(w.value::numeric, 0) > 0;
  if v_weights = '{}' then v_weights := public.category_targets_json(); end if;
  v_targets := public.split_by_weights(v_count, v_weights);
  v_settings := jsonb_strip_nulls(jsonb_build_object(
    'count', v_count, 'categories', v_weights,
    'difficulty', case when jsonb_typeof(p_settings -> 'difficulty') = 'object' then p_settings -> 'difficulty' end,
    'final_round_pct', least(greatest(coalesce((p_settings ->> 'final_round_pct')::int, 50), 0), 100),
    'notes', left(nullif(btrim(p_settings ->> 'notes'), ''), 1000)));
  select * into v_b from public.question_batches where kind = 'future' and status in ('researching', 'ready_for_review') for update;
  if v_b.id is not null then raise exception 'batch_already_active'; end if;
  begin
    insert into public.question_batches (kind, status, target_count, category_targets, settings, request_key, created_by)
    values ('future', 'researching', v_count, v_targets, v_settings, p_request_key, auth.uid())
    returning * into v_b;
  exception when unique_violation then raise exception 'batch_already_active';
  end;
  perform public.log_batch_event(v_b.id, 'started', jsonb_build_object('targets', v_targets, 'settings', v_settings));
  return jsonb_build_object('id', v_b.id, 'batch_no', v_b.batch_no, 'created', true, 'targets', v_targets);
end $fn$;

-- Batch progress for the admin page (polled): totals and how many questions were added in the last hour.
create or replace function public.admin_batch_progress(p_batch uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare b public.question_batches;
begin
  perform public.require_admin();
  select * into b from public.question_batches where id = p_batch;
  if b.id is null then raise exception 'batch_not_found'; end if;
  return jsonb_build_object(
    'target', b.target_count,
    'verified', (select count(*) from public.questions q where q.batch_id = b.id and q.status::text in ('ready', 'published', 'suspended')),
    'in_research', (select count(*) from public.questions q where q.batch_id = b.id
                    and q.status::text in ('discovered', 'researching', 'needs_evidence', 'needs_clarification', 'draft')),
    'rejected', (select count(*) from public.questions q where q.batch_id = b.id and q.status::text in ('verification_failed', 'duplicate', 'rejected')),
    'added_last_hour', (select count(*) from public.questions q where q.batch_id = b.id and q.created_at > now() - interval '1 hour'),
    'last_activity_at', b.last_activity_at, 'settings', b.settings);
end $fn$;

-- ------------------------------------------------------------------ research intake: banned types, future batches, glossary
create or replace function public.research_banned_type(p_statement text, p_definition text)
returns boolean language sql immutable as $fn$
  select coalesce(p_statement, '') ~* '(unesco|world heritage|intangible heritage|submarine|undersea cable)'
      or coalesce(p_definition, '') ~* 'convention on migratory species'
$fn$;

create or replace function public.research_load(p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  it jsonb;
  v_cat text;
  v_batch uuid;
  v_d jsonb;
  v_e jsonb;
  v_id uuid;
  v_out jsonb := '[]';
begin
  for it in select * from jsonb_array_elements(p_items) loop
    v_cat := it ->> 'c';
    begin
      if public.research_banned_type(it ->> 's', it ->> 'def') then raise exception 'question_type_not_wanted'; end if;
      v_batch := null;
      if not public.initial_library_published() then
        -- First initial part whose category is not yet full of live questions (part 6 takes any spares).
        select b.id into v_batch from public.question_batches b
        where b.kind = 'initial' and b.status = 'researching'
          and (b.part = 6 or (select count(*) from public.questions q where q.batch_id = b.id and q.category_id = v_cat
                 and q.status::text not in ('discarded', 'rejected', 'duplicate', 'verification_failed', 'archived'))
              < coalesce((b.category_targets ->> v_cat)::int, 0))
        order by b.part limit 1;
        if v_batch is null then raise exception 'no_initial_part_open'; end if;
      else
        -- The active future batch, while its category still has room.
        select b.id into v_batch from public.question_batches b
        where b.kind = 'future' and b.status = 'researching'
          and (select count(*) from public.questions q where q.batch_id = b.id and q.category_id = v_cat
                 and q.status::text not in ('discarded', 'rejected', 'duplicate', 'verification_failed', 'archived'))
              < coalesce((b.category_targets ->> v_cat)::int, 0)
        limit 1;
        if v_batch is null then raise exception 'category_full_or_no_active_batch'; end if;
      end if;
      select x.data, x.evidence into v_d, v_e from public.research_expand_item(v_cat, it) x;
      v_id := public.research_queue_question(v_batch, v_d, v_e);
      if it ? 'g' then update public.questions set glossary = public.normalize_glossary(it -> 'g') where id = v_id; end if;
      update public.question_batches set last_activity_at = now() where id = v_batch;
      v_out := v_out || jsonb_build_object('k', it ->> 'k', 'id', v_id);
    exception when others then
      v_out := v_out || jsonb_build_object('k', it ->> 'k', 'error', sqlerrm);
    end;
  end loop;
  return v_out;
end $fn$;

-- Service-side glossary updates for research sessions: [{k: topic_key, g: [[term, meaning], ...]}].
create or replace function public.research_set_glossary(p_items jsonb)
returns int language plpgsql security definer set search_path = public, pg_temp as $fn$
declare it jsonb; n int := 0;
begin
  for it in select * from jsonb_array_elements(p_items) loop
    update public.questions set glossary = public.normalize_glossary(it -> 'g')
    where topic_key = it ->> 'k' and status::text not in ('discarded', 'duplicate', 'rejected');
    if found then n := n + 1; end if;
  end loop;
  return n;
end $fn$;

-- ------------------------------------------------------------------ grants
revoke execute on function public.admin_set_question_glossary(uuid, jsonb), public.admin_bulk_suspend(uuid[], text),
  public.admin_bulk_restore(uuid[]), public.admin_start_batch_v2(text, jsonb), public.admin_batch_progress(uuid) from public, anon;
grant execute on function public.admin_set_question_glossary(uuid, jsonb), public.admin_bulk_suspend(uuid[], text),
  public.admin_bulk_restore(uuid[]), public.admin_start_batch_v2(text, jsonb), public.admin_batch_progress(uuid) to authenticated;
revoke execute on function public.question_glossary(uuid, text) from public, anon, authenticated;
revoke execute on function public.research_load(jsonb), public.research_set_glossary(jsonb) from public, anon, authenticated;
grant execute on function public.research_load(jsonb), public.research_set_glossary(jsonb) to service_role;
