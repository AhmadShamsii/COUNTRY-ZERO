-- Third batch: discovery jobs (batch research with admin controls and limits) and researched candidates.
-- Discovery (finding topics, sources and candidate countries) is separated from verification:
--   * an AI model may PROPOSE a statement, a dataset rule or a country list with source excerpts;
--   * the worker then checks every excerpt against the live source page itself;
--   * the database resolves dataset rules itself; nothing the AI says is stored as a verified answer;
--   * every candidate waits for an administrator: approving needs explicit confirmation.
-- Backward compatible: new tables and functions only.

insert into public.game_config (key, value, is_public, description) values
  ('discovery_daily_item_limit', '30', false, 'Maximum research items processed per day (protects the AI and source sites from unlimited automated requests).'),
  ('discovery_max_batch_size', '20', false, 'Largest batch an admin can start in one discovery job.'),
  ('discovery_max_active_jobs', '3', false, 'How many discovery jobs may be queued or running at the same time.')
on conflict (key) do nothing;

create table if not exists public.discovery_jobs (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('single', 'batch')),
  status text not null default 'queued' check (status in ('queued', 'running', 'paused', 'completed', 'failed', 'cancelled')),
  prompt text not null check (char_length(prompt) between 3 and 500),
  category_group text references public.question_category_groups(id),
  batch_size integer not null default 1 check (batch_size between 1 and 50),
  items_total integer not null default 0,
  items_done integer not null default 0,
  items_failed integer not null default 0,
  last_error text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);

create table if not exists public.discovery_job_items (
  id bigint generated always as identity primary key,
  job_id bigint not null references public.discovery_jobs(id) on delete cascade,
  kind text not null check (kind in ('propose', 'research')),
  topic text not null check (char_length(topic) between 3 and 500),
  status text not null default 'queued' check (status in ('queued', 'running', 'retrying', 'done', 'failed', 'cancelled')),
  attempts integer not null default 0,
  max_attempts integer not null default 3 check (max_attempts between 1 and 5),
  next_attempt_at timestamptz not null default now(),
  locked_until timestamptz,
  question_id uuid references public.questions(id) on delete set null,
  last_error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists discovery_items_due_idx on public.discovery_job_items (next_attempt_at) where status in ('queued', 'retrying');
create index if not exists discovery_items_job_idx on public.discovery_job_items (job_id);

alter table public.discovery_jobs enable row level security;
alter table public.discovery_job_items enable row level security;
drop policy if exists discovery_jobs_admin_read on public.discovery_jobs;
create policy discovery_jobs_admin_read on public.discovery_jobs for select to authenticated using (public.is_admin());
drop policy if exists discovery_items_admin_read on public.discovery_job_items;
create policy discovery_items_admin_read on public.discovery_job_items for select to authenticated using (public.is_admin());
revoke insert, update, delete on public.discovery_jobs, public.discovery_job_items from anon, authenticated;

-- ------------------------------------------------------------------ admin controls
create or replace function public.admin_create_discovery_job(p_kind text, p_prompt text, p_group text default null, p_batch_size int default 1)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_id bigint;
  v_prompt text := btrim(regexp_replace(coalesce(p_prompt, ''), '[[:cntrl:]]+', ' ', 'g'));
  v_size int := coalesce(p_batch_size, 1);
begin
  perform public.require_admin();
  if p_kind not in ('single', 'batch') then raise exception 'kind_invalid'; end if;
  if char_length(v_prompt) < 3 or char_length(v_prompt) > 500 then raise exception 'prompt_invalid'; end if;
  if p_group is not null and not exists (select 1 from public.question_category_groups where id = p_group) then raise exception 'group_invalid'; end if;
  if p_kind = 'single' then v_size := 1; end if;
  if v_size < 1 or v_size > public.cfg_int('discovery_max_batch_size', 20) then raise exception 'batch_size_invalid'; end if;
  if (select count(*) from public.discovery_jobs where status in ('queued', 'running')) >= public.cfg_int('discovery_max_active_jobs', 3) then
    raise exception 'too_many_active_jobs';
  end if;
  insert into public.discovery_jobs (kind, prompt, category_group, batch_size, created_by, items_total)
  values (p_kind, v_prompt, p_group, v_size, auth.uid(), 1) returning id into v_id;
  insert into public.discovery_job_items (job_id, kind, topic) values (v_id, case when p_kind = 'single' then 'research' else 'propose' end, v_prompt);
  return v_id;
end $fn$;

create or replace function public.admin_control_discovery_job(p_id bigint, p_action text)
returns text language plpgsql security definer set search_path = public, pg_temp as $fn$
declare v_j public.discovery_jobs;
begin
  perform public.require_admin();
  select * into v_j from public.discovery_jobs where id = p_id for update;
  if v_j.id is null then raise exception 'not_found'; end if;
  if p_action = 'pause' then
    if v_j.status not in ('queued', 'running') then raise exception 'not_active'; end if;
    update public.discovery_jobs set status = 'paused', updated_at = now() where id = p_id;
  elsif p_action = 'resume' then
    if v_j.status <> 'paused' then raise exception 'not_paused'; end if;
    update public.discovery_jobs set status = 'queued', updated_at = now() where id = p_id;
  elsif p_action = 'cancel' then
    if v_j.status in ('completed', 'cancelled') then raise exception 'already_finished'; end if;
    update public.discovery_job_items set status = 'cancelled', finished_at = now() where job_id = p_id and status in ('queued', 'retrying');
    update public.discovery_jobs set status = 'cancelled', updated_at = now(), finished_at = now() where id = p_id;
  elsif p_action = 'retry' then
    if not exists (select 1 from public.discovery_job_items where job_id = p_id and status = 'failed') then raise exception 'nothing_to_retry'; end if;
    update public.discovery_job_items set status = 'queued', attempts = 0, next_attempt_at = now(), last_error = null, finished_at = null
    where job_id = p_id and status = 'failed';
    update public.discovery_jobs set status = 'queued', finished_at = null, updated_at = now(),
      items_failed = (select count(*) from public.discovery_job_items where job_id = p_id and status = 'failed') where id = p_id;
  else
    raise exception 'action_invalid';
  end if;
  return (select status from public.discovery_jobs where id = p_id);
end $fn$;

create or replace function public.admin_list_discovery_jobs(p_limit int default 30)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  return jsonb_build_object(
    'limits', jsonb_build_object('daily', public.cfg_int('discovery_daily_item_limit', 30), 'max_batch', public.cfg_int('discovery_max_batch_size', 20),
      'max_active', public.cfg_int('discovery_max_active_jobs', 3),
      'used_today', (select count(*) from public.discovery_job_items where attempts > 0 and created_at >= current_date or finished_at >= current_date)),
    'jobs', coalesce((select jsonb_agg(jsonb_build_object(
      'id', j.id, 'kind', j.kind, 'status', j.status, 'prompt', j.prompt, 'category_group', j.category_group, 'batch_size', j.batch_size,
      'items_total', j.items_total, 'items_done', j.items_done, 'items_failed', j.items_failed, 'last_error', j.last_error,
      'created_at', j.created_at, 'finished_at', j.finished_at,
      'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'topic', i.topic, 'status', i.status, 'attempts', i.attempts,
          'last_error', i.last_error, 'question_id', i.question_id, 'next_attempt_at', i.next_attempt_at) order by i.id), '[]')
        from public.discovery_job_items i where i.job_id = j.id)) order by j.id desc)
      from (select * from public.discovery_jobs order by id desc limit least(greatest(p_limit, 1), 100)) j), '[]'));
end $fn$;

-- ------------------------------------------------------------------ worker (service role only)
create or replace function public.discovery_claim_items(p_limit int, p_job_id bigint default null)
returns setof public.discovery_job_items language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_room int;
begin
  v_room := public.cfg_int('discovery_daily_item_limit', 30)
    - (select count(*)::int from public.discovery_job_items where status in ('done', 'failed') and finished_at >= current_date);
  if v_room <= 0 then return; end if;
  return query
  with due as (
    select i.id from public.discovery_job_items i join public.discovery_jobs j on j.id = i.job_id
    where i.status in ('queued', 'retrying') and i.next_attempt_at <= now() and (i.locked_until is null or i.locked_until < now())
      and j.status in ('queued', 'running') and (p_job_id is null or i.job_id = p_job_id)
    order by i.job_id, i.id
    limit least(greatest(p_limit, 1), 10, v_room)
    for update of i skip locked)
  update public.discovery_job_items i set status = 'running', attempts = i.attempts + 1, locked_until = now() + interval '5 minutes'
  from due where i.id = due.id returning i.*;
  update public.discovery_jobs set status = 'running', updated_at = now()
  where status = 'queued' and id in (select job_id from public.discovery_job_items where status = 'running');
end $fn$;

-- Records an item's outcome. New topics (from a 'propose' item) become research items of the same job.
create or replace function public.discovery_complete_item(p_id bigint, p_ok boolean, p_error text default null, p_permanent boolean default false,
  p_question_id uuid default null, p_new_topics text[] default null)
returns text language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_i public.discovery_job_items;
  v_j public.discovery_jobs;
  v_status text;
  v_topics text[];
begin
  select * into v_i from public.discovery_job_items where id = p_id for update;
  if v_i.id is null then raise exception 'not_found'; end if;
  select * into v_j from public.discovery_jobs where id = v_i.job_id for update;
  if p_ok then
    v_status := 'done';
    if v_i.kind = 'propose' and p_new_topics is not null then
      v_topics := (select array_agg(t order by first_n) from (
                     select btrim(left(regexp_replace(x, '[[:cntrl:]]+', ' ', 'g'), 500)) t, min(n) first_n
                     from unnest(p_new_topics) with ordinality u(x, n) group by 1) y where char_length(t) >= 3);
      v_topics := v_topics[1:v_j.batch_size];
      insert into public.discovery_job_items (job_id, kind, topic) select v_j.id, 'research', t from unnest(coalesce(v_topics, '{}')) t;
      update public.discovery_jobs set items_total = items_total + coalesce(cardinality(v_topics), 0) where id = v_j.id;
    end if;
  elsif p_permanent or v_i.attempts >= v_i.max_attempts then
    v_status := 'failed';
  else
    v_status := 'retrying';
  end if;
  update public.discovery_job_items set status = v_status, last_error = left(p_error, 300), question_id = coalesce(p_question_id, question_id),
    locked_until = null, finished_at = case when v_status in ('done', 'failed') then now() end,
    next_attempt_at = case when v_status = 'retrying' then now() + (array[interval '1 minute', interval '5 minutes', interval '30 minutes'])[least(v_i.attempts, 3)] else next_attempt_at end
  where id = p_id;
  update public.discovery_jobs j set
    items_done = (select count(*) from public.discovery_job_items where job_id = j.id and status = 'done'),
    items_failed = (select count(*) from public.discovery_job_items where job_id = j.id and status = 'failed'),
    last_error = case when v_status <> 'done' then left(p_error, 300) else j.last_error end,
    updated_at = now()
  where j.id = v_j.id;
  -- Job finished when nothing is left to do.
  update public.discovery_jobs j set status = case when j.items_done = 0 and j.items_failed > 0 then 'failed' else 'completed' end, finished_at = now()
  where j.id = v_j.id and j.status in ('queued', 'running')
    and not exists (select 1 from public.discovery_job_items where job_id = j.id and status in ('queued', 'running', 'retrying'));
  return v_status;
end $fn$;

-- Stores a researched candidate as a question working copy. Never published, never "verified" here.
--   kind 'dataset_rule':  the database resolves the rule; status pending_review (Ready for review).
--   kind 'evidence_set':  only countries whose quoted excerpt was found on the live source page become answers;
--                         all others go to uncertain_country_ids; status ai_discovered (Discovered).
create or replace function public.discovery_store_candidate(p_item_id bigint, p_data jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_id uuid;
  v_kind text := p_data ->> 'kind';
  v_group text := p_data ->> 'category_group';
  v_cat text;
  v_rule jsonb := p_data -> 'rule';
  v_answers text[] := coalesce((select array_agg(distinct x) from jsonb_array_elements_text(coalesce(p_data -> 'verified_country_ids', '[]')) x
                                where exists (select 1 from public.countries c where c.id = x and c.playable)), '{}');
  v_uncertain text[] := coalesce((select array_agg(distinct x) from jsonb_array_elements_text(coalesce(p_data -> 'unverified_country_ids', '[]')) x
                                  where exists (select 1 from public.countries c where c.id = x and c.playable)), '{}');
  v_statement text := left(btrim(coalesce(p_data ->> 'statement', '')), 220);
begin
  if v_kind not in ('dataset_rule', 'evidence_set') then raise exception 'candidate_kind_invalid'; end if;
  if char_length(v_statement) < 12 then raise exception 'statement_invalid'; end if;
  if v_kind = 'dataset_rule' and (v_rule is null or not exists (select 1 from public.fact_attributes a where a.id = v_rule ->> 'attribute')) then
    raise exception 'attribute_unknown';
  end if;
  select c.id into v_cat from public.question_categories c where c.group_id = v_group order by c.sort_order, c.id limit 1;
  insert into public.questions (statement, statement_i18n, category_id, difficulty, answer_type, rule, explicit_country_ids, uncertain_country_ids,
    definition, inclusion_criteria, exclusion_criteria, temporal_scope, reference_period, source_name, source_organization, source_url,
    verification_notes, family, status, origin, ai_payload, verification_method, completeness_status, freshness_class)
  values (v_statement, jsonb_build_object('en', v_statement), coalesce(v_cat, 'other'), least(5, greatest(1, coalesce((p_data ->> 'difficulty')::int, 3))),
    case when v_kind = 'dataset_rule' then 'attribute_rule'::public.answer_type else 'explicit_country_set'::public.answer_type end,
    case when v_kind = 'dataset_rule' then v_rule end,
    case when v_kind = 'evidence_set' then v_answers else '{}' end,
    case when v_kind = 'evidence_set' then coalesce((select array_agg(x order by x) from unnest(v_uncertain) x where not x = any (v_answers)), '{}') else '{}' end,
    left(coalesce(p_data ->> 'definition', ''), 1000), left(coalesce(p_data ->> 'inclusion_criteria', ''), 1000), left(coalesce(p_data ->> 'exclusion_criteria', ''), 1000),
    case when p_data ->> 'temporal_scope' in ('current', 'as_of_date', 'period', 'ever') then p_data ->> 'temporal_scope' else 'current' end,
    left(coalesce(p_data ->> 'reference_period', ''), 100),
    left(coalesce(p_data ->> 'source_name', ''), 200), left(coalesce(p_data ->> 'source_organization', ''), 200), left(coalesce(p_data ->> 'source_url', ''), 600),
    'Researched candidate. Answers proposed by AI are unverified; only excerpts found on the live source page count as evidence. Needs an administrator''s review.',
    '', case when v_kind = 'dataset_rule' then 'pending_review'::public.question_status else 'ai_discovered'::public.question_status end,
    'research', jsonb_set(coalesce(p_data -> 'ai', '{}'), '{research_status}', '"done"'), '', 'unchecked',
    case when p_data ->> 'temporal_scope' = 'ever' then 'historical' else 'periodic' end)
  returning id into v_id;
  update public.questions set family = 'q_' || replace(v_id::text, '-', '') where id = v_id;
  -- Dataset rules cite the attribute's own data source, exactly like the seed questions.
  if v_kind = 'dataset_rule' then
    update public.questions q set source_name = ds.name, source_organization = ds.organization,
      source_url = coalesce(ds.url, substring(ds.dataset from 'https://\S+'),
        (select q2.source_url from public.questions q2 where q2.source_name = ds.name and q2.source_url ~ '^https://' limit 1), ''), source_dataset = coalesce(ds.dataset, ''),
      reference_period = coalesce(a.reference_period, q.reference_period), retrieval_date = ds.retrieved_at::date, source_quality = 3
    from public.fact_attributes a join public.data_sources ds on ds.id = a.source_id
    where q.id = v_id and a.id = v_rule ->> 'attribute';
  end if;
  -- Evidence rows only for excerpts that were found on the page (still marked as AI-located, for the admin to judge).
  insert into public.question_evidence (question_id, source_name, source_url, source_type, excerpt, country_ids, stance, notes, accessed_on)
  select v_id, left(coalesce(e ->> 'source_name', 'Source'), 200), e ->> 'url', coalesce(nullif(e ->> 'source_type', ''), 'other'),
    left(coalesce(e ->> 'excerpt', ''), 2000),
    coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(e -> 'country_ids', '[]')) x where x = any (v_answers)), '{}'),
    'supports', 'Located by AI research; excerpt found on the page by the server check on ' || current_date, current_date
  from jsonb_array_elements(coalesce(p_data -> 'evidence', '[]')) e
  where (e ->> 'url') ~ '^https://[^\s]+\.[^\s]+' and e ->> 'check' = 'found'
    and coalesce(e ->> 'source_type', 'other') in ('international_organization', 'government', 'dataset', 'company', 'sports_body', 'event_archive', 'academic', 'reference', 'news', 'other');
  perform public.log_question_event(v_id, 'researched', jsonb_build_object('item', p_item_id, 'kind', v_kind));
  update public.discovery_job_items set question_id = v_id where id = p_item_id;
  return v_id;
end $fn$;

-- ------------------------------------------------------------------ review actions for researched candidates
-- Approve and add: dataset rules are resolved by the database; evidence sets require the admin to confirm, in so many
-- words, that they checked the sources and that the list is complete. Nothing the AI proposed is published silently.
create or replace function public.admin_approve_researched(p_id uuid, p_confirm_checked boolean, p_note text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_q public.questions;
  v_vid uuid;
begin
  perform public.require_admin();
  select * into v_q from public.questions where id = p_id for update;
  if v_q.id is null then raise exception 'not_found'; end if;
  if v_q.status in ('published', 'archived', 'rejected') then raise exception 'not_reviewable'; end if;
  if v_q.answer_type = 'explicit_country_set' then
    if not coalesce(p_confirm_checked, false) then raise exception 'confirmation_required'; end if;
    if cardinality(v_q.uncertain_country_ids) > 0 then raise exception 'countries_need_investigation'; end if;
    if cardinality(v_q.explicit_country_ids) = 0 then raise exception 'no_answers'; end if;
    update public.questions set completeness_status = 'complete', answer_complete = true,
      verification_method = left(coalesce(nullif(p_note, ''), 'Administrator checked each cited source and confirmed the list is complete.'), 400),
      status = 'manually_verified', verification_level = 'manual', verified_by = auth.uid(), verified_at = now()
    where id = p_id;
  else
    update public.questions set status = 'automatically_verified', verification_level = 'automatic', verified_by = auth.uid(), verified_at = now() where id = p_id;
  end if;
  select * into v_q from public.questions where id = p_id;
  if cardinality(public.question_readiness(v_q)) > 0 then
    raise exception 'not_ready: %', array_to_string(public.question_readiness(v_q), ',');
  end if;
  v_vid := public.publish_question_internal(p_id, auth.uid());
  update public.questions set approved_by = auth.uid(), approved_at = now(), last_reviewed_at = now(), last_reviewed_by = auth.uid() where id = p_id;
  return v_vid;
end $fn$;

-- Decide one uncertain country on a candidate: keep it as an answer (the admin checked it) or drop it.
create or replace function public.admin_resolve_uncertain(p_id uuid, p_country text, p_keep boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
declare v_q public.questions;
begin
  perform public.require_admin();
  select * into v_q from public.questions where id = p_id for update;
  if v_q.id is null then raise exception 'not_found'; end if;
  if v_q.status in ('published', 'archived', 'rejected') or v_q.answer_type <> 'explicit_country_set' then raise exception 'not_editable'; end if;
  if not p_country = any (v_q.uncertain_country_ids) then raise exception 'not_uncertain'; end if;
  update public.questions set
    uncertain_country_ids = array_remove(uncertain_country_ids, p_country),
    explicit_country_ids = case when p_keep and not p_country = any (explicit_country_ids) then explicit_country_ids || p_country else explicit_country_ids end,
    updated_by = auth.uid(), updated_at = now()
  where id = p_id;
  perform public.log_question_event(p_id, case when p_keep then 'uncertain_kept' else 'uncertain_dropped' end, jsonb_build_object('country', p_country));
end $fn$;

-- ------------------------------------------------------------------ grants
revoke execute on function public.discovery_claim_items(int, bigint), public.discovery_complete_item(bigint, boolean, text, boolean, uuid, text[]),
  public.discovery_store_candidate(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.discovery_claim_items(int, bigint), public.discovery_complete_item(bigint, boolean, text, boolean, uuid, text[]),
  public.discovery_store_candidate(bigint, jsonb) to service_role;
revoke execute on function public.admin_create_discovery_job(text, text, text, int), public.admin_control_discovery_job(bigint, text),
  public.admin_list_discovery_jobs(int), public.admin_approve_researched(uuid, boolean, text), public.admin_resolve_uncertain(uuid, text, boolean) from public, anon;
grant execute on function public.admin_create_discovery_job(text, text, text, int), public.admin_control_discovery_job(bigint, text),
  public.admin_list_discovery_jobs(int), public.admin_approve_researched(uuid, boolean, text), public.admin_resolve_uncertain(uuid, text, boolean) to authenticated;
