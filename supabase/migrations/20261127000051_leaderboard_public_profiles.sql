-- 2026-11-27: leaderboard ranks by wins, then accuracy; players can open other players' profiles (read-only).
--
-- * Accuracy for a period = correct picks / (correct + missed + wrong picks) over its finished daily games.
--   Equal wins and accuracy share a rank. Scoring itself is unchanged.
-- * Each profile gets an opaque public_id used in /player/<id> links, so account ids never leave the server.
-- * get_public_profile shows name, country, featured badge, stats, regions, earned badges and recent results.
--   Email, timezone, language, account id and attempt ids are never returned.

alter table public.profiles add column if not exists public_id text;
update public.profiles set public_id = left(replace(gen_random_uuid()::text, '-', ''), 12) where public_id is null;
alter table public.profiles alter column public_id set default left(replace(gen_random_uuid()::text, '-', ''), 12);
alter table public.profiles alter column public_id set not null;
create unique index if not exists profiles_public_id_key on public.profiles (public_id);

-- Shared body of the own and public profile views.
create or replace function public.profile_stats(p_user uuid, p_limit int default 30)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_limit int := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  return (
    with a as (
      select x.id, x.kind, x.status, x.score, x.starting_points, x.schedule_date, x.slot, x.finished_at,
             x.correct_count, x.missed_count, x.incorrect_count, c.mode::text as mode, c.continent::text as continent
      from public.attempts x join public.challenges c on c.id = x.challenge_id
      where x.user_id = p_user and x.status <> 'in_progress'
    )
    select jsonb_build_object(
      'played', (select count(*) from a),
      'won', (select count(*) from a where status = 'won'),
      'world_played', (select count(*) from a where mode = 'world'),
      'world_won', (select count(*) from a where mode = 'world' and status = 'won'),
      'continent_played', (select count(*) from a where mode = 'continent'),
      'continent_won', (select count(*) from a where mode = 'continent' and status = 'won'),
      'accuracy', (select round(100.0 * sum(correct_count) / nullif(sum(correct_count + missed_count + incorrect_count), 0))::int from a),
      'streak', public.player_streak(p_user),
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

create or replace function public.get_my_profile(p_limit int default 30)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $fn$
  select public.profile_stats(public.require_user(), p_limit)
$fn$;

create or replace function public.get_public_profile(p_player_id text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_me uuid := public.require_user();
  v_p public.profiles;
  v_s jsonb;
begin
  select * into v_p from public.profiles where public_id = p_player_id;
  if v_p.user_id is null then raise exception 'player_not_found'; end if;
  v_s := public.profile_stats(v_p.user_id, 10);
  return v_s - 'history' || jsonb_build_object(
    'display_name', v_p.display_name,
    'country', v_p.country,
    'is_me', v_p.user_id = v_me,
    'featured', (select pa.achievement_id from public.player_achievements pa where pa.user_id = v_p.user_id and pa.achievement_id = v_p.featured_achievement),
    'badges', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'rarity', d.rarity, 'unlocked_at', pa.unlocked_at) order by pa.unlocked_at desc)
      from public.player_achievements pa join public.achievements d on d.id = pa.achievement_id where pa.user_id = v_p.user_id), '[]'::jsonb),
    -- Recent results without attempt ids (they would open the other player's game review).
    'history', coalesce((select jsonb_agg(h - 'attempt_id') from jsonb_array_elements(v_s -> 'history') h), '[]'::jsonb));
end $fn$;

create or replace function public.get_leaderboard(p_kind text, p_date date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_from date;
  v_to date;
begin
  if p_kind = 'daily' then v_from := p_date; v_to := p_date;
  elsif p_kind = 'weekly' then v_from := date_trunc('week', p_date)::date; v_to := v_from + 6;
  else raise exception 'kind_invalid'; end if;
  return (
    with totals as (
      select a.user_id, count(*) filter (where a.status = 'won')::int as wins, count(*)::int as played,
             100.0 * sum(a.correct_count) / nullif(sum(a.correct_count + a.missed_count + a.incorrect_count), 0) as acc -- full precision for ranking; rounded only for display
      from public.attempts a where a.kind = 'daily' and a.schedule_date between v_from and v_to and a.status <> 'in_progress'
      group by a.user_id
    ), ranked as (
      -- Wins first, then accuracy. Equal wins and accuracy share a rank.
      select t.*, rank() over (order by t.wins desc, coalesce(t.acc, 0) desc) as rnk, p.display_name, p.public_id, p.country
      from totals t join public.profiles p on p.user_id = t.user_id
    )
    select jsonb_build_object('kind', p_kind, 'from', v_from, 'to', v_to,
      'rows', coalesce((select jsonb_agg(jsonb_build_object('rank', rnk, 'display_name', display_name, 'player_id', public_id, 'country', country,
        'wins', wins, 'accuracy', round(coalesce(acc, 0))::int, 'played', played, 'is_me', user_id = v_user) order by rnk, display_name)
        from (select * from ranked order by rnk, display_name limit 50) r), '[]'),
      'me', (select jsonb_build_object('rank', rnk, 'wins', wins, 'accuracy', round(coalesce(acc, 0))::int, 'played', played) from ranked where user_id = v_user))
  );
end $fn$;

revoke all on function public.profile_stats(uuid, int) from public, anon, authenticated;
revoke all on function public.get_my_profile(int) from public, anon;
revoke all on function public.get_public_profile(text) from public, anon;
revoke all on function public.get_leaderboard(text, date) from public, anon;
grant execute on function public.get_my_profile(int), public.get_public_profile(text), public.get_leaderboard(text, date) to authenticated;
