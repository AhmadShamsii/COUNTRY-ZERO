-- 2026-11-26 (P2 item 11): weekly streak freeze. A single missed day is forgiven once per week (Mon-Sun),
-- so one day off doesn't reset the daily streak. get_my_stats also returns freeze_available for this week.
-- Guest streaks already move on sign-up: claim_guest_progress moves the attempts the streak is computed from.
create or replace function public.get_my_stats()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_streak int := 0;
  v_d date := public.player_today(v_user);
  v_frozen date[] := '{}';
begin
  if not exists (select 1 from public.attempts where user_id = v_user and kind = 'daily' and schedule_date = v_d and status = 'won') then v_d := v_d - 1; end if;
  loop
    if exists (select 1 from public.attempts where user_id = v_user and kind = 'daily' and schedule_date = v_d and status = 'won') then
      v_streak := v_streak + 1;
    elsif not (date_trunc('week', v_d)::date = any (v_frozen))
      and exists (select 1 from public.attempts where user_id = v_user and kind = 'daily' and schedule_date = v_d - 1 and status = 'won') then
      -- Streak freeze: one missed day per week (Monday to Sunday) is forgiven. It doesn't add to the count.
      v_frozen := v_frozen || date_trunc('week', v_d)::date;
    else
      exit;
    end if;
    v_d := v_d - 1;
  end loop;
  return (select jsonb_build_object('played', count(*), 'won', count(*) filter (where status = 'won'), 'lost', count(*) filter (where status = 'lost'),
    'best_score', max(score),
    'best_accuracy', round(100 * max(case when status = 'in_progress' then null when correct_count + missed_count + incorrect_count = 0 then 1
      else correct_count::numeric / (correct_count + missed_count + incorrect_count) end))::int, 'average_score', round(avg(score) filter (where status <> 'in_progress'), 1), 'streak', v_streak,
    'freeze_available', not (date_trunc('week', public.player_today(v_user))::date = any (v_frozen)),
    'perfect_games', count(*) filter (where status = 'won' and score = starting_points),
    'continent_played', count(*) filter (where kind = 'continent' and status <> 'in_progress'))
    from public.attempts where user_id = v_user);
end $fn$;
