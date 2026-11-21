-- Country Zero: source checker connection timeout (2026-11-20).
-- Some official sites take more than a second to accept a connection; the checker now waits up to 10 seconds.
-- Pages that could not be read are checked again straight away.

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
    -- Slow sites: allow 10 s to connect (the extension's default is 1 s). Ignored where the option is unsupported.
    begin
      execute $q$select extensions.http_set_curlopt('CURLOPT_CONNECTTIMEOUT', '10')$q$;
    exception when others then null;
    end;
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

do $$ begin
  perform set_config('cz.source_check', 'on', true);
  update public.question_evidence set check_result = 'not_checked', checked_at = null
  where check_result = 'unreachable' and deleted_at is null;
end $$;
