-- 092 (Ahmad 2026-12-16): "Practice this puzzle". After finishing a puzzle (won or lost), a player can replay it as
-- often as they like. The replay runs in the browser and is never saved, so it can't count toward stats,
-- leaderboards, streaks, badges or the home page. This returns the whole puzzle (every round and its answer),
-- but only to the player who owns the finished attempt, so nobody can see a puzzle before playing it.
create or replace function public.get_practice_puzzle(p_attempt_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
  v_a public.attempts;
  v_c public.challenges;
begin
  select * into v_a from public.attempts where id = p_attempt_id and user_id = v_user;
  if v_a.id is null then raise exception 'not_found'; end if;
  if v_a.status = 'in_progress' then raise exception 'attempt_not_finished'; end if;
  select * into v_c from public.challenges where id = v_a.challenge_id;
  if v_c.id is null or v_c.retired_at is not null then raise exception 'puzzle_retired'; end if;
  return jsonb_build_object(
    'attempt_id', v_a.id, 'challenge_id', v_c.id, 'mode', v_c.mode, 'continent', v_c.continent,
    'schedule_date', v_a.schedule_date, 'puzzle_no', public.puzzle_number(v_a.schedule_date),
    'starting_points', v_a.starting_points, 'round_count', v_c.round_count,
    'initial_ids', to_jsonb(v_c.initial_country_ids), 'hidden_country_id', v_c.hidden_country_id,
    'rounds', (select coalesce(jsonb_agg(jsonb_build_object(
        'round_no', cr.round_no, 'question_id', qv.question_id,
        'statement', public.statement_for_round(qv.statement, cardinality(cr.eliminated_ids)),
        'statement_i18n', public.statement_i18n_for_round(qv.statement_i18n, cardinality(cr.eliminated_ids)),
        'category_id', qv.category_id, 'difficulty', qv.difficulty, 'explanation', qv.explanation, 'explanation_i18n', qv.explanation_i18n,
        'source_name', qv.source_name, 'source_url', public.public_source_url(qv.source_url), 'reference_period', qv.reference_period,
        'active_before', to_jsonb(cr.active_before), 'eliminated', to_jsonb(cr.eliminated_ids),
        'glossary', public.question_glossary(qv.question_id, qv.statement)) order by cr.round_no), '[]')
      from public.challenge_rounds cr join public.question_versions qv on qv.id = cr.question_version_id
      where cr.challenge_id = v_c.id));
end $$;
revoke all on function public.get_practice_puzzle(uuid) from public, anon;
grant execute on function public.get_practice_puzzle(uuid) to authenticated;
