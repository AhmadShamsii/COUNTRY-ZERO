-- Country Zero: batch 7 research support (2026-11-21).
-- 1. Questions suspended because their type is no longer wanted (UNESCO lists, CMS range states, submarine cables)
--    no longer block new questions as duplicates, so generic replacements on similar country sets can pass.
-- 2. research_blob + research_fetch_raw: store a raw download (CSV, XML, JSON) on the server for parsing in SQL.
--    Used for the Smithsonian volcano list, the CIA World Factbook JSON and the CTBUH skyscraper counts.

create or replace function public.run_question_checks(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  q public.questions;
  v_res jsonb := '{}';
  v_match text[];
  v_unknown text[];
  v_err text[];
  v_n int;
  v_playable int := (select count(*) from public.countries where playable);
  v_world boolean;
  v_conts public.continent_group[];
  v_final_ok public.continent_group[];
  v_ok boolean;
  v_detail text;
  v_code text;
  v_all boolean := true;
  v_status text;
  v_dup uuid;
  v_ev int;
  v_auth int;
  v_domains int;
begin
  select * into q from public.questions where id = p_id for update;
  if q.id is null then raise exception 'not_found'; end if;
  begin
    select r.matching, r.unknown into v_match, v_unknown from public.resolve_question(q) r;
  exception when others then v_match := '{}'; v_unknown := '{}';
  end;
  v_n := cardinality(v_match);
  select e.world, e.continents, e.final_continents_possible into v_world, v_conts, v_final_ok from public.question_eligibility(v_match) e;
  v_err := public.validate_question(q);
  select count(*), count(*) filter (where ev.source_type in ('international_organization', 'government', 'dataset', 'sports_body', 'event_archive', 'academic', 'company')),
         count(distinct substring(ev.source_url from '^https://([^/]+)'))
    into v_ev, v_auth, v_domains
  from public.question_evidence ev where ev.question_id = q.id and ev.deleted_at is null and ev.role = 'verification' and ev.stance in ('supports', 'lists_all')
    and (ev.check_result = 'found' or ev.source_type = 'dataset');

  foreach v_code in array public.question_check_codes() loop
    v_ok := true; v_detail := '';
    case v_code
    when 'category_valid' then
      v_ok := exists (select 1 from public.question_categories c where c.id = q.category_id and c.batch_target is not null and c.enabled);
      if not v_ok then v_detail := 'Category is not one of the 16 library categories.'; end if;
    when 'structure_valid' then
      v_err := array(select x from unnest(v_err) x where x not in ('answer_not_confirmed_complete'));
      v_ok := cardinality(v_err) = 0;
      v_detail := array_to_string(v_err, ', ');
    when 'wording_clear' then
      v_ok := char_length(trim(q.inclusion_criteria)) >= 20 and char_length(trim(q.exclusion_criteria)) >= 10
        and q.statement !~* '\m(famous|known for|strong|beautiful|a lot|many|popular|best|great|important)\M';
      if not v_ok then v_detail := 'Needs inclusion and exclusion criteria and measurable wording (no "famous", "known for", "popular", ...).'; end if;
    when 'answer_set_complete' then
      v_ok := q.answer_type = 'attribute_rule' or (q.completeness_status = 'complete' and q.answer_complete and cardinality(q.uncertain_country_ids) = 0
        and v_domains >= 2);
      if not v_ok then v_detail := 'Explicit answer sets need confirmed completeness, no uncertain countries and two independent sources.'; end if;
    when 'country_mapping' then
      v_ok := not exists (select 1 from unnest(q.explicit_country_ids) x where not exists (select 1 from public.countries c where c.id = x))
        and cardinality(q.explicit_country_ids) = (select count(distinct x) from unnest(q.explicit_country_ids) x)
        and cardinality(v_unknown) = 0;
      if not v_ok then v_detail := 'Unknown, duplicated or unresolved countries.'; end if;
    when 'evidence_reliable' then
      v_ok := q.answer_type = 'attribute_rule' or (v_auth >= 1 and not exists (
        select 1 from unnest(q.explicit_country_ids) x
        where not exists (select 1 from public.question_evidence ev where ev.question_id = q.id and ev.deleted_at is null and ev.role = 'verification'
          and (ev.check_result = 'found' or ev.source_type = 'dataset')
          and ((ev.stance = 'supports' and x = any (ev.country_ids)) or (ev.stance = 'lists_all' and q.explicit_country_ids <@ ev.country_ids)))));
      if not v_ok then v_detail := 'Every answer needs supporting evidence and at least one authoritative source.'; end if;
    when 'provenance_valid' then
      v_ok := q.source_url ~ '^https://' and char_length(trim(q.source_name)) > 0
        and not exists (select 1 from public.question_evidence ev where ev.question_id = q.id and ev.deleted_at is null and ev.role = 'verification'
          and ev.source_type <> 'dataset' and ev.check_result in ('not_checked', 'not_found'));
      if not v_ok then v_detail := 'Every readable source must be checked by the server and confirm the excerpt and every listed country (sources that could not be read are ignored).'; end if;
    when 'no_contradictions' then
      v_ok := not exists (select 1 from public.question_evidence ev where ev.question_id = q.id and ev.deleted_at is null
        and ev.stance = 'contradicts' and not ev.contradiction_resolved);
      if not v_ok then v_detail := 'A source contradicts the answer set.'; end if;
    when 'not_duplicate' then
      select o.id into v_dup from public.questions o
      where o.id <> q.id and o.status::text not in ('discarded', 'rejected', 'duplicate', 'verification_failed', 'archived')
        and not (o.status::text = 'suspended' and public.research_banned_type(o.statement, o.definition))
        and ((q.topic_key is not null and o.topic_key = q.topic_key)
          or (o.category_id = q.category_id and cardinality(o.explicit_country_ids) > 0 and cardinality(q.explicit_country_ids) > 0
              and (select count(*) from unnest(o.explicit_country_ids) a where a = any (q.explicit_country_ids))::numeric
                  / greatest(1, (select count(distinct a) from unnest(o.explicit_country_ids || q.explicit_country_ids) a)) >= 0.9)
          or lower(o.statement) = lower(q.statement))
      limit 1;
      v_ok := v_dup is null;
      if not v_ok then v_detail := 'Same topic or near-identical answer set as question ' || v_dup; end if;
    when 'freshness_valid' then
      v_ok := q.freshness_class in ('static', 'stable', 'historical')
        or (q.data_reference_year is not null and q.update_interval_months is not null and q.data_reference_year >= extract(year from now())::int - 5);
      if not v_ok then v_detail := 'Dynamic questions need a recent data reference year and an update interval.'; end if;
    when 'playable_compatible' then
      v_ok := v_n >= 1 and not exists (select 1 from unnest(q.explicit_country_ids) x join public.countries c on c.id = x where not c.playable);
      if not v_ok then v_detail := 'Answers must be playable countries.'; end if;
    when 'engine_compatible' then
      v_ok := v_world or cardinality(v_conts) > 0;
      if not v_ok then v_detail := 'Usable in no mode (too few or too many matching countries).'; end if;
    when 'difficulty_valid' then
      v_ok := q.difficulty between 1 and 4;
    when 'elimination_impact' then
      v_ok := v_n >= 2 and v_n <= floor(v_playable * 0.6);
      if not v_ok then v_detail := format('%s matching countries: needs 2 to %s.', v_n, floor(v_playable * 0.6)); end if;
    when 'mode_eligibility' then
      v_ok := true;
      v_detail := format('World: %s; continents: %s', case when v_world then 'yes' else 'no' end, coalesce(array_to_string(v_conts, ', '), ''));
    when 'final_round_fit' then
      v_ok := (not q.final_world or (q.difficulty >= 3 and v_n >= 4))
        and (cardinality(q.final_continents) = 0 or (q.difficulty >= 3 and q.final_continents <@ v_final_ok));
      if not v_ok then v_detail := 'Final-round candidates must be hard or expert and match at least 4 countries in their scope.'; end if;
    end case;
    v_all := v_all and v_ok;
    v_res := v_res || jsonb_build_object(v_code, jsonb_build_object('passed', v_ok, 'detail', v_detail));
    insert into public.question_checks (question_id, revision, code, passed, detail)
    values (q.id, q.revision, v_code, v_ok, left(v_detail, 1000))
    on conflict (question_id, revision, code) do update set passed = excluded.passed, detail = excluded.detail, checked_at = now();
  end loop;

  update public.questions set world_eligible = v_world, eligible_continents = v_conts where id = q.id;

  -- Next state for questions still in research. Published, suspended, discarded and archived questions keep their status.
  if q.status::text in ('discovered', 'researching', 'needs_evidence', 'needs_clarification', 'verification_failed', 'duplicate', 'ready', 'draft') then
    v_status := case
      when v_all then 'ready'
      when not (v_res -> 'not_duplicate' ->> 'passed')::boolean then 'duplicate'
      when not (v_res -> 'evidence_reliable' ->> 'passed')::boolean or not (v_res -> 'provenance_valid' ->> 'passed')::boolean
        or not (v_res -> 'answer_set_complete' ->> 'passed')::boolean then 'needs_evidence'
      when not (v_res -> 'wording_clear' ->> 'passed')::boolean then 'needs_clarification'
      else 'verification_failed' end;
    execute 'update public.questions set status = $1::public.question_status, duplicate_of = $2, updated_at = now() where id = $3'
      using v_status, v_dup, q.id;
  end if;
  return jsonb_build_object('passed', v_all, 'revision', q.revision, 'checks', v_res, 'status', coalesce(v_status, q.status::text),
    'world_eligible', v_world, 'eligible_continents', to_jsonb(v_conts));
end $fn$;

create table if not exists public.research_blob (
  url text primary key,
  content text,
  fetched_at timestamptz default now()
);
alter table public.research_blob enable row level security;

create or replace function public.research_fetch_raw(p_url text)
returns integer language plpgsql security definer set search_path = public, extensions, pg_temp as $fn$
declare r record;
begin
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '30000');
  if exists (select 1 from public.research_blob where url = p_url) then return 0; end if;
  select * into r from extensions.http((('GET', p_url, array[extensions.http_header('User-Agent', 'Mozilla/5.0 (compatible; CountryZeroResearch/1.0)')], null, null)::extensions.http_request));
  if r.status <> 200 then return -r.status; end if;
  insert into public.research_blob(url, content) values (p_url, r.content);
  return length(r.content);
end $fn$;

revoke execute on function public.research_fetch_raw(text) from public, anon, authenticated;
