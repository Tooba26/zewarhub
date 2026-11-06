#!/bin/sh
# Runs once, when the local PostgreSQL volume is first created. Production creates the role and
# sets its password through its own secret management (see docs/deployment.md).
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v app_password="$ZEWAR_APP_DB_PASSWORD" <<'SQL'
CREATE ROLE zewar_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS
  PASSWORD :'app_password';
SQL
