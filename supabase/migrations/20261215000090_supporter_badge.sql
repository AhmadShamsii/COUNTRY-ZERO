-- Kliminate Supporter (Ahmad 2026-12-15). Payments go through Polar (merchant of record). Polar does not allow
-- donations, so the Supporter Pack is a digital product: buying it (once or monthly) unlocks the permanent
-- "Kliminate Supporter" badge. The polar-webhook Edge Function records each paid order here.
--
-- * The checkout link carries reference_id = the player's user id, so the order is matched to that player.
--   Without one (link opened while signed out), the order is matched by the customer's email instead.
-- * Orders that match nobody are kept (user_id null) and granted when claim_supporter_orders() runs at sign-in
--   with the same email.

alter table public.achievements drop constraint if exists achievements_category_check;
alter table public.achievements add constraint achievements_category_check
  check (category in ('world', 'continents', 'skill', 'consistency', 'milestone', 'leaderboard', 'supporter'));

insert into public.achievements (id, category, rarity, metric, target, xp, sort) values
  ('kliminate_supporter', 'supporter', 'legendary', 'supporter_orders', 1, 100, 700)
on conflict (id) do update set category = excluded.category, rarity = excluded.rarity, metric = excluded.metric,
  target = excluded.target, xp = excluded.xp, sort = excluded.sort;

create table if not exists public.supporter_orders (
  order_id text primary key,
  user_id uuid references auth.users (id) on delete set null,
  email text,
  product_id text,
  amount int,
  currency text,
  created_at timestamptz not null default now()
);
create index if not exists supporter_orders_user on public.supporter_orders (user_id);
create index if not exists supporter_orders_email on public.supporter_orders (lower(email));
alter table public.supporter_orders enable row level security;
revoke all on public.supporter_orders from public, anon, authenticated;

-- Metric: paid supporter orders.
do $$
declare
  v_def text := pg_get_functiondef('public.achievement_metrics(uuid)'::regprocedure);
  v_old text := $q$'streak', public.player_streak(p_user),$q$;
  v_new text := $q$'streak', public.player_streak(p_user),
    'supporter_orders', (select count(*) from public.supporter_orders s where s.user_id = p_user),$q$;
begin
  if position('supporter_orders' in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception 'achievement_metrics: streak entry not found'; end if;
  execute replace(v_def, v_old, v_new);
end $$;

-- Called by the polar-webhook Edge Function (service role) for each paid order. Idempotent per order.
create or replace function public.record_supporter_order(p_order_id text, p_reference text, p_email text, p_product text, p_amount int, p_currency text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid;
begin
  if p_reference ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select id into v_user from auth.users where id = p_reference::uuid;
  end if;
  if v_user is null and nullif(trim(p_email), '') is not null then
    select id into v_user from auth.users where lower(email) = lower(trim(p_email)) order by created_at limit 1;
  end if;
  insert into public.supporter_orders (order_id, user_id, email, product_id, amount, currency)
  values (p_order_id, v_user, nullif(trim(p_email), ''), p_product, p_amount, p_currency)
  on conflict (order_id) do update set user_id = coalesce(public.supporter_orders.user_id, excluded.user_id);
  if v_user is not null then
    perform public.evaluate_achievements(v_user, null, false);
  end if;
  return v_user;
end $fn$;
revoke all on function public.record_supporter_order(text, text, text, text, int, text) from public, anon, authenticated;
grant execute on function public.record_supporter_order(text, text, text, text, int, text) to service_role;

-- A player who paid while signed out gets the badge once they sign in with the same email.
create or replace function public.claim_supporter_orders()
returns int language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := public.require_user();
  v_email text;
  v_n int;
begin
  select lower(email) into v_email from auth.users where id = v_user;
  if v_email is null then return 0; end if;
  update public.supporter_orders set user_id = v_user where user_id is null and lower(email) = v_email;
  get diagnostics v_n = row_count;
  if v_n > 0 then perform public.evaluate_achievements(v_user, null, false); end if;
  return v_n;
end $fn$;
revoke all on function public.claim_supporter_orders() from public, anon;
grant execute on function public.claim_supporter_orders() to authenticated;
