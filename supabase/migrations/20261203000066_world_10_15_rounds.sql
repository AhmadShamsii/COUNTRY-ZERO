-- 2026-12-03 follow-up (Ahmad): World puzzles have 10 to 15 rounds and caps 20 / 25 / 35 / 35 by tier. In World the cap
-- applies to the question's complete answer set, and rounds are split into tiers proportionally (40/30/20/10%, largest
-- remainder first, ties to the harder tier: 10 = 4/3/2/1, 12 = 5/4/2/1, 15 = 6/4/3/2). Continents are unchanged.
-- Mirrors src/lib/engine/config.ts. Idempotent.

update public.game_config set value = '15' where key = 'world_max_rounds' and value is distinct from '15'::jsonb;
update public.game_config set value = jsonb_set(value, '{world}', '[20, 25, 35, 35]'::jsonb)
where key = 'tier_caps' and value -> 'world' is distinct from '[20, 25, 35, 35]'::jsonb;

create or replace function public.round_tier_prop(p_i int, p_n int)
returns int language plpgsql immutable set search_path = public, pg_temp as $$
declare
  s int[] := array[4, 3, 2, 1];
  c int[] := array[0, 0, 0, 0];
  ord int[];
  v_left int;
  e int := 0;
  m int;
begin
  if p_i >= p_n - 1 then return 4; end if;
  for t in 1..4 loop c[t] := (s[t] * p_n) / 10; end loop;
  v_left := p_n - (c[1] + c[2] + c[3] + c[4]);
  select array_agg(t order by (s[t] * p_n) % 10 desc, t desc) into ord from generate_series(1, 4) t;
  for k in 1..v_left loop c[ord[((k - 1) % 4) + 1]] := c[ord[((k - 1) % 4) + 1]] + 1; end loop;
  if c[4] = 0 and p_n > 0 then
    c[4] := 1;
    m := greatest(c[1], c[2], c[3]);
    for t in 1..3 loop if c[t] = m then c[t] := c[t] - 1; exit; end if; end loop;
  end if;
  for t in 1..4 loop
    e := e + c[t];
    if p_i < e then return t; end if;
  end loop;
  return 4;
end $$;
revoke execute on function public.round_tier_prop(int, int) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.compute_challenge(p_mode game_mode, p_continent continent_group, p_hidden text, p_version_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    v_tier := case when p_mode = 'world' then public.round_tier_prop(i - 1, v_n) else public.round_tier(i - 1, v_n) end;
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
    if cardinality(v_elim) > v_cap
       or (p_mode = 'world' and (select count(*) from unnest(v_qv.matching_country_ids) x where x = any (v_pool)) > v_cap) then v_errors := v_errors || format('round_%s_tier_cap_exceeded', i); end if;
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
end $function$;
