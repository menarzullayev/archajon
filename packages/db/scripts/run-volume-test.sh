#!/usr/bin/env bash
# Volume + query-plan check on the dev PostgreSQL host (ssh alias `hsm`): applies all migrations to a scratch DB, loads the
# synthetic volume (tests/volume/seed.sql), runs tests/volume/explain.sql, prints the report and drops the DB.
# Prints stage timings (progress). Usage: bash scripts/run-volume-test.sh
#   KEEP=1  keep the loaded DB after the run (about 2.2 GB; drop it yourself: see the last line printed)
#   REUSE=1 skip create + migrations + seed and only apply EXTRA=<file.sql> (e.g. a new migration) before the checks
set -eu
cd "$(dirname "$0")/.."
cat migrations/*.sql | ssh -o BatchMode=yes hsm 'mkdir -p $HOME/apps/archajon/tmp && cat > $HOME/apps/archajon/tmp/vol_mig.sql'
ssh -o BatchMode=yes hsm 'cat > $HOME/apps/archajon/tmp/vol_seed.sql' < tests/volume/seed.sql
ssh -o BatchMode=yes hsm 'cat > $HOME/apps/archajon/tmp/vol_explain.sql' < tests/volume/explain.sql
if [ -n "${EXTRA:-}" ]; then ssh -o BatchMode=yes hsm 'cat > $HOME/apps/archajon/tmp/vol_extra.sql' < "$EXTRA"; fi
ssh -o BatchMode=yes hsm "KEEP=${KEEP:-} REUSE=${REUSE:-} bash -s" <<'REMOTE'
set -u
A=$HOME/apps/archajon; export PATH=$A/runtime/pg/bin:$PATH; export PGPASSWORD="$(cat $A/.secrets/pg_superuser.pw)"
DB=archajon_volume; P="-h 127.0.0.1 -p 5993 -U archajon -q -v ON_ERROR_STOP=1"; T=$A/tmp
trap '[ -n "$KEEP" ] || psql $P -d postgres -c "drop database if exists $DB" >/dev/null 2>&1; [ -n "$KEEP" ] && echo "kept: psql -d $DB (drop database $DB when done)"; rm -f $T/vol_*.sql' EXIT
S0=$(date +%s); stamp() { echo "[$(( $(date +%s) - S0 ))s] $1"; }
if [ -z "$REUSE" ]; then
psql $P -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
psql $P -d $DB -f $T/vol_mig.sql >/dev/null 2>&1 || { echo "migrations failed"; exit 1; }; stamp "migrations applied"
psql $P -d $DB -f $T/vol_seed.sql 2>&1 | while IFS= read -r l; do case "$l" in STAGE*) stamp "$l";; *) echo "$l";; esac; done; [ "${PIPESTATUS[0]}" = 0 ] || { echo "seed failed"; exit 1; }
fi
if [ -f $T/vol_extra.sql ]; then psql $P -d $DB -f $T/vol_extra.sql >/dev/null || { echo "extra sql failed"; exit 1; }; psql $P -d $DB -c analyze >/dev/null; stamp "extra sql applied"; fi
stamp "seed done; DB size $(psql $P -d $DB -At -c "select pg_size_pretty(pg_database_size('$DB'))")"
psql $P -d $DB -f $T/vol_explain.sql; RC=$?
stamp "explain checks finished (exit $RC)"; exit $RC
REMOTE
