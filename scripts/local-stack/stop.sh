#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/env.sh"
for p in gateway postgrest auth; do [ -f "$LOCAL/$p.pid" ] && kill "$(cat "$LOCAL/$p.pid")" 2>/dev/null; rm -f "$LOCAL/$p.pid"; done
pg_run "$PGBIN/pg_ctl -D $PGDATA stop -m fast" >/dev/null 2>&1
echo "Local stack stopped"
