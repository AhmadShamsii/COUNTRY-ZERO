-- Country Zero: the count in a statement matches the map (2026-11-22).
-- Library statements carry the world count ("Eliminate the 15 countries that were once republics of the Soviet Union").
-- In a continent game, or after earlier rounds, fewer of those countries are still on the map. attempt_view now shows
-- the number this round actually eliminates (challenge_rounds.eliminated_ids, the answers among active_before).

create or replace function public.statement_for_round(s text, n int)
returns text language sql immutable as $fn$
  select case
    when s is null or n is null or s !~ '^Eliminate (all|the) \d+ ' then s
    when n = 1 then regexp_replace(regexp_replace(s, '^Eliminate (all|the) \d+ ', 'Eliminate the 1 '), '^Eliminate the 1 countries ', 'Eliminate the 1 country ')
    when n = 2 then regexp_replace(s, '^Eliminate (all|the) \d+ ', 'Eliminate the 2 ')
    else regexp_replace(s, '^Eliminate (all|the) \d+ ', 'Eliminate \1 ' || n || ' ')
  end
$fn$;

create or replace function public.statement_i18n_for_round(j jsonb, n int)
returns jsonb language sql immutable as $fn$
  select case when jsonb_typeof(j) = 'object' and j ? 'en'
              then j || jsonb_build_object('en', public.statement_for_round(j ->> 'en', n)) else j end
$fn$;

create or replace function public.attempt_view(p_attempt_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $function$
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
    select jsonb_build_object('round_no', cr.round_no,
      'statement', public.statement_for_round(qv.statement, cardinality(cr.eliminated_ids)),
      'statement_i18n', public.statement_i18n_for_round(qv.statement_i18n, cardinality(cr.eliminated_ids)),
      'category_id', qv.category_id, 'difficulty', qv.difficulty, 'active_ids', to_jsonb(cr.active_before),
      'is_final', cr.round_no = v_a.round_count, 'glossary', public.question_glossary(qv.question_id, qv.statement))
    into v_cur
    from public.challenge_rounds cr join public.question_versions qv on qv.id = cr.question_version_id
    where cr.challenge_id = v_a.challenge_id and cr.round_no = v_a.current_round;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('round_no', ar.round_no, 'question_id', qv.question_id,
      'statement', public.statement_for_round(qv.statement, cardinality(cr.eliminated_ids)),
      'statement_i18n', public.statement_i18n_for_round(qv.statement_i18n, cardinality(cr.eliminated_ids)),
      'category_id', qv.category_id, 'difficulty', qv.difficulty, 'explanation', qv.explanation, 'explanation_i18n', qv.explanation_i18n,
      'source_name', qv.source_name, 'source_url', public.public_source_url(qv.source_url), 'reference_period', qv.reference_period,
      'selected', to_jsonb(ar.selected_ids), 'correct', to_jsonb(ar.correct_ids), 'missed', to_jsonb(ar.missed_ids),
      'incorrect', to_jsonb(ar.incorrect_ids), 'eliminated', to_jsonb(cr.eliminated_ids),
      'active_before_count', cardinality(cr.active_before),
      'remaining_count', cardinality(cr.active_before) - cardinality(cr.eliminated_ids),
      'points_lost', ar.points_lost, 'remaining_after', ar.remaining_after,
      'glossary', public.question_glossary(qv.question_id, qv.statement)) order by ar.round_no), '[]')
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
    'hidden_country_id', case when v_a.status <> 'in_progress' then v_c.hidden_country_id end,
    'end_reason', v_end,
    'final_country_id', v_final_left,
    'last_slot', coalesce(public.last_slot_of(v_a.schedule_date), 0),
    'server_now', now());
end $function$;
