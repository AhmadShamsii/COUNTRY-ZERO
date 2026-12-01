-- search_norm also drops a leading "Round 5." copied from a challenge's round list (2026-12-01).
create or replace function public.search_norm(p text) returns text
language sql immutable parallel safe set search_path = pg_catalog as $$
  select btrim(regexp_replace(regexp_replace(lower(regexp_replace(coalesce(p, ''), '^\s*round\s*\d+\s*[.:)]?\s*', '', 'i')), '[0-9]+|[-‐‑‒–—―''‘’"“”`]', ' ', 'g'), '\s+', ' ', 'g'))
$$;
