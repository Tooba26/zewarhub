#!/usr/bin/env bash
# Backup and restore drill (M11). Takes a logical backup of the running database, restores it into
# a fresh database, and proves the copy is complete and still enforces its security rules:
#
#   1. every table has the same number of rows;
#   2. the migration history matches;
#   3. row-level security and its policies came back on every table;
#   4. the application role, connecting to the copy, sees no store data without a store scope.
#
# Run it against the Compose stack:   bash scripts/restore-drill.sh
# It never touches the source database. The copy, zewarhub_restore_drill, is dropped at the end
# unless KEEP=1 is set.
set -euo pipefail
# Git Bash on Windows would otherwise rewrite container paths such as /tmp.
export MSYS_NO_PATHCONV=1

cd "$(dirname "$0")/.."
DB="${POSTGRES_DB:-zewarhub}"
OWNER="${POSTGRES_USER:-zewar_owner}"
COPY="${DB}_restore_drill"
APP_PASSWORD="${ZEWAR_APP_DB_PASSWORD:-dev_only_app_password}"
COMPOSE=(docker compose)

pg() { "${COMPOSE[@]}" exec -T postgres "$@"; }
sql() { pg psql -U "$OWNER" -d "$1" -tAX -v ON_ERROR_STOP=1 -c "$2"; }

started=$(date +%s)
echo "Backing up $DB..."
pg pg_dump -U "$OWNER" --format=custom --no-owner --file=/tmp/drill.dump "$DB"
size=$(pg stat -c %s /tmp/drill.dump)
echo "  backup is $size bytes"

echo "Restoring into $COPY..."
pg dropdb -U "$OWNER" --if-exists "$COPY"
pg createdb -U "$OWNER" "$COPY"
pg pg_restore -U "$OWNER" --no-owner --exit-on-error --dbname="$COPY" /tmp/drill.dump

fail=0
check() {
  if [ "$2" = "$3" ]; then
    echo "  ok    $1"
  else
    echo "  FAIL  $1: source=$2 copy=$3"
    fail=1
  fi
}

echo "Comparing..."
tables=$(sql "$DB" "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")
for t in $tables; do
  check "rows in $t" "$(sql "$DB" "SELECT COUNT(*) FROM \"$t\"")" "$(sql "$COPY" "SELECT COUNT(*) FROM \"$t\"")"
done
check "migrations" \
  "$(sql "$DB" "SELECT string_agg(migration_name, ',' ORDER BY migration_name) FROM _prisma_migrations WHERE finished_at IS NOT NULL")" \
  "$(sql "$COPY" "SELECT string_agg(migration_name, ',' ORDER BY migration_name) FROM _prisma_migrations WHERE finished_at IS NOT NULL")"
rls="SELECT string_agg(relname, ',' ORDER BY relname) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity"
check "tables with row-level security" "$(sql "$DB" "$rls")" "$(sql "$COPY" "$rls")"
policies="SELECT COUNT(*) FROM pg_policies WHERE schemaname = 'public'"
check "row-level security policies" "$(sql "$DB" "$policies")" "$(sql "$COPY" "$policies")"
triggers="SELECT COUNT(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND NOT t.tgisinternal"
check "integrity triggers" "$(sql "$DB" "$triggers")" "$(sql "$COPY" "$triggers")"

# The application role connects to the copy exactly as the API would. Without a store in scope it
# must see no store rows at all, however many exist.
visible=$(pg env PGPASSWORD="$APP_PASSWORD" psql -h 127.0.0.1 -U zewar_app -d "$COPY" -tAX -c \
  "SELECT (SELECT COUNT(*) FROM stores) + (SELECT COUNT(*) FROM products) + (SELECT COUNT(*) FROM store_orders)")
check "store rows visible to the app role without a scope" "0" "$visible"
writable=$(pg env PGPASSWORD="$APP_PASSWORD" psql -h 127.0.0.1 -U zewar_app -d "$COPY" -tAX -c \
  "SELECT has_table_privilege('audit_logs', 'UPDATE') OR has_table_privilege('audit_logs', 'DELETE')")
check "audit log still append-only for the app role" "f" "$writable"

if [ "${KEEP:-0}" != "1" ]; then
  pg dropdb -U "$OWNER" "$COPY"
fi
pg rm -f /tmp/drill.dump

echo "Drill took $(($(date +%s) - started)) s."
if [ "$fail" -ne 0 ]; then
  echo "RESTORE DRILL FAILED"
  exit 1
fi
echo "Restore drill passed."
