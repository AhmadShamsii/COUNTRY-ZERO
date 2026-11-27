-- Admin library list: return each question's explained words (glossary) and filter by whether it has any.
create or replace function public.admin_library_questions(p_filters jsonb default '{}'::jsonb, p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $function$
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
      and (coalesce(p_filters ->> 'explained', '') = ''
           or (p_filters ->> 'explained' = 'yes' and jsonb_array_length(q.glossary) > 0)
           or (p_filters ->> 'explained' = 'no' and jsonb_array_length(q.glossary) = 0))
  )
  select count(*), coalesce(jsonb_agg(jsonb_build_object(
      'id', f.id, 'statement', f.statement, 'category_id', f.category_id, 'difficulty', f.difficulty, 'status', f.status,
      'matching_count', cardinality(f.explicit_country_ids), 'world_eligible', f.world_eligible, 'eligible_continents', to_jsonb(f.eligible_continents),
      'final_world', f.final_world, 'final_continents', to_jsonb(f.final_continents), 'checks_passed', public.question_checks_pass(f.id),
      'batch_id', f.batch_id, 'batch_no', f.batch_no, 'batch_kind', f.batch_kind, 'batch_part', f.batch_part, 'batch_status', f.batch_status,
      'first_published_at', f.first_published_at, 'updated_at', f.updated_at, 'revision', f.revision, 'glossary', f.glossary)
      order by f.batch_no desc nulls last, f.category_id, f.created_at) filter (where f.rn > p_offset and f.rn <= p_offset + least(p_limit, 200)), '[]')
    into v_total, v_rows
  from (select f.*, row_number() over (order by f.batch_no desc nulls last, f.category_id, f.created_at) rn from f) f;
  return jsonb_build_object('total', v_total, 'rows', v_rows);
end $function$;

-- "Select all" uses the same filters, so it must apply the explained filter too.
create or replace function public.admin_library_question_ids(p_filters jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $function$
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
      and (coalesce(p_filters ->> 'explained', '') = ''
           or (p_filters ->> 'explained' = 'yes' and jsonb_array_length(q.glossary) > 0)
           or (p_filters ->> 'explained' = 'no' and jsonb_array_length(q.glossary) = 0))
    order by q.created_at
    limit 2000
  ) q;
  return v;
end $function$;
