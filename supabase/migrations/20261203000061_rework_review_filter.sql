-- Rework review list (2026-12-03): the Question Library status filter accepts 'rework', meaning the questions the
-- Phase 2 clean-up took off the published list (status suspended, removed_reason starting with 'rework:').
-- Each row also returns removed_reason so the list can show why it was moved. Idempotent: a clause already
-- patched is left alone.
do $$
declare f text; d text;
  v_old text := $x$(coalesce(p_filters ->> 'status', '') = '' or q.status::text = p_filters ->> 'status')$x$;
  v_new text := $x$(coalesce(p_filters ->> 'status', '') = '' or (p_filters ->> 'status' = 'rework' and q.status::text = 'suspended' and q.removed_reason like 'rework:%') or q.status::text = p_filters ->> 'status')$x$;
begin
  foreach f in array array['public.admin_library_questions(jsonb,integer,integer)', 'public.admin_library_question_ids(jsonb)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position(v_new in d) = 0 then
      if position(v_old in d) = 0 then raise exception 'status clause not found in %', f; end if;
      d := replace(d, v_old, v_new);
    end if;
    if f like '%admin_library_questions%' and position($x$'removed_reason', f.removed_reason$x$ in d) = 0 then
      d := replace(d, $x$'glossary', f.glossary)$x$, $x$'glossary', f.glossary, 'removed_reason', f.removed_reason)$x$);
    end if;
    execute d;
  end loop;
end $$;
