-- search_norm also ignores the "Eliminate all N countries" / "the 1 country" / "the 2" wording that
-- statement_for_round changes per round (2026-12-01).
create or replace function public.search_norm(p text) returns text
language sql immutable parallel safe set search_path = pg_catalog as $$
  select btrim(regexp_replace(regexp_replace(
    regexp_replace(lower(regexp_replace(coalesce(p, ''), '^\s*round\s*\d+\s*[.:)]?\s*', '', 'i')), '^eliminate (all|the) \d+ (countries |country )?', 'eliminate '),
    '[0-9]+|[-‐‑‒–—―''‘’"“”`]', ' ', 'g'), '\s+', ' ', 'g'))
$$;
