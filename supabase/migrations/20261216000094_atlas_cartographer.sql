-- 094: Atlas ("Learn about countries"): places a player opened in the atlas, and the Cartographer badge
-- for exploring every place on the map. Idempotent.

create table if not exists public.atlas_explored (
  user_id uuid not null references auth.users (id) on delete cascade,
  place_id text not null references public.countries (id),
  explored_at timestamptz not null default now(),
  primary key (user_id, place_id)
);
alter table public.atlas_explored enable row level security;
revoke all on public.atlas_explored from anon, authenticated;

-- Records the places the player opened (unknown ids are ignored) and returns how many they have explored.
create or replace function public.atlas_explore(p_ids text[])
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
  v_n int;
begin
  if coalesce(array_length(p_ids, 1), 0) > 300 then raise exception 'too_many' using errcode = '22023'; end if;
  insert into public.atlas_explored (user_id, place_id)
  select v_user, c.id from public.countries c where c.id = any (p_ids)
  on conflict do nothing;
  select count(*) into v_n from public.atlas_explored where user_id = v_user;
  begin
    perform public.evaluate_achievements(v_user, null, false);
  exception when others then
    raise warning 'atlas badges: % (%)', sqlerrm, sqlstate;
  end;
  return v_n;
end $$;
revoke all on function public.atlas_explore(text[]) from public, anon;
grant execute on function public.atlas_explore(text[]) to authenticated;

create or replace function public.atlas_my_explored()
returns text[] language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(place_id order by place_id), '{}') from public.atlas_explored where user_id = public.require_user();
$$;
revoke all on function public.atlas_my_explored() from public, anon;
grant execute on function public.atlas_my_explored() to authenticated;

-- Metric for the badge.
do $m$
declare
  d text := pg_get_functiondef('public.achievement_metrics(uuid)'::regprocedure);
  o text := $q$'streak', public.player_streak(p_user),$q$;
  n text := $q$'streak', public.player_streak(p_user),
    'atlas', (select count(*) from public.atlas_explored x where x.user_id = p_user),$q$;
begin
  if position('''atlas''' in d) > 0 then return; end if;
  if position(o in d) = 0 then raise exception '094: achievement_metrics streak entry not found'; end if;
  execute replace(d, o, n);
end $m$;

-- Cartographer: open every place on the map (all countries, territories and disputed areas).
insert into public.achievements (id, category, rarity, metric, target, xp, sort)
select 'cartographer', 'milestone', 'epic', 'atlas', coalesce(nullif(count(*), 0), 262)::int, 100, 720 from public.countries
on conflict (id) do update set category = excluded.category, rarity = excluded.rarity, metric = excluded.metric,
  target = excluded.target, xp = excluded.xp, sort = excluded.sort;

-- Guest -> account: atlas progress moves with the games (same trigger as notifications).
create or replace function public.notify_move_owner()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.user_id is distinct from new.user_id then
    update public.notifications set user_id = new.user_id where user_id = old.user_id;
    update public.recruits set recruiter = new.user_id where recruiter = old.user_id;
    update public.link_plays set sharer = new.user_id where sharer = old.user_id;
    insert into public.atlas_explored (user_id, place_id, explored_at)
      select new.user_id, place_id, explored_at from public.atlas_explored where user_id = old.user_id
      on conflict do nothing;
    delete from public.atlas_explored where user_id = old.user_id;
  end if;
  return new;
exception when others then
  return new;
end $$;
