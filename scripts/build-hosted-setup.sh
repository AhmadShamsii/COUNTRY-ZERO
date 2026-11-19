#!/usr/bin/env bash
# Builds one SQL file for the Supabase SQL Editor: migrations 3-6, the compact seed and the
# admin role for admin@test.com, in a single transaction. Usage: build-hosted-setup.sh <out.sql>
# `$$` is renamed to `$fn$` because the SQL Editor's statement splitter mishandles bare `$$`.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$1"
TMP="$(mktemp -d)"
npx tsx "$ROOT/scripts/build-hosted-seed.ts" "$TMP" >/dev/null
{
echo "-- Country Zero: hosted setup (migrations 3-6, seed data, admin@test.com role)."
echo "-- Paste the whole file into Supabase > SQL Editor and press Run. It runs as one transaction."
echo "begin;"
for f in "$ROOT"/supabase/migrations/2026111800000{3,4,5,6}_*.sql; do echo; echo "-- ===== $(basename "$f")"; cat "$f"; echo; done
for f in "$TMP"/*.sql; do echo; echo "-- ===== seed $(basename "$f")"; cat "$f"; echo; done
cat <<'SQL'

-- ===== admin account (created before the signup trigger existed)
insert into public.profiles (user_id, display_name, timezone)
  select id, 'admin', 'Asia/Karachi' from auth.users where email = 'admin@test.com' on conflict do nothing;
insert into public.player_state (user_id) select id from auth.users where email = 'admin@test.com' on conflict do nothing;
insert into public.user_roles (user_id, role, granted_by)
  select id, 'admin', 'setup' from auth.users where email = 'admin@test.com' on conflict do nothing;

-- ===== record migrations so Supabase shows them as applied
insert into supabase_migrations.schema_migrations (version, name) values
  ('20261118000003', 'challenges'), ('20261118000004', 'gameplay'),
  ('20261118000005', 'leaderboard_analytics_grants'), ('20261118000006', 'admin_categories')
on conflict do nothing;

commit;

-- Expected: countries 262, facts 4210, questions 45, challenges 93, admins 1
select (select count(*) from public.countries) countries, (select count(*) from public.country_facts) facts,
  (select count(*) from public.questions) questions, (select count(*) from public.challenges) challenges,
  (select count(*) from public.user_roles where role = 'admin') admins;
SQL
} | sed 's/\$\$/$fn$/g' > "$OUT"
echo "wrote $OUT ($(wc -c < "$OUT") bytes)"
