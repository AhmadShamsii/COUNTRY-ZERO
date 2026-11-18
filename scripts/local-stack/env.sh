# Shared settings for the local stack (sourced by the other scripts).
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
LOCAL="$ROOT/.local"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
PGDATA="$LOCAL/pgdata"
PGPORT=54322
DB_URL="postgresql://postgres@127.0.0.1:$PGPORT/postgres"
AUTH_PORT=9999
REST_PORT=3000
GATEWAY_PORT=54321
pg_run() { if [ "$(id -u)" = "0" ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }
