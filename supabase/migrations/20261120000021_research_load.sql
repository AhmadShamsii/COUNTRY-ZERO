-- Country Zero: compact research loader (2026-11-20).
-- Loads many researched questions in one call, in the compact form kept in data/library/initial/<category>.json
-- (see scripts/build-library-sql.ts for the format). Each question goes to the first part of the initial library
-- whose category still has room; sources start as "not checked" and the background job checks them.
-- One bad item does not stop the rest: its error is returned instead of an id.
create or replace function public.research_expand_item(p_cat text, p jsonb)
returns table (data jsonb, evidence jsonb) language sql immutable as $fn$
  with ids as (select coalesce(jsonb_agg(x), '[]') j from regexp_split_to_table(btrim(p ->> 'ids'), '\s+') x where x <> ''),
  ev as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'source_name', e ->> 0, 'url', e ->> 1, 'source_type', e ->> 2,
      'stance', case when e ->> 3 = 'L' then 'lists_all' else 'supports' end,
      'excerpt', coalesce(e ->> 4, ''),
      'country_ids', case when coalesce(e ->> 5, '') = '' then (select j from ids)
                          else (select coalesce(jsonb_agg(y), '[]') from regexp_split_to_table(btrim(e ->> 5), '\s+') y where y <> '') end,
      'accessed_on', coalesce(p ->> 'a', '2026-11-20')) order by n), '[]') j
    from jsonb_array_elements(p -> 'e') with ordinality as t(e, n))
  select jsonb_strip_nulls(jsonb_build_object(
      'category_id', p_cat, 'answer_complete', true, 'topic_key', p ->> 'k', 'statement', p ->> 's', 'difficulty', (p ->> 'd')::int,
      'definition', p ->> 'def', 'inclusion_criteria', p ->> 'inc', 'exclusion_criteria', p ->> 'exc', 'explanation', p ->> 'x',
      'explicit_country_ids', (select j from ids),
      'freshness_class', case when jsonb_typeof(p -> 'f') = 'array' then p -> 'f' ->> 0 else p ->> 'f' end,
      'data_reference_year', case when jsonb_typeof(p -> 'f') = 'array' then (p -> 'f' ->> 1)::int end,
      'update_interval_months', case when jsonb_typeof(p -> 'f') = 'array' then (p -> 'f' ->> 2)::int end,
      'temporal_scope', coalesce(p ->> 't', 'current'), 'reference_period', p ->> 'rp',
      'final_world', coalesce((p ->> 'fw')::boolean, false), 'final_continents', coalesce(p -> 'fc', '[]'),
      'source_name', p -> 'e' -> 0 ->> 0, 'source_organization', split_part(p -> 'e' -> 0 ->> 0, ':', 1), 'source_url', p -> 'e' -> 0 ->> 1)),
    (select j from ev)
$fn$;

create or replace function public.research_load(p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  it jsonb;
  v_cat text;
  v_batch uuid;
  v_d jsonb;
  v_e jsonb;
  v_out jsonb := '[]';
begin
  for it in select * from jsonb_array_elements(p_items) loop
    v_cat := it ->> 'c';
    begin
      -- First initial part whose category is not yet full of live questions (part 6 takes any spares).
      select b.id into v_batch from public.question_batches b
      where b.kind = 'initial' and b.status = 'researching'
        and (b.part = 6 or (select count(*) from public.questions q where q.batch_id = b.id and q.category_id = v_cat
               and q.status::text not in ('discarded', 'rejected', 'duplicate', 'verification_failed', 'archived'))
            < coalesce((b.category_targets ->> v_cat)::int, 0))
      order by b.part limit 1;
      if v_batch is null then raise exception 'no_initial_part_open'; end if;
      select x.data, x.evidence into v_d, v_e from public.research_expand_item(v_cat, it) x;
      v_out := v_out || jsonb_build_object('k', it ->> 'k', 'id', public.research_queue_question(v_batch, v_d, v_e));
    exception when others then
      v_out := v_out || jsonb_build_object('k', it ->> 'k', 'error', sqlerrm);
    end;
  end loop;
  return v_out;
end $fn$;

revoke execute on function public.research_load(jsonb), public.research_expand_item(text, jsonb) from public, anon, authenticated;
grant execute on function public.research_load(jsonb) to service_role;
