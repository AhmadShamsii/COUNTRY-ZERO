#!/usr/bin/env bash
# Drops app objects in the local database, re-applies migrations and the seed.
set -euo pipefail
source "$(dirname "$0")/env.sh"
psql "$DB_URL" -q -v ON_ERROR_STOP=1 <<SQL
drop schema if exists public cascade;
create schema public;
grant usage on schema public to anon, authenticated, service_role;
grant all on schema public to postgres;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
delete from auth.users;
SQL
for f in "$ROOT"/supabase/migrations/*.sql; do psql "$DB_URL" -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null; done
psql "$DB_URL" -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/seed.sql" >/dev/null
# Local-only fixture questions (never applied to the hosted project).
[ -f "$ROOT/supabase/dev-fixtures.sql" ] && psql "$DB_URL" -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/dev-fixtures.sql" >/dev/null
# The old development schedule predates the 2026-12 tier rules, so the server refuses it; a fresh one comes with the
# phase 4 switch-over. Keep going without it instead of failing the reset.
if [ -f "$ROOT/supabase/seed-challenges.sql" ]; then
  psql "$DB_URL" -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/seed-challenges.sql" >/dev/null 2>&1 || echo "Note: development challenges skipped (they break the 2026-12 tier rules)"
fi
psql "$DB_URL" -q -c "notify pgrst, 'reload schema'"
echo "Database reset with migrations + seed"
