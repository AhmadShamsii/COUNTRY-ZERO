-- Country Zero: question library v2 (2026-11-20).
--   * Fresh start: every old question, challenge, schedule and game is removed (requested by the owner). Accounts are
--     handled outside migrations (scripts/fresh-start). Countries, map data, facts and sources are kept.
--   * 16 categories with a fixed content-distribution policy (share of the library, questions per 100-question batch).
--   * Four difficulty levels (1 easy, 2 medium, 3 hard, 4 expert).
--   * Research lifecycle, 16 automated quality checks per question revision, mode and final-round eligibility.
--   * Batches: the initial library (six logical batches of 100, published automatically and all at once when every one
--     of the 600 passes) and future batches of exactly 100 (started and published only by an administrator).
-- New enum values are only referenced from plpgsql bodies or as text, so this file also runs inside one transaction.

-- ------------------------------------------------------------------ 1. fresh start (question and game data)
truncate table
  public.attempt_rounds, public.attempts, public.player_state, public.guest_claims,
  public.question_reports, public.schedule_slots, public.schedule_days, public.generation_runs,
  public.challenge_rounds, public.challenges,
  public.discovery_job_items, public.discovery_jobs,
  public.question_events, public.question_evidence, public.question_versions, public.questions, public.question_topics,
  public.analytics_events, public.rate_limits
  restart identity;

-- ------------------------------------------------------------------ 2. lifecycle values
alter type public.question_status add value if not exists 'discovered';
alter type public.question_status add value if not exists 'researching';
alter type public.question_status add value if not exists 'needs_evidence';
alter type public.question_status add value if not exists 'needs_clarification';
alter type public.question_status add value if not exists 'verification_failed';
alter type public.question_status add value if not exists 'duplicate';
alter type public.question_status add value if not exists 'ready';
alter type public.question_status add value if not exists 'discarded';
alter type public.question_status add value if not exists 'suspended';

-- ------------------------------------------------------------------ 3. categories (16, content-distribution policy)
delete from public.question_categories;
delete from public.question_category_groups;

alter table public.question_categories
  add column if not exists target_share numeric(5, 2),
  add column if not exists batch_target int,
  add column if not exists color text;
do $$ begin
  alter table public.question_categories add constraint question_categories_policy_chk check (
    (target_share is null or target_share between 0 and 100) and (batch_target is null or batch_target between 0 and 100)
    and (color is null or color ~ '^[a-z_]{3,20}$'));
exception when duplicate_object then null; end $$;

-- One group per category (same id), so every existing group-based view keeps working.
insert into public.question_category_groups (id, name, description, sort_order) values
  ('geography', 'Geography, Borders & Natural Features', 'Borders, coastlines, lines of latitude, rivers, mountains, deserts and other natural features.', 1),
  ('wildlife', 'Wildlife, Biodiversity & Nature', 'Wild populations of species, endemic species, biodiversity hotspots and protected ecosystems.', 2),
  ('history', 'History & Historical Events', 'Defined historical events, conferences, alliances, trade routes and independence periods.', 3),
  ('science_space', 'Science, Space & Exploration', 'Orbital launches, space agencies, research stations, expeditions and international missions.', 4),
  ('culture_heritage', 'Culture & World Heritage', 'World Heritage Sites, intangible cultural heritage and recognised traditional arts.', 5),
  ('food_agriculture', 'Food, Cuisine & Agriculture', 'Crop production, geographical indications and documented food traditions.', 6),
  ('sports', 'Sports & International Competitions', 'Hosting, winning and taking part in defined international competitions.', 7),
  ('music_film', 'Music, Film & Entertainment', 'Film festivals, film industries and international entertainment events.', 8),
  ('technology', 'Technology & Inventions', 'Documented inventions, technological milestones and achievements.', 9),
  ('landmarks', 'Landmarks & Architecture', 'Architectural landmarks, notable architects and engineering structures.', 10),
  ('organizations', 'International Organizations, Treaties & Diplomacy', 'Membership of organizations, treaty signatories and host countries of institutions.', 11),
  ('transport', 'Transport & Engineering', 'High-speed rail, railway systems, canals, bridges and other transport infrastructure.', 12),
  ('festivals', 'Festivals & Traditions', 'Festivals, ceremonies and officially recognised traditions.', 13),
  ('energy', 'Energy & Natural Resources', 'Geothermal, nuclear and renewable generation, energy production and resource deposits.', 14),
  ('unusual', 'Unusual Facts, Records & Extremes', 'Unusual geographic characteristics, extremes and documented records.', 15),
  ('economy', 'Economy & Demographics', 'A very small number of precisely defined economic or demographic questions.', 16);

insert into public.question_categories (id, name, group_id, description, sort_order, target_share, batch_target, color)
select g.id, g.name, g.id, g.description, g.sort_order, p.share, p.per_batch, p.color
from public.question_category_groups g
join (values
  ('geography', 14, 14, 'green'), ('wildlife', 10, 10, 'emerald'), ('history', 9, 9, 'brown'), ('science_space', 8, 8, 'blue'),
  ('culture_heritage', 8, 8, 'purple'), ('food_agriculture', 7, 7, 'orange'), ('sports', 7, 7, 'red'), ('music_film', 6, 6, 'pink'),
  ('technology', 6, 6, 'cyan'), ('landmarks', 6, 6, 'gold'), ('organizations', 5, 5, 'indigo'), ('transport', 4, 4, 'slate'),
  ('festivals', 4, 4, 'magenta'), ('energy', 3, 3, 'yellow'), ('unusual', 2, 2, 'teal'), ('economy', 1, 1, 'grey')
) as p(id, share, per_batch, color) on p.id = g.id;

-- New categories get their own group unless one is given.
create or replace function public.category_default_group(p_id text) returns text
language sql stable set search_path = '' as $fn$
  select coalesce((select g.id from public.question_category_groups g where g.id = p_id), 'unusual')
$fn$;

-- The distribution policy must always add up to 100 questions per batch.
create or replace function public.category_policy_total() returns int
language sql stable security definer set search_path = public, pg_temp as $fn$
  select coalesce(sum(batch_target), 0)::int from public.question_categories where batch_target is not null
$fn$;

-- ------------------------------------------------------------------ 4. difficulty: four levels
alter table public.questions drop constraint if exists questions_difficulty_check;
alter table public.questions add constraint questions_difficulty_check check (difficulty between 1 and 4);
alter table public.question_versions drop constraint if exists question_versions_difficulty_check;
alter table public.question_versions add constraint question_versions_difficulty_check check (difficulty between 1 and 4);
update public.game_config set value = '3' where key = 'final_min_difficulty';
update public.game_config set value = '2' where key = 'first_round_max_difficulty';

-- ------------------------------------------------------------------ 5. batches
create table if not exists public.question_batches (
  id uuid primary key default gen_random_uuid(),
  batch_no int generated always as identity unique,
  kind text not null check (kind in ('initial', 'future')),
  part int check (part between 1 and 6),
  status text not null check (status in ('researching', 'ready_for_review', 'published', 'cancelled', 'failed')),
  target_count int not null default 100 check (target_count = 100),
  category_targets jsonb not null,
  request_key text unique,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  completed_at timestamptz,
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  published_at timestamptz,
  published_count int not null default 0,
  cancelled_by uuid references auth.users (id) on delete set null,
  cancelled_at timestamptz,
  cancel_reason text check (char_length(cancel_reason) <= 500),
  errors jsonb not null default '[]',
  summary jsonb not null default '{}',
  publish_info jsonb not null default '{}',
  constraint batch_part_matches_kind check ((kind = 'initial') = (part is not null))
);
alter table public.question_batches enable row level security;
drop policy if exists question_batches_admin_read on public.question_batches;
create policy question_batches_admin_read on public.question_batches for select to authenticated using (public.is_admin());
-- Only one future batch can be in progress, and the initial library has exactly six parts.
create unique index if not exists question_batches_one_active_future on public.question_batches (kind)
  where kind = 'future' and status in ('researching', 'ready_for_review');
create unique index if not exists question_batches_initial_parts on public.question_batches (part) where kind = 'initial';

create table if not exists public.question_batch_events (
  id bigint generated always as identity primary key,
  batch_id uuid not null references public.question_batches (id),
  action text not null,
  actor uuid references auth.users (id) on delete set null,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
alter table public.question_batch_events enable row level security;
drop policy if exists question_batch_events_admin_read on public.question_batch_events;
create policy question_batch_events_admin_read on public.question_batch_events for select to authenticated using (public.is_admin());
create index if not exists question_batch_events_batch_idx on public.question_batch_events (batch_id, created_at desc);

create or replace function public.category_targets_json() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $fn$
  select coalesce(jsonb_object_agg(id, batch_target), '{}') from public.question_categories where batch_target is not null
$fn$;

-- The six parts of the initial library are created here; research fills them.
insert into public.question_batches (kind, part, status, category_targets)
select 'initial', p, 'researching', public.category_targets_json() from generate_series(1, 6) p
on conflict do nothing;

-- ------------------------------------------------------------------ 6. question columns
alter table public.questions
  add column if not exists batch_id uuid references public.question_batches (id),
  add column if not exists revision int not null default 1,
  add column if not exists topic_key text,
  add column if not exists duplicate_of uuid references public.questions (id) on delete set null,
  add column if not exists data_reference_year int check (data_reference_year between 1000 and 2100),
  add column if not exists world_eligible boolean not null default false,
  add column if not exists eligible_continents public.continent_group[] not null default '{}',
  add column if not exists final_world boolean not null default false,
  add column if not exists final_continents public.continent_group[] not null default '{}',
  add column if not exists first_published_at timestamptz,
  add column if not exists replaces_question_id uuid references public.questions (id) on delete set null,
  add column if not exists research jsonb not null default '{}',
  add column if not exists removed_reason text check (char_length(removed_reason) <= 500),
  add column if not exists removed_by uuid references auth.users (id) on delete set null,
  add column if not exists removed_at timestamptz;
create index if not exists questions_batch_idx on public.questions (batch_id, category_id);
create index if not exists questions_topic_key_idx on public.questions (topic_key) where topic_key is not null;

alter table public.questions drop constraint if exists questions_origin_chk;
alter table public.questions add constraint questions_origin_chk check (origin in ('manual', 'seed', 'ai_discovery', 'import', 'research'));

-- Evidence: list sources (one authoritative page naming the full answer set) and exclusions.
alter table public.question_evidence drop constraint if exists question_evidence_stance_check;
alter table public.question_evidence add constraint question_evidence_stance_check
  check (stance in ('supports', 'contradicts', 'context', 'excludes', 'lists_all'));
alter table public.question_evidence
  add column if not exists role text not null default 'verification' check (role in ('verification', 'discovery')),
  add column if not exists source_key text references public.data_sources (id) on delete set null,
  add column if not exists check_result text check (check_result in ('found', 'not_found', 'unreachable', 'not_checked')),
  add column if not exists contradiction_resolved boolean not null default false;

-- Source registry: licence and attribution notes for every research source.
alter table public.data_sources
  add column if not exists licence text not null default '',
  add column if not exists commercial_use text not null default 'unknown',
  add column if not exists attribution text not null default '',
  add column if not exists storage_allowed text not null default 'unknown',
  add column if not exists rate_limit_note text not null default '',
  add column if not exists source_role text not null default 'verification';
do $$ begin
  alter table public.data_sources add constraint data_sources_licence_chk check (
    commercial_use in ('yes', 'no', 'with_conditions', 'unknown') and storage_allowed in ('yes', 'no', 'excerpts_only', 'unknown')
    and source_role in ('discovery', 'verification', 'both'));
exception when duplicate_object then null; end $$;

-- ------------------------------------------------------------------ 7. quality checks
create table if not exists public.question_checks (
  id bigint generated always as identity primary key,
  question_id uuid not null references public.questions (id) on delete cascade,
  revision int not null,
  code text not null,
  passed boolean not null,
  detail text not null default '',
  checked_at timestamptz not null default now(),
  unique (question_id, revision, code)
);
alter table public.question_checks enable row level security;
drop policy if exists question_checks_admin_read on public.question_checks;
create policy question_checks_admin_read on public.question_checks for select to authenticated using (public.is_admin());

create or replace function public.question_check_codes() returns text[]
language sql immutable as $fn$
  select array['category_valid', 'structure_valid', 'wording_clear', 'answer_set_complete', 'country_mapping', 'evidence_reliable',
    'provenance_valid', 'no_contradictions', 'not_duplicate', 'freshness_valid', 'playable_compatible', 'engine_compatible',
    'difficulty_valid', 'elimination_impact', 'mode_eligibility', 'final_round_fit']
$fn$;

-- Mode eligibility from an answer set. World: 2..75 matches (75 = 1.5 x 50 starting points, the engine's hard limit).
-- Continent: at least 2 matches there, fewer than all, and no more than that continent's starting points.
create or replace function public.question_eligibility(p_matching text[])
returns table (world boolean, continents public.continent_group[], final_continents_possible public.continent_group[])
language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_n int := (select count(*) from public.countries c where c.playable and c.id = any (p_matching));
  v_playable int := (select count(*) from public.countries where playable);
begin
  world := v_n between 2 and least(75, v_playable - 1);
  select coalesce(array_agg(x.continent order by x.continent) filter (where x.k >= 2 and x.k < x.n and x.k <= public.continent_starting_points(x.continent)), '{}'),
         coalesce(array_agg(x.continent order by x.continent) filter (where x.k >= 4 and x.k < x.n), '{}')
    into continents, final_continents_possible
  from (select c.continent, count(*) filter (where c.id = any (p_matching)) k, count(*) n
        from public.countries c where c.playable group by c.continent) x;
  return next;
end $fn$;

create or replace function public.normalize_topic_key(p text) returns text
language sql immutable as $fn$
  select nullif(btrim(regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]+', '_', 'g'), '_'), '')
$fn$;

-- Runs the 16 checks on the question's current revision, records them, refreshes eligibility and moves the question
-- to its next research state. Never publishes. AI confidence is never an input.
create or replace function public.run_question_checks(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  q public.questions;
  v_res jsonb := '{}';
  v_match text[];
  v_unknown text[];
  v_err text[];
  v_n int;
  v_playable int := (select count(*) from public.countries where playable);
  v_world boolean;
  v_conts public.continent_group[];
  v_final_ok public.continent_group[];
  v_ok boolean;
  v_detail text;
  v_code text;
  v_all boolean := true;
  v_status text;
  v_dup uuid;
  v_ev int;
  v_auth int;
  v_domains int;
begin
  select * into q from public.questions where id = p_id for update;
  if q.id is null then raise exception 'not_found'; end if;
  begin
    select r.matching, r.unknown into v_match, v_unknown from public.resolve_question(q) r;
  exception when others then v_match := '{}'; v_unknown := '{}';
  end;
  v_n := cardinality(v_match);
  select e.world, e.continents, e.final_continents_possible into v_world, v_conts, v_final_ok from public.question_eligibility(v_match) e;
  v_err := public.validate_question(q);
  select count(*), count(*) filter (where ev.source_type in ('international_organization', 'government', 'dataset', 'sports_body', 'event_archive', 'academic', 'company')),
         count(distinct substring(ev.source_url from '^https://([^/]+)'))
    into v_ev, v_auth, v_domains
  from public.question_evidence ev where ev.question_id = q.id and ev.deleted_at is null and ev.role = 'verification' and ev.stance in ('supports', 'lists_all');

  foreach v_code in array public.question_check_codes() loop
    v_ok := true; v_detail := '';
    case v_code
    when 'category_valid' then
      v_ok := exists (select 1 from public.question_categories c where c.id = q.category_id and c.batch_target is not null and c.enabled);
      if not v_ok then v_detail := 'Category is not one of the 16 library categories.'; end if;
    when 'structure_valid' then
      v_err := array(select x from unnest(v_err) x where x not in ('answer_not_confirmed_complete'));
      v_ok := cardinality(v_err) = 0;
      v_detail := array_to_string(v_err, ', ');
    when 'wording_clear' then
      v_ok := char_length(trim(q.inclusion_criteria)) >= 20 and char_length(trim(q.exclusion_criteria)) >= 10
        and q.statement !~* '\m(famous|known for|strong|beautiful|a lot|many|popular|best|great|important)\M';
      if not v_ok then v_detail := 'Needs inclusion and exclusion criteria and measurable wording (no "famous", "known for", "popular", ...).'; end if;
    when 'answer_set_complete' then
      v_ok := q.answer_type = 'attribute_rule' or (q.completeness_status = 'complete' and q.answer_complete and cardinality(q.uncertain_country_ids) = 0
        and v_domains >= 2);
      if not v_ok then v_detail := 'Explicit answer sets need confirmed completeness, no uncertain countries and two independent sources.'; end if;
    when 'country_mapping' then
      v_ok := not exists (select 1 from unnest(q.explicit_country_ids) x where not exists (select 1 from public.countries c where c.id = x))
        and cardinality(q.explicit_country_ids) = (select count(distinct x) from unnest(q.explicit_country_ids) x)
        and cardinality(v_unknown) = 0;
      if not v_ok then v_detail := 'Unknown, duplicated or unresolved countries.'; end if;
    when 'evidence_reliable' then
      v_ok := q.answer_type = 'attribute_rule' or (v_auth >= 1 and not exists (
        select 1 from unnest(q.explicit_country_ids) x
        where not exists (select 1 from public.question_evidence ev where ev.question_id = q.id and ev.deleted_at is null and ev.role = 'verification'
          and ((ev.stance = 'supports' and x = any (ev.country_ids)) or (ev.stance = 'lists_all' and q.explicit_country_ids <@ ev.country_ids)))));
      if not v_ok then v_detail := 'Every answer needs supporting evidence and at least one authoritative source.'; end if;
    when 'provenance_valid' then
      v_ok := q.source_url ~ '^https://' and char_length(trim(q.source_name)) > 0
        and not exists (select 1 from public.question_evidence ev where ev.question_id = q.id and ev.deleted_at is null and ev.role = 'verification'
          and (ev.check_result is distinct from 'found' and ev.source_type <> 'dataset'));
      if not v_ok then v_detail := 'Every verification source must have been fetched and its excerpt found by the server check.'; end if;
    when 'no_contradictions' then
      v_ok := not exists (select 1 from public.question_evidence ev where ev.question_id = q.id and ev.deleted_at is null
        and ev.stance = 'contradicts' and not ev.contradiction_resolved);
      if not v_ok then v_detail := 'A source contradicts the answer set.'; end if;
    when 'not_duplicate' then
      select o.id into v_dup from public.questions o
      where o.id <> q.id and o.status::text not in ('discarded', 'rejected', 'duplicate', 'verification_failed', 'archived')
        and ((q.topic_key is not null and o.topic_key = q.topic_key)
          or (o.category_id = q.category_id and cardinality(o.explicit_country_ids) > 0 and cardinality(q.explicit_country_ids) > 0
              and (select count(*) from unnest(o.explicit_country_ids) a where a = any (q.explicit_country_ids))::numeric
                  / greatest(1, (select count(distinct a) from unnest(o.explicit_country_ids || q.explicit_country_ids) a)) >= 0.9)
          or lower(o.statement) = lower(q.statement))
      limit 1;
      v_ok := v_dup is null;
      if not v_ok then v_detail := 'Same topic or near-identical answer set as question ' || v_dup; end if;
    when 'freshness_valid' then
      v_ok := q.freshness_class in ('static', 'stable', 'historical')
        or (q.data_reference_year is not null and q.update_interval_months is not null and q.data_reference_year >= extract(year from now())::int - 5);
      if not v_ok then v_detail := 'Dynamic questions need a recent data reference year and an update interval.'; end if;
    when 'playable_compatible' then
      v_ok := v_n >= 1 and not exists (select 1 from unnest(q.explicit_country_ids) x join public.countries c on c.id = x where not c.playable);
      if not v_ok then v_detail := 'Answers must be playable countries.'; end if;
    when 'engine_compatible' then
      v_ok := v_world or cardinality(v_conts) > 0;
      if not v_ok then v_detail := 'Usable in no mode (too few or too many matching countries).'; end if;
    when 'difficulty_valid' then
      v_ok := q.difficulty between 1 and 4;
    when 'elimination_impact' then
      v_ok := v_n >= 2 and v_n <= floor(v_playable * 0.6);
      if not v_ok then v_detail := format('%s matching countries: needs 2 to %s.', v_n, floor(v_playable * 0.6)); end if;
    when 'mode_eligibility' then
      v_ok := true;
      v_detail := format('World: %s; continents: %s', case when v_world then 'yes' else 'no' end, coalesce(array_to_string(v_conts, ', '), ''));
    when 'final_round_fit' then
      v_ok := (not q.final_world or (q.difficulty >= 3 and v_n >= 4))
        and (cardinality(q.final_continents) = 0 or (q.difficulty >= 3 and q.final_continents <@ v_final_ok));
      if not v_ok then v_detail := 'Final-round candidates must be hard or expert and match at least 4 countries in their scope.'; end if;
    end case;
    v_all := v_all and v_ok;
    v_res := v_res || jsonb_build_object(v_code, jsonb_build_object('passed', v_ok, 'detail', v_detail));
    insert into public.question_checks (question_id, revision, code, passed, detail)
    values (q.id, q.revision, v_code, v_ok, left(v_detail, 1000))
    on conflict (question_id, revision, code) do update set passed = excluded.passed, detail = excluded.detail, checked_at = now();
  end loop;

  update public.questions set world_eligible = v_world, eligible_continents = v_conts where id = q.id;

  -- Next state for questions still in research. Published, suspended, discarded and archived questions keep their status.
  if q.status::text in ('discovered', 'researching', 'needs_evidence', 'needs_clarification', 'verification_failed', 'duplicate', 'ready', 'draft') then
    v_status := case
      when v_all then 'ready'
      when not (v_res -> 'not_duplicate' ->> 'passed')::boolean then 'duplicate'
      when not (v_res -> 'evidence_reliable' ->> 'passed')::boolean or not (v_res -> 'provenance_valid' ->> 'passed')::boolean
        or not (v_res -> 'answer_set_complete' ->> 'passed')::boolean then 'needs_evidence'
      when not (v_res -> 'wording_clear' ->> 'passed')::boolean then 'needs_clarification'
      else 'verification_failed' end;
    execute 'update public.questions set status = $1::public.question_status, duplicate_of = $2, updated_at = now() where id = $3'
      using v_status, v_dup, q.id;
  end if;
  return jsonb_build_object('passed', v_all, 'revision', q.revision, 'checks', v_res, 'status', coalesce(v_status, q.status::text),
    'world_eligible', v_world, 'eligible_continents', to_jsonb(v_conts));
end $fn$;

create or replace function public.question_checks_pass(p_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $fn$
  select (select count(*) from public.question_checks k join public.questions q on q.id = k.question_id and k.revision = q.revision
          where k.question_id = p_id and k.passed) = cardinality(public.question_check_codes())
$fn$;

-- ------------------------------------------------------------------ 8. publication guard
-- Every publication goes through a batch: a question becomes playable only while its batch is being published
-- (all at once), or, after its batch was published, when it is republished with all checks passing.
create or replace function public.publish_question_internal(p_id uuid, p_actor uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_q public.questions;
  v_errors text[];
  v_match text[];
  v_unknown text[];
  v_vid uuid;
  v_batch public.question_batches;
begin
  select * into v_q from public.questions where id = p_id for update;
  if v_q.id is null then raise exception 'not_found'; end if;
  if v_q.is_fixture then raise exception 'fixture_not_publishable'; end if;
  if v_q.batch_id is null then raise exception 'batch_required'; end if;
  select * into v_batch from public.question_batches where id = v_q.batch_id;
  if coalesce(current_setting('cz.publishing_batch', true), '') <> v_q.batch_id::text and v_batch.status <> 'published' then
    raise exception 'batch_not_published';
  end if;
  if not public.question_checks_pass(p_id) then raise exception 'checks_not_passed'; end if;
  v_errors := array(select x from unnest(public.validate_question(v_q)) x where x <> 'answer_not_confirmed_complete');
  if cardinality(v_errors) > 0 then raise exception 'validation_failed: %', array_to_string(v_errors, ','); end if;
  select r.matching, r.unknown into v_match, v_unknown from public.resolve_question(v_q) r;
  insert into public.question_versions (question_id, version, statement, statement_i18n, category_id, difficulty, answer_type, rule,
    explicit_country_ids, definition, explanation, explanation_i18n, source_name, source_url, reference_period, family, leakage_risk,
    source_quality, matching_country_ids, unknown_country_ids, published_by)
  values (v_q.id, v_q.current_version + 1, v_q.statement, v_q.statement_i18n, v_q.category_id, v_q.difficulty, v_q.answer_type, v_q.rule,
    v_q.explicit_country_ids, v_q.definition, v_q.explanation, v_q.explanation_i18n, v_q.source_name, v_q.source_url, v_q.reference_period,
    v_q.family, v_q.leakage_risk, v_q.source_quality, v_match, v_unknown, p_actor)
  returning id into v_vid;
  execute 'update public.questions set status = ''published''::public.question_status, current_version = current_version + 1,
      verification_level = ''automatic'', verified_at = coalesce(verified_at, now()), first_published_at = coalesce(first_published_at, now()),
      approved_by = coalesce($2, approved_by), approved_at = case when $2 is null then approved_at else now() end, updated_at = now()
    where id = $1' using p_id, p_actor;
  insert into public.question_events (question_id, action, actor, details)
  values (p_id, 'published', p_actor, jsonb_build_object('version', v_q.current_version + 1, 'version_id', v_vid, 'batch', v_q.batch_id,
    'matching', cardinality(v_match)));
  return v_vid;
end $fn$;

-- ------------------------------------------------------------------ 9. ledger and batch progress
create or replace function public.batch_ledger(p_batch uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
begin
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.sort_order) from (
      select c.id as category, c.name, c.color, c.sort_order, coalesce((b.category_targets ->> c.id)::int, 0) as target,
        count(q.id) as discovered,
        count(q.id) filter (where q.status::text in ('discovered', 'researching', 'needs_evidence', 'needs_clarification', 'draft')) as in_research,
        count(q.id) filter (where q.status::text in ('ready', 'published', 'suspended')) as verified,
        count(q.id) filter (where q.status::text in ('verification_failed', 'duplicate', 'rejected')) as rejected,
        count(q.id) filter (where q.status::text = 'discarded') as discarded,
        count(q.id) filter (where q.first_published_at is not null) as published,
        count(q.id) filter (where q.status::text = 'published') as active,
        count(q.id) filter (where q.status::text in ('suspended', 'archived')) as suspended,
        greatest(0, coalesce((b.category_targets ->> c.id)::int, 0)
          - count(q.id) filter (where q.status::text in ('ready', 'published', 'suspended', 'archived') or q.first_published_at is not null)) as remaining
      from public.question_batches b
      cross join public.question_categories c
      left join public.questions q on q.batch_id = b.id and q.category_id = c.id
      where b.id = p_batch and c.batch_target is not null
      group by b.id, b.category_targets, c.id, c.name, c.color, c.sort_order) x), '[]');
end $fn$;

-- True when every category holds exactly its target of verified (ready) questions.
create or replace function public.batch_is_complete(p_batch uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $fn$
  select not exists (
    select 1 from public.question_batches b cross join public.question_categories c
    where b.id = p_batch and c.batch_target is not null
      and (select count(*) from public.questions q where q.batch_id = b.id and q.category_id = c.id and q.status::text = 'ready')
          <> coalesce((b.category_targets ->> c.id)::int, 0))
  and exists (select 1 from public.question_batches where id = p_batch)
$fn$;

create or replace function public.log_batch_event(p_batch uuid, p_action text, p_details jsonb default '{}', p_actor uuid default null)
returns void language sql security definer set search_path = public, pg_temp as $fn$
  insert into public.question_batch_events (batch_id, action, actor, details) values (p_batch, p_action, coalesce(p_actor, auth.uid()), p_details)
$fn$;

-- Publishes every ready question of the given batches in one transaction. Any failure raises and rolls back all of it.
create or replace function public.publish_batches_internal(p_batches uuid[], p_actor uuid)
returns int language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_b uuid;
  v_q uuid;
  v_n int := 0;
  v_in_batch int;
begin
  foreach v_b in array p_batches loop
    perform 1 from public.question_batches where id = v_b for update;
    if not public.batch_is_complete(v_b) then raise exception 'batch_incomplete'; end if;
    perform set_config('cz.publishing_batch', v_b::text, true);
    v_in_batch := 0;
    for v_q in select id from public.questions where batch_id = v_b and status::text = 'ready' order by category_id, created_at loop
      perform public.run_question_checks(v_q);
      if not public.question_checks_pass(v_q) then raise exception 'checks_failed_on_publish: %', v_q; end if;
      perform public.publish_question_internal(v_q, p_actor);
      v_in_batch := v_in_batch + 1;
    end loop;
    if v_in_batch <> 100 then raise exception 'batch_size_mismatch: %', v_in_batch; end if;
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

-- Called after research changes a batch. Future batches become ready for review; the initial library publishes itself
-- automatically, all 600 at once, only when all six parts are complete.
create or replace function public.advance_batch(p_batch uuid)
returns text language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  b public.question_batches;
  v_parts uuid[];
begin
  select * into b from public.question_batches where id = p_batch for update;
  if b.id is null then raise exception 'batch_not_found'; end if;
  if b.status not in ('researching', 'ready_for_review') then return b.status; end if;
  if not public.batch_is_complete(b.id) then
    if b.status = 'ready_for_review' then
      update public.question_batches set status = 'researching', completed_at = null, last_activity_at = now() where id = b.id;
      perform public.log_batch_event(b.id, 'back_to_research', '{}');
    end if;
    return 'researching';
  end if;
  if b.status = 'researching' then
    update public.question_batches set status = 'ready_for_review', completed_at = now(), last_activity_at = now() where id = b.id;
    perform public.log_batch_event(b.id, 'ready_for_review', '{}');
  end if;
  if b.kind = 'initial' then
    select array_agg(id order by part) into v_parts from public.question_batches where kind = 'initial';
    if cardinality(v_parts) = 6 and not exists (select 1 from public.question_batches where kind = 'initial' and status <> 'ready_for_review') then
      perform public.publish_batches_internal(v_parts, null);
      return 'published';
    end if;
  end if;
  return 'ready_for_review';
end $fn$;

create or replace function public.initial_library_published() returns boolean
language sql stable security definer set search_path = public, pg_temp as $fn$
  select count(*) = 6 and bool_and(status = 'published') from public.question_batches where kind = 'initial'
$fn$;

-- ------------------------------------------------------------------ 10. research intake (researcher = admin or service)
-- p_data: statement, category_id, difficulty, definition, inclusion_criteria, exclusion_criteria, explicit_country_ids,
--         topic_key, reference_period, data_reference_year, freshness_class, update_interval_months, temporal_scope,
--         final_world, final_continents, source_name, source_organization, source_url, explanation, research (provenance)
-- p_evidence: [{source_name, url, source_type, excerpt, country_ids, stance, check_result, role}]
-- Answers are explicit sets only after both sources were read; the server re-checks excerpts in the verify function.
create or replace function public.research_submit_question(p_batch uuid, p_data jsonb, p_evidence jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  b public.question_batches;
  v_id uuid;
  v_cat text := p_data ->> 'category_id';
  v_have int;
  v_ids text[] := coalesce((select array_agg(distinct x order by x) from jsonb_array_elements_text(coalesce(p_data -> 'explicit_country_ids', '[]')) x), '{}');
  v_unresolved text[] := coalesce((select array_agg(x) from unnest(v_ids) x where not exists (select 1 from public.countries c where c.id = x)), '{}');
  v_checks jsonb;
begin
  select * into b from public.question_batches where id = p_batch for update;
  if b.id is null then raise exception 'batch_not_found'; end if;
  if b.status <> 'researching' then raise exception 'batch_not_researching'; end if;
  if not exists (select 1 from public.question_categories where id = v_cat and batch_target is not null) then raise exception 'category_invalid'; end if;
  select count(*) into v_have from public.questions where batch_id = b.id and category_id = v_cat and status::text = 'ready';
  if v_have >= coalesce((b.category_targets ->> v_cat)::int, 0) then raise exception 'category_full'; end if;
  if jsonb_typeof(coalesce(p_evidence, '[]')) <> 'array' or jsonb_array_length(coalesce(p_evidence, '[]')) > 60 then raise exception 'evidence_invalid'; end if;
  if cardinality(v_unresolved) > 0 then raise exception 'unknown_country_ids: %', array_to_string(v_unresolved, ','); end if;
  if exists (select 1 from public.questions o where o.topic_key = public.normalize_topic_key(p_data ->> 'topic_key')
             and o.status::text not in ('discarded', 'rejected', 'duplicate', 'verification_failed', 'archived')) then
    raise exception 'duplicate_topic';
  end if;

  insert into public.questions (statement, statement_i18n, category_id, difficulty, answer_type, explicit_country_ids, definition, explanation,
    inclusion_criteria, exclusion_criteria, temporal_scope, reference_period, data_reference_year, freshness_class, update_interval_months,
    source_name, source_organization, source_url, retrieval_date, verification_method, completeness_status, answer_complete, uncertain_country_ids,
    topic_key, final_world, final_continents, batch_id, origin, research, family, is_historical, verification_notes, source_quality, status)
  values (left(btrim(p_data ->> 'statement'), 220), jsonb_build_object('en', left(btrim(p_data ->> 'statement'), 220)), v_cat,
    least(4, greatest(1, coalesce((p_data ->> 'difficulty')::int, 2))), 'explicit_country_set', v_ids,
    left(coalesce(p_data ->> 'definition', ''), 1000), left(coalesce(p_data ->> 'explanation', ''), 1000),
    left(coalesce(p_data ->> 'inclusion_criteria', ''), 1000), left(coalesce(p_data ->> 'exclusion_criteria', ''), 1000),
    case when p_data ->> 'temporal_scope' in ('current', 'as_of_date', 'period', 'ever') then p_data ->> 'temporal_scope' else 'current' end,
    left(coalesce(p_data ->> 'reference_period', ''), 100), nullif(p_data ->> 'data_reference_year', '')::int,
    case when p_data ->> 'freshness_class' in ('static', 'stable', 'periodic', 'volatile', 'historical') then p_data ->> 'freshness_class' else 'periodic' end,
    nullif(p_data ->> 'update_interval_months', '')::int,
    left(coalesce(p_data ->> 'source_name', ''), 200), left(coalesce(p_data ->> 'source_organization', ''), 200), left(coalesce(p_data ->> 'source_url', ''), 600),
    current_date, left(coalesce(p_data ->> 'verification_method', 'Full answer set read from an authoritative list and cross-checked against an independent source.'), 400),
    case when coalesce((p_data ->> 'answer_complete')::boolean, false) then 'complete' else 'partial' end,
    coalesce((p_data ->> 'answer_complete')::boolean, false),
    coalesce((select array_agg(distinct x) from jsonb_array_elements_text(coalesce(p_data -> 'uncertain_country_ids', '[]')) x
              where exists (select 1 from public.countries c where c.id = x)), '{}'),
    public.normalize_topic_key(p_data ->> 'topic_key'), coalesce((p_data ->> 'final_world')::boolean, false),
    coalesce((select array_agg(x::public.continent_group) from jsonb_array_elements_text(coalesce(p_data -> 'final_continents', '[]')) x), '{}'),
    b.id, 'research', coalesce(p_data -> 'research', '{}'), '', coalesce(p_data ->> 'freshness_class', '') = 'historical',
    '', 3, 'researching')
  returning id into v_id;
  update public.questions set family = 'q_' || replace(v_id::text, '-', '') where id = v_id;

  insert into public.question_evidence (question_id, source_name, source_url, source_type, excerpt, country_ids, stance, notes, accessed_on, role, check_result, checked_at)
  select v_id, left(coalesce(e ->> 'source_name', 'Source'), 200), e ->> 'url',
    case when e ->> 'source_type' in ('international_organization', 'government', 'dataset', 'company', 'sports_body', 'event_archive', 'academic', 'reference', 'news', 'other')
      then e ->> 'source_type' else 'other' end,
    left(coalesce(e ->> 'excerpt', ''), 2000),
    coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(e -> 'country_ids', '[]')) x where exists (select 1 from public.countries c where c.id = x)), '{}'),
    case when e ->> 'stance' in ('supports', 'contradicts', 'context', 'excludes', 'lists_all') then e ->> 'stance' else 'supports' end,
    left(coalesce(e ->> 'notes', ''), 1000), coalesce(nullif(e ->> 'accessed_on', '')::date, current_date),
    case when e ->> 'role' = 'discovery' then 'discovery' else 'verification' end,
    case when e ->> 'check_result' in ('found', 'not_found', 'unreachable') then e ->> 'check_result' else 'not_checked' end,
    case when e ->> 'check_result' in ('found', 'not_found', 'unreachable') then now() end
  from jsonb_array_elements(coalesce(p_evidence, '[]')) e
  where (e ->> 'url') ~ '^https://[^\s]+\.[^\s]+' and char_length(e ->> 'url') <= 600;

  perform public.log_question_event(v_id, 'researched', jsonb_build_object('batch', b.id, 'evidence', jsonb_array_length(coalesce(p_evidence, '[]'))));
  v_checks := public.run_question_checks(v_id);
  update public.question_batches set last_activity_at = now() where id = b.id;
  perform public.advance_batch(b.id);
  return jsonb_build_object('id', v_id) || v_checks;
end $fn$;

-- Records a server-side page check for one evidence row (used by the verify function) and re-runs the checks.
create or replace function public.research_record_check(p_evidence_id bigint, p_result text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare v_q uuid; v_b uuid; v_res jsonb;
begin
  if p_result not in ('found', 'not_found', 'unreachable') then raise exception 'result_invalid'; end if;
  update public.question_evidence set check_result = p_result, checked_at = now() where id = p_evidence_id returning question_id into v_q;
  if v_q is null then raise exception 'not_found'; end if;
  v_res := public.run_question_checks(v_q);
  select batch_id into v_b from public.questions where id = v_q;
  if v_b is not null then perform public.advance_batch(v_b); end if;
  return v_res;
end $fn$;

create or replace function public.research_mark_failed(p_batch uuid, p_error text)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  update public.question_batches set errors = (errors || jsonb_build_array(jsonb_build_object('at', now(), 'error', left(p_error, 500)))),
    last_activity_at = now() where id = p_batch;
  perform public.log_batch_event(p_batch, 'research_error', jsonb_build_object('error', left(p_error, 500)));
end $fn$;

-- ------------------------------------------------------------------ 11. admin batch actions
create or replace function public.admin_start_batch(p_request_key text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_b public.question_batches;
begin
  perform public.require_admin();
  if p_request_key is null or char_length(p_request_key) not between 8 and 100 then raise exception 'request_key_invalid'; end if;
  if not public.initial_library_published() then raise exception 'initial_library_not_published'; end if;
  if public.category_policy_total() <> 100 then raise exception 'category_policy_invalid'; end if;
  select * into v_b from public.question_batches where request_key = p_request_key;
  if v_b.id is not null then return jsonb_build_object('id', v_b.id, 'batch_no', v_b.batch_no, 'created', false); end if;
  select * into v_b from public.question_batches where kind = 'future' and status in ('researching', 'ready_for_review') for update;
  if v_b.id is not null then raise exception 'batch_already_active'; end if;
  begin
    insert into public.question_batches (kind, status, category_targets, request_key, created_by)
    values ('future', 'researching', public.category_targets_json(), p_request_key, auth.uid())
    returning * into v_b;
  exception when unique_violation then raise exception 'batch_already_active';
  end;
  perform public.log_batch_event(v_b.id, 'started', jsonb_build_object('targets', v_b.category_targets));
  return jsonb_build_object('id', v_b.id, 'batch_no', v_b.batch_no, 'created', true);
end $fn$;

create or replace function public.admin_cancel_batch(p_batch uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
declare b public.question_batches;
begin
  perform public.require_admin();
  select * into b from public.question_batches where id = p_batch for update;
  if b.id is null then raise exception 'batch_not_found'; end if;
  if b.kind <> 'future' then raise exception 'initial_library_cannot_be_cancelled'; end if;
  if b.status not in ('researching', 'ready_for_review') then raise exception 'batch_not_active'; end if;
  update public.question_batches set status = 'cancelled', cancelled_by = auth.uid(), cancelled_at = now(),
    cancel_reason = left(coalesce(p_reason, ''), 500), last_activity_at = now() where id = b.id;
  perform public.log_batch_event(b.id, 'cancelled', jsonb_build_object('reason', p_reason));
end $fn$;

create or replace function public.admin_resume_batch(p_batch uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
declare b public.question_batches;
begin
  perform public.require_admin();
  select * into b from public.question_batches where id = p_batch for update;
  if b.id is null then raise exception 'batch_not_found'; end if;
  if b.status not in ('cancelled', 'failed') then raise exception 'batch_not_resumable'; end if;
  if b.kind = 'future' and exists (select 1 from public.question_batches where kind = 'future' and status in ('researching', 'ready_for_review')) then
    raise exception 'batch_already_active';
  end if;
  update public.question_batches set status = 'researching', cancelled_at = null, cancelled_by = null, cancel_reason = null, last_activity_at = now()
  where id = b.id;
  perform public.log_batch_event(b.id, 'resumed', '{}');
  perform public.advance_batch(b.id);
end $fn$;

-- Approve & Publish: only a complete future batch, all 100 at once.
create or replace function public.admin_approve_publish_batch(p_batch uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  b public.question_batches;
  v_n int;
begin
  perform public.require_admin();
  select * into b from public.question_batches where id = p_batch for update;
  if b.id is null then raise exception 'batch_not_found'; end if;
  if b.kind <> 'future' then raise exception 'initial_library_publishes_automatically'; end if;
  if b.status = 'published' then raise exception 'batch_already_published'; end if;
  if b.status <> 'ready_for_review' then raise exception 'batch_not_ready'; end if;
  v_n := public.publish_batches_internal(array[b.id], auth.uid());
  return jsonb_build_object('published', v_n);
end $fn$;

-- Discard a question that is not published. Its research history stays; the batch reopens for a replacement
-- in the same category.
create or replace function public.admin_discard_question(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
declare q public.questions;
begin
  perform public.require_admin();
  select * into q from public.questions where id = p_id for update;
  if q.id is null then raise exception 'not_found'; end if;
  if q.status::text in ('published', 'suspended') or q.first_published_at is not null then raise exception 'published_use_suspend'; end if;
  if q.status::text = 'discarded' then return; end if;
  execute 'update public.questions set status = ''discarded''::public.question_status, removed_reason = $2, removed_by = $3, removed_at = now(), updated_at = now() where id = $1'
    using p_id, left(coalesce(p_reason, ''), 500), auth.uid();
  perform public.log_question_event(p_id, 'discarded', jsonb_build_object('reason', p_reason, 'batch', q.batch_id));
  if q.batch_id is not null then
    perform public.log_batch_event(q.batch_id, 'question_discarded', jsonb_build_object('question', p_id, 'category', q.category_id, 'reason', p_reason));
    perform public.advance_batch(q.batch_id);
  end if;
end $fn$;

-- Remove a published question from new games (reversible). Existing challenges keep their frozen version.
create or replace function public.admin_suspend_question(p_id uuid, p_reason text, p_archive boolean default false)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
declare q public.questions;
begin
  perform public.require_admin();
  select * into q from public.questions where id = p_id for update;
  if q.id is null then raise exception 'not_found'; end if;
  if q.status::text <> 'published' then raise exception 'not_published'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  execute 'update public.questions set status = $4::public.question_status, removed_reason = $2, removed_by = $3, removed_at = now(), updated_at = now() where id = $1'
    using p_id, left(p_reason, 500), auth.uid(), case when p_archive then 'archived' else 'suspended' end;
  perform public.log_question_event(p_id, case when p_archive then 'archived' else 'suspended' end, jsonb_build_object('reason', p_reason));
end $fn$;

-- Restore a suspended or archived question. Only when its published version is still its current revision and all
-- checks still pass; otherwise it must be re-verified and republished.
create or replace function public.admin_restore_question(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare q public.questions; v_res jsonb;
begin
  perform public.require_admin();
  select * into q from public.questions where id = p_id for update;
  if q.id is null then raise exception 'not_found'; end if;
  if q.status::text not in ('suspended', 'archived') then raise exception 'not_removed'; end if;
  v_res := public.run_question_checks(p_id);
  if not (v_res ->> 'passed')::boolean then raise exception 'checks_not_passed'; end if;
  if q.current_version = 0 then raise exception 'never_published'; end if;
  execute 'update public.questions set status = ''published''::public.question_status, removed_reason = null, removed_by = null, removed_at = null, updated_at = now() where id = $1'
    using p_id;
  perform public.log_question_event(p_id, 'restored', '{}');
  return v_res;
end $fn$;

-- Edits that affect correctness start a new revision: old checks no longer count, and the question leaves the pool
-- until it passes again and is republished.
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
    -- A changed answer set needs its completeness confirmed again by research.
    answer_complete = case when v_ids is not null and v_ids <> explicit_country_ids then false else answer_complete end,
    completeness_status = case when v_ids is not null and v_ids <> explicit_country_ids then 'partial' else completeness_status end,
    revision = revision + 1, updated_by = auth.uid(), updated_at = now()
  where id = p_id;
  if q.status::text in ('published', 'ready') then
    execute 'update public.questions set status = ''researching''::public.question_status where id = $1' using p_id;
  end if;
  perform public.log_question_event(p_id, 'edited', jsonb_build_object('previous_status', q.status, 'revision', q.revision + 1, 'fields',
    (select jsonb_agg(k) from jsonb_object_keys(p_data) k)));
  return public.run_question_checks(p_id);
end $fn$;

-- Republish an edited question of an already published batch (new immutable version), only when every check passes.
create or replace function public.admin_republish_question(p_id uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $fn$
declare q public.questions; v_res jsonb;
begin
  perform public.require_admin();
  select * into q from public.questions where id = p_id for update;
  if q.id is null then raise exception 'not_found'; end if;
  if q.first_published_at is null then raise exception 'publish_with_batch'; end if;
  v_res := public.run_question_checks(p_id);
  if not (v_res ->> 'passed')::boolean then raise exception 'checks_not_passed'; end if;
  return public.publish_question_internal(p_id, auth.uid());
end $fn$;

create or replace function public.admin_recheck_question(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare v_res jsonb; v_b uuid;
begin
  perform public.require_admin();
  v_res := public.run_question_checks(p_id);
  select batch_id into v_b from public.questions where id = p_id;
  if v_b is not null then perform public.advance_batch(v_b); end if;
  return v_res;
end $fn$;

-- Old single-question publishing paths now go through the batch rules.
create or replace function public.admin_publish_question(p_id uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  return public.admin_republish_question(p_id);
end $fn$;

-- ------------------------------------------------------------------ 12. admin reads
create or replace function public.admin_library_overview()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  return jsonb_build_object(
    'published', (select count(*) from public.questions where status::text = 'published'),
    'initial_published', public.initial_library_published(),
    'initial_progress', (select jsonb_build_object('verified', count(*) filter (where q.status::text in ('ready', 'published', 'suspended') or q.first_published_at is not null), 'target', 600)
                         from public.questions q join public.question_batches b on b.id = q.batch_id and b.kind = 'initial'),
    'batches', (select count(*) from public.question_batches),
    'current_batch', (select to_jsonb(b) - 'request_key' from public.question_batches b where b.kind = 'future' and b.status in ('researching', 'ready_for_review') limit 1),
    'by_category', (select jsonb_agg(jsonb_build_object('category', c.id, 'name', c.name, 'color', c.color, 'share', c.target_share,
        'active', (select count(*) from public.questions q where q.category_id = c.id and q.status::text = 'published'),
        'originally_published', (select count(*) from public.questions q where q.category_id = c.id and q.first_published_at is not null),
        'removed', (select count(*) from public.questions q where q.category_id = c.id and q.status::text in ('suspended', 'archived')),
        'rejected_or_discarded', (select count(*) from public.questions q where q.category_id = c.id and q.status::text in ('discarded', 'rejected', 'duplicate', 'verification_failed')))
        order by c.sort_order) from public.question_categories c where c.batch_target is not null),
    'by_difficulty', (select coalesce(jsonb_object_agg(difficulty, n), '{}') from (select difficulty, count(*) n from public.questions where status::text = 'published' group by 1) x),
    'by_mode', jsonb_build_object(
      'world', (select count(*) from public.questions where status::text = 'published' and world_eligible),
      'continents', (select coalesce(jsonb_object_agg(c, n), '{}') from (select unnest(eligible_continents)::text c, count(*) n from public.questions where status::text = 'published' group by 1) x)),
    'final_pools', jsonb_build_object(
      'world', (select count(*) from public.questions where status::text = 'published' and final_world),
      'continents', (select coalesce(jsonb_object_agg(c, n), '{}') from (select unnest(final_continents)::text c, count(*) n from public.questions where status::text = 'published' group by 1) x),
      'targets', jsonb_build_object('world_min', 15, 'world_max', 20, 'continent_min', 4, 'continent_max', 8)),
    'verification_failures', (select count(*) from public.questions where status::text in ('verification_failed', 'needs_evidence', 'needs_clarification')),
    'discarded', (select count(*) from public.questions where status::text = 'discarded'),
    'suspended', (select count(*) from public.questions where status::text in ('suspended', 'archived')),
    'recent_publications', (select coalesce(jsonb_agg(x order by x ->> 'published_at' desc), '[]') from (
        select jsonb_build_object('id', id, 'batch_no', batch_no, 'kind', kind, 'part', part, 'published_at', published_at, 'count', published_count) x
        from public.question_batches where status = 'published' order by published_at desc limit 10) y));
end $fn$;

create or replace function public.admin_list_batches()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  return coalesce((select jsonb_agg((to_jsonb(b) - 'request_key') || jsonb_build_object(
      'ledger', public.batch_ledger(b.id), 'complete', public.batch_is_complete(b.id),
      'created_by_email', (select u.email from auth.users u where u.id = b.created_by),
      'approved_by_email', (select u.email from auth.users u where u.id = b.approved_by),
      'events', (select coalesce(jsonb_agg(jsonb_build_object('action', e.action, 'at', e.created_at, 'details', e.details) order by e.created_at desc), '[]')
                 from (select * from public.question_batch_events e2 where e2.batch_id = b.id order by e2.created_at desc limit 30) e))
    order by b.batch_no desc) from public.question_batches b), '[]');
end $fn$;

-- Questions of the library, newest batch first, with search, filters and paging done on the server.
create or replace function public.admin_library_questions(p_filters jsonb default '{}', p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare v_total int; v_rows jsonb;
begin
  perform public.require_admin();
  with f as (
    select q.*, b.batch_no, b.kind batch_kind, b.part batch_part, b.status batch_status
    from public.questions q left join public.question_batches b on b.id = q.batch_id
    where (coalesce(p_filters ->> 'search', '') = '' or q.statement ilike '%' || (p_filters ->> 'search') || '%')
      and (coalesce(p_filters ->> 'category', '') = '' or q.category_id = p_filters ->> 'category')
      and (coalesce(p_filters ->> 'status', '') = '' or q.status::text = p_filters ->> 'status')
      and (coalesce(p_filters ->> 'difficulty', '') = '' or q.difficulty = (p_filters ->> 'difficulty')::int)
      and (coalesce(p_filters ->> 'batch', '') = '' or q.batch_id::text = p_filters ->> 'batch')
      and (coalesce(p_filters ->> 'mode', '') = '' or (p_filters ->> 'mode' = 'world' and q.world_eligible)
           or (p_filters ->> 'mode' <> 'world' and (p_filters ->> 'mode')::public.continent_group = any (q.eligible_continents)))
      and (coalesce((p_filters ->> 'final')::boolean, false) = false or q.final_world or cardinality(q.final_continents) > 0)
  )
  select count(*), coalesce(jsonb_agg(jsonb_build_object(
      'id', f.id, 'statement', f.statement, 'category_id', f.category_id, 'difficulty', f.difficulty, 'status', f.status,
      'matching_count', cardinality(f.explicit_country_ids), 'world_eligible', f.world_eligible, 'eligible_continents', to_jsonb(f.eligible_continents),
      'final_world', f.final_world, 'final_continents', to_jsonb(f.final_continents), 'checks_passed', public.question_checks_pass(f.id),
      'batch_id', f.batch_id, 'batch_no', f.batch_no, 'batch_kind', f.batch_kind, 'batch_part', f.batch_part, 'batch_status', f.batch_status,
      'first_published_at', f.first_published_at, 'updated_at', f.updated_at, 'revision', f.revision)
      order by f.batch_no desc nulls last, f.category_id, f.created_at) filter (where f.rn > p_offset and f.rn <= p_offset + least(p_limit, 200)), '[]')
    into v_total, v_rows
  from (select f.*, row_number() over (order by f.batch_no desc nulls last, f.category_id, f.created_at) rn from f) f;
  return jsonb_build_object('total', v_total, 'rows', v_rows);
end $fn$;

create or replace function public.admin_library_question(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare q public.questions;
begin
  perform public.require_admin();
  select * into q from public.questions where id = p_id;
  if q.id is null then raise exception 'not_found'; end if;
  return to_jsonb(q) || jsonb_build_object(
    'batch', (select to_jsonb(b) - 'request_key' from public.question_batches b where b.id = q.batch_id),
    'evidence', (select coalesce(jsonb_agg(to_jsonb(ev) order by ev.id), '[]') from public.question_evidence ev where ev.question_id = q.id),
    'checks', (select coalesce(jsonb_agg(jsonb_build_object('code', k.code, 'passed', k.passed, 'detail', k.detail, 'revision', k.revision, 'checked_at', k.checked_at)
                order by k.revision desc, k.id), '[]') from public.question_checks k where k.question_id = q.id),
    'versions', (select coalesce(jsonb_agg(jsonb_build_object('version', v.version, 'statement', v.statement, 'published_at', v.published_at,
                'matching', to_jsonb(v.matching_country_ids)) order by v.version desc), '[]') from public.question_versions v where v.question_id = q.id),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('action', e.action, 'at', e.created_at, 'details', e.details,
                'actor', (select u.email from auth.users u where u.id = e.actor)) order by e.created_at desc), '[]') from public.question_events e where e.question_id = q.id));
end $fn$;

-- ------------------------------------------------------------------ 13. generator pool and final-round rule
create or replace function public.admin_generator_pool()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'versionId', v.id, 'questionId', v.question_id, 'statement', v.statement, 'category', v.category_id, 'group', coalesce(c.group_id, v.category_id),
      'difficulty', v.difficulty, 'family', v.family, 'leakageRisk', v.leakage_risk, 'sourceQuality', v.source_quality,
      'interest', q.interest, 'worldEligible', q.world_eligible, 'continents', to_jsonb(q.eligible_continents),
      'finalWorld', q.final_world, 'finalContinents', to_jsonb(q.final_continents),
      'matching', to_jsonb(v.matching_country_ids), 'unknown', to_jsonb(v.unknown_country_ids),
      'usage', (select count(*) from public.challenge_rounds cr join public.question_versions v2 on v2.id = cr.question_version_id where v2.question_id = v.question_id),
      'reports', (select count(*) from public.question_reports r where r.question_id = v.question_id and r.status in ('pending_review', 'needs_investigation'))))
    from public.question_versions v join public.questions q on q.id = v.question_id
    left join public.question_categories c on c.id = v.category_id
    left join public.question_category_groups g on g.id = c.group_id
    where q.status::text = 'published' and v.version = q.current_version and q.freshness_status <> 'outdated'
      and coalesce(c.enabled, true) and coalesce(g.enabled, true)), '[]');
end $fn$;

-- The final round of a saved challenge must come from that mode's curated final-round pool.
create or replace function public.final_round_allowed(p_version uuid, p_mode public.game_mode, p_continent public.continent_group)
returns boolean language sql stable security definer set search_path = public, pg_temp as $fn$
  select coalesce((select case when p_mode = 'world' then q.final_world else p_continent = any (q.final_continents) end
                   from public.question_versions v join public.questions q on q.id = v.question_id where v.id = p_version), false)
$fn$;

create or replace function public.save_challenge_internal(p jsonb, p_actor uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $fn$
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
  if (v_res ->> 'ok')::boolean and cardinality(v_ids) > 0 and not public.final_round_allowed(v_ids[cardinality(v_ids)], v_mode, v_cont) then
    v_res := jsonb_set(jsonb_set(v_res, '{ok}', 'false'), '{errors}', (v_res -> 'errors') || '["final_not_in_pool"]');
  end if;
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
end $fn$;

-- ------------------------------------------------------------------ 14. grants
revoke execute on function public.run_question_checks(uuid), public.publish_batches_internal(uuid[], uuid), public.advance_batch(uuid),
  public.research_submit_question(uuid, jsonb, jsonb), public.research_record_check(bigint, text), public.research_mark_failed(uuid, text),
  public.log_batch_event(uuid, text, jsonb, uuid), public.question_eligibility(text[]), public.batch_ledger(uuid), public.batch_is_complete(uuid),
  public.category_targets_json(), public.category_policy_total(), public.initial_library_published(), public.question_checks_pass(uuid),
  public.final_round_allowed(uuid, public.game_mode, public.continent_group)
  from public, anon, authenticated;
grant execute on function public.research_submit_question(uuid, jsonb, jsonb), public.research_record_check(bigint, text),
  public.research_mark_failed(uuid, text), public.run_question_checks(uuid), public.advance_batch(uuid) to service_role;
revoke execute on function public.admin_start_batch(text), public.admin_cancel_batch(uuid, text), public.admin_resume_batch(uuid),
  public.admin_approve_publish_batch(uuid), public.admin_discard_question(uuid, text), public.admin_suspend_question(uuid, text, boolean),
  public.admin_restore_question(uuid), public.admin_edit_library_question(uuid, jsonb), public.admin_republish_question(uuid),
  public.admin_recheck_question(uuid), public.admin_library_overview(), public.admin_list_batches(),
  public.admin_library_questions(jsonb, int, int), public.admin_library_question(uuid) from public, anon;
grant execute on function public.admin_start_batch(text), public.admin_cancel_batch(uuid, text), public.admin_resume_batch(uuid),
  public.admin_approve_publish_batch(uuid), public.admin_discard_question(uuid, text), public.admin_suspend_question(uuid, text, boolean),
  public.admin_restore_question(uuid), public.admin_edit_library_question(uuid, jsonb), public.admin_republish_question(uuid),
  public.admin_recheck_question(uuid), public.admin_library_overview(), public.admin_list_batches(),
  public.admin_library_questions(jsonb, int, int), public.admin_library_question(uuid) to authenticated;
