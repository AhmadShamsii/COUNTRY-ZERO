#!/usr/bin/env bash
# Starts Postgres, Supabase Auth, PostgREST and the API gateway in the background.
set -euo pipefail
source "$(dirname "$0")/env.sh"
source "$LOCAL/stack.env"
mkdir -p "$LOCAL/logs"; chmod 777 "$LOCAL/logs"
if ! pg_run "$PGBIN/pg_ctl -D $PGDATA status" >/dev/null 2>&1; then
  pg_run "$PGBIN/pg_ctl -D $PGDATA -o '-p $PGPORT -k /tmp -c listen_addresses=127.0.0.1' -l $LOCAL/logs/postgres.log start" >/dev/null
fi
for i in $(seq 1 30); do psql "$DB_URL" -tAc 'select 1' >/dev/null 2>&1 && break; sleep 0.5; done
psql "$DB_URL" -q -f "$ROOT/scripts/local-stack/bootstrap.sql" >/dev/null
# Supabase Auth (runs its own migrations into the auth schema)
if ! curl -sf "http://127.0.0.1:$AUTH_PORT/health" >/dev/null 2>&1; then
  ( cd "$LOCAL/auth" && \
    GOTRUE_DB_DRIVER=postgres \
    DATABASE_URL="postgres://supabase_auth_admin:auth-admin-local@127.0.0.1:$PGPORT/postgres?search_path=auth" \
    GOTRUE_DB_MIGRATIONS_PATH="$LOCAL/auth/migrations" \
    GOTRUE_API_HOST=127.0.0.1 PORT=$AUTH_PORT API_EXTERNAL_URL="http://127.0.0.1:$GATEWAY_PORT/auth/v1" \
    GOTRUE_SITE_URL="http://127.0.0.1:5173" GOTRUE_URI_ALLOW_LIST="http://127.0.0.1:4173/**,http://127.0.0.1:5173/**,http://localhost:5173/**" \
    GOTRUE_JWT_SECRET="$JWT_SECRET" GOTRUE_JWT_EXP=3600 GOTRUE_JWT_AUD=authenticated \
    GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated GOTRUE_JWT_ADMIN_ROLES=service_role \
    GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED=true GOTRUE_SECURITY_MANUAL_LINKING_ENABLED=true GOTRUE_MAILER_AUTOCONFIRM=true GOTRUE_DISABLE_SIGNUP=false \
    GOTRUE_PASSWORD_MIN_LENGTH=8 GOTRUE_RATE_LIMIT_HEADER="" GOTRUE_RATE_LIMIT_EMAIL_SENT=1000 \
    GOTRUE_RATE_LIMIT_TOKEN_REFRESH=1000 GOTRUE_RATE_LIMIT_VERIFY=1000 GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED=true \
    GOTRUE_LOG_LEVEL=warn \
    nohup ./auth > "$LOCAL/logs/auth.log" 2>&1 & echo $! > "$LOCAL/auth.pid" )
fi
# PostgREST
if ! curl -sf "http://127.0.0.1:$REST_PORT/" >/dev/null 2>&1; then
  cat > "$LOCAL/postgrest.conf" <<CONF
db-uri = "postgres://authenticator:authenticator-local@127.0.0.1:$PGPORT/postgres"
db-schemas = "public"
db-anon-role = "anon"
db-extra-search-path = "public, extensions"
jwt-secret = "$JWT_SECRET"
server-host = "127.0.0.1"
server-port = $REST_PORT
db-max-rows = 1000
CONF
  nohup "$LOCAL/bin/postgrest" "$LOCAL/postgrest.conf" > "$LOCAL/logs/postgrest.log" 2>&1 & echo $! > "$LOCAL/postgrest.pid"
fi
if ! curl -sf "http://127.0.0.1:$GATEWAY_PORT/__health" >/dev/null 2>&1; then
  ANON_KEY="$ANON_KEY" SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" nohup node "$ROOT/scripts/local-stack/gateway.mjs" > "$LOCAL/logs/gateway.log" 2>&1 & echo $! > "$LOCAL/gateway.pid"
fi
for i in $(seq 1 40); do curl -sf "http://127.0.0.1:$AUTH_PORT/health" >/dev/null 2>&1 && curl -sf "http://127.0.0.1:$GATEWAY_PORT/__health" >/dev/null 2>&1 && break; sleep 0.5; done
echo "Local stack running: API http://127.0.0.1:$GATEWAY_PORT  DB $DB_URL"
