-- Country Zero: name matching also accepts "St" without a dot for "Saint" (St Kitts and Nevis, St Vincent).
create or replace function public.normalize_quote(p text) returns text
language sql immutable as $fn$
  select btrim(regexp_replace(regexp_replace(regexp_replace(
    translate(lower(coalesce(p, '')), '''’‘"“”-–—', '         '),
    '\mst\.?\s', 'saint ', 'g'), '\s&\s', ' and ', 'g'), '\s+', ' ', 'g'))
$fn$;
select public.refresh_country_name_forms() where exists (select 1 from public.countries);
