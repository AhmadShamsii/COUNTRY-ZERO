-- Kliminate: the count in a statement always matches the countries it eliminates (Ahmad, 2026-11-26).
-- Audit on 2026-11-26: all 474 rounds of the 61 saved, validated, published and archived challenges already showed
-- the right count in gameplay (statement_for_round), and all 690 published library questions carried the count of
-- their answer. These guards keep it that way. Both tables are insert-only (forbid_mutation), so insert checks cover them.

-- The number a statement shows ("Eliminate all 12 ..." -> 12), or null when it shows none.
create or replace function public.statement_count(s text)
returns int language sql immutable as $fn$
  select (substring(s from '^Eliminate (?:all|the) (\d+) '))::int
$fn$;

-- 1. A new question version names how many countries its answer has. A wrong or missing number is rewritten to the
--    real one (statement_with_count), in the statement and in its English translation; anything still wrong is refused.
create or replace function public.question_versions_count_guard()
returns trigger language plpgsql set search_path = public, pg_temp as $fn$
declare v_n int;
begin
  select count(distinct x) into v_n from unnest(new.matching_country_ids) x;
  if public.statement_count(new.statement) is distinct from v_n then
    new.statement := public.statement_with_count(new.statement, v_n);
  end if;
  if jsonb_typeof(new.statement_i18n) = 'object' and new.statement_i18n ? 'en'
     and public.statement_count(new.statement_i18n ->> 'en') is distinct from v_n then
    new.statement_i18n := new.statement_i18n || jsonb_build_object('en', public.statement_with_count(new.statement_i18n ->> 'en', v_n));
  end if;
  if public.statement_count(new.statement) is distinct from v_n then
    raise exception 'statement_count_mismatch: "%" must name % countries', new.statement, v_n using errcode = '23514';
  end if;
  return new;
end $fn$;

create or replace trigger question_versions_count_guard before insert on public.question_versions
  for each row execute function public.question_versions_count_guard();

-- 2. A new challenge round eliminates exactly the answers still on the map, and the statement players see
--    (statement_for_round) names that number. Otherwise the round, and so the challenge, is refused.
create or replace function public.challenge_rounds_count_guard()
returns trigger language plpgsql set search_path = public, pg_temp as $fn$
declare
  v_qv public.question_versions;
  v_expected text[];
  v_shown text;
begin
  select * into v_qv from public.question_versions where id = new.question_version_id;
  select coalesce(array_agg(distinct x order by x), '{}') into v_expected
  from unnest(new.active_before) x where x = any (v_qv.matching_country_ids);
  if v_expected is distinct from (select coalesce(array_agg(distinct x order by x), '{}') from unnest(new.eliminated_ids) x) then
    raise exception 'round_eliminations_mismatch: round % eliminates % countries but % of its answers are in play',
      new.round_no, cardinality(new.eliminated_ids), cardinality(v_expected) using errcode = '23514';
  end if;
  v_shown := public.statement_for_round(v_qv.statement, cardinality(new.eliminated_ids));
  if public.statement_count(v_shown) is distinct from cardinality(new.eliminated_ids)
     or (jsonb_typeof(v_qv.statement_i18n) = 'object' and v_qv.statement_i18n ? 'en'
         and public.statement_count(public.statement_i18n_for_round(v_qv.statement_i18n, cardinality(new.eliminated_ids)) ->> 'en')
             is distinct from cardinality(new.eliminated_ids)) then
    raise exception 'statement_count_mismatch: round % would show "%" but eliminates % countries',
      new.round_no, v_shown, cardinality(new.eliminated_ids) using errcode = '23514';
  end if;
  return new;
end $fn$;

create or replace trigger challenge_rounds_count_guard before insert on public.challenge_rounds
  for each row execute function public.challenge_rounds_count_guard();
