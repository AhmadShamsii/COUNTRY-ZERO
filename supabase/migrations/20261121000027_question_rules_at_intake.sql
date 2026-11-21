-- Country Zero: question rules from the batch 7 review, enforced at intake (2026-11-21).
-- 1. research_banned_type also refuses: UN M49 region questions, Eurovision, public holidays, value ranges
--    ("between 5% and 20%", "10 to 99"), year windows and "since/before/after YEAR" cut-offs.
-- 2. research_load refuses a question whose difficulty the active batch's settings set to 0 (for example a batch made
--    only of Easy and Medium questions), so the generator's difficulty mix is a rule, not only a hint.

create or replace function public.research_banned_type(p_statement text, p_definition text)
returns boolean language sql immutable as $fn$
  select coalesce(p_statement, '') ~* '(unesco|world heritage|intangible heritage|submarine|undersea cable)'
      or coalesce(p_definition, '') ~* 'convention on migratory species'
      or coalesce(p_statement, '') ~* '(\mm49\M|un statistics standard|eurovision|public holiday|national holiday|bank holiday)'
      or coalesce(p_statement, '') ~* '\mbetween\M[^.]*\d[^.]*\mand\M[^.]*\d'
      or coalesce(p_statement, '') ~* '\d[\d,.]*\s*(%|percent)?\s*(to|–|-)\s*\d'
      or coalesce(p_statement, '') ~* '\m(since|before|after|until|prior to)\s+(the\s+)?(1[0-9]|20)[0-9]{2}'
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
      if coalesce((it ->> 'd')::int, 0) not between 1 and 4 then raise exception 'difficulty_invalid'; end if;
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
      -- A future batch only takes the difficulties its settings ask for (a level set to 0 is refused).
      if public.initial_library_published() and exists (
           select 1 from public.question_batches b where b.id = v_batch and jsonb_typeof(b.settings -> 'difficulty') = 'object'
             and coalesce((b.settings -> 'difficulty' ->> (it ->> 'd'))::numeric, 0) <= 0) then
        raise exception 'difficulty_not_in_batch_mix';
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
