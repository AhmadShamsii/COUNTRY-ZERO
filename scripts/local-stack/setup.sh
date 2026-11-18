#!/usr/bin/env bash
# One-time setup: downloads official PostgREST + Supabase Auth release binaries,
# creates a local Postgres cluster and generates local-only JWT keys.
set -euo pipefail
source "$(dirname "$0")/env.sh"
mkdir -p "$LOCAL/bin"
if [ ! -x "$LOCAL/bin/postgrest" ]; then
  curl -sSL -o "$LOCAL/pgrst.tar.xz" https://github.com/PostgREST/postgrest/releases/download/v12.2.3/postgrest-v12.2.3-linux-static-x64.tar.xz
  tar -xJf "$LOCAL/pgrst.tar.xz" -C "$LOCAL/bin" && rm "$LOCAL/pgrst.tar.xz"
fi
if [ ! -x "$LOCAL/auth/auth" ]; then
  mkdir -p "$LOCAL/auth"
  curl -sSL -o "$LOCAL/auth.tgz" https://github.com/supabase/auth/releases/download/v2.180.0/auth-v2.180.0-x86.tar.gz
  tar -xzf "$LOCAL/auth.tgz" -C "$LOCAL/auth" && rm "$LOCAL/auth.tgz"
fi
if [ ! -d "$PGDATA" ]; then
  chmod 777 "$LOCAL"
  pg_run "$PGBIN/initdb -D $PGDATA -U postgres --auth=trust -E UTF8 >/dev/null"
fi
node "$ROOT/scripts/local-stack/make-keys.mjs"
echo "Local stack set up. Next: pnpm local:start && pnpm local:reset"
