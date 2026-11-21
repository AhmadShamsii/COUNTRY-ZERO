-- Country Zero: bulk status changes across a whole filter, and permanent deletion (2026-11-21).
-- 1. admin_library_question_ids: every question that matches the library filters (up to 2,000), so the admin can
--    select all questions in a status, not just one page.
-- 2. admin_bulk_set_status: move many questions to one status. Each question goes through the normal rules
--    (unpublish, archive, restore to play, reject, or send back for checking); questions that cannot move are reported.
-- 3. admin_delete_questions: remove questions from the database for good, with their sources, checks, history,
--    versions and player reports. A question that was used in a challenge cannot be deleted (unpublish it instead),
--    so past games keep working.

create or replace function public.admin_library_question_ids(p_filters jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare v jsonb;
begin
  perform public.require_admin();
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'status', q.status) order by q.created_at), '[]') into v
  from (
    select q.id, q.status, q.created_at from public.questions q
    where (coalesce(p_filters ->> 'search', '') = '' or q.statement ilike '%' || (p_filters ->> 'search') || '%')
      and (coalesce(p_filters ->> 'category', '') = '' or q.category_id = p_filters ->> 'category')
      and (coalesce(p_filters ->> 'status', '') = '' or q.status::text = p_filters ->> 'status')
      and (coalesce(p_filters ->> 'difficulty', '') = '' or q.difficulty = (p_filters ->> 'difficulty')::int)
      and (coalesce(p_filters ->> 'batch', '') = '' or q.batch_id::text = p_filters ->> 'batch')
      and (coalesce(p_filters ->> 'mode', '') = '' or (p_filters ->> 'mode' = 'world' and q.world_eligible)
           or (p_filters ->> 'mode' <> 'world' and (p_filters ->> 'mode')::public.continent_group = any (q.eligible_continents)))
      and (coalesce((p_filters ->> 'final')::boolean, false) = false or q.final_world or cardinality(q.final_continents) > 0)
    order by q.created_at
    limit 2000
  ) q;
  return v;
end $fn$;

-- One question to one status, using the existing rules where they exist.
create or replace function public.admin_set_question_status(p_id uuid, p_target text, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $fn$
declare q public.questions;
begin
  perform public.require_admin();
  select * into q from public.questions where id = p_id for update;
  if q.id is null then raise exception 'not_found'; end if;
  if q.status::text = p_target then return; end if;
  case p_target
  when 'suspended' then
    perform public.admin_suspend_question(p_id, p_reason, false);
  when 'archived' then
    perform public.admin_suspend_question(p_id, p_reason, true);
  when 'published' then
    perform public.admin_restore_question(p_id);
  when 'rejected' then
    if q.status::text in ('published', 'suspended', 'archived') or q.first_published_at is not null then raise exception 'published_use_suspend'; end if;
    execute 'update public.questions set status = ''rejected''::public.question_status, removed_reason = $2, removed_by = $3, removed_at = now(), updated_at = now() where id = $1'
      using p_id, left(coalesce(p_reason, ''), 500), auth.uid();
    perform public.log_question_event(p_id, 'rejected', jsonb_build_object('reason', p_reason, 'batch', q.batch_id));
    if q.batch_id is not null then perform public.advance_batch(q.batch_id); end if;
  when 'researching' then
    if q.status::text in ('published', 'suspended', 'archived') or q.first_published_at is not null then raise exception 'published_use_suspend'; end if;
    execute 'update public.questions set status = ''researching''::public.question_status, removed_reason = null, removed_by = null, removed_at = null, updated_at = now() where id = $1'
      using p_id;
    perform public.log_question_event(p_id, 'sent_back_to_checks', jsonb_build_object('from', q.status));
    perform public.run_question_checks(p_id);
    if q.batch_id is not null then perform public.advance_batch(q.batch_id); end if;
  else
    raise exception 'status_not_allowed';
  end case;
end $fn$;

create or replace function public.admin_bulk_set_status(p_ids uuid[], p_target text, p_reason text default '')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare v uuid; n int := 0; v_err jsonb := '[]';
begin
  perform public.require_admin();
  if p_target not in ('suspended', 'archived', 'published', 'rejected', 'researching') then raise exception 'status_not_allowed'; end if;
  if p_target in ('suspended', 'archived', 'rejected') and coalesce(trim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  if cardinality(p_ids) > 2000 then raise exception 'too_many'; end if;
  foreach v in array coalesce(p_ids, '{}') loop
    begin
      perform public.admin_set_question_status(v, p_target, p_reason);
      n := n + 1;
    exception when others then v_err := v_err || jsonb_build_object('id', v, 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('done', n, 'errors', v_err);
end $fn$;

-- Permanent deletion. Cannot be undone.
create or replace function public.admin_delete_questions(p_ids uuid[])
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare v uuid; q public.questions; n int := 0; v_err jsonb := '[]'; v_batches uuid[] := '{}';
begin
  perform public.require_admin();
  if cardinality(p_ids) > 2000 then raise exception 'too_many'; end if;
  foreach v in array coalesce(p_ids, '{}') loop
    begin
      select * into q from public.questions where id = v for update;
      if q.id is null then raise exception 'not_found'; end if;
      if exists (select 1 from public.challenge_rounds r join public.question_versions qv on qv.id = r.question_version_id where qv.question_id = v) then
        raise exception 'used_in_challenges';
      end if;
      update public.questions set superseded_by = null where superseded_by = v;
      update public.questions set duplicate_of = null where duplicate_of = v;
      update public.questions set replaces_question_id = null where replaces_question_id = v;
      update public.discovery_job_items set question_id = null where question_id = v;
      delete from public.question_reports where question_id = v or question_version_id in (select id from public.question_versions where question_id = v);
      delete from public.question_versions where question_id = v;
      delete from public.question_evidence where question_id = v;
      delete from public.question_events where question_id = v;
      delete from public.question_checks where question_id = v;
      delete from public.questions where id = v;
      if q.batch_id is not null then
        v_batches := array_append(v_batches, q.batch_id);
        perform public.log_batch_event(q.batch_id, 'question_deleted', jsonb_build_object('question', v, 'statement', left(q.statement, 300), 'status', q.status));
      end if;
      n := n + 1;
    exception when others then v_err := v_err || jsonb_build_object('id', v, 'error', sqlerrm);
    end;
  end loop;
  perform public.advance_batch(b) from (select distinct unnest(v_batches) b) s
    join public.question_batches qb on qb.id = s.b where qb.status in ('researching', 'ready_for_review');
  return jsonb_build_object('done', n, 'errors', v_err);
end $fn$;

revoke execute on function public.admin_library_question_ids(jsonb), public.admin_set_question_status(uuid, text, text),
  public.admin_bulk_set_status(uuid[], text, text), public.admin_delete_questions(uuid[]) from public, anon;
grant execute on function public.admin_library_question_ids(jsonb), public.admin_bulk_set_status(uuid[], text, text),
  public.admin_delete_questions(uuid[]) to authenticated;
