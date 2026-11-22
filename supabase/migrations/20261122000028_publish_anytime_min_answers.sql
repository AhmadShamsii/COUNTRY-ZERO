-- Country Zero: Ahmad's 2026-11-22 rules.
-- 1. Every statement names how many countries it eliminates ("Eliminate all 12 countries ...", "Eliminate the 2 countries ...").
--    statement_with_count() writes that count; research_load applies it to new questions, and the live library was
--    rewritten with it on 2026-11-22 (published questions got a new version).
-- 2. research_load refuses a question whose answer has fewer than 5 distinct countries.
-- 3. admin_publish_batch_now publishes a future batch at any time, even cancelled or part-filled: it keeps the verified
--    questions that still pass their checks, leaves the rest out, shrinks the batch targets to what is kept and publishes.
--    It needs at least 10 kept questions (the batch target_count check).

create or replace function public.statement_with_count(s text, n int)
returns text language sql immutable as $fn$
  select case
    when s ~ '^Eliminate (all|the) \d+ ' then regexp_replace(s, '^Eliminate (all|the) \d+ ', 'Eliminate \1 ' || n || ' ')
    when s = 'Eliminate the Five Eyes intelligence-sharing countries.' then 'Eliminate all 5 Five Eyes intelligence-sharing countries.'
    when s ~ '^Eliminate the ''' then 'Eliminate all ' || n || ' of the ' || substr(s, 15)
    when s ~ '^Eliminate countries ' then 'Eliminate ' || case when n = 2 then 'the 2' else 'all ' || n end || ' countries ' || substr(s, 21)
    when s ~* '^Eliminate the (two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|\d+) '
      then regexp_replace(s, '^Eliminate the \S+ ', 'Eliminate the ' || n || ' ')
    when s ~ '^Eliminate the ' then 'Eliminate ' || case when n = 2 then 'the 2' else 'all ' || n end || ' ' || substr(s, 15)
    when s ~ '^Eliminate ' then 'Eliminate ' || case when n = 2 then 'the 2' else 'all ' || n end || ' ' || substr(s, 11)
    else s end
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
  v_n int;
  v_s text;
  v_out jsonb := '[]';
begin
  for it in select * from jsonb_array_elements(p_items) loop
    v_cat := it ->> 'c';
    begin
      if public.research_banned_type(it ->> 's', it ->> 'def') then raise exception 'question_type_not_wanted'; end if;
      if coalesce((it ->> 'd')::int, 0) not between 1 and 4 then raise exception 'difficulty_invalid'; end if;
      v_batch := null;
      if not public.initial_library_published() then
        select b.id into v_batch from public.question_batches b
        where b.kind = 'initial' and b.status = 'researching'
          and (b.part = 6 or (select count(*) from public.questions q where q.batch_id = b.id and q.category_id = v_cat
                 and q.status::text not in ('discarded', 'rejected', 'duplicate', 'verification_failed', 'archived'))
              < coalesce((b.category_targets ->> v_cat)::int, 0))
        order by b.part limit 1;
        if v_batch is null then raise exception 'no_initial_part_open'; end if;
      else
        select b.id into v_batch from public.question_batches b
        where b.kind = 'future' and b.status = 'researching'
          and (select count(*) from public.questions q where q.batch_id = b.id and q.category_id = v_cat
                 and q.status::text not in ('discarded', 'rejected', 'duplicate', 'verification_failed', 'archived'))
              < coalesce((b.category_targets ->> v_cat)::int, 0)
        limit 1;
        if v_batch is null then raise exception 'category_full_or_no_active_batch'; end if;
      end if;
      if public.initial_library_published() and exists (
           select 1 from public.question_batches b where b.id = v_batch and jsonb_typeof(b.settings -> 'difficulty') = 'object'
             and coalesce((b.settings -> 'difficulty' ->> (it ->> 'd'))::numeric, 0) <= 0) then
        raise exception 'difficulty_not_in_batch_mix';
      end if;
      select x.data, x.evidence into v_d, v_e from public.research_expand_item(v_cat, it) x;
      -- At least 5 countries in every answer (2026-11-22).
      select count(distinct upper(btrim(x))) into v_n from jsonb_array_elements_text(coalesce(v_d -> 'explicit_country_ids', '[]')) x;
      if v_n < 5 then raise exception 'too_few_answers: % (at least 5 needed)', v_n; end if;
      -- The statement names the count.
      v_s := public.statement_with_count(v_d ->> 'statement', v_n);
      v_d := v_d || jsonb_build_object('statement', v_s, 'statement_i18n', jsonb_build_object('en', v_s));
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

create or replace function public.admin_publish_batch_now(p_batch uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  b public.question_batches;
  v_q uuid;
  v_left_out int := 0;
  v_targets jsonb;
  v_total int;
  v_n int;
begin
  perform public.require_admin();
  select * into b from public.question_batches where id = p_batch for update;
  if b.id is null then raise exception 'batch_not_found'; end if;
  if b.kind <> 'future' then raise exception 'initial_library_publishes_automatically'; end if;
  if b.status = 'published' then raise exception 'batch_already_published'; end if;
  if b.status not in ('researching', 'ready_for_review', 'cancelled', 'failed') then raise exception 'batch_not_publishable'; end if;

  -- Verified questions that no longer pass their checks are left out.
  for v_q in select id from public.questions where batch_id = b.id and status::text = 'ready' loop
    perform public.run_question_checks(v_q);
    if not public.question_checks_pass(v_q) then
      update public.questions set status = 'discarded', removed_reason = 'Left out: failed checks when the batch was published early',
        removed_at = now(), removed_by = auth.uid(), updated_at = now() where id = v_q;
      v_left_out := v_left_out + 1;
    end if;
  end loop;

  -- Questions still in research are left out of this batch.
  with d as (
    update public.questions set status = 'discarded', removed_reason = 'Left out: still in research when the batch was published early',
      removed_at = now(), removed_by = auth.uid(), updated_at = now()
    where batch_id = b.id and status::text not in ('ready', 'published', 'discarded', 'rejected', 'duplicate', 'verification_failed', 'archived')
    returning 1)
  select v_left_out + count(*) into v_left_out from d;

  select coalesce(jsonb_object_agg(c.id, (select count(*) from public.questions q where q.batch_id = b.id and q.category_id = c.id and q.status::text = 'ready')), '{}'),
         (select count(*) from public.questions q where q.batch_id = b.id and q.status::text = 'ready')
    into v_targets, v_total
  from public.question_categories c where c.batch_target is not null;
  -- question_batches.target_count must be 10 to 400.
  if v_total < 10 then raise exception 'at_least_10_verified_needed: % verified', v_total; end if;

  update public.question_batches set category_targets = v_targets, target_count = v_total,
    settings = case when jsonb_typeof(settings) = 'object'
                    then settings || jsonb_build_object('categories', v_targets, 'count', v_total) else settings end,
    status = 'ready_for_review', cancelled_at = null, cancelled_by = null, cancel_reason = null, last_activity_at = now()
  where id = b.id;
  perform public.log_batch_event(b.id, 'published_early', jsonb_build_object('kept', v_total, 'left_out', v_left_out));

  v_n := public.publish_batches_internal(array[b.id], auth.uid());
  return jsonb_build_object('published', v_n, 'left_out', v_left_out);
end $fn$;

revoke all on function public.admin_publish_batch_now(uuid) from public, anon;
grant execute on function public.admin_publish_batch_now(uuid) to authenticated;
