-- Third batch: question library freshness, audit, workflow stages and safe bulk review.
-- Backward compatible: only adds columns, functions and a filter on the generator pool. Nothing is deleted;
-- outdated questions stay in the library and keep their versions, they just leave the live pool.

-- ------------------------------------------------------------------ freshness metadata
alter table public.questions
  add column if not exists freshness_class text not null default 'periodic',
  add column if not exists update_interval_months integer,
  add column if not exists last_reviewed_at timestamptz,
  add column if not exists last_reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists next_review_at date,
  add column if not exists freshness_status text not null default 'current',
  add column if not exists freshness_note text not null default '',
  add column if not exists supersedes_seed_keys text[] not null default '{}',
  add column if not exists superseded_by uuid references public.questions(id) on delete set null;

do $$ begin
  alter table public.questions add constraint questions_freshness_class_chk check (freshness_class in ('static', 'stable', 'periodic', 'volatile', 'historical'));
  alter table public.questions add constraint questions_freshness_status_chk check (freshness_status in ('current', 'review_due', 'outdated'));
  alter table public.questions add constraint questions_update_interval_chk check (update_interval_months is null or update_interval_months between 1 and 240);
  alter table public.questions add constraint questions_freshness_note_chk check (char_length(freshness_note) <= 500);
exception when duplicate_object then null; end $$;

-- 'research' = created from the simplified Add Question research flow.
alter table public.questions drop constraint if exists questions_origin_chk;
alter table public.questions add constraint questions_origin_chk check (origin in ('manual', 'seed', 'ai_discovery', 'import', 'research'));

-- Source availability (kept permanently with the question; never deleted when a page disappears).
alter table public.data_sources
  add column if not exists last_checked_at timestamptz,
  add column if not exists unavailable boolean not null default false,
  add column if not exists unavailable_note text not null default '';
alter table public.question_evidence
  add column if not exists source_unavailable boolean not null default false,
  add column if not exists checked_at timestamptz;

-- Sensible defaults for the existing pool: country-level facts that rarely change vs. yearly statistics.
update public.questions set freshness_class = 'stable', update_interval_months = 24
where freshness_class = 'periodic' and family in ('landlocked', 'borders', 'un_ldc', 'un_sids', 'g7', 'dial', 'antarctica')
   or family like 'lang\_%' or family like 'cur\_%';
update public.questions set update_interval_months = 12 where freshness_class = 'periodic' and update_interval_months is null;

-- ------------------------------------------------------------------ workflow stage (display vocabulary, derived)
-- Discovered, Research in progress, Needs evidence, Needs clarification, Verification failed,
-- Ready for review, Approved, Published, Rejected, Archived (+ Draft for manual work in progress).
create or replace function public.question_stage(p_q public.questions)
returns text language sql stable security definer set search_path = public, pg_temp as $fn$
  select case
    when p_q.status = 'ai_discovered' then 'discovered'
    when p_q.status = 'needs_investigation' then 'needs_clarification'
    when p_q.status = 'pending_review' then 'ready_for_review'
    when p_q.status in ('automatically_verified', 'manually_verified') then 'approved'
    when p_q.status = 'published' then 'published'
    when p_q.status = 'rejected' then 'rejected'
    when p_q.status = 'archived' then 'archived'
    when p_q.ai_payload ->> 'research_status' = 'running' then 'research_in_progress'
    when p_q.ai_payload ->> 'research_status' = 'failed' then 'verification_failed'
    when p_q.answer_type = 'explicit_country_set'
         and not exists (select 1 from public.question_evidence ev where ev.question_id = p_q.id and ev.deleted_at is null) then 'needs_evidence'
    else 'draft'
  end
$fn$;

-- ------------------------------------------------------------------ freshness audit
-- Marks each question current / review_due / outdated. A question is "outdated" only once a newer
-- question that supersedes it is published, so the live pool never loses a topic before its replacement is live.
create or replace function public.refresh_question_freshness()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_changed int := 0;
  r record;
  v_status text;
  v_note text;
  v_next date;
  v_by uuid;
  v_attr_period text;
  v_year int;
begin
  for r in select q.* from public.questions q where q.status not in ('rejected', 'archived') loop
    v_status := 'current';
    v_note := '';
    v_by := null;
    -- Superseded by a newer, published question?
    if r.seed_key is not null then
      select s.id into v_by from public.questions s
      where s.status = 'published' and r.seed_key = any (s.supersedes_seed_keys) limit 1;
    end if;
    -- Next review date: explicit, else derived from the data year and the class.
    v_year := nullif(substring(r.reference_period from '(\d{4})(?!.*\d{4})'), '')::int;
    v_next := coalesce(r.next_review_at, case
      when r.freshness_class in ('static', 'historical') then null
      when r.freshness_class = 'periodic' and v_year is not null then make_date(v_year + 3, 1, 1)
      else (coalesce(r.last_reviewed_at, r.verified_at, r.created_at) + make_interval(months => coalesce(r.update_interval_months, 12)))::date
    end);
    if r.answer_type = 'attribute_rule' and r.rule is not null then
      select a.reference_period into v_attr_period from public.fact_attributes a where a.id = r.rule ->> 'attribute';
    else
      v_attr_period := null;
    end if;
    if v_by is not null then
      v_status := 'outdated';
      v_note := 'Replaced by a newer question with more recent data.';
    elsif v_attr_period is not null and r.reference_period <> '' and v_attr_period <> r.reference_period
          and v_attr_period ~ '\d{4}' and r.reference_period ~ '\d{4}' then
      v_status := 'review_due';
      v_note := format('Newer data is loaded (%s, was %s). Re-publish to refresh the answer set.', v_attr_period, r.reference_period);
    elsif v_next is not null and v_next <= current_date then
      v_status := 'review_due';
      v_note := 'Scheduled review date reached: check the source for newer data.';
    end if;
    if r.freshness_status is distinct from v_status or r.freshness_note is distinct from v_note
       or r.superseded_by is distinct from v_by or r.next_review_at is distinct from v_next then
      update public.questions set freshness_status = v_status, freshness_note = v_note, superseded_by = v_by, next_review_at = v_next where id = r.id;
      v_changed := v_changed + 1;
    end if;
  end loop;
  return jsonb_build_object('changed', v_changed);
end $fn$;

-- Library audit for the admin: freshness, duplicates and unavailable sources. Read-only apart from the freshness refresh.
create or replace function public.admin_audit_library()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare v_refresh jsonb;
begin
  perform public.require_admin();
  v_refresh := public.refresh_question_freshness();
  return jsonb_build_object(
    'refreshed', v_refresh,
    'freshness', coalesce((select jsonb_object_agg(freshness_status, n) from (
        select freshness_status, count(*) n from public.questions where status = 'published' group by 1) x), '{}'),
    'attention', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'statement', q.statement, 'status', q.status,
        'freshness_status', q.freshness_status, 'note', q.freshness_note, 'reference_period', q.reference_period, 'next_review_at', q.next_review_at)
        order by q.freshness_status desc, q.statement)
      from public.questions q where q.freshness_status <> 'current' and q.status not in ('rejected', 'archived')), '[]'),
    -- Published questions whose current answer sets are identical: one of each pair is redundant in play.
    'duplicates', coalesce((select jsonb_agg(jsonb_build_object('a', a.question_id, 'a_statement', a.statement, 'b', b.question_id, 'b_statement', b.statement))
      from public.question_versions a
      join public.questions qa on qa.id = a.question_id and qa.status = 'published' and qa.current_version = a.version
      join public.question_versions b on b.question_id > a.question_id
      join public.questions qb on qb.id = b.question_id and qb.status = 'published' and qb.current_version = b.version
      where (select array_agg(x order by x) from unnest(a.matching_country_ids) x) = (select array_agg(x order by x) from unnest(b.matching_country_ids) x)), '[]'),
    'unavailable_sources', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'note', s.unavailable_note)) from public.data_sources s where s.unavailable), '[]')
      || coalesce((select jsonb_agg(jsonb_build_object('question_id', ev.question_id, 'name', ev.source_name, 'url', ev.source_url))
           from public.question_evidence ev where ev.source_unavailable and ev.deleted_at is null), '[]'));
end $fn$;

-- Mark a question as reviewed (resets its review clock).
create or replace function public.admin_mark_reviewed(p_id uuid, p_next_review date default null, p_note text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  update public.questions set last_reviewed_at = now(), last_reviewed_by = auth.uid(), next_review_at = p_next_review,
    freshness_note = left(coalesce(p_note, ''), 500)
  where id = p_id;
  if not found then raise exception 'not_found'; end if;
  perform public.log_question_event(p_id, 'reviewed', jsonb_build_object('next_review_at', p_next_review));
  perform public.refresh_question_freshness();
end $fn$;

-- Flag a source as unavailable (kept for the record; the question is not deleted).
create or replace function public.admin_flag_source(p_evidence_id bigint, p_unavailable boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  update public.question_evidence set source_unavailable = p_unavailable, checked_at = now() where id = p_evidence_id;
  if not found then raise exception 'not_found'; end if;
end $fn$;

-- ------------------------------------------------------------------ bulk review with typed confirmation
-- approve:   ready-for-review questions whose answers come from a dataset rule (never AI or hand-made sets) → published.
-- republish: published questions with newer data loaded → new version with refreshed answers.
-- reject / archive: leave the pool, kept in the library.
-- p_confirm must be exactly '<ACTION> <count>', e.g. 'APPROVE 12', so a stray click cannot change many questions.
create or replace function public.admin_bulk_review(p_ids uuid[], p_action text, p_confirm text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_id uuid;
  v_q public.questions;
  v_done int := 0;
  v_skipped jsonb := '[]';
  v_n int := coalesce(cardinality(p_ids), 0);
begin
  perform public.require_admin();
  if p_action not in ('approve', 'republish', 'reject', 'archive') then raise exception 'action_invalid'; end if;
  if v_n = 0 or v_n > 300 then raise exception 'selection_invalid'; end if;
  if p_confirm is distinct from format('%s %s', upper(p_action), v_n) then raise exception 'confirmation_mismatch'; end if;
  foreach v_id in array p_ids loop
    select * into v_q from public.questions where id = v_id for update;
    if v_q.id is null then v_skipped := v_skipped || jsonb_build_object('id', v_id, 'reason', 'not_found'); continue; end if;
    begin
      if p_action = 'approve' then
        if v_q.status <> 'pending_review' then raise exception 'not_ready_for_review'; end if;
        if v_q.answer_type <> 'attribute_rule' or v_q.origin not in ('seed', 'import') then raise exception 'needs_individual_review'; end if;
        if cardinality(public.question_readiness(v_q)) > 0 then raise exception 'not_ready'; end if;
        update public.questions set status = 'automatically_verified', verification_level = 'automatic', verified_by = auth.uid(), verified_at = now() where id = v_id;
        perform public.publish_question_internal(v_id, auth.uid());
        update public.questions set approved_by = auth.uid(), approved_at = now(), last_reviewed_at = now(), last_reviewed_by = auth.uid() where id = v_id;
      elsif p_action = 'republish' then
        if v_q.status <> 'published' then raise exception 'not_published'; end if;
        if v_q.answer_type <> 'attribute_rule' then raise exception 'needs_individual_review'; end if;
        update public.questions set status = case when verification_level = 'manual' then 'manually_verified'::public.question_status else 'automatically_verified'::public.question_status end,
          reference_period = coalesce((select a.reference_period from public.fact_attributes a where a.id = v_q.rule ->> 'attribute'), reference_period)
        where id = v_id;
        perform public.publish_question_internal(v_id, auth.uid());
        update public.questions set last_reviewed_at = now(), last_reviewed_by = auth.uid(), next_review_at = null where id = v_id;
      elsif p_action = 'reject' then
        if v_q.status = 'published' then raise exception 'unpublish_first'; end if;
        update public.questions set status = 'rejected' where id = v_id;
      else
        if v_q.status = 'published' then raise exception 'unpublish_first'; end if;
        update public.questions set status = 'archived' where id = v_id;
      end if;
      perform public.log_question_event(v_id, 'bulk_' || p_action, '{}'::jsonb);
      v_done := v_done + 1;
    exception when others then
      v_skipped := v_skipped || jsonb_build_object('id', v_id, 'reason', sqlerrm);
    end;
  end loop;
  perform public.refresh_question_freshness();
  return jsonb_build_object('done', v_done, 'skipped', v_skipped);
end $fn$;

-- ------------------------------------------------------------------ admin library list: freshness and stage
create or replace function public.admin_question_library()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', q.id, 'statement', q.statement, 'status', q.status, 'stage', public.question_stage(q), 'category_id', q.category_id, 'group_id', c.group_id, 'difficulty', q.difficulty,
      'answer_type', q.answer_type, 'source_name', q.source_name, 'source_organization', q.source_organization, 'origin', q.origin,
      'completeness_status', q.completeness_status, 'verification_level', q.verification_level, 'is_fixture', q.is_fixture,
      'created_at', q.created_at, 'updated_at', q.updated_at, 'verified_at', q.verified_at, 'approved_at', q.approved_at,
      'reference_period', q.reference_period, 'freshness_class', q.freshness_class, 'freshness_status', q.freshness_status,
      'freshness_note', q.freshness_note, 'last_reviewed_at', q.last_reviewed_at, 'next_review_at', q.next_review_at,
      'published_at', (select max(v.published_at) from public.question_versions v where v.question_id = q.id),
      'evidence_count', (select count(*) from public.question_evidence ev where ev.question_id = q.id and ev.deleted_at is null),
      'uncertain_count', cardinality(q.uncertain_country_ids),
      'country_ids', to_jsonb(case when q.answer_type = 'explicit_country_set' then q.explicit_country_ids
        else coalesce((select v.matching_country_ids from public.question_versions v where v.question_id = q.id and v.version = q.current_version), '{}') end))
      order by q.updated_at desc)
    from public.questions q left join public.question_categories c on c.id = q.category_id), '[]');
end $fn$;

-- ------------------------------------------------------------------ generator pool: outdated questions leave the live pool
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
    where q.status = 'published' and v.version = q.current_version and q.freshness_status <> 'outdated'
      and coalesce(c.enabled, true) and coalesce(g.enabled, true)), '[]');
end $fn$;

-- ------------------------------------------------------------------ grants
revoke execute on function public.question_stage(public.questions), public.refresh_question_freshness() from public, anon, authenticated;
revoke execute on function public.admin_audit_library(), public.admin_mark_reviewed(uuid, date, text), public.admin_flag_source(bigint, boolean),
  public.admin_bulk_review(uuid[], text, text) from public, anon;
grant execute on function public.admin_audit_library(), public.admin_mark_reviewed(uuid, date, text), public.admin_flag_source(bigint, boolean),
  public.admin_bulk_review(uuid[], text, text) to authenticated;
