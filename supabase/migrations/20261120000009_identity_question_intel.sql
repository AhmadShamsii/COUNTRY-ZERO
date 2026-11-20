-- Country Zero: game identity and question intelligence upgrade (2026-11-19).
--   * attempt_view reveals the hidden country once a game is over (win or loss) and reports how it ended.
--   * Question categories gain groups, descriptions, an enabled switch and ordering (data-driven taxonomy).
--   * Question lifecycle adds 'ai_discovered' and 'needs_investigation'; provenance, evidence, completeness and approval records.
--   * Discovery topics (ideas without answers) and an admin-only discovery workflow.
--   * Analytics: theme and audio events.
-- Backward compatible: no data is deleted; existing questions, versions, challenges and attempts are unchanged.

-- ------------------------------------------------------------------ attempt view: reveal after the game, end reason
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
      'is_final', cr.round_no = v_a.round_count)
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
      'points_lost', ar.points_lost, 'remaining_after', ar.remaining_after) order by ar.round_no), '[]')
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


-- ------------------------------------------------------------------ question lifecycle: two new statuses
-- 'ai_discovered'       suggested by discovery (AI or idea list), nothing verified yet.
-- 'needs_investigation' wording or evidence needs more work before verification.
-- Existing values keep their meaning; the admin UI labels pending_review "Needs verification" and
-- manually_verified "Evidence verified (awaiting approval)".
alter type public.question_status add value if not exists 'ai_discovered';
alter type public.question_status add value if not exists 'needs_investigation';

-- ------------------------------------------------------------------ category taxonomy (data-driven)
create table if not exists public.question_category_groups (
  id text primary key check (id ~ '^[a-z0-9_]{2,40}$'),
  name text not null check (char_length(name) between 1 and 60),
  names jsonb not null default '{}',
  description text not null default '' check (char_length(description) <= 400),
  sort_order int not null default 100,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.question_category_groups enable row level security;
drop policy if exists category_groups_public_read on public.question_category_groups;
create policy category_groups_public_read on public.question_category_groups for select to anon, authenticated using (true);

alter table public.question_categories
  add column if not exists group_id text references public.question_category_groups (id),
  add column if not exists description text not null default '',
  add column if not exists enabled boolean not null default true,
  add column if not exists sort_order int not null default 100;

insert into public.question_category_groups (id, name, description, sort_order) values
  ('geography_territory', 'Geography and Territory', 'Physical geography, borders, coastlines, islands, claims and extremes.', 10),
  ('organizations_alliances', 'Organizations and Alliances', 'Membership of international organizations, alliances and regional agreements (date-aware).', 20),
  ('technology_brands', 'Technology and Brands', 'Company presence, products, facilities and digital infrastructure (define exactly what counts).', 30),
  ('entertainment_music', 'Entertainment and Music', 'Documented concerts, filming locations, events and festivals.', 40),
  ('sports', 'Sports', 'Hosting, qualification and results in defined competitions.', 50),
  ('history', 'History', 'Empires, colonies, independence, treaties and historical events (always with a period).', 60),
  ('energy_resources', 'Energy and Natural Resources', 'Electricity mix, reactors, mining, oil and other resources.', 70),
  ('science_space', 'Science and Space', 'Space launch capability, agencies, research stations and facilities.', 80),
  ('environment_nature', 'Environment and Nature', 'Ecosystems, species ranges, climate zones and biodiversity.', 90),
  ('transport_infrastructure', 'Transport and Infrastructure', 'Rail, metros, canals, bridges, airports and ports.', 100),
  ('politics_governance', 'Politics and Governance', 'Constitutions, systems of government, treaties and institutions.', 110),
  ('culture_food', 'Culture and Food', 'Intangible heritage, foods, festivals and traditions.', 120),
  ('travel_tourism', 'Travel and Tourism', 'World Heritage Sites, landmarks and natural attractions.', 130),
  ('education_research', 'Education and Research', 'Universities, research institutions and international facilities.', 140),
  ('economy_trade', 'Economy and Trade', 'Trade agreements, currencies, industries and financial centres.', 150),
  ('people_society', 'People and Society', 'Population, age, urbanisation, languages and other demographic measures.', 160),
  ('other', 'Other', 'Anything that does not fit elsewhere yet.', 999)
on conflict (id) do nothing;

-- Existing categories keep their ids (published versions and challenges reference them); each joins a group.
-- The mapping is a function plus an insert trigger, so it also applies when the categories are inserted
-- after this migration (a fresh database is seeded after the migrations run).
create or replace function public.category_default_group(p_id text) returns text
language sql immutable set search_path = '' as $fn$
  select case p_id
    when 'geography' then 'geography_territory' when 'organizations' then 'organizations_alliances'
    when 'brands' then 'technology_brands' when 'history' then 'history'
    when 'climate' then 'energy_resources' when 'science_nature' then 'energy_resources'
    when 'transportation' then 'transport_infrastructure' when 'politics' then 'politics_governance'
    when 'culture' then 'culture_food' when 'economy' then 'economy_trade'
    when 'demographics' then 'people_society' else 'other' end
$fn$;

create or replace function public.question_categories_default_group() returns trigger
language plpgsql set search_path = '' as $fn$
begin
  if new.group_id is null then new.group_id := public.category_default_group(new.id); end if;
  return new;
end
$fn$;
drop trigger if exists question_categories_default_group on public.question_categories;
create trigger question_categories_default_group before insert or update on public.question_categories
  for each row execute function public.question_categories_default_group();
revoke all on function public.question_categories_default_group() from public, anon, authenticated;

update public.question_categories set group_id = public.category_default_group(id) where group_id is null;

insert into public.question_categories (id, name, group_id, description, sort_order) values
  ('sports', 'Sports', 'sports', 'Hosting and results of defined competitions.', 50),
  ('entertainment', 'Entertainment and Music', 'entertainment_music', 'Documented performances, filming and events.', 40),
  ('space', 'Space', 'science_space', 'Orbital launches, agencies and launch sites.', 80),
  ('nature', 'Nature and Wildlife', 'environment_nature', 'Species ranges, ecosystems and protected areas.', 90),
  ('tourism', 'Travel and Tourism', 'travel_tourism', 'World Heritage Sites and landmarks.', 130),
  ('education', 'Education and Research', 'education_research', 'Universities and research institutions.', 140),
  ('energy', 'Energy', 'energy_resources', 'Power generation, reactors and fuels.', 70)
on conflict (id) do nothing;

-- Category and group management (admin only).
create or replace function public.admin_save_category_v2(p_id text, p_data jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  if p_id is null or p_id !~ '^[a-z0-9_]{2,40}$' then raise exception 'category_id_invalid'; end if;
  if coalesce(trim(p_data ->> 'name'), '') = '' or char_length(p_data ->> 'name') > 60 then raise exception 'category_name_invalid'; end if;
  if char_length(coalesce(p_data ->> 'description', '')) > 400 then raise exception 'category_description_invalid'; end if;
  if jsonb_typeof(coalesce(p_data -> 'names', '{}')) <> 'object' then raise exception 'category_names_invalid'; end if;
  if not exists (select 1 from public.question_category_groups where id = p_data ->> 'group_id') then raise exception 'category_group_invalid'; end if;
  insert into public.question_categories (id, name, names, group_id, description, enabled, sort_order)
  values (p_id, trim(p_data ->> 'name'), coalesce(p_data -> 'names', '{}'), p_data ->> 'group_id', coalesce(p_data ->> 'description', ''),
    coalesce((p_data ->> 'enabled')::boolean, true), coalesce((p_data ->> 'sort_order')::int, 100))
  on conflict (id) do update set name = excluded.name, names = excluded.names, group_id = excluded.group_id,
    description = excluded.description, enabled = excluded.enabled, sort_order = excluded.sort_order;
end $fn$;

create or replace function public.admin_save_category_group(p_id text, p_data jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  if p_id is null or p_id !~ '^[a-z0-9_]{2,40}$' then raise exception 'group_id_invalid'; end if;
  if coalesce(trim(p_data ->> 'name'), '') = '' or char_length(p_data ->> 'name') > 60 then raise exception 'group_name_invalid'; end if;
  if char_length(coalesce(p_data ->> 'description', '')) > 400 then raise exception 'group_description_invalid'; end if;
  insert into public.question_category_groups (id, name, names, description, enabled, sort_order)
  values (p_id, trim(p_data ->> 'name'), coalesce(p_data -> 'names', '{}'), coalesce(p_data ->> 'description', ''),
    coalesce((p_data ->> 'enabled')::boolean, true), coalesce((p_data ->> 'sort_order')::int, 100))
  on conflict (id) do update set name = excluded.name, names = excluded.names, description = excluded.description,
    enabled = excluded.enabled, sort_order = excluded.sort_order;
end $fn$;

-- ------------------------------------------------------------------ discovery topics (ideas, never answers)
create table if not exists public.question_topics (
  id uuid primary key default gen_random_uuid(),
  seed_key text unique,
  title text not null check (char_length(title) between 5 and 220),
  group_id text references public.question_category_groups (id),
  notes text not null default '' check (char_length(notes) <= 2000),
  status text not null default 'idea' check (status in ('idea', 'researching', 'candidate_created', 'parked', 'rejected')),
  origin text not null default 'manual' check (origin in ('seed', 'manual', 'ai')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.question_topics enable row level security;
drop policy if exists question_topics_admin_read on public.question_topics;
create policy question_topics_admin_read on public.question_topics for select to authenticated using (public.is_admin());

-- The example topics from the brief: discovery ideas only. No country lists are stored for them.
insert into public.question_topics (seed_key, title, group_id, notes, origin) values
  ('antarctic_claims', 'Which countries maintain territorial claims in Antarctica?', 'geography_territory', 'Distinguish formal claims from reserved rights to claim and from research presence. Reference date needed.', 'seed'),
  ('apple_stores', 'Which countries have had an official Apple-owned retail store?', 'technology_brands', 'Count Apple-owned retail stores only: not authorised resellers, online stores or third-party shops. Decide current vs ever.', 'seed'),
  ('mj_concerts', 'Which countries hosted documented Michael Jackson live concerts?', 'entertainment_music', 'Solo live concerts only: exclude TV appearances, rehearsals and Jackson 5 shows unless the wording says otherwise.', 'seed'),
  ('opec_members', 'Which countries are current members of OPEC?', 'organizations_alliances', 'Membership is date-aware: state the reference date and whether former members count.', 'seed'),
  ('nuclear_power', 'Which countries currently operate commercial nuclear power reactors?', 'energy_resources', 'Operating civilian power reactors only: not research reactors, weapons, construction projects or plans. Use IAEA PRIS with a date.', 'seed'),
  ('orbital_launch', 'Which countries have independently launched an object into orbit?', 'science_space', 'Own launch vehicle from own launch capability; define how joint or foreign-site launches are treated.', 'seed'),
  ('fifa_hosts', 'Which countries have hosted the FIFA World Cup?', 'sports', 'Men''s World Cup unless stated; define co-hosting and future tournaments (exclude until held).', 'seed'),
  ('hsr', 'Which countries have operational high-speed rail systems?', 'transport_infrastructure', 'Define the speed threshold (e.g. UIC 250 km/h new lines) and "in commercial operation" with a date.', 'seed'),
  ('pandas', 'In which countries do wild giant pandas naturally occur?', 'environment_nature', 'Wild native range only, not zoos or loans.', 'seed'),
  ('un_founders', 'Which countries were founding members of the United Nations?', 'history', 'Original 51 members (1945); define how successor states are treated.', 'seed'),
  ('equator', 'Which countries are crossed by the Equator?', 'geography_territory', 'Decide whether territorial waters or overseas territories count.', 'seed'),
  ('unesco_ich', 'Which countries have UNESCO-listed intangible cultural heritage?', 'culture_food', 'Define which lists count (Representative List, Urgent Safeguarding, Register) and joint inscriptions; reference date.', 'seed')
on conflict (seed_key) do nothing;

create or replace function public.admin_save_topic(p_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $fn$
declare v_id uuid := p_id;
begin
  perform public.require_admin();
  if char_length(trim(coalesce(p_data ->> 'title', ''))) not between 5 and 220 then raise exception 'topic_title_invalid'; end if;
  if nullif(p_data ->> 'group_id', '') is not null and not exists (select 1 from public.question_category_groups where id = p_data ->> 'group_id') then
    raise exception 'category_group_invalid';
  end if;
  if coalesce(p_data ->> 'status', 'idea') not in ('idea', 'researching', 'candidate_created', 'parked', 'rejected') then raise exception 'topic_status_invalid'; end if;
  if v_id is null then
    insert into public.question_topics (title, group_id, notes, status, origin, created_by)
    values (trim(p_data ->> 'title'), nullif(p_data ->> 'group_id', ''), left(coalesce(p_data ->> 'notes', ''), 2000),
      coalesce(p_data ->> 'status', 'idea'), case when p_data ->> 'origin' = 'ai' then 'ai' else 'manual' end, auth.uid())
    returning id into v_id;
  else
    update public.question_topics set title = trim(p_data ->> 'title'), group_id = nullif(p_data ->> 'group_id', ''),
      notes = left(coalesce(p_data ->> 'notes', ''), 2000), status = coalesce(p_data ->> 'status', status), updated_at = now()
    where id = v_id;
    if not found then raise exception 'not_found'; end if;
  end if;
  return v_id;
end $fn$;

-- ------------------------------------------------------------------ question provenance, completeness and approval
alter table public.questions
  add column if not exists completeness_status text not null default 'unchecked',
  add column if not exists uncertain_country_ids text[] not null default '{}',
  add column if not exists inclusion_criteria text not null default '',
  add column if not exists exclusion_criteria text not null default '',
  add column if not exists temporal_scope text not null default 'current',
  add column if not exists interest int,
  add column if not exists origin text not null default 'manual',
  add column if not exists topic_id uuid references public.question_topics (id) on delete set null,
  add column if not exists verification_method text not null default '',
  add column if not exists ai_payload jsonb,
  add column if not exists approved_by uuid references auth.users (id) on delete set null,
  add column if not exists approved_at timestamptz;
do $do$ begin
  alter table public.questions add constraint questions_completeness_chk check (completeness_status in ('unchecked', 'partial', 'complete'));
exception when duplicate_object then null; end $do$;
do $do$ begin
  alter table public.questions add constraint questions_temporal_chk check (temporal_scope in ('current', 'as_of_date', 'period', 'ever'));
exception when duplicate_object then null; end $do$;
do $do$ begin
  alter table public.questions add constraint questions_interest_chk check (interest is null or interest between 1 and 5);
exception when duplicate_object then null; end $do$;
do $do$ begin
  alter table public.questions add constraint questions_origin_chk check (origin in ('manual', 'seed', 'ai_discovery', 'import'));
exception when duplicate_object then null; end $do$;
do $do$ begin
  alter table public.questions add constraint questions_text_len_chk check (
    char_length(inclusion_criteria) <= 1000 and char_length(exclusion_criteria) <= 1000 and char_length(verification_method) <= 400);
exception when duplicate_object then null; end $do$;

-- Backfill from what is already known (no guesses): seed questions, confirmed explicit sets, dataset rules.
update public.questions set origin = 'seed' where seed_key is not null and origin = 'manual';
update public.questions set completeness_status = 'complete'
  where completeness_status = 'unchecked' and answer_type = 'explicit_country_set' and answer_complete;
update public.questions set verification_method = 'Computed from the cited dataset by the server resolver (countries without data are reported as unknown).'
  where verification_method = '' and answer_type = 'attribute_rule' and seed_key is not null;
update public.questions set temporal_scope = 'period' where is_historical and temporal_scope = 'current';

-- Per-country evidence. Soft-deleted only, so the audit trail survives.
create table if not exists public.question_evidence (
  id bigint generated always as identity primary key,
  question_id uuid not null references public.questions (id),
  source_name text not null check (char_length(source_name) between 2 and 200),
  source_url text not null check (source_url ~ '^https://[^\s]+\.[^\s]+' and char_length(source_url) <= 600),
  source_type text not null default 'other' check (source_type in
    ('international_organization', 'government', 'dataset', 'company', 'sports_body', 'event_archive', 'academic', 'reference', 'news', 'other')),
  source_published date,
  source_updated date,
  accessed_on date not null default current_date,
  excerpt text not null default '' check (char_length(excerpt) <= 2000),
  country_ids text[] not null default '{}',
  stance text not null default 'supports' check (stance in ('supports', 'contradicts', 'context')),
  notes text not null default '' check (char_length(notes) <= 1000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users (id) on delete set null
);
alter table public.question_evidence enable row level security;
create index if not exists question_evidence_q_idx on public.question_evidence (question_id) where deleted_at is null;
drop policy if exists question_evidence_admin_read on public.question_evidence;
create policy question_evidence_admin_read on public.question_evidence for select to authenticated using (public.is_admin());

create or replace function public.admin_add_evidence(p_question_id uuid, p_data jsonb)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_id bigint;
  v_ids text[] := coalesce((select array_agg(distinct x) from jsonb_array_elements_text(coalesce(p_data -> 'country_ids', '[]')) x), '{}');
begin
  perform public.require_admin();
  if not exists (select 1 from public.questions where id = p_question_id) then raise exception 'not_found'; end if;
  if exists (select 1 from unnest(v_ids) x where not exists (select 1 from public.countries c where c.id = x)) then raise exception 'country_unknown'; end if;
  if coalesce(p_data ->> 'source_url', '') !~ '^https://[^\s]+\.[^\s]+' then raise exception 'source_url_invalid'; end if;
  insert into public.question_evidence (question_id, source_name, source_url, source_type, source_published, source_updated, accessed_on,
    excerpt, country_ids, stance, notes, created_by)
  values (p_question_id, trim(coalesce(p_data ->> 'source_name', '')), trim(p_data ->> 'source_url'), coalesce(nullif(p_data ->> 'source_type', ''), 'other'),
    nullif(p_data ->> 'source_published', '')::date, nullif(p_data ->> 'source_updated', '')::date,
    coalesce(nullif(p_data ->> 'accessed_on', '')::date, current_date), coalesce(p_data ->> 'excerpt', ''), v_ids,
    coalesce(nullif(p_data ->> 'stance', ''), 'supports'), coalesce(p_data ->> 'notes', ''), auth.uid())
  returning id into v_id;
  perform public.log_question_event(p_question_id, 'evidence_added', jsonb_build_object('evidence_id', v_id, 'countries', cardinality(v_ids)));
  return v_id;
end $fn$;

create or replace function public.admin_remove_evidence(p_id bigint, p_reason text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
declare v_q uuid;
begin
  perform public.require_admin();
  update public.question_evidence set deleted_at = now(), deleted_by = auth.uid() where id = p_id and deleted_at is null returning question_id into v_q;
  if v_q is null then raise exception 'not_found'; end if;
  perform public.log_question_event(v_q, 'evidence_removed', jsonb_build_object('evidence_id', p_id, 'reason', p_reason));
end $fn$;

-- Saves the verification metadata of a question's working copy (separate from admin_save_question so
-- existing callers keep working). A published question must be unpublished before its completeness is lowered.
create or replace function public.admin_save_question_meta(p_id uuid, p_data jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_q public.questions;
  v_unc text[] := coalesce((select array_agg(distinct x) from jsonb_array_elements_text(coalesce(p_data -> 'uncertain_country_ids', '[]')) x), '{}');
  v_comp text := coalesce(p_data ->> 'completeness_status', 'unchecked');
begin
  perform public.require_admin();
  select * into v_q from public.questions where id = p_id for update;
  if v_q.id is null then raise exception 'not_found'; end if;
  if v_q.status = 'archived' then raise exception 'archived_read_only'; end if;
  if v_comp not in ('unchecked', 'partial', 'complete') then raise exception 'completeness_invalid'; end if;
  if exists (select 1 from unnest(v_unc) x where not exists (select 1 from public.countries c where c.id = x)) then raise exception 'country_unknown'; end if;
  if v_q.status in ('published', 'manually_verified', 'automatically_verified') and v_q.answer_type = 'explicit_country_set'
     and (v_comp <> 'complete' or cardinality(v_unc) > 0) then
    raise exception 'unverify_first';
  end if;
  update public.questions set
    completeness_status = v_comp,
    answer_complete = case when answer_type = 'explicit_country_set' then v_comp = 'complete' else answer_complete end,
    uncertain_country_ids = v_unc,
    inclusion_criteria = left(coalesce(p_data ->> 'inclusion_criteria', inclusion_criteria), 1000),
    exclusion_criteria = left(coalesce(p_data ->> 'exclusion_criteria', exclusion_criteria), 1000),
    temporal_scope = coalesce(nullif(p_data ->> 'temporal_scope', ''), temporal_scope),
    interest = case when p_data ? 'interest' then nullif(p_data ->> 'interest', '')::int else interest end,
    verification_method = left(coalesce(p_data ->> 'verification_method', verification_method), 400),
    updated_by = auth.uid(), updated_at = now()
  where id = p_id;
  perform public.log_question_event(p_id, 'meta_updated', jsonb_build_object('completeness', v_comp, 'uncertain', cardinality(v_unc)));
end $fn$;

-- Readiness report: what still blocks "Evidence verified" for this question (shown in the library drawer).
create or replace function public.question_readiness(p_q public.questions)
returns text[] language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare e text[] := public.validate_question(p_q);
begin
  if p_q.answer_type = 'explicit_country_set' then
    if p_q.completeness_status <> 'complete' then e := array_append(e, 'completeness_not_confirmed'); end if;
    if cardinality(p_q.uncertain_country_ids) > 0 then e := array_append(e, 'countries_need_investigation'); end if;
    if not exists (select 1 from public.question_evidence ev where ev.question_id = p_q.id and ev.deleted_at is null) then
      e := array_append(e, 'evidence_missing');
    end if;
    if char_length(trim(p_q.verification_method)) = 0 then e := array_append(e, 'verification_method_missing'); end if;
  end if;
  return e;
end $fn$;

-- Validation report for the admin UI, now with the verification readiness list.
create or replace function public.admin_validate_question(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_q public.questions;
  v_match text[];
  v_unknown text[];
begin
  perform public.require_admin();
  select * into v_q from public.questions where id = p_id;
  if v_q.id is null then raise exception 'not_found'; end if;
  begin
    select r.matching, r.unknown into v_match, v_unknown from public.resolve_question(v_q) r;
  exception when others then v_match := '{}'; v_unknown := '{}';
  end;
  return jsonb_build_object('errors', to_jsonb(public.validate_question(v_q)), 'readiness', to_jsonb(public.question_readiness(v_q)),
    'matching', to_jsonb(v_match), 'unknown', to_jsonb(v_unknown));
end $fn$;

-- Status workflow. Publishing stays in admin_publish_question; nothing here publishes.
create or replace function public.admin_set_question_status(p_id uuid, p_status public.question_status, p_note text default null)
returns public.question_status language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_q public.questions;
  v_errors text[];
begin
  perform public.require_admin();
  select * into v_q from public.questions where id = p_id for update;
  if v_q.id is null then raise exception 'not_found'; end if;
  if p_status = 'published' then raise exception 'use_publish'; end if;
  if p_status = 'automatically_verified' then raise exception 'automatic_verification_is_system_only'; end if;
  if p_status = 'ai_discovered' then raise exception 'ai_discovered_is_system_only'; end if;
  if v_q.status = 'published' then raise exception 'unpublish_first'; end if;
  if v_q.status = 'archived' and p_status <> 'draft' then raise exception 'invalid_transition'; end if;
  if p_status = 'manually_verified' then
    if v_q.is_fixture then raise exception 'fixture_not_publishable'; end if;
    if v_q.status = 'ai_discovered' then raise exception 'verify_from_needs_verification'; end if;
    if coalesce(trim(p_note), '') = '' then raise exception 'verification_note_required'; end if;
    v_errors := public.question_readiness(v_q);
    if cardinality(v_errors) > 0 then raise exception 'validation_failed: %', array_to_string(v_errors, ','); end if;
    update public.questions set status = 'manually_verified', verification_level = 'manual', verified_by = auth.uid(), verified_at = now(),
      verification_notes = trim(both from verification_notes || E'\n' || p_note), updated_at = now() where id = p_id;
  elsif p_status in ('draft', 'pending_review', 'needs_investigation', 'rejected', 'archived') then
    if p_status in ('rejected', 'needs_investigation') and coalesce(trim(p_note), '') = '' then raise exception 'note_required'; end if;
    update public.questions set status = p_status,
      verification_level = case when p_status in ('draft', 'rejected', 'needs_investigation', 'pending_review') then null else verification_level end,
      verified_by = case when p_status in ('draft', 'rejected', 'needs_investigation', 'pending_review') then null else verified_by end,
      verified_at = case when p_status in ('draft', 'rejected', 'needs_investigation', 'pending_review') then null else verified_at end,
      updated_at = now() where id = p_id;
  else
    raise exception 'invalid_transition';
  end if;
  perform public.log_question_event(p_id, 'status:' || p_status::text, jsonb_build_object('from', v_q.status, 'note', p_note));
  return p_status;
end $fn$;

-- Publishing = the admin approval. Only an admin calling admin_publish_question reaches this; the approval is recorded.
create or replace function public.admin_publish_question(p_id uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $fn$
declare v_vid uuid;
begin
  perform public.require_admin();
  if exists (select 1 from public.questions where id = p_id and origin = 'ai_discovery' and status <> 'manually_verified') then
    raise exception 'not_verified';
  end if;
  v_vid := public.publish_question_internal(p_id, auth.uid());
  update public.questions set approved_by = auth.uid(), approved_at = now() where id = p_id;
  return v_vid;
end $fn$;

-- Edits keep ai_discovered / needs_investigation as they are; everything else as before.
-- (admin_save_question is unchanged: it already returns verified or published working copies to draft.)

-- Discovery candidates: a question working copy marked ai_discovered. Country names the AI proposed that do not
-- resolve to canonical ids are kept in ai_payload.unresolved, never in the answer set.
create or replace function public.admin_create_candidate(p_topic_id uuid, p_data jsonb, p_ai jsonb default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_id uuid;
  v_ids text[] := coalesce((select array_agg(distinct x) from jsonb_array_elements_text(coalesce(p_data -> 'explicit_country_ids', '[]')) x
                            where exists (select 1 from public.countries c where c.id = x)), '{}');
begin
  perform public.require_admin();
  if p_topic_id is not null and not exists (select 1 from public.question_topics where id = p_topic_id) then raise exception 'topic_not_found'; end if;
  if p_ai is not null and (jsonb_typeof(p_ai) <> 'object' or octet_length(p_ai::text) > 60000) then raise exception 'ai_payload_invalid'; end if;
  v_id := public.admin_save_question(null, jsonb_set(jsonb_set(p_data, '{answer_type}', '"explicit_country_set"'), '{explicit_country_ids}', to_jsonb(v_ids)) - 'answer_complete');
  update public.questions set status = case when p_ai is null then 'draft'::public.question_status else 'ai_discovered'::public.question_status end,
    origin = case when p_ai is null then 'manual' else 'ai_discovery' end, topic_id = p_topic_id, ai_payload = p_ai,
    inclusion_criteria = left(coalesce(p_data ->> 'inclusion_criteria', ''), 1000), exclusion_criteria = left(coalesce(p_data ->> 'exclusion_criteria', ''), 1000),
    temporal_scope = coalesce(nullif(p_data ->> 'temporal_scope', ''), 'current'), answer_complete = false, completeness_status = 'unchecked'
  where id = v_id;
  if p_topic_id is not null then update public.question_topics set status = 'candidate_created', updated_at = now() where id = p_topic_id; end if;
  perform public.log_question_event(v_id, 'candidate_created', jsonb_build_object('topic', p_topic_id, 'ai', p_ai is not null));
  return v_id;
end $fn$;

-- Library listing with the data the table and filters need (admin only). Answer sets of attribute rules come from
-- the latest published version, or are resolved live for unpublished working copies.
create or replace function public.admin_question_library()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', q.id, 'statement', q.statement, 'status', q.status, 'category_id', q.category_id, 'group_id', c.group_id, 'difficulty', q.difficulty,
      'answer_type', q.answer_type, 'source_name', q.source_name, 'source_organization', q.source_organization, 'origin', q.origin,
      'completeness_status', q.completeness_status, 'verification_level', q.verification_level, 'is_fixture', q.is_fixture,
      'created_at', q.created_at, 'updated_at', q.updated_at, 'verified_at', q.verified_at, 'approved_at', q.approved_at,
      'published_at', (select max(v.published_at) from public.question_versions v where v.question_id = q.id),
      'evidence_count', (select count(*) from public.question_evidence ev where ev.question_id = q.id and ev.deleted_at is null),
      'uncertain_count', cardinality(q.uncertain_country_ids),
      'country_ids', to_jsonb(case when q.answer_type = 'explicit_country_set' then q.explicit_country_ids
        else coalesce((select v.matching_country_ids from public.question_versions v where v.question_id = q.id and v.version = q.current_version), '{}') end))
      order by q.updated_at desc)
    from public.questions q left join public.question_categories c on c.id = q.category_id), '[]');
end $fn$;

-- Generator pool: published questions in enabled categories, with their category group for variety.
create or replace function public.admin_generator_pool()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'versionId', v.id, 'questionId', v.question_id, 'statement', v.statement, 'category', v.category_id, 'group', coalesce(c.group_id, 'other'),
      'difficulty', v.difficulty, 'family', v.family, 'leakageRisk', v.leakage_risk, 'sourceQuality', v.source_quality,
      'interest', q.interest,
      'matching', to_jsonb(v.matching_country_ids), 'unknown', to_jsonb(v.unknown_country_ids),
      'usage', (select count(*) from public.challenge_rounds cr join public.question_versions v2 on v2.id = cr.question_version_id where v2.question_id = v.question_id),
      'reports', (select count(*) from public.question_reports r where r.question_id = v.question_id and r.status in ('pending_review', 'needs_investigation'))))
    from public.question_versions v join public.questions q on q.id = v.question_id
    left join public.question_categories c on c.id = v.category_id
    left join public.question_category_groups g on g.id = c.group_id
    where q.status = 'published' and v.version = q.current_version
      and coalesce(c.enabled, true) and coalesce(g.enabled, true)), '[]');
end $fn$;

-- ------------------------------------------------------------------ analytics: theme and audio events
create or replace function public.track_event(p_event text, p_props jsonb default '{}', p_anon_id text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := auth.uid();
  v_bucket text := coalesce(v_user::text, left(coalesce(p_anon_id, 'anon'), 64));
begin
  if p_event not in ('landing_viewed', 'registration_completed', 'archive_opened', 'result_shared', 'language_changed', 'how_to_play_opened',
                     'signin_prompt_shown', 'signin_prompt_later', 'continent_selected', 'sound_toggled', 'theme_changed', 'audio_changed') then
    raise exception 'event_invalid';
  end if;
  if p_props is null then p_props := '{}'; end if;
  if jsonb_typeof(p_props) <> 'object' or octet_length(p_props::text) > 1024 then raise exception 'props_invalid'; end if;
  if p_anon_id is not null and p_anon_id !~ '^[A-Za-z0-9-]{8,64}$' then raise exception 'anon_id_invalid'; end if;
  perform public.hit_rate_limit('event:' || v_bucket, 60, 60);
  perform public.hit_rate_limit('event:global', 5000, 60);
  insert into public.analytics_events (event, user_id, anon_id, props) values (p_event, v_user, case when v_user is null then p_anon_id end, p_props);
end $fn$;

-- Admins can read every game setting (players still see only the public ones). Read-only in the admin UI.
drop policy if exists game_config_admin_read on public.game_config;
create policy game_config_admin_read on public.game_config for select to authenticated using (public.is_admin());

-- ------------------------------------------------------------------ privileges
revoke all on public.question_category_groups, public.question_topics, public.question_evidence from anon, authenticated;
grant select on public.question_category_groups to anon, authenticated;
grant select on public.question_topics, public.question_evidence to authenticated; -- admin-only via RLS
revoke execute on all functions in schema public from public, anon;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.track_event(text, jsonb, text), public.get_challenge_public(uuid) to anon, authenticated;
grant execute on function public.admin_save_category_v2(text, jsonb), public.admin_save_category_group(text, jsonb),
  public.admin_save_topic(uuid, jsonb), public.admin_add_evidence(uuid, jsonb), public.admin_remove_evidence(bigint, text),
  public.admin_save_question_meta(uuid, jsonb), public.admin_create_candidate(uuid, jsonb, jsonb), public.admin_question_library(),
  public.admin_set_question_status(uuid, public.question_status, text), public.admin_publish_question(uuid), public.admin_generator_pool(),
  public.admin_validate_question(uuid) to authenticated;
revoke execute on function public.question_readiness(public.questions) from authenticated;
