-- Ahmad 2026-12-14:
-- * Daily and Weekly leaderboards show once 10 players have played (was 20). Each list shows at most 10 players
--   (the player's own rank is still given below the list when they are not in the top 10).
-- * "You got further than X% of players" shows once 10 players have finished the puzzle (same setting).
-- * Permanent badges for finishing 1st, 2nd or 3rd on a Weekly leaderboard. Awarded after the week has ended
--   everywhere (Monday 14:00 UTC), only for weeks whose board was shown (10+ players). Ties share a place, like
--   on the board. Each placement is kept in public.weekly_podiums; the badge stays once earned.
-- Idempotent.

update public.game_config set value = '10'::jsonb,
  description = 'Leaderboards and "further than X%" stay hidden until this many players have played'
where key = 'leaderboard_min_players';
insert into public.game_config (key, value, is_public, description) values ('leaderboard_min_players', '10'::jsonb, true, 'Leaderboards and "further than X%" stay hidden until this many players have played')
on conflict (key) do nothing;

-- ------------------------------------------------------------------ leaderboard: top 10 only
do $$
declare
  v_def text := pg_get_functiondef('public.get_leaderboard(text, date)'::regprocedure);
  v_old text := 'order by rnk, display_name limit 50) r';
  v_new text := 'order by rnk, display_name limit 10) r';
begin
  if position(v_new in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception 'get_leaderboard: limit not found'; end if;
  execute replace(v_def, v_old, v_new);
end $$;

-- ------------------------------------------------------------------ weekly podium badges
alter table public.achievements drop constraint if exists achievements_category_check;
alter table public.achievements add constraint achievements_category_check
  check (category in ('world', 'continents', 'skill', 'consistency', 'milestone', 'leaderboard'));

insert into public.achievements (id, category, rarity, metric, target, xp, sort) values
  ('weekly_champion',  'leaderboard', 'legendary', 'weekly_first',  1, 100, 600),
  ('weekly_runner_up', 'leaderboard', 'epic',      'weekly_second', 1,  50, 610),
  ('weekly_third',     'leaderboard', 'rare',      'weekly_third',  1,  25, 620)
on conflict (id) do update set category = excluded.category, rarity = excluded.rarity, metric = excluded.metric,
  target = excluded.target, xp = excluded.xp, sort = excluded.sort;

-- One row per player per podium place per week. Internal: players see it only through their badges.
create table if not exists public.weekly_podiums (
  week_start date not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  place int not null check (place between 1 and 3),
  wins int not null,
  accuracy int not null,
  players int not null,
  awarded_at timestamptz not null default now(),
  primary key (week_start, user_id)
);
alter table public.weekly_podiums enable row level security;
revoke all on public.weekly_podiums from public, anon, authenticated;

-- Weeks already decided (with or without a podium), so each week is judged once.
create table if not exists public.weekly_podium_weeks (
  week_start date primary key,
  players int not null,
  decided_at timestamptz not null default now()
);
alter table public.weekly_podium_weeks enable row level security;
revoke all on public.weekly_podium_weeks from public, anon, authenticated;

-- Metrics: podium counts per place.
do $$
declare
  v_def text := pg_get_functiondef('public.achievement_metrics(uuid)'::regprocedure);
  v_old text := $q$'streak', public.player_streak(p_user)$q$;
  v_new text := $q$'streak', public.player_streak(p_user),
    'weekly_first', (select count(*) from public.weekly_podiums w where w.user_id = p_user and w.place = 1),
    'weekly_second', (select count(*) from public.weekly_podiums w where w.user_id = p_user and w.place = 2),
    'weekly_third', (select count(*) from public.weekly_podiums w where w.user_id = p_user and w.place = 3)$q$;
begin
  if position('weekly_first' in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception 'achievement_metrics: streak entry not found'; end if;
  execute replace(v_def, v_old, v_new);
end $$;

-- Decides every finished week since the badges launched (2026-12-07 week on) that is not decided yet, using the
-- same ranking as get_leaderboard (wins, then accuracy; equal = same place). A week counts as finished on
-- Monday 14:00 UTC, when Sunday is over in every time zone. Returns the number of podium places awarded.
create or replace function public.award_weekly_podiums()
returns int language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_week date;
  v_players int;
  v_min int := public.cfg_int('leaderboard_min_players', 10);
  v_n int := 0;
  v_k int;
  v_user uuid;
begin
  for v_week in
    select g::date from generate_series(date '2026-12-07', (now() at time zone 'utc')::date, interval '7 days') g
    where (g::date + 7)::timestamp + interval '14 hours' <= (now() at time zone 'utc')
      and not exists (select 1 from public.weekly_podium_weeks d where d.week_start = g::date)
  loop
    select count(distinct a.user_id) into v_players from public.attempts a
    where a.kind = 'daily' and a.schedule_date between v_week and v_week + 6 and a.status <> 'in_progress' and not a.is_recovery;
    if v_players >= v_min then
      insert into public.weekly_podiums (week_start, user_id, place, wins, accuracy, players)
      select v_week, r.user_id, r.rnk, r.wins, round(coalesce(r.acc, 0))::int, v_players
      from (
        select t.*, rank() over (order by t.wins desc, coalesce(t.acc, 0) desc)::int as rnk
        from (
          select a.user_id, count(*) filter (where a.status = 'won')::int as wins,
                 100.0 * sum(a.correct_count) / nullif(sum(a.correct_count + a.missed_count + a.incorrect_count), 0) as acc
          from public.attempts a
          where a.kind = 'daily' and a.schedule_date between v_week and v_week + 6 and a.status <> 'in_progress' and not a.is_recovery
          group by a.user_id
        ) t join public.profiles p on p.user_id = t.user_id
      ) r
      where r.rnk <= 3
      on conflict (week_start, user_id) do nothing;
      get diagnostics v_k = row_count;
      v_n := v_n + v_k;
    end if;
    insert into public.weekly_podium_weeks (week_start, players) values (v_week, v_players) on conflict do nothing;
    -- Grant the badges now (unseen, so the unlock popup shows on the player's next visit).
    for v_user in select w.user_id from public.weekly_podiums w where w.week_start = v_week loop
      perform public.evaluate_achievements(v_user, null, false);
    end loop;
  end loop;
  return v_n;
end $fn$;
revoke all on function public.award_weekly_podiums() from public, anon, authenticated;

-- Weekly at Monday 14:00 UTC (pg_cron, enabled by migration 084).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'kliminate-weekly-podium';
    perform cron.schedule('kliminate-weekly-podium', '0 14 * * 1', 'select public.award_weekly_podiums()');
  end if;
end $$;

-- Last week (7-13 Dec) has ended: decide it now.
select public.award_weekly_podiums();
