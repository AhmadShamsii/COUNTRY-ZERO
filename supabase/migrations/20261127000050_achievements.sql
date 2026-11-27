-- 2026-11-27: achievements, badges and a richer player profile.
--
-- * public.achievements holds the definitions (one metric + target each). Names, descriptions and badge art
--   live in the app (i18n + SVG), keyed by id. New badges, seasonal sets or XP need only new rows/columns.
-- * public.player_achievements holds unlocks: one row per player and badge (primary key = no duplicates),
--   never updated or deleted by players. unlocked_at is the unlock date; seen_at drives the unlock popup.
-- * Unlocks are computed only on the server, from finished attempts (written by submit_round), by an
--   AFTER UPDATE trigger on attempts. Gameplay, scoring and points are untouched: the trigger only reads
--   attempts, and any failure in it is swallowed so it can never block a submitted round.
-- * Guests are anonymous auth users, so they earn badges like anyone. When claim_guest_progress moves a
--   guest's attempts to the new account, the guest's badges (with their original dates) move too.

-- ------------------------------------------------------------------ definitions
create table if not exists public.achievements (
  id text primary key check (id ~ '^[a-z0-9_]{2,40}$'),
  category text not null check (category in ('world', 'continents', 'skill', 'consistency', 'milestone')),
  rarity text not null check (rarity in ('common', 'rare', 'epic', 'legendary')),
  metric text not null,
  target int not null check (target >= 1),
  xp int not null default 0 check (xp >= 0),
  sort int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.achievements enable row level security;
drop policy if exists achievements_read on public.achievements;
create policy achievements_read on public.achievements for select to anon, authenticated using (active);
revoke all on public.achievements from anon, authenticated;
grant select on public.achievements to anon, authenticated;

insert into public.achievements (id, category, rarity, metric, target, xp, sort) values
  -- Overall milestones
  ('first_victory',              'milestone',   'common',    'wins',               1,  10, 100),
  ('wins_10',                    'milestone',   'rare',      'wins',              10,  25, 110),
  ('wins_50',                    'milestone',   'epic',      'wins',              50,  50, 120),
  ('wins_100',                   'milestone',   'legendary', 'wins',             100, 100, 130),
  ('games_25',                   'milestone',   'common',    'games',             25,  10, 140),
  ('games_100',                  'milestone',   'rare',      'games',            100,  25, 150),
  -- World Mode
  ('world_first',                'world',       'common',    'world_wins',         1,  10, 200),
  ('world_conqueror',            'world',       'rare',      'world_wins',        10,  25, 210),
  ('world_veteran',              'world',       'epic',      'world_games',       50,  50, 220),
  ('world_legend',               'world',       'legendary', 'world_wins',       100, 100, 230),
  ('triple_triumph',             'world',       'epic',      'triple_days',        1,  50, 240),
  ('triple_crown',               'world',       'legendary', 'triple_days',        7, 100, 250),
  -- Continents Mode
  ('asia_conqueror',             'continents',  'common',    'wins_asia',          1,  10, 300),
  ('europe_conqueror',           'continents',  'common',    'wins_europe',        1,  10, 310),
  ('africa_conqueror',           'continents',  'common',    'wins_africa',        1,  10, 320),
  ('americas_oceania_conqueror', 'continents',  'common',    'wins_americas_oceania', 1, 10, 330),
  ('continental_explorer',       'continents',  'rare',      'regions_won',        4,  25, 340),
  ('asia_master',                'continents',  'epic',      'wins_asia',         10,  50, 350),
  ('europe_master',              'continents',  'epic',      'wins_europe',       10,  50, 360),
  ('africa_master',              'continents',  'epic',      'wins_africa',       10,  50, 370),
  ('americas_oceania_master',    'continents',  'epic',      'wins_americas_oceania', 10, 50, 380),
  ('continental_champion',       'continents',  'legendary', 'continent_wins',    50, 100, 390),
  -- Skill
  ('perfect_survivor',           'skill',       'rare',      'perfect_wins',       1,  25, 400),
  ('flawless_five',              'skill',       'epic',      'perfect_wins',       5,  50, 410),
  ('perfect_planet',             'skill',       'epic',      'perfect_world_wins', 1,  50, 420),
  ('narrow_escape',              'skill',       'common',    'close_wins',         1,  10, 430),
  ('last_stand',                 'skill',       'epic',      'last_stand_wins',    1,  50, 440),
  ('on_a_roll',                  'skill',       'common',    'best_win_run',       3,  10, 450),
  ('unstoppable',                'skill',       'rare',      'best_win_run',       5,  25, 460),
  ('juggernaut',                 'skill',       'epic',      'best_win_run',      10,  50, 470),
  ('invincible',                 'skill',       'legendary', 'best_win_run',      25, 100, 480),
  -- Consistency
  ('daily_visitor',              'consistency', 'common',    'days_played',        3,  10, 500),
  ('regular',                    'consistency', 'rare',      'days_played',       14,  25, 510),
  ('dedicated_player',           'consistency', 'epic',      'days_played',       30,  50, 520),
  ('devoted',                    'consistency', 'legendary', 'days_played',      100, 100, 530),
  ('warming_up',                 'consistency', 'common',    'streak',             3,  10, 540),
  ('week_warrior',               'consistency', 'rare',      'streak',             7,  25, 550),
  ('month_master',               'consistency', 'epic',      'streak',            30,  50, 560),
  ('unbreakable',                'consistency', 'legendary', 'streak',           100, 100, 570)
on conflict (id) do update set category = excluded.category, rarity = excluded.rarity, metric = excluded.metric,
  target = excluded.target, xp = excluded.xp, sort = excluded.sort;

-- ------------------------------------------------------------------ unlocks
create table if not exists public.player_achievements (
  user_id uuid not null references auth.users (id) on delete cascade,
  achievement_id text not null references public.achievements (id),
  unlocked_at timestamptz not null default now(),
  -- The finished game that unlocked it (null for unlocks granted when this feature launched).
  attempt_id uuid references public.attempts (id) on delete set null,
  seen_at timestamptz,
  primary key (user_id, achievement_id)
);
alter table public.player_achievements enable row level security;
drop policy if exists player_achievements_select_own on public.player_achievements;
create policy player_achievements_select_own on public.player_achievements for select to authenticated using (user_id = auth.uid());
revoke all on public.player_achievements from anon, authenticated;
grant select on public.player_achievements to authenticated;

alter table public.profiles add column if not exists featured_achievement text references public.achievements (id);

-- Player's country, shown on the profile. Detected once from the request's country (Cloudflare) for guests and
-- accounts alike, then editable on the profile. Any entry of public.countries (ISO3 id, or ISO2 on input).
alter table public.profiles add column if not exists country text references public.countries (id);

create or replace function public.set_my_country(p_country text, p_auto boolean default false)
returns text language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_id text;
begin
  if p_country is null then
    if p_auto then return null; end if;
    update public.profiles set country = null where user_id = v_user;
    return null;
  end if;
  select id into v_id from public.countries where id = upper(p_country) or (length(p_country) = 2 and iso2 = upper(p_country)) order by playable desc limit 1;
  if v_id is null then raise exception 'invalid_country'; end if;
  -- Auto-detection only fills an empty field; it never overrides the player's own choice.
  update public.profiles set country = v_id where user_id = v_user and (not p_auto or country is null);
  return (select country from public.profiles where user_id = v_user);
end $fn$;
revoke all on function public.set_my_country(text, boolean) from public, anon;
grant execute on function public.set_my_country(text, boolean) to authenticated;

-- ------------------------------------------------------------------ server-side metrics
-- Current daily streak (same rule as get_my_stats, including the weekly freeze), for any player.
create or replace function public.player_streak(p_user uuid)
returns int language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_streak int := 0;
  v_d date := public.player_today(p_user);
  v_frozen date[] := '{}';
begin
  if not exists (select 1 from public.attempts where user_id = p_user and kind = 'daily' and schedule_date = v_d and status = 'won') then v_d := v_d - 1; end if;
  loop
    if exists (select 1 from public.attempts where user_id = p_user and kind = 'daily' and schedule_date = v_d and status = 'won') then
      v_streak := v_streak + 1;
    elsif not (date_trunc('week', v_d)::date = any (v_frozen))
      and exists (select 1 from public.attempts where user_id = p_user and kind = 'daily' and schedule_date = v_d - 1 and status = 'won') then
      v_frozen := v_frozen || date_trunc('week', v_d)::date;
    else
      exit;
    end if;
    v_d := v_d - 1;
  end loop;
  return v_streak;
end $fn$;

-- Every achievement metric for one player, computed from finished attempts only.
create or replace function public.achievement_metrics(p_user uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $fn$
  with a as (
    select x.id, x.kind, x.status, x.score, x.starting_points, x.schedule_date, x.slot, x.finished_at,
           c.mode::text as mode, c.continent::text as continent
    from public.attempts x join public.challenges c on c.id = x.challenge_id
    where x.user_id = p_user and x.status <> 'in_progress'
  ), runs as (
    select count(*) as n
    from (select status, row_number() over (order by finished_at, id) - row_number() over (partition by status order by finished_at, id) as g from a) r
    where status = 'won' group by g
  )
  select jsonb_build_object(
    'games', count(*),
    'wins', count(*) filter (where status = 'won'),
    'world_games', count(*) filter (where mode = 'world'),
    'world_wins', count(*) filter (where mode = 'world' and status = 'won'),
    'continent_wins', count(*) filter (where mode = 'continent' and status = 'won'),
    'wins_asia', count(*) filter (where mode = 'continent' and continent = 'asia' and status = 'won'),
    'wins_europe', count(*) filter (where mode = 'continent' and continent = 'europe' and status = 'won'),
    'wins_africa', count(*) filter (where mode = 'continent' and continent = 'africa' and status = 'won'),
    'wins_americas_oceania', count(*) filter (where mode = 'continent' and continent = 'americas_oceania' and status = 'won'),
    'regions_won', count(distinct continent) filter (where mode = 'continent' and status = 'won'),
    'perfect_wins', count(*) filter (where status = 'won' and score = starting_points),
    'perfect_world_wins', count(*) filter (where status = 'won' and score = starting_points and mode = 'world'),
    'close_wins', count(*) filter (where status = 'won' and score <= 5),
    'last_stand_wins', count(*) filter (where status = 'won' and score = 1),
    'best_win_run', coalesce((select max(n) from runs), 0),
    'triple_days', (select count(*) from (select schedule_date from a where kind = 'daily' and status = 'won' group by schedule_date having count(distinct slot) >= 3) t),
    'days_played', count(distinct (finished_at at time zone public.player_timezone(p_user))::date),
    'streak', public.player_streak(p_user)
  ) from a
$fn$;

-- Grants every achievement whose target the player has reached. Idempotent: existing unlocks are kept as they are.
create or replace function public.evaluate_achievements(p_user uuid, p_attempt uuid default null, p_seen boolean default false)
returns int language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_m jsonb := public.achievement_metrics(p_user);
  v_n int;
begin
  insert into public.player_achievements (user_id, achievement_id, attempt_id, seen_at)
  select p_user, d.id, p_attempt, case when p_seen then now() end
  from public.achievements d
  where d.active and coalesce((v_m ->> d.metric)::int, 0) >= d.target
  on conflict (user_id, achievement_id) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $fn$;

create or replace function public.attempts_achievements_trigger()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  begin
    if tg_op = 'UPDATE' and new.user_id <> old.user_id then
      -- Guest progress claimed by an account: carry the guest's badges over with their original dates.
      insert into public.player_achievements (user_id, achievement_id, unlocked_at, attempt_id, seen_at)
      select new.user_id, achievement_id, unlocked_at, attempt_id, seen_at from public.player_achievements where user_id = old.user_id
      on conflict (user_id, achievement_id) do update set unlocked_at = least(public.player_achievements.unlocked_at, excluded.unlocked_at);
      perform public.evaluate_achievements(new.user_id, null, false);
    elsif old.status = 'in_progress' and new.status <> 'in_progress' then
      perform public.evaluate_achievements(new.user_id, new.id, false);
    end if;
  exception when others then
    -- Badges must never break gameplay; a missed unlock is granted on the player's next finished game.
    raise warning 'achievements: % (%)', sqlerrm, sqlstate;
  end;
  return null;
end $fn$;

drop trigger if exists attempts_achievements on public.attempts;
create trigger attempts_achievements after update of status, user_id on public.attempts
  for each row execute function public.attempts_achievements_trigger();

-- A claim can move no attempts at all (the account already played those daily challenges), so badges also move
-- when claim_guest_progress consumes the claim token: the only delete of a live, unexpired claim by an account.
create or replace function public.guest_claim_achievements_trigger()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := auth.uid();
begin
  if v_user is not null and v_user <> old.guest_id and old.expires_at > now() and not public.is_guest() then
    begin
      insert into public.player_achievements (user_id, achievement_id, unlocked_at, attempt_id, seen_at)
      select v_user, achievement_id, unlocked_at, attempt_id, seen_at from public.player_achievements where user_id = old.guest_id
      on conflict (user_id, achievement_id) do update set unlocked_at = least(public.player_achievements.unlocked_at, excluded.unlocked_at);
    exception when others then
      raise warning 'achievements claim: % (%)', sqlerrm, sqlstate;
    end;
  end if;
  return null;
end $fn$;

drop trigger if exists guest_claims_achievements on public.guest_claims;
create trigger guest_claims_achievements after delete on public.guest_claims
  for each row execute function public.guest_claim_achievements_trigger();

-- ------------------------------------------------------------------ player RPCs
create or replace function public.get_my_achievements()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_m jsonb := public.achievement_metrics(v_user);
begin
  return jsonb_build_object(
    'featured', (select featured_achievement from public.profiles where user_id = v_user),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'category', d.category, 'rarity', d.rarity, 'target', d.target, 'xp', d.xp,
        'progress', least(coalesce((v_m ->> d.metric)::int, 0), d.target),
        'unlocked_at', p.unlocked_at, 'seen', p.seen_at is not null) order by d.sort)
      from public.achievements d left join public.player_achievements p on p.achievement_id = d.id and p.user_id = v_user
      where d.active or p.user_id is not null), '[]'::jsonb));
end $fn$;

create or replace function public.mark_achievements_seen(p_ids text[])
returns int language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_n int;
begin
  if p_ids is null or cardinality(p_ids) > 100 then raise exception 'invalid_input'; end if;
  update public.player_achievements set seen_at = now()
  where user_id = v_user and achievement_id = any (p_ids) and seen_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end $fn$;

-- Feature one unlocked badge on the profile (null clears it).
create or replace function public.set_featured_achievement(p_id text)
returns text language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
begin
  if p_id is not null and not exists (select 1 from public.player_achievements where user_id = v_user and achievement_id = p_id) then
    raise exception 'achievement_locked';
  end if;
  update public.profiles set featured_achievement = p_id where user_id = v_user;
  return p_id;
end $fn$;

-- Profile overview: totals, per-region performance and recent game history.
create or replace function public.get_my_profile(p_limit int default 30)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_limit int := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  return (
    with a as (
      select x.id, x.kind, x.status, x.score, x.starting_points, x.schedule_date, x.slot, x.finished_at, x.started_at,
             x.correct_count, x.missed_count, x.incorrect_count, c.mode::text as mode, c.continent::text as continent
      from public.attempts x join public.challenges c on c.id = x.challenge_id
      where x.user_id = v_user and x.status <> 'in_progress'
    )
    select jsonb_build_object(
      'played', (select count(*) from a),
      'won', (select count(*) from a where status = 'won'),
      'world_played', (select count(*) from a where mode = 'world'),
      'world_won', (select count(*) from a where mode = 'world' and status = 'won'),
      'continent_played', (select count(*) from a where mode = 'continent'),
      'continent_won', (select count(*) from a where mode = 'continent' and status = 'won'),
      'streak', public.player_streak(v_user),
      'regions', (
        select jsonb_agg(jsonb_build_object(
          'continent', r.k,
          'played', (select count(*) from a where mode = 'continent' and continent = r.k),
          'won', (select count(*) from a where mode = 'continent' and continent = r.k and status = 'won'),
          'best_score', (select max(score) from a where mode = 'continent' and continent = r.k and status = 'won'),
          'perfect', (select count(*) from a where mode = 'continent' and continent = r.k and status = 'won' and score = starting_points)
        ) order by r.o)
        from (values ('asia', 1), ('europe', 2), ('africa', 3), ('americas_oceania', 4)) r(k, o)),
      'history', coalesce((
        select jsonb_agg(h order by h.finished_at desc) from (
          select id as attempt_id, kind, mode, continent, schedule_date, slot, status, score, starting_points, finished_at,
                 correct_count, missed_count, incorrect_count
          from a order by finished_at desc limit v_limit) h), '[]'::jsonb)
    ));
end $fn$;

-- ------------------------------------------------------------------ lock down
revoke all on function public.player_streak(uuid) from public, anon, authenticated;
revoke all on function public.achievement_metrics(uuid) from public, anon, authenticated;
revoke all on function public.evaluate_achievements(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.attempts_achievements_trigger() from public, anon, authenticated;
revoke all on function public.guest_claim_achievements_trigger() from public, anon, authenticated;
revoke all on function public.get_my_achievements() from public, anon;
revoke all on function public.mark_achievements_seen(text[]) from public, anon;
revoke all on function public.set_featured_achievement(text) from public, anon;
revoke all on function public.get_my_profile(int) from public, anon;
grant execute on function public.get_my_achievements(), public.mark_achievements_seen(text[]),
  public.set_featured_achievement(text), public.get_my_profile(int) to authenticated;

-- ------------------------------------------------------------------ launch backfill
-- Players who already have games get the badges they have earned, marked as seen so nobody gets a flood of popups.
select public.evaluate_achievements(u.user_id, null, true)
from (select distinct user_id from public.attempts where status <> 'in_progress') u;
