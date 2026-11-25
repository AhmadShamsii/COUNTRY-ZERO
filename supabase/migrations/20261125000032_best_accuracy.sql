-- Profile shows best accuracy (finished games, same formula as the results card) instead of best score.
create or replace function public.get_my_stats()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_streak int := 0;
  v_d date := public.player_today(v_user);
begin
  if not exists (select 1 from public.attempts where user_id = v_user and kind = 'daily' and schedule_date = v_d and status = 'won') then v_d := v_d - 1; end if;
  while exists (select 1 from public.attempts where user_id = v_user and kind = 'daily' and schedule_date = v_d and status = 'won') loop
    v_streak := v_streak + 1;
    v_d := v_d - 1;
  end loop;
  return (select jsonb_build_object('played', count(*), 'won', count(*) filter (where status = 'won'), 'lost', count(*) filter (where status = 'lost'),
    'best_score', max(score),
    'best_accuracy', round(100 * max(case when status = 'in_progress' then null when correct_count + missed_count + incorrect_count = 0 then 1
      else correct_count::numeric / (correct_count + missed_count + incorrect_count) end))::int, 'average_score', round(avg(score) filter (where status <> 'in_progress'), 1), 'streak', v_streak,
    'perfect_games', count(*) filter (where status = 'won' and score = starting_points),
    'continent_played', count(*) filter (where kind = 'continent' and status <> 'in_progress'))
    from public.attempts where user_id = v_user);
end $fn$;
