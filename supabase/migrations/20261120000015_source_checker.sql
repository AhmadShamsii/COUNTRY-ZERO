-- Country Zero: free, in-database source checker for question evidence (2026-11-20).
-- The database fetches each verification source itself (the http extension, no paid service) and confirms that the
-- quoted excerpt is on the page and that every country the source is said to support is named there. Research input
-- can never mark its own evidence as checked.

do $$ begin
  create extension if not exists http with schema extensions;
exception when others then
  raise notice 'http extension not available here: source checks will use the page cache only (%).', sqlerrm;
end $$;

create table if not exists public.source_page_cache (
  url text primary key check (url ~ '^https://' and char_length(url) <= 600),
  fetched_at timestamptz not null default now(),
  http_status int,
  content_text text not null default '',
  error text
);
alter table public.source_page_cache enable row level security;
drop policy if exists source_page_cache_admin_read on public.source_page_cache;
create policy source_page_cache_admin_read on public.source_page_cache for select to authenticated using (public.is_admin());

-- Only public https pages on named hosts: no IP addresses, local hosts or credentials in the URL.
create or replace function public.source_url_allowed(p_url text) returns boolean
language sql immutable as $fn$
  select p_url ~ '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:443)?(/[^\s]*)?$'
    and p_url !~* '^https://[^/]*@' and p_url !~* '^https://(localhost|[0-9.]+|\[)'
    and p_url !~* '^https://[^/]*\.(local|internal|localhost)(/|$|:)'
    and char_length(p_url) <= 600
$fn$;


-- Only the server check may set a check result: any other insert starts as "not checked" and other updates keep it.
create or replace function public.question_evidence_check_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $fn$
begin
  if coalesce(current_setting('cz.source_check', true), '') <> 'on' then
    if tg_op = 'INSERT' then
      new.check_result := 'not_checked';
      new.checked_at := null;
    else
      new.check_result := old.check_result;
      new.checked_at := old.checked_at;
    end if;
  end if;
  return new;
end $fn$;
drop trigger if exists question_evidence_check_guard on public.question_evidence;
create trigger question_evidence_check_guard before insert or update on public.question_evidence
  for each row execute function public.question_evidence_check_guard();
revoke execute on function public.research_record_check(bigint, text) from service_role;

-- Text normalisation shared by pages, excerpts and country names: lower case; apostrophes, quotes and dashes become
-- spaces; runs of white space collapse. So "Côte d'Ivoire", "Côte d’Ivoire" and "Guinea-Bissau"/"Guinea Bissau" compare equal.
create or replace function public.normalize_quote(p text) returns text
language sql immutable as $fn$
  select btrim(regexp_replace(translate(lower(coalesce(p, '')), '''’‘"“”-–—', '         '), '\s+', ' ', 'g'))
$fn$;

-- Plain text of an HTML page (scripts, styles and tags removed, common entities decoded), normalised as above.
create or replace function public.html_to_plain(p_html text) returns text
language sql immutable as $fn$
  select public.normalize_quote(regexp_replace(
    replace(replace(replace(replace(replace(replace(replace(replace(
      regexp_replace(regexp_replace(lower(left(coalesce(p_html, ''), 3000000)),
        '<(script|style|noscript)[^>]*>.*?</\1>', ' ', 'g'), '<[^>]+>', ' ', 'g'),
      '&amp;', '&'), '&nbsp;', ' '), '&quot;', ' '), '&#39;', ' '), '&#8217;', ' '), '&rsquo;', ' '), '&ndash;', ' '), '&#160;', ' '),
    '&#[0-9]+;', ' ', 'g'))
$fn$;

-- Page text from the cache (fresh for 14 days), else fetched with the http extension when it is installed.
create or replace function public.fetch_source_text(p_url text)
returns table (ok boolean, body text, error text)
language plpgsql security definer set search_path = public, extensions, pg_temp as $fn$
declare
  c public.source_page_cache;
  v_status int;
  v_content text;
begin
  if not public.source_url_allowed(p_url) then
    return query select false, ''::text, 'url_not_allowed'::text; return;
  end if;
  select * into c from public.source_page_cache where url = p_url and fetched_at > now() - interval '14 days';
  if c.url is not null then
    return query select c.error is null and c.http_status between 200 and 299, c.content_text, c.error; return;
  end if;
  if not exists (select 1 from pg_extension where extname = 'http') then
    return query select false, ''::text, 'not_in_cache'::text; return;
  end if;
  begin
    execute $q$select extensions.http_set_curlopt('CURLOPT_TIMEOUT', '15')$q$;
    execute $q$select extensions.http_set_curlopt('CURLOPT_USERAGENT', 'CountryZeroSourceCheck/1.0 (+https://country-zero.pages.dev; checks that cited pages name the listed countries)')$q$;
    execute $q$select status, content from extensions.http_get($1)$q$ into v_status, v_content using p_url;
  exception when others then
    insert into public.source_page_cache (url, fetched_at, http_status, content_text, error) values (p_url, now(), null, '', left(sqlerrm, 300))
    on conflict (url) do update set fetched_at = now(), http_status = null, content_text = '', error = left(sqlerrm, 300);
    return query select false, ''::text, left(sqlerrm, 300); return;
  end;
  v_content := public.html_to_plain(v_content);
  insert into public.source_page_cache (url, fetched_at, http_status, content_text, error)
  values (p_url, now(), v_status, left(v_content, 2000000), case when v_status between 200 and 299 then null else 'http_' || v_status end)
  on conflict (url) do update set fetched_at = excluded.fetched_at, http_status = excluded.http_status, content_text = excluded.content_text, error = excluded.error;
  return query select v_status between 200 and 299, left(v_content, 2000000), case when v_status between 200 and 299 then null else 'http_' || v_status end;
end $fn$;

-- Is this country named on the page? Its registry name or any alias, as whole words.
create or replace function public.regex_escape(p text) returns text
language sql immutable as $fn$
  select regexp_replace(p, '([.*+?^${}()|\[\]\\])', '\\\1', 'g')
$fn$;

-- Name index built from the registry: every normalised name form of each country, and for each form the longer names
-- of other countries that contain it (so they can be blanked out before matching).
create table if not exists public.country_name_forms (
  country_id text not null references public.countries (id),
  form text not null,
  longer_forms text[] not null default '{}',
  primary key (country_id, form)
);
alter table public.country_name_forms enable row level security;

create or replace function public.refresh_country_name_forms() returns int
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare v_n int;
begin
  delete from public.country_name_forms;
  insert into public.country_name_forms (country_id, form)
  select distinct c.id, public.normalize_quote(n)
  from public.countries c, lateral unnest(array[c.name, c.names ->> 'en'] || c.aliases) n
  where n is not null and char_length(public.normalize_quote(n)) >= 3;
  update public.country_name_forms f set longer_forms = coalesce((
    select array_agg(distinct o.form order by o.form) from public.country_name_forms o
    where o.country_id <> f.country_id and o.form <> f.form and o.form ~ ('\m' || public.regex_escape(f.form) || '\M')), '{}');
  get diagnostics v_n = row_count;
  return v_n;
end $fn$;
select public.refresh_country_name_forms();

-- Is this country named on the (normalised) page, as whole words? Longer names of other countries that contain this
-- name are blanked out first, so "Guinea-Bissau" does not count as "Guinea" and "South Sudan" not as "Sudan".
create or replace function public.country_named_in(p_country text, p_text text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  f record;
  v_text text;
  v_other text;
begin
  for f in select form, longer_forms from public.country_name_forms where country_id = p_country loop
    if position(f.form in p_text) = 0 then continue; end if;
    v_text := p_text;
    foreach v_other in array f.longer_forms loop
      v_text := regexp_replace(v_text, '\m' || public.regex_escape(v_other) || '\M', ' ', 'g');
    end loop;
    if v_text ~ ('\m' || public.regex_escape(f.form) || '\M') then return true; end if;
  end loop;
  return false;
end $fn$;

-- Checks every verification source of a question and records the result. Then re-runs the quality checks.
create or replace function public.verify_question_evidence(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  ev record;
  v_page record;
  v_missing text[];
  v_excerpt_ok boolean;
  v_result text;
  v_out jsonb := '[]';
  v_b uuid;
  v_checks jsonb;
begin
  -- The name index is built lazily on a fresh database (the registry is seeded after the migrations).
  if not exists (select 1 from public.country_name_forms) then perform public.refresh_country_name_forms(); end if;
  perform set_config('cz.source_check', 'on', true);
  for ev in select * from public.question_evidence where question_id = p_id and deleted_at is null and role = 'verification' order by id loop
    select * into v_page from public.fetch_source_text(ev.source_url);
    v_page.body := public.normalize_quote(v_page.body);
    if not v_page.ok then
      v_result := 'unreachable';
      v_missing := '{}';
    else
      v_excerpt_ok := char_length(btrim(ev.excerpt)) = 0
        or position(left(public.normalize_quote(ev.excerpt), 300) in v_page.body) > 0;
      v_missing := case when ev.stance in ('supports', 'lists_all') then
        coalesce(array(select x from unnest(ev.country_ids) x where not public.country_named_in(x, v_page.body) order by x), '{}') else '{}' end;
      v_result := case when v_excerpt_ok and cardinality(v_missing) = 0 then 'found' else 'not_found' end;
    end if;
    update public.question_evidence set check_result = v_result, checked_at = now(),
      notes = left(case when v_result = 'found' then 'Server check: excerpt and every listed country found on the page.'
        when v_result = 'unreachable' then 'Server check: page could not be read (' || coalesce(v_page.error, '') || ').'
        else 'Server check: ' || case when not v_excerpt_ok then 'excerpt not found' else 'excerpt found' end
          || case when cardinality(v_missing) > 0 then '; not named on the page: ' || array_to_string(v_missing, ', ') else '' end end, 1000)
    where id = ev.id;
    v_out := v_out || jsonb_build_object('evidence', ev.id, 'url', ev.source_url, 'result', v_result, 'missing', to_jsonb(v_missing));
  end loop;
  perform set_config('cz.source_check', '', true);
  v_checks := public.run_question_checks(p_id);
  select batch_id into v_b from public.questions where id = p_id;
  if v_b is not null then perform public.advance_batch(v_b); end if;
  return jsonb_build_object('sources', v_out) || v_checks;
end $fn$;

-- Research input never decides its own check result: everything starts as not checked and is verified here.
create or replace function public.research_submit_question_v2(p_batch uuid, p_data jsonb, p_evidence jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_ev jsonb := coalesce((select jsonb_agg(e - 'check_result') from jsonb_array_elements(coalesce(p_evidence, '[]')) e), '[]');
  v_res jsonb;
  v_id uuid;
begin
  v_res := public.research_submit_question(p_batch, p_data, v_ev);
  v_id := (v_res ->> 'id')::uuid;
  return jsonb_build_object('id', v_id) || public.verify_question_evidence(v_id);
end $fn$;

-- Admin: re-check one question's sources (for example after a page was temporarily unavailable).
create or replace function public.admin_verify_question_sources(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  delete from public.source_page_cache where url in (select source_url from public.question_evidence where question_id = p_id);
  return public.verify_question_evidence(p_id);
end $fn$;

revoke execute on function public.fetch_source_text(text), public.verify_question_evidence(uuid), public.research_submit_question_v2(uuid, jsonb, jsonb),
  public.country_named_in(text, text), public.refresh_country_name_forms() from public, anon, authenticated;
grant execute on function public.research_submit_question_v2(uuid, jsonb, jsonb), public.verify_question_evidence(uuid) to service_role;
revoke execute on function public.admin_verify_question_sources(uuid) from public, anon;
grant execute on function public.admin_verify_question_sources(uuid) to authenticated;
