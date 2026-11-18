-- Country Zero: core schema (registry, facts, categories, config, roles, profiles)
-- All player-owned tables have RLS. Admin-only tables have RLS with admin policies.

create extension if not exists pgcrypto with schema extensions;

-- ------------------------------------------------------------------ enums
create type public.continent_group as enum ('asia_oceania', 'europe', 'africa', 'americas');
create type public.entity_type as enum ('un_member_state', 'un_observer_state', 'contested_state', 'territory', 'antarctica', 'special_area', 'disputed_area');
create type public.question_status as enum ('draft', 'pending_review', 'automatically_verified', 'manually_verified', 'published', 'rejected', 'archived');
create type public.answer_type as enum ('explicit_country_set', 'attribute_rule');
create type public.leakage_risk as enum ('low', 'medium', 'high');
create type public.game_mode as enum ('world', 'continent');
create type public.challenge_status as enum ('validated', 'published', 'unpublished', 'archived');
create type public.attempt_status as enum ('in_progress', 'won', 'lost');
create type public.app_role as enum ('admin');

-- ------------------------------------------------------------------ config
create table public.game_config (
  key text primary key,
  value jsonb not null,
  is_public boolean not null default false,
  description text
);
alter table public.game_config enable row level security;

create or replace function public.cfg_int(p_key text, p_default int)
returns int language sql stable set search_path = public, pg_temp as $$
  select coalesce((select (value #>> '{}')::int from public.game_config where key = p_key), p_default)
$$;
create or replace function public.cfg_text(p_key text, p_default text)
returns text language sql stable set search_path = public, pg_temp as $$
  select coalesce((select value #>> '{}' from public.game_config where key = p_key), p_default)
$$;

-- ------------------------------------------------------------------ roles
create table public.user_roles (
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.app_role not null,
  granted_at timestamptz not null default now(),
  granted_by text,
  primary key (user_id, role)
);
alter table public.user_roles enable row level security;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'admin')
$$;

create or replace function public.require_admin()
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end $$;

create policy user_roles_select_own on public.user_roles for select to authenticated using (user_id = auth.uid());
-- No insert/update/delete policies: roles are granted only by the database owner (see docs/DEPLOYMENT.md).

create policy game_config_public_read on public.game_config for select to anon, authenticated using (is_public);
create policy game_config_admin_read on public.game_config for select to authenticated using (public.is_admin());

-- ------------------------------------------------------------------ registry
create table public.countries (
  id text primary key check (id ~ '^([A-Z]{3}|X_[A-Z]{3}|D_[A-Z0-9]{3})$'),
  iso2 text,
  iso_numeric text,
  name text not null,
  names jsonb not null default '{}',
  aliases text[] not null default '{}',
  continent public.continent_group,
  entity_type public.entity_type not null,
  playable boolean not null,
  exclusion_code text,
  exclusion_note text,
  geometry_id text not null unique,
  feature_id int not null unique,
  constraint playable_needs_continent check (not playable or (continent is not null and exclusion_code is null)),
  constraint nonplayable_needs_reason check (playable or exclusion_code is not null),
  constraint playable_types check (playable = (entity_type in ('un_member_state', 'un_observer_state')))
);
alter table public.countries enable row level security;
create policy countries_public_read on public.countries for select to anon, authenticated using (true);
create index countries_playable_idx on public.countries (playable, continent);

-- ------------------------------------------------------------------ sources & facts (server-side only)
create table public.data_sources (
  id text primary key,
  name text not null,
  organization text not null,
  url text not null,
  dataset text,
  license text,
  retrieved_at date,
  notes text
);
alter table public.data_sources enable row level security;

create table public.fact_attributes (
  id text primary key check (id ~ '^[a-z0-9_]+$'),
  label text not null,
  value_type text not null check (value_type in ('number', 'boolean', 'list', 'text')),
  unit text,
  reference_period text,
  source_id text references public.data_sources (id),
  description text
);
alter table public.fact_attributes enable row level security;

create table public.country_facts (
  country_id text not null references public.countries (id),
  attribute_id text not null references public.fact_attributes (id),
  value_num numeric,
  value_bool boolean,
  value_list text[],
  value_text text,
  source_id text not null references public.data_sources (id),
  reference_year int,
  primary key (country_id, attribute_id),
  constraint one_value check (num_nonnulls(value_num, value_bool, value_list, value_text) = 1)
);
alter table public.country_facts enable row level security;
create index country_facts_attr_idx on public.country_facts (attribute_id);

create policy data_sources_admin on public.data_sources for select to authenticated using (public.is_admin());
create policy fact_attributes_admin on public.fact_attributes for select to authenticated using (public.is_admin());
create policy country_facts_admin on public.country_facts for select to authenticated using (public.is_admin());

-- ------------------------------------------------------------------ categories
create table public.question_categories (
  id text primary key check (id ~ '^[a-z0-9_]{2,40}$'),
  name text not null,
  names jsonb not null default '{}',
  created_at timestamptz not null default now()
);
alter table public.question_categories enable row level security;
create policy categories_public_read on public.question_categories for select to anon, authenticated using (true);
create policy categories_admin_insert on public.question_categories for insert to authenticated with check (public.is_admin());
create policy categories_admin_update on public.question_categories for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- ------------------------------------------------------------------ profiles & player state
create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 32),
  language text not null default 'en' check (language in ('en', 'es', 'fr', 'de', 'pt', 'ar')),
  timezone text not null default 'UTC',
  timezone_changed_at timestamptz,
  acquisition_source text check (acquisition_source is null or char_length(acquisition_source) <= 64),
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy profiles_select_own on public.profiles for select to authenticated using (user_id = auth.uid());

create table public.player_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  cooldown_until timestamptz,
  cooldown_reason text,
  active_attempt_id uuid,
  updated_at timestamptz not null default now()
);
alter table public.player_state enable row level security;
create policy player_state_select_own on public.player_state for select to authenticated using (user_id = auth.uid());

create or replace function public.valid_timezone(p_tz text)
returns boolean language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from pg_catalog.pg_timezone_names where name = p_tz)
$$;

-- New auth user -> profile + player_state
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_name text := left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(coalesce(new.email, 'player'), '@', 1)), 32);
  v_lang text := coalesce(new.raw_user_meta_data ->> 'language', 'en');
  v_tz text := coalesce(new.raw_user_meta_data ->> 'timezone', 'UTC');
  v_src text := left(new.raw_user_meta_data ->> 'acquisition_source', 64);
begin
  if char_length(v_name) < 2 then v_name := 'Player'; end if;
  if v_lang not in ('en', 'es', 'fr', 'de', 'pt', 'ar') then v_lang := 'en'; end if;
  if not public.valid_timezone(v_tz) then v_tz := 'UTC'; end if;
  insert into public.profiles (user_id, display_name, language, timezone, acquisition_source)
  values (new.id, v_name, v_lang, v_tz, v_src) on conflict do nothing;
  insert into public.player_state (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ------------------------------------------------------------------ rate limiting
create table public.rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  hits int not null default 0,
  primary key (bucket, window_start)
);
alter table public.rate_limits enable row level security;

-- Fixed-window limiter. Raises 'rate_limited' when exceeded.
create or replace function public.hit_rate_limit(p_bucket text, p_max int, p_window_seconds int)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits int;
begin
  insert into public.rate_limits (bucket, window_start, hits) values (p_bucket, v_start, 1)
  on conflict (bucket, window_start) do update set hits = public.rate_limits.hits + 1
  returning hits into v_hits;
  if v_hits > p_max then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  if random() < 0.01 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;
end $$;
