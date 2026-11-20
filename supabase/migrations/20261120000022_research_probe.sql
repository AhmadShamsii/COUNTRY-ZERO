-- Country Zero: research helper (2026-11-20). Reads candidate source pages the way the source check does and lists
-- the playable countries each one names, plus a snippet around a phrase, so research can pick readable sources.
-- Read-only apart from the page cache; service role only.
create or replace function public.research_probe(p_urls text[], p_needle text default null)
returns table (url text, ok boolean, error text, chars int, named text[], snippet text)
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare u text; f record; b text;
begin
  foreach u in array p_urls loop
    select * into f from public.fetch_source_text(u);
    b := public.normalize_quote(f.body);
    url := u; ok := f.ok; error := f.error; chars := char_length(b);
    named := array(select c.id from public.countries c where c.playable and public.country_named_in(c.id, b) order by c.id);
    snippet := case when p_needle is not null and position(lower(p_needle) in b) > 0
      then substr(b, greatest(position(lower(p_needle) in b) - 120, 1), 400) end;
    return next;
  end loop;
end $fn$;
revoke execute on function public.research_probe(text[], text) from public, anon, authenticated;
grant execute on function public.research_probe(text[], text) to service_role;
