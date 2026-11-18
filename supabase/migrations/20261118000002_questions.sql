-- Country Zero: question pool, validation, publishing and immutable versions.

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  seed_key text unique,
  status public.question_status not null default 'draft',
  verification_level text check (verification_level in ('automatic', 'manual')),
  statement text not null default '',
  statement_i18n jsonb not null default '{}',
  category_id text references public.question_categories (id),
  difficulty int not null default 1 check (difficulty between 1 and 5),
  answer_type public.answer_type not null,
  rule jsonb,
  explicit_country_ids text[] not null default '{}',
  definition text not null default '',
  explanation text not null default '',
  explanation_i18n jsonb not null default '{}',
  source_name text not null default '',
  source_organization text not null default '',
  source_url text not null default '',
  source_dataset text not null default '',
  reference_period text not null default '',
  retrieval_date date,
  verification_notes text not null default '',
  family text not null default '',
  leakage_risk public.leakage_risk not null default 'low',
  source_quality int not null default 2 check (source_quality between 1 and 3),
  is_historical boolean not null default false,
  is_disputed boolean not null default false,
  answer_complete boolean not null default false,
  is_fixture boolean not null default false,
  current_version int not null default 0,
  verified_by uuid references auth.users (id) on delete set null,
  verified_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint statement_len check (char_length(statement) <= 220),
  constraint fixture_never_published check (not (is_fixture and status = 'published'))
);
alter table public.questions enable row level security;
create index questions_status_idx on public.questions (status);
create index questions_category_idx on public.questions (category_id, difficulty);

create table public.question_versions (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions (id),
  version int not null,
  statement text not null,
  statement_i18n jsonb not null,
  category_id text not null references public.question_categories (id),
  difficulty int not null check (difficulty between 1 and 5),
  answer_type public.answer_type not null,
  rule jsonb,
  explicit_country_ids text[] not null,
  definition text not null,
  explanation text not null,
  explanation_i18n jsonb not null,
  source_name text not null,
  source_url text not null,
  reference_period text not null,
  family text not null,
  leakage_risk public.leakage_risk not null,
  source_quality int not null,
  matching_country_ids text[] not null,
  unknown_country_ids text[] not null,
  published_at timestamptz not null default now(),
  published_by uuid references auth.users (id) on delete set null,
  unique (question_id, version)
);
alter table public.question_versions enable row level security;

create or replace function public.forbid_mutation()
returns trigger language plpgsql as $$
begin
  raise exception 'immutable_record' using errcode = '42501';
end $$;
create trigger question_versions_immutable before update or delete on public.question_versions
  for each row execute function public.forbid_mutation();

create table public.question_events (
  id bigint generated always as identity primary key,
  question_id uuid not null references public.questions (id),
  action text not null,
  actor uuid references auth.users (id) on delete set null,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
alter table public.question_events enable row level security;
create index question_events_q_idx on public.question_events (question_id, created_at desc);

create policy questions_admin_read on public.questions for select to authenticated using (public.is_admin());
create policy question_versions_admin_read on public.question_versions for select to authenticated using (public.is_admin());
create policy question_events_admin_read on public.question_events for select to authenticated using (public.is_admin());
-- Writes only through the admin_* security-definer functions below.

-- ------------------------------------------------------------------ rule resolution (authoritative)
-- Evaluates an attribute rule against the playable registry.
-- Missing data is never treated as false: such countries are returned in "unknown".
create or replace function public.resolve_rule(p_rule jsonb)
returns table (matching text[], unknown text[])
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_attr text := p_rule ->> 'attribute';
  v_op text := p_rule ->> 'operator';
  v_type text;
  v_num numeric;
  v_num2 numeric;
  v_txt text := p_rule ->> 'value';
begin
  select value_type into v_type from public.fact_attributes where id = v_attr;
  if v_type is null then raise exception 'attribute_unknown'; end if;
  if v_type = 'number' then
    if jsonb_typeof(p_rule -> 'value') <> 'number' then raise exception 'rule_value_invalid'; end if;
    v_num := (p_rule ->> 'value')::numeric;
    if v_op = 'between' then
      if jsonb_typeof(p_rule -> 'value2') <> 'number' then raise exception 'rule_value_invalid'; end if;
      v_num2 := (p_rule ->> 'value2')::numeric;
    end if;
    if v_op not in ('gt', 'gte', 'lt', 'lte', 'between', 'eq', 'neq') then raise exception 'operator_invalid_for_type'; end if;
  elsif v_type = 'boolean' then
    if v_op not in ('is_true', 'is_false') then raise exception 'operator_invalid_for_type'; end if;
  elsif v_type = 'list' then
    if v_op not in ('contains', 'not_contains') or coalesce(v_txt, '') = '' then raise exception 'operator_invalid_for_type'; end if;
  else
    raise exception 'operator_invalid_for_type';
  end if;

  return query
  with evald as (
    select c.id,
      case
        when f.country_id is null then null
        when v_type = 'number' and f.value_num is null then null
        when v_type = 'boolean' and f.value_bool is null then null
        when v_type = 'list' and f.value_list is null then null
        when v_op = 'gt' then f.value_num > v_num
        when v_op = 'gte' then f.value_num >= v_num
        when v_op = 'lt' then f.value_num < v_num
        when v_op = 'lte' then f.value_num <= v_num
        when v_op = 'between' then f.value_num between v_num and v_num2
        when v_op = 'eq' then f.value_num = v_num
        when v_op = 'neq' then f.value_num <> v_num
        when v_op = 'is_true' then f.value_bool
        when v_op = 'is_false' then not f.value_bool
        when v_op = 'contains' then v_txt = any (f.value_list)
        when v_op = 'not_contains' then not (v_txt = any (f.value_list))
      end as m
    from public.countries c
    left join public.country_facts f on f.country_id = c.id and f.attribute_id = v_attr
    where c.playable
  )
  select coalesce(array_agg(id order by id) filter (where m), '{}'),
         coalesce(array_agg(id order by id) filter (where m is null), '{}')
  from evald;
end $$;

create or replace function public.resolve_question(p_q public.questions)
returns table (matching text[], unknown text[])
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_q.answer_type = 'attribute_rule' then
    return query select * from public.resolve_rule(p_q.rule);
  else
    return query
      select coalesce(array_agg(distinct c.id order by c.id), '{}'), '{}'::text[]
      from public.countries c where c.playable and c.id = any (p_q.explicit_country_ids);
  end if;
end $$;

-- ------------------------------------------------------------------ validation (server-side mirror of src/lib/engine/validation.ts)
create or replace function public.validate_question(p_q public.questions)
returns text[] language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  e text[] := '{}';
  v_match text[];
  v_unknown text[];
  v_playable int;
  v_attr public.fact_attributes;
begin
  if char_length(trim(p_q.statement)) = 0 then e := array_append(e, 'statement_empty');
  elsif char_length(trim(p_q.statement)) < 12 then e := array_append(e, 'statement_too_short'); end if;
  if p_q.statement ~* '\m(letter|letters|alphabet|alphabetical|vowel|vowels|spelled|spelling)\M' or p_q.statement ~* '\mnames?\M.*\m(starts?|begins?|ends?) with\M' then e := array_append(e, 'name_based'); end if;
  if p_q.category_id is null or not exists (select 1 from public.question_categories where id = p_q.category_id) then e := array_append(e, 'category_invalid'); end if;
  if p_q.difficulty not between 1 and 5 then e := array_append(e, 'difficulty_invalid'); end if;
  if char_length(trim(p_q.definition)) < 20 then e := array_append(e, 'definition_unclear'); end if;
  if char_length(trim(p_q.source_name)) = 0 then e := array_append(e, 'source_missing'); end if;
  if p_q.source_url !~ '^https://[^\s]+\.[^\s]+' then e := array_append(e, 'source_url_invalid'); end if;
  if p_q.is_historical and char_length(trim(p_q.reference_period)) = 0 then e := array_append(e, 'historical_period_missing'); end if;
  if p_q.leakage_risk = 'high' then e := array_append(e, 'leakage_high'); end if;
  if p_q.is_fixture then e := array_append(e, 'fixture_not_publishable'); end if;

  if p_q.answer_type = 'explicit_country_set' then
    if cardinality(p_q.explicit_country_ids) <> (select count(distinct x) from unnest(p_q.explicit_country_ids) x) then e := array_append(e, 'country_duplicate'); end if;
    if exists (select 1 from unnest(p_q.explicit_country_ids) x where not exists (select 1 from public.countries c where c.id = x)) then e := array_append(e, 'country_unknown'); end if;
    if exists (select 1 from unnest(p_q.explicit_country_ids) x join public.countries c on c.id = x where not c.playable) then e := array_append(e, 'country_not_playable'); end if;
    if not p_q.answer_complete then e := array_append(e, 'answer_not_confirmed_complete'); end if;
    if char_length(trim(p_q.reference_period)) = 0 then e := array_append(e, 'reference_period_missing'); end if;
  else
    select * into v_attr from public.fact_attributes where id = p_q.rule ->> 'attribute';
    if v_attr.id is null then e := array_append(e, 'attribute_unknown');
    else
      if v_attr.value_type = 'number' and coalesce(v_attr.unit, '') = '' then e := array_append(e, 'unit_missing'); end if;
      if char_length(trim(p_q.reference_period)) = 0 and coalesce(v_attr.reference_period, '') = '' then e := array_append(e, 'reference_period_missing'); end if;
    end if;
  end if;

  if not ('attribute_unknown' = any (e)) then
    begin
      select r.matching, r.unknown into v_match, v_unknown from public.resolve_question(p_q) r;
      select count(*) into v_playable from public.countries where playable;
      if cardinality(v_match) = 0 then e := array_append(e, 'answer_empty');
      elsif cardinality(v_match) >= v_playable then e := array_append(e, 'answer_all'); end if;
    exception when others then
      e := e || sqlerrm;
    end;
  end if;
  return e;
end $$;

-- ------------------------------------------------------------------ admin RPCs
create or replace function public.log_question_event(p_id uuid, p_action text, p_details jsonb default '{}')
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.question_events (question_id, action, actor, details) values (p_id, p_action, auth.uid(), p_details)
$$;

-- Create or update a question's working copy. Editing a verified/published question
-- returns it to draft; published versions already used by challenges are untouched.
create or replace function public.admin_save_question(p_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid := p_id;
  v_old public.questions;
  v_type public.answer_type := (p_data ->> 'answer_type')::public.answer_type;
  v_ids text[] := coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p_data -> 'explicit_country_ids', '[]')) x), '{}');
begin
  perform public.require_admin();
  if char_length(coalesce(p_data ->> 'statement', '')) > 220 then raise exception 'statement_too_long'; end if;
  if cardinality(v_ids) > 195 then raise exception 'too_many_countries'; end if;
  if v_type is null then raise exception 'answer_type_invalid'; end if;
  if v_type = 'attribute_rule' and jsonb_typeof(p_data -> 'rule') is distinct from 'object' then raise exception 'rule_invalid'; end if;
  if nullif(p_data ->> 'category_id', '') is not null and not exists (select 1 from public.question_categories where id = p_data ->> 'category_id') then
    raise exception 'category_invalid';
  end if;
  if (p_data ->> 'difficulty') is not null and (p_data ->> 'difficulty')::int not between 1 and 5 then raise exception 'difficulty_invalid'; end if;

  if v_id is null then
    insert into public.questions (
      statement, statement_i18n, category_id, difficulty, answer_type, rule, explicit_country_ids, definition, explanation,
      explanation_i18n, source_name, source_organization, source_url, source_dataset, reference_period, retrieval_date,
      verification_notes, family, leakage_risk, source_quality, is_historical, is_disputed, answer_complete, created_by, updated_by, status)
    values (
      coalesce(p_data ->> 'statement', ''), coalesce(p_data -> 'statement_i18n', '{}'), nullif(p_data ->> 'category_id', ''),
      coalesce((p_data ->> 'difficulty')::int, 1), v_type, case when v_type = 'attribute_rule' then p_data -> 'rule' end,
      case when v_type = 'explicit_country_set' then v_ids else '{}' end, coalesce(p_data ->> 'definition', ''),
      coalesce(p_data ->> 'explanation', ''), coalesce(p_data -> 'explanation_i18n', '{}'), coalesce(p_data ->> 'source_name', ''),
      coalesce(p_data ->> 'source_organization', ''), coalesce(p_data ->> 'source_url', ''), coalesce(p_data ->> 'source_dataset', ''),
      coalesce(p_data ->> 'reference_period', ''), nullif(p_data ->> 'retrieval_date', '')::date, coalesce(p_data ->> 'verification_notes', ''),
      coalesce(nullif(p_data ->> 'family', ''), ''), coalesce((p_data ->> 'leakage_risk')::public.leakage_risk, 'low'),
      coalesce((p_data ->> 'source_quality')::int, 2), coalesce((p_data ->> 'is_historical')::boolean, false),
      coalesce((p_data ->> 'is_disputed')::boolean, false), coalesce((p_data ->> 'answer_complete')::boolean, false),
      auth.uid(), auth.uid(), 'draft')
    returning id into v_id;
    update public.questions set family = 'q_' || replace(v_id::text, '-', '') where id = v_id and family = '';
    perform public.log_question_event(v_id, 'created');
  else
    select * into v_old from public.questions where id = v_id for update;
    if v_old.id is null then raise exception 'not_found'; end if;
    if v_old.status = 'archived' then raise exception 'archived_read_only'; end if;
    update public.questions set
      statement = coalesce(p_data ->> 'statement', ''), statement_i18n = coalesce(p_data -> 'statement_i18n', '{}'),
      category_id = nullif(p_data ->> 'category_id', ''), difficulty = coalesce((p_data ->> 'difficulty')::int, 1), answer_type = v_type,
      rule = case when v_type = 'attribute_rule' then p_data -> 'rule' end,
      explicit_country_ids = case when v_type = 'explicit_country_set' then v_ids else '{}' end,
      definition = coalesce(p_data ->> 'definition', ''), explanation = coalesce(p_data ->> 'explanation', ''),
      explanation_i18n = coalesce(p_data -> 'explanation_i18n', '{}'), source_name = coalesce(p_data ->> 'source_name', ''),
      source_organization = coalesce(p_data ->> 'source_organization', ''), source_url = coalesce(p_data ->> 'source_url', ''),
      source_dataset = coalesce(p_data ->> 'source_dataset', ''), reference_period = coalesce(p_data ->> 'reference_period', ''),
      retrieval_date = nullif(p_data ->> 'retrieval_date', '')::date, verification_notes = coalesce(p_data ->> 'verification_notes', ''),
      family = coalesce(nullif(p_data ->> 'family', ''), v_old.family),
      leakage_risk = coalesce((p_data ->> 'leakage_risk')::public.leakage_risk, 'low'),
      source_quality = coalesce((p_data ->> 'source_quality')::int, 2),
      is_historical = coalesce((p_data ->> 'is_historical')::boolean, false), is_disputed = coalesce((p_data ->> 'is_disputed')::boolean, false),
      answer_complete = coalesce((p_data ->> 'answer_complete')::boolean, false),
      status = case when v_old.status in ('published', 'automatically_verified', 'manually_verified', 'rejected') then 'draft' else v_old.status end,
      verification_level = case when v_old.status in ('published', 'automatically_verified', 'manually_verified') then null else v_old.verification_level end,
      updated_by = auth.uid(), updated_at = now()
    where id = v_id;
    perform public.log_question_event(v_id, 'updated', jsonb_build_object('previous_status', v_old.status));
  end if;
  return v_id;
end $$;

create or replace function public.admin_duplicate_question(p_id uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_new uuid;
begin
  perform public.require_admin();
  insert into public.questions (statement, statement_i18n, category_id, difficulty, answer_type, rule, explicit_country_ids, definition,
    explanation, explanation_i18n, source_name, source_organization, source_url, source_dataset, reference_period, retrieval_date,
    verification_notes, leakage_risk, source_quality, is_historical, is_disputed, answer_complete, created_by, updated_by, status)
  select left('Copy of ' || statement, 220), statement_i18n, category_id, difficulty, answer_type, rule, explicit_country_ids, definition,
    explanation, explanation_i18n, source_name, source_organization, source_url, source_dataset, reference_period, retrieval_date,
    verification_notes, leakage_risk, source_quality, is_historical, is_disputed, answer_complete, auth.uid(), auth.uid(), 'draft'
  from public.questions where id = p_id
  returning id into v_new;
  if v_new is null then raise exception 'not_found'; end if;
  update public.questions set family = 'q_' || replace(v_new::text, '-', '') where id = v_new;
  perform public.log_question_event(v_new, 'duplicated', jsonb_build_object('from', p_id));
  return v_new;
end $$;

-- Status workflow (publish has its own function).
create or replace function public.admin_set_question_status(p_id uuid, p_status public.question_status, p_note text default null)
returns public.question_status language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_q public.questions;
  v_errors text[];
begin
  perform public.require_admin();
  select * into v_q from public.questions where id = p_id for update;
  if v_q.id is null then raise exception 'not_found'; end if;
  if p_status = 'published' then raise exception 'use_publish'; end if;
  if p_status = 'automatically_verified' then raise exception 'automatic_verification_is_system_only'; end if;
  if v_q.status = 'archived' and p_status <> 'draft' then raise exception 'invalid_transition'; end if;
  if p_status = 'manually_verified' then
    if v_q.is_fixture then raise exception 'fixture_not_publishable'; end if;
    if coalesce(trim(p_note), '') = '' then raise exception 'verification_note_required'; end if;
    v_errors := public.validate_question(v_q);
    if cardinality(v_errors) > 0 then raise exception 'validation_failed: %', array_to_string(v_errors, ','); end if;
    update public.questions set status = 'manually_verified', verification_level = 'manual', verified_by = auth.uid(), verified_at = now(),
      verification_notes = trim(both from verification_notes || E'\n' || p_note), updated_at = now() where id = p_id;
  elsif p_status in ('draft', 'pending_review', 'rejected', 'archived') then
    update public.questions set status = p_status,
      verification_level = case when p_status in ('draft', 'rejected') then null else verification_level end,
      updated_at = now() where id = p_id;
  end if;
  perform public.log_question_event(p_id, 'status:' || p_status::text, jsonb_build_object('from', v_q.status, 'note', p_note));
  return p_status;
end $$;

-- Publishes the current working copy as a new immutable version.
create or replace function public.publish_question_internal(p_id uuid, p_actor uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_q public.questions;
  v_errors text[];
  v_match text[];
  v_unknown text[];
  v_vid uuid;
begin
  select * into v_q from public.questions where id = p_id for update;
  if v_q.id is null then raise exception 'not_found'; end if;
  if v_q.is_fixture then raise exception 'fixture_not_publishable'; end if;
  if v_q.status not in ('automatically_verified', 'manually_verified') then raise exception 'not_verified'; end if;
  if v_q.is_disputed and v_q.status <> 'manually_verified' then raise exception 'disputed_requires_manual_review'; end if;
  v_errors := public.validate_question(v_q);
  if cardinality(v_errors) > 0 then raise exception 'validation_failed: %', array_to_string(v_errors, ','); end if;
  select r.matching, r.unknown into v_match, v_unknown from public.resolve_question(v_q) r;
  insert into public.question_versions (question_id, version, statement, statement_i18n, category_id, difficulty, answer_type, rule,
    explicit_country_ids, definition, explanation, explanation_i18n, source_name, source_url, reference_period, family, leakage_risk,
    source_quality, matching_country_ids, unknown_country_ids, published_by)
  values (v_q.id, v_q.current_version + 1, v_q.statement, v_q.statement_i18n, v_q.category_id, v_q.difficulty, v_q.answer_type, v_q.rule,
    v_q.explicit_country_ids, v_q.definition, v_q.explanation, v_q.explanation_i18n, v_q.source_name, v_q.source_url, v_q.reference_period,
    v_q.family, v_q.leakage_risk, v_q.source_quality, v_match, v_unknown, p_actor)
  returning id into v_vid;
  update public.questions set status = 'published', current_version = current_version + 1,
    verification_level = coalesce(verification_level, case when status = 'manually_verified' then 'manual' else 'automatic' end),
    updated_at = now() where id = p_id;
  insert into public.question_events (question_id, action, actor, details)
  values (p_id, 'published', p_actor, jsonb_build_object('version', v_q.current_version + 1, 'version_id', v_vid, 'matching', cardinality(v_match), 'unknown', cardinality(v_unknown)));
  return v_vid;
end $$;

create or replace function public.admin_publish_question(p_id uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.require_admin();
  return public.publish_question_internal(p_id, auth.uid());
end $$;

-- Unpublish: question leaves the generator pool; existing challenges keep their versions.
create or replace function public.admin_unpublish_question(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_q public.questions;
begin
  perform public.require_admin();
  select * into v_q from public.questions where id = p_id for update;
  if v_q.status <> 'published' then raise exception 'not_published'; end if;
  update public.questions set status = case when verification_level = 'manual' then 'manually_verified'::public.question_status else 'automatically_verified'::public.question_status end,
    updated_at = now() where id = p_id;
  perform public.log_question_event(p_id, 'unpublished');
end $$;

-- Validation report for the admin UI (server-side checks + resolved answer counts).
create or replace function public.admin_validate_question(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_q public.questions;
  v_match text[];
  v_unknown text[];
  v_err text[];
begin
  perform public.require_admin();
  select * into v_q from public.questions where id = p_id;
  if v_q.id is null then raise exception 'not_found'; end if;
  v_err := public.validate_question(v_q);
  begin
    select r.matching, r.unknown into v_match, v_unknown from public.resolve_question(v_q) r;
  exception when others then v_match := '{}'; v_unknown := '{}';
  end;
  return jsonb_build_object('errors', to_jsonb(v_err), 'matching', to_jsonb(v_match), 'unknown', to_jsonb(v_unknown));
end $$;

-- Live preview of a rule while editing (admin only).
create or replace function public.admin_preview_rule(p_rule jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_m text[]; v_u text[];
begin
  perform public.require_admin();
  select r.matching, r.unknown into v_m, v_u from public.resolve_rule(p_rule) r;
  return jsonb_build_object('matching', to_jsonb(v_m), 'unknown', to_jsonb(v_u));
end $$;
