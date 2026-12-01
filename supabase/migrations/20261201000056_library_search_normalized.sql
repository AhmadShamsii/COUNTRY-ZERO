-- Question Library search ignores numbers, dash/quote variants and extra spaces (2026-12-01).
-- A challenge round shows the statement with that round's count ("all 5 ...") while the library stores the
-- original ("all 6 ..."), and names like Sykes–Picot use an en dash, so plain ilike missed pasted text.
create or replace function public.search_norm(p text) returns text
language sql immutable parallel safe set search_path = pg_catalog as $$
  select btrim(regexp_replace(regexp_replace(lower(coalesce(p, '')), '[0-9]+|[-‐‑‒–—―''‘’"“”`]', ' ', 'g'), '\s+', ' ', 'g'))
$$;
grant execute on function public.search_norm(text) to authenticated;

do $$
declare f text; d text;
begin
  foreach f in array array['public.admin_library_questions(jsonb,integer,integer)', 'public.admin_library_question_ids(jsonb)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position($x$q.statement ilike '%' || (p_filters ->> 'search') || '%'$x$ in d) = 0 then
      raise exception 'search clause not found in %', f;
    end if;
    d := replace(d, $x$q.statement ilike '%' || (p_filters ->> 'search') || '%'$x$,
      $x$public.search_norm(q.statement) like '%' || public.search_norm(p_filters ->> 'search') || '%'$x$);
    execute d;
  end loop;
end $$;
