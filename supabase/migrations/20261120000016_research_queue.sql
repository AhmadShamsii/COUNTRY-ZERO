-- Country Zero: research queue (2026-11-20).
-- Researched questions can be loaded in bulk without waiting for every source page to download. They start as
-- "not checked"; a background job (pg_cron, free on Supabase) then runs the database's own source check on a few
-- questions a minute. Nothing here can mark evidence as checked: only verify_question_evidence does that.

-- Name matching also accepts "St." for "Saint" and "&" for "and" (St. Lucia, Trinidad & Tobago).
create or replace function public.normalize_quote(p text) returns text
language sql immutable as $fn$
  select btrim(regexp_replace(regexp_replace(regexp_replace(
    translate(lower(coalesce(p, '')), '''’‘"“”-–—', '         '),
    '\mst\.\s', 'saint ', 'g'), '\s&\s', ' and ', 'g'), '\s+', ' ', 'g'))
$fn$;
select public.refresh_country_name_forms() where exists (select 1 from public.countries);

-- Source check, now also listing other countries a complete-list page names (a hint of a missed answer).
create or replace function public.verify_question_evidence(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  ev record;
  v_page record;
  v_missing text[];
  v_extra text[];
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
    v_extra := '{}';
    if not v_page.ok then
      v_result := 'unreachable';
      v_missing := '{}';
    else
      v_excerpt_ok := char_length(btrim(ev.excerpt)) = 0
        or position(left(public.normalize_quote(ev.excerpt), 300) in v_page.body) > 0;
      v_missing := case when ev.stance in ('supports', 'lists_all') then
        coalesce(array(select x from unnest(ev.country_ids) x where not public.country_named_in(x, v_page.body) order by x), '{}') else '{}' end;
      v_result := case when v_excerpt_ok and cardinality(v_missing) = 0 then 'found' else 'not_found' end;
      -- For a complete list, other playable countries named on the page are a hint of a missing answer (or just
      -- prose such as "bordered by ..."). They do not fail the check; the admin sees them on the question.
      v_extra := case when ev.stance = 'lists_all' then coalesce(array(select c.id from public.countries c
        where c.playable and not (c.id = any (ev.country_ids)) and public.country_named_in(c.id, v_page.body) order by c.id), '{}') else '{}' end;
    end if;
    update public.question_evidence set check_result = v_result, checked_at = now(),
      notes = left(case when v_result = 'found' then 'Server check: excerpt and every listed country found on the page.'
        when v_result = 'unreachable' then 'Server check: page could not be read (' || coalesce(v_page.error, '') || ').'
        else 'Server check: ' || case when not v_excerpt_ok then 'excerpt not found' else 'excerpt found' end
          || case when cardinality(v_missing) > 0 then '; not named on the page: ' || array_to_string(v_missing, ', ') else '' end end
        || case when v_result = 'found' and cardinality(v_extra) > 0 then ' Also named on the page (check none is missing): ' || array_to_string(v_extra, ', ') || '.' else '' end, 1000)
    where id = ev.id;
    v_out := v_out || jsonb_build_object('evidence', ev.id, 'url', ev.source_url, 'result', v_result, 'missing', to_jsonb(v_missing), 'also_named', to_jsonb(coalesce(v_extra, '{}')));
  end loop;
  perform set_config('cz.source_check', '', true);
  v_checks := public.run_question_checks(p_id);
  select batch_id into v_b from public.questions where id = p_id;
  if v_b is not null then perform public.advance_batch(v_b); end if;
  return jsonb_build_object('sources', v_out) || v_checks;
end $fn$;

-- Load one researched question without checking its sources yet.
create or replace function public.research_queue_question(p_batch uuid, p_data jsonb, p_evidence jsonb default '[]')
returns uuid language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_ev jsonb := coalesce((select jsonb_agg(e - 'check_result') from jsonb_array_elements(coalesce(p_evidence, '[]')) e), '[]');
begin
  return (public.research_submit_question(p_batch, p_data, v_ev) ->> 'id')::uuid;
end $fn$;

-- Check the sources of up to p_limit questions that still have unchecked pages (or pages that could not be read,
-- retried after six hours). Returns how many questions were checked.
create or replace function public.verify_pending_sources(p_limit int default 4)
returns int language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_id uuid;
  v_n int := 0;
begin
  for v_id in
    select q.id from public.questions q
    where q.status::text in ('researching', 'needs_evidence', 'needs_clarification', 'verification_failed')
      and exists (select 1 from public.question_evidence e where e.question_id = q.id and e.deleted_at is null and e.role = 'verification'
                  and (e.check_result = 'not_checked' or (e.check_result = 'unreachable' and e.checked_at < now() - interval '6 hours')))
    order by q.created_at
    limit least(greatest(coalesce(p_limit, 4), 1), 20)
    for update of q skip locked
  loop
    perform public.verify_question_evidence(v_id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $fn$;

-- What is waiting for a source check (for the admin and for research).
create or replace function public.research_queue_status()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $fn$
  select jsonb_build_object(
    'waiting', (select count(distinct e.question_id) from public.question_evidence e join public.questions q on q.id = e.question_id
                where e.deleted_at is null and e.role = 'verification' and e.check_result = 'not_checked'
                  and q.status::text in ('researching', 'needs_evidence', 'needs_clarification', 'verification_failed')),
    'unreachable', (select count(*) from public.question_evidence e where e.deleted_at is null and e.role = 'verification' and e.check_result = 'unreachable'),
    'not_found', (select count(*) from public.question_evidence e where e.deleted_at is null and e.role = 'verification' and e.check_result = 'not_found'),
    'background_job', exists (select 1 from pg_extension where extname = 'pg_cron'))
$fn$;

revoke execute on function public.research_queue_question(uuid, jsonb, jsonb), public.verify_pending_sources(int), public.research_queue_status()
  from public, anon, authenticated;
grant execute on function public.research_queue_question(uuid, jsonb, jsonb), public.verify_pending_sources(int), public.research_queue_status() to service_role;

-- The background job: every minute, check a few questions. Skipped (with a notice) where pg_cron is not available,
-- for example on the local test stack; there, call verify_pending_sources() directly.
do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'country-zero-source-check';
  perform cron.schedule('country-zero-source-check', '* * * * *', 'select public.verify_pending_sources(4)');
exception when others then
  raise notice 'pg_cron not available here: run select public.verify_pending_sources() by hand (%).', sqlerrm;
end $$;
