-- Phase 5 (Ahmad 2026-12-03): "Remind me tomorrow". A player turns on a daily reminder at 11 AM in their own
-- time zone (profiles.timezone). Accounts with an email get an email; anyone can add browser push notifications.
-- Opt-out in the profile. No reminder is sent on a day the player has already finished or started the daily puzzle.
-- The sender is scripts/send-reminders.ts (hourly). Idempotent.

alter table public.profiles add column if not exists remind_daily boolean not null default false;
alter table public.profiles add column if not exists reminder_last_sent date;

create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

insert into public.game_config (key, value, is_public, description)
values ('reminder_hour', '11'::jsonb, true, 'Local hour (0-23) when daily reminders are sent')
on conflict (key) do nothing;

/** The caller's reminder settings. */
create or replace function public.get_reminder()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
begin
  return (select jsonb_build_object(
    'on', p.remind_daily,
    'email', (select u.email from auth.users u where u.id = v_user and not coalesce(u.is_anonymous, false)) is not null,
    'push', (select count(*) from public.push_subscriptions s where s.user_id = v_user)::int,
    'hour', public.cfg_int('reminder_hour', 11),
    'timezone', p.timezone)
  from public.profiles p where p.user_id = v_user);
end $$;

/** Turns the daily reminder on or off. On also stores the browser's time zone so 11 AM is the player's 11 AM. */
create or replace function public.set_reminder(p_on boolean, p_timezone text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
begin
  update public.profiles set remind_daily = coalesce(p_on, false),
    timezone = case when p_on and p_timezone is not null and exists (select 1 from pg_timezone_names where name = p_timezone) then p_timezone else timezone end
  where user_id = v_user;
  if not coalesce(p_on, false) then delete from public.push_subscriptions where user_id = v_user; end if;
  return public.get_reminder();
end $$;

/** Saves this browser's push subscription and turns the reminder on. */
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_timezone text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := public.require_user();
begin
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 or coalesce(length(p_p256dh), 0) not between 1 and 200 or coalesce(length(p_auth), 0) not between 1 and 100 then
    raise exception 'push_subscription_invalid';
  end if;
  if (select count(*) from public.push_subscriptions where user_id = v_user and endpoint <> p_endpoint) >= 5 then
    delete from public.push_subscriptions where endpoint = (select endpoint from public.push_subscriptions where user_id = v_user order by created_at limit 1);
  end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth) values (p_endpoint, v_user, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
  return public.set_reminder(true, p_timezone);
end $$;

grant execute on function public.get_reminder() to authenticated;
grant execute on function public.set_reminder(boolean, text) to authenticated;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;
revoke execute on function public.get_reminder() from public, anon;
revoke execute on function public.set_reminder(boolean, text) from public, anon;
revoke execute on function public.save_push_subscription(text, text, text, text) from public, anon;

/**
 * Sender only: players whose local time is the reminder hour now, who have the reminder on, were not reminded today
 * (their local date) and have not played today's daily puzzle yet.
 */
create or replace function public.reminders_due_internal(p_now timestamptz default now())
returns table (user_id uuid, email text, language text, local_date date, push jsonb)
language sql stable security definer set search_path = public, pg_temp as $$
  with p as (
    select pr.user_id, pr.language, (p_now at time zone coalesce(tz.name, 'UTC')) as local_ts
    from public.profiles pr
    left join pg_timezone_names tz on tz.name = pr.timezone
    where pr.remind_daily
  )
  select p.user_id,
    (select u.email from auth.users u where u.id = p.user_id and not coalesce(u.is_anonymous, false)),
    p.language, p.local_ts::date,
    coalesce((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)) from public.push_subscriptions s where s.user_id = p.user_id), '[]')
  from p join public.profiles pr on pr.user_id = p.user_id
  where extract(hour from p.local_ts) = public.cfg_int('reminder_hour', 11)
    and pr.reminder_last_sent is distinct from p.local_ts::date
    and not exists (select 1 from public.attempts a where a.user_id = p.user_id and a.kind = 'daily' and a.schedule_date = p.local_ts::date and not a.is_recovery)
$$;

create or replace function public.mark_reminded_internal(p_user uuid, p_date date)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.profiles set reminder_last_sent = p_date where user_id = p_user;
$$;

create or replace function public.drop_push_subscription_internal(p_endpoint text)
returns void language sql security definer set search_path = public, pg_temp as $$
  delete from public.push_subscriptions where endpoint = p_endpoint;
$$;

revoke execute on function public.reminders_due_internal(timestamptz) from public, anon, authenticated;
revoke execute on function public.mark_reminded_internal(uuid, date) from public, anon, authenticated;
revoke execute on function public.drop_push_subscription_internal(text) from public, anon, authenticated;
