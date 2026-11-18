#!/usr/bin/env bash
# Proves that the compact hosted seed (scripts/build-hosted-seed.ts) produces exactly the
# same data as supabase/seed.sql + seed-challenges.sql, using the local database.
set -euo pipefail
source "$(dirname "$0")/env.sh"
TMP="$(mktemp -d)"
npx tsx "$ROOT/scripts/build-hosted-seed.ts" "$TMP/chunks" >/dev/null
bash "$ROOT/scripts/local-stack/reset-db.sh" >/dev/null
psql "$DB_URL" -tAf "$ROOT/scripts/local-stack/seed-fingerprint.sql" > "$TMP/a.txt"
psql "$DB_URL" -q -v ON_ERROR_STOP=1 >/dev/null <<SQL
drop schema if exists public cascade; create schema public;
grant usage on schema public to anon, authenticated, service_role; grant all on schema public to postgres;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
delete from auth.users;
SQL
for f in "$ROOT"/supabase/migrations/*.sql; do psql "$DB_URL" -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null; done
for f in "$TMP"/chunks/*.sql; do psql "$DB_URL" -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null; done
psql "$DB_URL" -tAf "$ROOT/scripts/local-stack/seed-fingerprint.sql" > "$TMP/b.txt"
cat "$TMP/a.txt"
if diff "$TMP/a.txt" "$TMP/b.txt"; then echo "IDENTICAL: hosted seed matches seed.sql"; else echo "MISMATCH"; exit 1; fi
bash "$ROOT/scripts/local-stack/reset-db.sh" >/dev/null
