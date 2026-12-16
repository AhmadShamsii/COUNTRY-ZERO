-- 093 (Ahmad 2026-12-16): notifications (the bell in the header) and the Recruiter badge.
-- A notification is written when:
--   * a friend finishes the puzzle you shared (friend_result; "Ali beat your score" also goes to your phone when your
--     daily reminder is on and the browser allows notifications),
--   * a new player joins through your link (recruit; counts toward Recruiter at 3, 10 and 25 friends),
--   * a badge is earned while you are away (weekly podium, supporter, recruiter),
--   * your streak freeze saved your streak (freeze_saved),
--   * you placed in the weekly top 10 (weekly_place, Mondays),
--   * your Supporter Pack purchase is confirmed (supporter),
--   * the team announces something new (announcements, at most one a week, written from the admin Settings page).
-- Notifications are kept 30 days. Idempotent: safe to run twice.

create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('friend_result', 'recruit', 'badge', 'freeze_saved', 'weekly_place', 'supporter')),
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  -- Phone alert for "a friend beat your score": pending until the send-reminders function sends (or skips) it.
  push_state text check (push_state in ('pending', 'sent', 'skipped'))
);
create index if not exists notifications_user_time on public.notifications (user_id, created_at desc);
create index if not exists notifications_push_pending on public.notifications (created_at) where push_state = 'pending';
alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;

create table if not exists public.announcements (
  id bigint generated always as identity primary key,
  message text not null check (char_length(message) between 1 and 280),
  link text check (link is null or link ~ '^/'),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.announcements enable row level security;
revoke all on public.announcements from public, anon, authenticated;

-- Which shared link started a game, and whose it was.
create table if not exists public.link_plays (
  attempt_id uuid primary key references public.attempts (id) on delete cascade,
  share_id text not null,
  sharer uuid references auth.users (id) on delete set null,
  sharer_attempt uuid references public.attempts (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists link_plays_sharer on public.link_plays (sharer);
alter table public.link_plays enable row level security;
revoke all on public.link_plays from public, anon, authenticated;

-- Friends who started playing through someone's link (their first finished game was a link play).
create table if not exists public.recruits (
  recruit uuid primary key,
  recruiter uuid not null references auth.users (id) on delete cascade,
  attempt_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists recruits_recruiter on public.recruits (recruiter);
alter table public.recruits enable row level security;
revoke all on public.recruits from public, anon, authenticated;

alter table public.player_state add column if not exists notif_seen_at timestamptz;

create or replace function public.notify(p_user uuid, p_kind text, p_data jsonb, p_push boolean default false)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.notifications (user_id, kind, data, push_state)
  values (p_user, p_kind, coalesce(p_data, '{}'), case when p_push then 'pending' end)
$$;
revoke all on function public.notify(uuid, text, jsonb, boolean) from public, anon, authenticated;

-- Wakes the send-reminders Edge Function to send pending phone alerts right away (same URL and secret as the
-- daily reminders, migration 084). Never fails the caller.
create or replace function public.trigger_alerts_internal()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  k jsonb;
begin
  k := public.reminder_keys_internal();
  if k->>'reminder_function_url' is null then return; end if;
  perform net.http_post(url := k->>'reminder_function_url', body := '{"alerts": true}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', k->>'reminder_cron_secret'),
    timeout_milliseconds := 30000);
exception when others then
  raise notice 'alerts not triggered: %', sqlerrm;
end $$;
revoke all on function public.trigger_alerts_internal() from public, anon, authenticated;

-- Pending phone alerts for the Edge Function: only players with the daily reminder on and a browser subscribed.
create or replace function public.alerts_due_internal()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v jsonb;
begin
  update public.notifications n set push_state = 'skipped'
  where n.push_state = 'pending' and (n.created_at < now() - interval '1 day'
    or not exists (select 1 from public.profiles p where p.user_id = n.user_id and p.remind_daily)
    or not exists (select 1 from public.push_subscriptions s where s.user_id = n.user_id));
  with due as (
    update public.notifications n set push_state = 'sent'
    where n.push_state = 'pending'
    returning n.id, n.user_id, n.data)
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'language', p.language, 'data', d.data,
      'push', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]')
               from public.push_subscriptions s where s.user_id = d.user_id))), '[]')
  into v from due d left join public.profiles p on p.user_id = d.user_id;
  return v;
end $$;
revoke all on function public.alerts_due_internal() from public, anon, authenticated;
grant execute on function public.alerts_due_internal() to service_role;

-- 1. Remember the sharer when a game starts from a shared link.
do $m$
declare
  d text := pg_get_functiondef('public.start_link_attempt(text)'::regprocedure);
  o text := $q$  returning id into v_id;$q$;
  n text := $q$  returning id into v_id;
  insert into public.link_plays (attempt_id, share_id, sharer, sharer_attempt)
  select v_id, s.share_id, s.user_id, s.id from public.attempts s where s.share_id = lower(p_id) and s.user_id <> v_user
  on conflict do nothing;$q$;
begin
  if position('link_plays' in d) > 0 then return; end if;
  if position(o in d) = 0 then raise exception '093: start_link_attempt insert not found'; end if;
  execute replace(d, o, n);
end $m$;

-- 2. When a game ends: tell the sharer how their friend did, count new recruits, and note a streak freeze.
create or replace function public.notify_on_finish()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  lp public.link_plays;
  s public.attempts;
  v_name text;
  v_beat boolean;
  v_new boolean;
  v_n int;
  v_streak int;
begin
  begin
    select * into lp from public.link_plays where attempt_id = new.id;
    if lp.sharer is not null and lp.sharer <> new.user_id then
      select * into s from public.attempts where id = lp.sharer_attempt;
      select display_name into v_name from public.profiles where user_id = new.user_id;
      -- Better = won beats lost, then more points left, then further into the game.
      v_beat := (new.status = 'won', coalesce(new.score, 0), new.current_round) > (s.status = 'won', coalesce(s.score, 0), s.current_round);
      perform public.notify(lp.sharer, 'friend_result', jsonb_build_object(
        'name', coalesce(v_name, 'A friend'), 'status', new.status, 'score', coalesce(new.score, 0), 'rounds', new.current_round,
        'your_status', s.status, 'your_score', coalesce(s.score, 0), 'your_rounds', s.current_round, 'round_count', new.round_count,
        'puzzle_no', public.puzzle_number(new.schedule_date), 'share_id', lp.share_id, 'your_attempt', s.id, 'beat', v_beat), v_beat);
      if v_beat then perform public.trigger_alerts_internal(); end if;

      -- A recruit: this link game is the friend's first finished game ever.
      v_new := not exists (select 1 from public.attempts x where x.user_id = new.user_id and x.id <> new.id and x.status <> 'in_progress');
      if v_new then
        insert into public.recruits (recruit, recruiter, attempt_id) values (new.user_id, lp.sharer, new.id) on conflict do nothing;
        if found then
          select count(*) into v_n from public.recruits where recruiter = lp.sharer;
          perform public.notify(lp.sharer, 'recruit', jsonb_build_object('name', coalesce(v_name, 'A friend'), 'count', v_n,
            'next', case when v_n < 3 then 3 when v_n < 10 then 10 when v_n < 25 then 25 end));
          perform public.evaluate_achievements(lp.sharer, null, false);
        end if;
      end if;
    end if;

    -- Streak freeze: an on-the-day daily game after a missed yesterday, and the streak still goes on.
    if new.kind = 'daily' and not new.is_recovery
       and not exists (select 1 from public.attempts x where x.user_id = new.user_id and x.kind = 'daily' and not x.is_recovery
                       and x.status <> 'in_progress' and x.schedule_date = new.schedule_date - 1)
       and not exists (select 1 from public.attempts x where x.user_id = new.user_id and x.kind = 'daily' and not x.is_recovery
                       and x.id <> new.id and x.status <> 'in_progress' and x.schedule_date = new.schedule_date) then
      v_streak := public.player_streak(new.user_id);
      if v_streak >= 2 then perform public.notify(new.user_id, 'freeze_saved', jsonb_build_object('streak', v_streak)); end if;
    end if;
  exception when others then
    raise notice 'notify_on_finish: %', sqlerrm; -- never block a game
  end;
  return new;
end $$;
drop trigger if exists attempts_notify_finish on public.attempts;
create trigger attempts_notify_finish after update of status on public.attempts
  for each row when (old.status = 'in_progress' and new.status <> 'in_progress') execute function public.notify_on_finish();

-- Guest -> account: notifications, recruits and link plays move with the games.
create or replace function public.notify_move_owner()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.user_id is distinct from new.user_id then
    update public.notifications set user_id = new.user_id where user_id = old.user_id;
    update public.recruits set recruiter = new.user_id where recruiter = old.user_id;
    update public.link_plays set sharer = new.user_id where sharer = old.user_id;
  end if;
  return new;
exception when others then
  return new;
end $$;
drop trigger if exists attempts_notify_owner on public.attempts;
create trigger attempts_notify_owner after update of user_id on public.attempts
  for each row execute function public.notify_move_owner();

-- 3. Badges earned while away: weekly podium, supporter and recruiter (game badges already pop up after the game).
create or replace function public.notify_badge()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.achievements a where a.id = new.achievement_id and a.category in ('leaderboard', 'supporter', 'social')) then
    perform public.notify(new.user_id, 'badge', jsonb_build_object('id', new.achievement_id));
  end if;
  return new;
exception when others then
  return new;
end $$;
drop trigger if exists player_achievements_notify on public.player_achievements;
create trigger player_achievements_notify after insert on public.player_achievements
  for each row execute function public.notify_badge();

-- 4. Supporter Pack purchase confirmed.
create or replace function public.notify_supporter()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.user_id is not null and (tg_op = 'INSERT' or old.user_id is null) then
    perform public.notify(new.user_id, 'supporter', jsonb_build_object('product', new.product_id));
  end if;
  return new;
exception when others then
  return new;
end $$;
drop trigger if exists supporter_orders_notify on public.supporter_orders;
create trigger supporter_orders_notify after insert or update of user_id on public.supporter_orders
  for each row execute function public.notify_supporter();

-- 5. Weekly top 10 placings, sent when the weekly podium is awarded (Mondays).
create or replace function public.notify_weekly_places(p_week date)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_players int;
begin
  select count(distinct a.user_id) into v_players from public.attempts a
  where a.kind = 'daily' and a.schedule_date between p_week and p_week + 6 and a.status <> 'in_progress' and not a.is_recovery;
  insert into public.notifications (user_id, kind, data)
  select r.user_id, 'weekly_place', jsonb_build_object('place', r.rnk, 'week_start', p_week, 'players', v_players)
  from (
    select t.user_id, rank() over (order by t.wins desc, coalesce(t.acc, 0) desc)::int rnk
    from (
      select a.user_id, count(*) filter (where a.status = 'won') wins,
             100.0 * sum(a.correct_count) / nullif(sum(a.correct_count + a.missed_count + a.incorrect_count), 0) acc
      from public.attempts a
      where a.kind = 'daily' and a.schedule_date between p_week and p_week + 6 and a.status <> 'in_progress' and not a.is_recovery
      group by a.user_id) t join public.profiles p on p.user_id = t.user_id) r
  where r.rnk <= 10;
end $$;
revoke all on function public.notify_weekly_places(date) from public, anon, authenticated;
do $m$
declare
  d text := pg_get_functiondef('public.award_weekly_podiums()'::regprocedure);
  o text := $q$    insert into public.weekly_podium_weeks (week_start, players) values (v_week, v_players) on conflict do nothing;$q$;
  n text := $q$    if v_players >= v_min then perform public.notify_weekly_places(v_week); end if;
    insert into public.weekly_podium_weeks (week_start, players) values (v_week, v_players) on conflict do nothing;$q$;
begin
  if position('notify_weekly_places' in d) > 0 then return; end if;
  if position(o in d) = 0 then raise exception '093: award_weekly_podiums insert not found'; end if;
  execute replace(d, o, n);
end $m$;

-- 6. Recruiter badges at 3, 10 and 25 friends.
alter table public.achievements drop constraint if exists achievements_category_check;
alter table public.achievements add constraint achievements_category_check
  check (category in ('world', 'continents', 'skill', 'consistency', 'milestone', 'leaderboard', 'supporter', 'social'));
insert into public.achievements (id, category, rarity, metric, target, xp, sort) values
  ('recruiter', 'social', 'rare', 'recruits', 3, 50, 710),
  ('recruiter_10', 'social', 'epic', 'recruits', 10, 100, 711),
  ('recruiter_25', 'social', 'legendary', 'recruits', 25, 200, 712)
on conflict (id) do update set category = excluded.category, rarity = excluded.rarity, metric = excluded.metric,
  target = excluded.target, xp = excluded.xp, sort = excluded.sort;
do $m$
declare
  d text := pg_get_functiondef('public.achievement_metrics(uuid)'::regprocedure);
  o text := $q$'streak', public.player_streak(p_user),$q$;
  n text := $q$'streak', public.player_streak(p_user),
    'recruits', (select count(*) from public.recruits r where r.recruiter = p_user),$q$;
begin
  if position('''recruits''' in d) > 0 then return; end if;
  if position(o in d) = 0 then raise exception '093: achievement_metrics streak entry not found'; end if;
  execute replace(d, o, n);
end $m$;

-- 7. The bell: the last 30 days of notifications and announcements, newest first, and how many are new.
create or replace function public.get_my_notifications(p_limit int default 20)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
  v_seen timestamptz;
  v_joined timestamptz;
begin
  select notif_seen_at into v_seen from public.player_state where user_id = v_user;
  select created_at into v_joined from public.profiles where user_id = v_user;
  return (
    with items as (
      select n.id::text id, n.kind, n.data, n.created_at from public.notifications n
      where n.user_id = v_user and n.created_at > now() - interval '30 days'
      union all
      select 'a' || a.id, 'announcement', jsonb_build_object('message', a.message, 'link', a.link), a.created_at
      from public.announcements a
      where a.created_at > now() - interval '30 days' and a.created_at > coalesce(v_joined, '-infinity'::timestamptz))
    select jsonb_build_object(
      'unread', (select count(*) from items where created_at > coalesce(v_seen, '-infinity'::timestamptz)),
      'items', coalesce((select jsonb_agg(to_jsonb(x) - 'created_at' || jsonb_build_object('at', x.created_at,
                  'new', x.created_at > coalesce(v_seen, '-infinity'::timestamptz)) order by x.created_at desc)
                from (select * from items order by created_at desc limit least(greatest(coalesce(p_limit, 20), 1), 50)) x), '[]')));
end $$;
revoke all on function public.get_my_notifications(int) from public, anon;
grant execute on function public.get_my_notifications(int) to authenticated;

create or replace function public.mark_notifications_seen()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
begin
  insert into public.player_state (user_id, notif_seen_at) values (v_user, now())
  on conflict (user_id) do update set notif_seen_at = now(), updated_at = now();
end $$;
revoke all on function public.mark_notifications_seen() from public, anon;
grant execute on function public.mark_notifications_seen() to authenticated;

-- 8. Announcements (admin only): at most one a week.
create or replace function public.admin_announce(p_message text, p_link text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_last timestamptz;
  v_id bigint;
begin
  perform public.require_admin();
  select max(created_at) into v_last from public.announcements;
  if v_last > now() - interval '7 days' then raise exception 'announcement_too_soon'; end if;
  insert into public.announcements (message, link, created_by) values (trim(p_message), nullif(trim(p_link), ''), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id);
end $$;
revoke all on function public.admin_announce(text, text) from public, anon;
grant execute on function public.admin_announce(text, text) to authenticated;

create or replace function public.admin_announcements()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'message', message, 'link', link, 'created_at', created_at) order by created_at desc)
                   from (select * from public.announcements order by created_at desc limit 10) a), '[]');
end $$;
revoke all on function public.admin_announcements() from public, anon;
grant execute on function public.admin_announcements() to authenticated;

-- Keep 30 days.
do $$
begin
  perform cron.unschedule('kliminate-notifications-cleanup') where exists (select 1 from cron.job where jobname = 'kliminate-notifications-cleanup');
  perform cron.schedule('kliminate-notifications-cleanup', '17 3 * * *', $c$delete from public.notifications where created_at < now() - interval '30 days'$c$);
exception when others then
  raise notice 'pg_cron not available: old notifications are not cleaned up (%).', sqlerrm;
end $$;
