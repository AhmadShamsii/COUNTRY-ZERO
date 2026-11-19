-- Country Zero: game identity and question intelligence upgrade (2026-11-19).
--   * attempt_view reveals the hidden country once a game is over (win or loss) and reports how it ended.
--   * Question categories gain groups, descriptions, an enabled switch and ordering (data-driven taxonomy).
--   * Question lifecycle adds 'ai_discovered' and 'needs_investigation'; provenance, evidence, completeness and approval records.
--   * Discovery topics (ideas without answers) and an admin-only discovery workflow.
--   * Analytics: theme and audio events.
-- Backward compatible: no data is deleted; existing questions, versions, challenges and attempts are unchanged.

-- ------------------------------------------------------------------ attempt view: reveal after the game, end reason
create or replace function public.attempt_view(p_attempt_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_a public.attempts;
  v_c public.challenges;
  v_cur jsonb;
  v_hist jsonb;
  v_remaining jsonb;
  v_last_active text[];
  v_last_elim text[];
  v_final_sel text[];
  v_final_active text[];
  v_final_left text;
  v_end text;
begin
  select * into v_a from public.attempts where id = p_attempt_id and user_id = auth.uid();
  if v_a.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into v_c from public.challenges where id = v_a.challenge_id;

  if v_a.status = 'in_progress' then
    select jsonb_build_object('round_no', cr.round_no, 'statement', qv.statement, 'statement_i18n', qv.statement_i18n,
      'category_id', qv.category_id, 'difficulty', qv.difficulty, 'active_ids', to_jsonb(cr.active_before),
      'is_final', cr.round_no = v_a.round_count)
    into v_cur
    from public.challenge_rounds cr join public.question_versions qv on qv.id = cr.question_version_id
    where cr.challenge_id = v_a.challenge_id and cr.round_no = v_a.current_round;
  end if;

  -- Only rounds the player has submitted are described (their answers are already revealed).
  select coalesce(jsonb_agg(jsonb_build_object('round_no', ar.round_no, 'question_id', qv.question_id, 'statement', qv.statement, 'statement_i18n', qv.statement_i18n,
      'category_id', qv.category_id, 'difficulty', qv.difficulty, 'explanation', qv.explanation, 'explanation_i18n', qv.explanation_i18n,
      'source_name', qv.source_name, 'source_url', public.public_source_url(qv.source_url), 'reference_period', qv.reference_period,
      'selected', to_jsonb(ar.selected_ids), 'correct', to_jsonb(ar.correct_ids), 'missed', to_jsonb(ar.missed_ids),
      'incorrect', to_jsonb(ar.incorrect_ids), 'eliminated', to_jsonb(cr.eliminated_ids),
      'active_before_count', cardinality(cr.active_before),
      'remaining_count', cardinality(cr.active_before) - cardinality(cr.eliminated_ids),
      'points_lost', ar.points_lost, 'remaining_after', ar.remaining_after) order by ar.round_no), '[]')
  into v_hist
  from public.attempt_rounds ar
  join public.challenge_rounds cr on cr.challenge_id = v_a.challenge_id and cr.round_no = ar.round_no
  join public.question_versions qv on qv.id = cr.question_version_id
  where ar.attempt_id = v_a.id;

  if v_a.status <> 'in_progress' then
    select cr.active_before, cr.eliminated_ids into v_last_active, v_last_elim
    from public.challenge_rounds cr
    where cr.challenge_id = v_a.challenge_id
      and cr.round_no = (select max(round_no) from public.attempt_rounds where attempt_id = v_a.id);
    select to_jsonb(coalesce(array_agg(x order by x), '{}')) into v_remaining
    from unnest(v_last_active) x where not (x = any (v_last_elim));
    -- How the game ended, and (for a submitted final round) the one country the player left standing.
    select cr.active_before, ar.selected_ids into v_final_active, v_final_sel
    from public.attempt_rounds ar join public.challenge_rounds cr on cr.challenge_id = v_a.challenge_id and cr.round_no = ar.round_no
    where ar.attempt_id = v_a.id and ar.round_no = v_a.round_count;
    if v_final_active is not null then
      select x into v_final_left from unnest(v_final_active) x where not (x = any (v_final_sel)) limit 1;
    end if;
    v_end := case
      when v_a.status = 'won' then 'won'
      when v_a.mistakes_remaining = 0 then 'out_of_points'
      when v_final_left is not null then 'wrong_final_country'
      else 'lost' end;
  end if;

  return jsonb_build_object(
    'id', v_a.id, 'challenge_id', v_a.challenge_id, 'kind', v_a.kind, 'schedule_date', v_a.schedule_date, 'slot', v_a.slot,
    'mode', v_c.mode, 'continent', v_c.continent, 'initial_count', cardinality(v_c.initial_country_ids),
    'status', v_a.status, 'is_recovery', v_a.is_recovery, 'current_round', v_a.current_round, 'round_count', v_a.round_count,
    'starting_points', v_a.starting_points,
    'mistakes_remaining', v_a.mistakes_remaining, 'correct_count', v_a.correct_count, 'missed_count', v_a.missed_count,
    'incorrect_count', v_a.incorrect_count, 'score', v_a.score, 'started_at', v_a.started_at, 'finished_at', v_a.finished_at,
    'completion_ms', v_a.completion_ms, 'current', v_cur, 'history', v_hist,
    'remaining_ids', v_remaining,
    -- Revealed once the game is over, win or loss (never while it is in progress).
    'hidden_country_id', case when v_a.status <> 'in_progress' then v_c.hidden_country_id end,
    'end_reason', v_end,
    'final_country_id', v_final_left,
    'last_slot', coalesce(public.last_slot_of(v_a.schedule_date), 0),
    'server_now', now());
end $fn$;

