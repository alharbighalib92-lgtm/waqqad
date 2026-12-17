#!/usr/bin/env bash
# Starts a local PostgreSQL 16 cluster for development and tests (port 5433).
set -euo pipefail
cd "$(dirname "$0")/.."
PGBIN=${PGBIN:-/usr/lib/postgresql/16/bin}
DATA="$PWD/.pg/data"
RUN_AS=()
if [ "$(id -u)" = "0" ]; then RUN_AS=(runuser -u postgres --); fi
mkdir -p .pg
if [ "$(id -u)" = "0" ]; then chown postgres "$PWD/.pg"; fi
if [ ! -f "$DATA/PG_VERSION" ]; then
  "${RUN_AS[@]}" "$PGBIN/initdb" -D "$DATA" -U fasily --auth=trust -E UTF8 >/dev/null
fi
if ! "${RUN_AS[@]}" "$PGBIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1; then
  "${RUN_AS[@]}" "$PGBIN/pg_ctl" -D "$DATA" -o "-p 5433 -k /tmp" -l "$PWD/.pg/log" start >/dev/null
fi
for db in fasily_dev fasily_test fasily_e2e; do
  psql -h localhost -p 5433 -U fasily -d postgres -tAc "select 1 from pg_database where datname='$db'" | grep -q 1 \
    || psql -h localhost -p 5433 -U fasily -d postgres -c "create database $db" >/dev/null
done
echo "postgres ready on :5433"
