-- 2026-12 rework, phase 1: generator tier rules mirrored on the server (src/lib/engine/config.ts is the source).
--  * Round counts: World 10 to 12, Continents 5 to 7.
--  * Tier by round position, from the round's midpoint (i + 0.5) / n: first 40% tier 1, next 30% tier 2, next 20%
--    tier 3, last 10% (always including the final round) tier 4.
--  * A round may only use the difficulties its tier allows: tier 1 easy or medium, tier 2 medium or easy, tier 3 hard
--    or medium, tier 4 extra hard or hard. Difficulty never drops by more than one level.
--  * Caps by tier, counted against the countries still in play: Continents 8/12/15/20, World 15/20/25/30.
--  * Only allowed categories; numeric-rule questions are refused while a country in play is within 5% of the cutoff.
-- Nothing is relaxed: a challenge that breaks a rule is refused with the rule's code.

insert into public.game_config (key, value, is_public, description) values
  ('tier_caps', '{"world": [15, 20, 25, 30], "continent": [8, 12, 15, 20]}', false, 'Most countries a round may eliminate, by tier'),
  ('tier_difficulties', '[[1, 2], [1, 2], [2, 3], [3, 4]]', false, 'Question difficulties each tier may use'),
  ('allowed_categories', '["flags", "capitals", "country_names", "globe_lines", "borders", "waters_mountains", "government_history", "everyday_life", "alliances", "sports_fame", "size_bands", "geography", "organizations", "economy"]', false, 'Categories challenges may use'),
  ('borderline_share', '0.05', false, 'Numeric questions are refused while a country in play is this close to the cutoff')
on conflict (key) do update set value = excluded.value, description = excluded.description;
update public.game_config set value = '10' where key = 'world_min_rounds';
update public.game_config set value = '12' where key = 'world_max_rounds';
update public.game_config set value = '5' where key = 'continent_min_rounds';
update public.game_config set value = '7' where key = 'continent_max_rounds';

-- Tier of round p_i (0-based) out of p_n rounds.
create or replace function public.round_tier(p_i int, p_n int)
returns int language sql immutable set search_path = public, pg_temp as $fn$
  select case
    when p_i >= p_n - 1 then 4
    when (p_i + 0.5) / p_n < 0.4 then 1
    when (p_i + 0.5) / p_n < 0.7 then 2
    when (p_i + 0.5) / p_n < 0.9 then 3
    else 4 end
$fn$;

-- Countries whose value is within the borderline share of a numeric rule's cutoff (empty for other questions).
create or replace function public.question_borderline(p_version uuid)
returns text[] language sql stable security definer set search_path = public, pg_temp as $fn$
  with r as (
    select v.rule ->> 'attribute' as attr, (v.rule ->> 'value')::numeric as c1,
      case when v.rule ->> 'operator' = 'between' then (v.rule ->> 'value2')::numeric end as c2,
      coalesce((select (value #>> '{}')::numeric from public.game_config where key = 'borderline_share'), 0.05) as share
    from public.question_versions v
    where v.id = p_version and v.rule is not null and v.rule ->> 'operator' in ('gt', 'gte', 'lt', 'lte', 'between')
      and jsonb_typeof(v.rule -> 'value') = 'number'
  )
  select coalesce(array_agg(f.country_id order by f.country_id), '{}')
  from r join public.country_facts f on f.attribute_id = r.attr and f.value_num is not null
  where abs(f.value_num - r.c1) <= r.share * abs(r.c1)
     or (r.c2 is not null and abs(f.value_num - r.c2) <= r.share * abs(r.c2))
$fn$;

create or replace function public.compute_challenge(p_mode public.game_mode, p_continent public.continent_group, p_hidden text, p_version_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_pool text[];
  v_active text[];
  v_errors text[] := '{}';
  v_rounds jsonb := '[]';
  v_qv public.question_versions;
  v_q public.questions;
  v_elim text[];
  v_fams text[] := '{}';
  v_prev int;
  v_n int := cardinality(p_version_ids);
  v_min int;
  v_max int;
  v_tier int;
  v_allowed int[];
  v_cap int;
  i int;
  v_never jsonb := coalesce((select value from public.game_config where key = 'never_hidden'), '["ISR"]');
  v_caps jsonb := coalesce((select value -> p_mode::text from public.game_config where key = 'tier_caps'),
    case when p_mode = 'world' then '[15, 20, 25, 30]' else '[8, 12, 15, 20]' end::jsonb);
  v_tdiff jsonb := coalesce((select value from public.game_config where key = 'tier_difficulties'), '[[1, 2], [1, 2], [2, 3], [3, 4]]');
  v_cats jsonb := coalesce((select value from public.game_config where key = 'allowed_categories'), '[]');
begin
  if (p_mode = 'world') <> (p_continent is null) then return jsonb_build_object('ok', false, 'errors', jsonb_build_array('continent_mode_mismatch')); end if;
  select coalesce(array_agg(id order by id), '{}') into v_pool from public.countries
  where playable and (p_mode = 'world' or continent = p_continent);
  v_active := v_pool;
  if not (p_hidden = any (v_pool)) then v_errors := array_append(v_errors, 'hidden_not_playable_in_pool'); end if;
  if v_never ? p_hidden then v_errors := array_append(v_errors, 'hidden_forbidden'); end if;
  v_min := public.cfg_int(p_mode::text || '_min_rounds', case when p_mode = 'world' then 10 else 5 end);
  v_max := public.cfg_int(p_mode::text || '_max_rounds', case when p_mode = 'world' then 12 else 7 end);
  if v_n < v_min or v_n > v_max then v_errors := array_append(v_errors, 'round_count_out_of_range'); end if;

  for i in 1..coalesce(v_n, 0) loop
    select * into v_qv from public.question_versions where id = p_version_ids[i];
    if v_qv.id is null then v_errors := v_errors || format('round_%s_question_missing', i); continue; end if;
    select * into v_q from public.questions where id = v_qv.question_id;
    if v_q.status <> 'published' or v_q.current_version <> v_qv.version then v_errors := v_errors || format('round_%s_question_not_current_published', i); end if;
    if v_qv.leakage_risk = 'high' then v_errors := v_errors || format('round_%s_leakage_high', i); end if;
    if v_qv.family = any (v_fams) then v_errors := v_errors || format('round_%s_family_repeated', i); end if;
    if not (v_cats ? v_qv.category_id) then v_errors := v_errors || format('round_%s_category_not_allowed', i); end if;
    v_fams := v_fams || v_qv.family;
    v_tier := public.round_tier(i - 1, v_n);
    v_allowed := (select array_agg(x::int) from jsonb_array_elements_text(v_tdiff -> (v_tier - 1)) x);
    if not (v_qv.difficulty = any (v_allowed)) then
      v_errors := v_errors || format(case when v_qv.difficulty > (select max(x) from unnest(v_allowed) x) then 'round_%s_tier_too_hard' else 'round_%s_tier_too_easy' end, i);
    end if;
    if v_prev is not null and v_qv.difficulty < v_prev - 1 then v_errors := v_errors || format('round_%s_difficulty_drops_too_much', i); end if;
    v_prev := v_qv.difficulty;
    if v_qv.unknown_country_ids && v_active then v_errors := v_errors || format('round_%s_missing_data_in_pool', i); end if;
    if public.question_borderline(v_qv.id) && v_active then v_errors := v_errors || format('round_%s_borderline_value', i); end if;
    select coalesce(array_agg(x order by x), '{}') into v_elim from unnest(v_active) x where x = any (v_qv.matching_country_ids);
    if cardinality(v_elim) = 0 then v_errors := v_errors || format('round_%s_eliminates_zero', i); end if;
    if p_hidden = any (v_elim) then v_errors := v_errors || format('round_%s_eliminates_hidden', i); end if;
    v_cap := (v_caps ->> (v_tier - 1))::int;
    if cardinality(v_elim) > v_cap then v_errors := v_errors || format('round_%s_tier_cap_exceeded', i); end if;
    if i = v_n then
      if cardinality(v_active) < public.cfg_int('final_pool_min', 5) then v_errors := array_append(v_errors, 'final_pool_too_small'); end if;
      if cardinality(v_active) > public.cfg_int('final_pool_max', 8) then v_errors := array_append(v_errors, 'final_pool_too_large'); end if;
    end if;
    v_rounds := v_rounds || jsonb_build_object('round_no', i, 'question_version_id', v_qv.id, 'active_before', to_jsonb(v_active), 'eliminated', to_jsonb(v_elim));
    select coalesce(array_agg(x order by x), '{}') into v_active from unnest(v_active) x where not (x = any (v_elim));
  end loop;

  if not (cardinality(v_active) = 1 and v_active[1] = p_hidden) then v_errors := array_append(v_errors, 'final_not_single_hidden'); end if;
  if exists (select 1 from jsonb_array_elements_text(v_never) n where n = any (v_pool) and n = any (v_active)) then
    v_errors := array_append(v_errors, 'never_hidden_not_eliminated');
  end if;
  return jsonb_build_object('ok', cardinality(v_errors) = 0, 'errors', to_jsonb(v_errors), 'rounds', v_rounds, 'pool', to_jsonb(v_pool));
end $$;

-- The admin generator's pool now carries the borderline countries of numeric-rule questions.
create or replace function public.admin_generator_pool()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
begin
  perform public.require_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'versionId', v.id, 'questionId', v.question_id, 'statement', v.statement, 'category', v.category_id, 'group', coalesce(c.group_id, v.category_id),
      'difficulty', v.difficulty, 'family', v.family, 'leakageRisk', v.leakage_risk, 'sourceQuality', v.source_quality,
      'interest', q.interest, 'worldEligible', q.world_eligible, 'continents', to_jsonb(q.eligible_continents),
      'finalWorld', q.final_world, 'finalContinents', to_jsonb(q.final_continents),
      'matching', to_jsonb(v.matching_country_ids), 'unknown', to_jsonb(v.unknown_country_ids),
      'borderline', to_jsonb(public.question_borderline(v.id)),
      'usage', (select count(*) from public.challenge_rounds cr join public.question_versions v2 on v2.id = cr.question_version_id where v2.question_id = v.question_id),
      'reports', (select count(*) from public.question_reports r where r.question_id = v.question_id and r.status in ('pending_review', 'needs_investigation'))))
    from public.question_versions v join public.questions q on q.id = v.question_id
    left join public.question_categories c on c.id = v.category_id
    left join public.question_category_groups g on g.id = c.group_id
    where q.status::text = 'published' and v.version = q.current_version and q.freshness_status <> 'outdated'
      and coalesce(c.enabled, true) and coalesce(g.enabled, true)), '[]');
end $fn$;

revoke execute on function public.round_tier(int, int), public.question_borderline(uuid) from public, anon, authenticated;
