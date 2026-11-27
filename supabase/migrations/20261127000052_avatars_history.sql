-- Player avatars and paged game history.
-- * profiles.avatar: one of 20 built-in avatars (art lives in src/features/avatars). Every account and guest
--   starts on 'explorer', a plain head-and-shoulders figure that suits anyone.
-- * set_my_avatar: the only way to change it.
-- * get_my_history: the player's own finished games, newest first, a page at a time.
-- * get_public_profile and get_leaderboard also return the avatar.

alter table public.profiles add column if not exists avatar text not null default 'explorer';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_avatar_check') then
    alter table public.profiles add constraint profiles_avatar_check check (avatar in ('explorer', 'globe', 'compass', 'balloon', 'plane', 'sailboat', 'anchor', 'mountain', 'volcano', 'palm', 'lighthouse', 'pyramid', 'cactus', 'pin', 'telescope', 'tent', 'snowflake', 'sun', 'rocket', 'island'));
  end if;
end $$;

create or replace function public.set_my_avatar(p_avatar text)
returns text language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
begin
  if p_avatar is null or p_avatar not in ('explorer', 'globe', 'compass', 'balloon', 'plane', 'sailboat', 'anchor', 'mountain', 'volcano', 'palm', 'lighthouse', 'pyramid', 'cactus', 'pin', 'telescope', 'tent', 'snowflake', 'sun', 'rocket', 'island') then raise exception 'invalid_avatar'; end if;
  update public.profiles set avatar = p_avatar where user_id = v_user;
  return p_avatar;
end $fn$;

create or replace function public.get_my_history(p_offset int default 0, p_limit int default 10)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_limit int := least(greatest(coalesce(p_limit, 10), 1), 50);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
begin
  return (
    with a as (
      select x.id, x.kind, x.status, x.score, x.starting_points, x.schedule_date, x.slot, x.finished_at,
             x.correct_count, x.missed_count, x.incorrect_count, c.mode::text as mode, c.continent::text as continent
      from public.attempts x join public.challenges c on c.id = x.challenge_id
      where x.user_id = v_user and x.status <> 'in_progress'
    )
    select jsonb_build_object(
      'total', (select count(*) from a),
      'items', coalesce((
        select jsonb_agg(h order by h.finished_at desc nulls last, h.attempt_id) from (
          select id as attempt_id, kind, mode, continent, schedule_date, slot, status, score, starting_points, finished_at,
                 correct_count, missed_count, incorrect_count
          from a order by finished_at desc nulls last, id limit v_limit offset v_offset) h), '[]'::jsonb))
  );
end $fn$;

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
    'avatar', v_p.avatar,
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
             100.0 * sum(a.correct_count) / nullif(sum(a.correct_count + a.missed_count + a.incorrect_count), 0) as acc
      from public.attempts a where a.kind = 'daily' and a.schedule_date between v_from and v_to and a.status <> 'in_progress'
      group by a.user_id
    ), ranked as (
      -- Wins first, then accuracy. Equal wins and accuracy share a rank.
      select t.*, rank() over (order by t.wins desc, coalesce(t.acc, 0) desc) as rnk, p.display_name, p.public_id, p.country, p.avatar
      from totals t join public.profiles p on p.user_id = t.user_id
    )
    select jsonb_build_object('kind', p_kind, 'from', v_from, 'to', v_to,
      'rows', coalesce((select jsonb_agg(jsonb_build_object('rank', rnk, 'display_name', display_name, 'player_id', public_id, 'country', country, 'avatar', avatar,
        'wins', wins, 'accuracy', round(coalesce(acc, 0))::int, 'played', played, 'is_me', user_id = v_user) order by rnk, display_name)
        from (select * from ranked order by rnk, display_name limit 50) r), '[]'),
      'me', (select jsonb_build_object('rank', rnk, 'wins', wins, 'accuracy', round(coalesce(acc, 0))::int, 'played', played) from ranked where user_id = v_user))
  );
end $fn$;

revoke all on function public.set_my_avatar(text) from public, anon;
revoke all on function public.get_my_history(int, int) from public, anon;
revoke all on function public.get_public_profile(text) from public, anon;
revoke all on function public.get_leaderboard(text, date) from public, anon;
grant execute on function public.set_my_avatar(text), public.get_my_history(int, int), public.get_public_profile(text), public.get_leaderboard(text, date) to authenticated;
