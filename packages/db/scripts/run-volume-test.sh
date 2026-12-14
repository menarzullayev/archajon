#!/usr/bin/env bash
# Volume + query-plan check on the dev PostgreSQL host (ssh alias `hsm`): applies all migrations to a scratch DB, loads the
# synthetic volume (tests/volume/seed.sql), runs tests/volume/explain.sql, prints the report and drops the DB.
# Prints stage timings (progress). Usage: bash scripts/run-volume-test.sh
#   KEEP=1  keep the loaded DB after the run (about 2.2 GB; drop it yourself: see the last line printed)
#   LOAD=1  after the plan checks, run pgbench write/read mixes (about 1 minute) and check throughput + ledger consistency
#   REUSE=1 skip create + migrations + seed and only apply EXTRA=<file.sql> (e.g. a new migration) before the checks
set -eu
cd "$(dirname "$0")/.."
cat migrations/*.sql | ssh -o BatchMode=yes hsm 'mkdir -p $HOME/apps/archajon/tmp && cat > $HOME/apps/archajon/tmp/vol_mig.sql'
ssh -o BatchMode=yes hsm 'cat > $HOME/apps/archajon/tmp/vol_seed.sql' < tests/volume/seed.sql
ssh -o BatchMode=yes hsm 'cat > $HOME/apps/archajon/tmp/vol_explain.sql' < tests/volume/explain.sql
if [ -n "${EXTRA:-}" ]; then ssh -o BatchMode=yes hsm 'cat > $HOME/apps/archajon/tmp/vol_extra.sql' < "$EXTRA"; fi
ssh -o BatchMode=yes hsm "KEEP=${KEEP:-} REUSE=${REUSE:-} LOAD=${LOAD:-} bash -s" <<'REMOTE'
set -u
A=$HOME/apps/archajon; export PATH=$A/runtime/pg/bin:$PATH; export PGPASSWORD="$(cat $A/.secrets/pg_superuser.pw)"
DB=archajon_volume; P="-h 127.0.0.1 -p 5993 -U archajon -q -v ON_ERROR_STOP=1"; T=$A/tmp
trap '[ -n "$KEEP" ] || psql $P -d postgres -c "drop database if exists $DB" >/dev/null 2>&1; [ -n "$KEEP" ] && echo "kept: psql -d $DB (drop database $DB when done)"; rm -f $T/vol_*.sql' EXIT
START=$(date +%s); stamp() { echo "[$(( $(date +%s) - START ))s] $1"; }
if [ -z "$REUSE" ]; then
psql $P -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
psql $P -d $DB -f $T/vol_mig.sql >/dev/null 2>&1 || { echo "migrations failed"; exit 1; }; stamp "migrations applied"
psql $P -d $DB -f $T/vol_seed.sql 2>&1 | while IFS= read -r l; do case "$l" in STAGE*) stamp "$l";; *) echo "$l";; esac; done; [ "${PIPESTATUS[0]}" = 0 ] || { echo "seed failed"; exit 1; }
fi
if [ -f $T/vol_extra.sql ]; then psql $P -d $DB -f $T/vol_extra.sql >/dev/null || { echo "extra sql failed"; exit 1; }; psql $P -d $DB -c analyze >/dev/null; stamp "extra sql applied"; fi
stamp "seed done; DB size $(psql $P -d $DB -At -c "select pg_size_pretty(pg_database_size('$DB'))")"
psql $P -d $DB -f $T/vol_explain.sql; RC=$?
stamp "explain checks finished (exit $RC)"
if [ -n "$LOAD" ] && [ "$RC" = 0 ]; then
  cat > $T/lt_apply.sql <<'LT'
\set u random(1, 1000000)
\set k random(1, 2000000000)
select * from ledger.apply_entry(:u, 1, 'signup_bonus', null, 'lt-r-' || :k);
LT
  cat > $T/lt_hot.sql <<'LT'
\set u random(1, 100)
\set k random(1, 2000000000)
select * from ledger.apply_entry(:u, 1, 'signup_bonus', null, 'lt-h-' || :k);
LT
  cat > $T/lt_read.sql <<'LT'
\set o random(1, 1000000)
select display_name, score from core.guesses where tree_id = (select id from tid where owner = :o) and deleted_at is null order by score desc, created_at, id limit 50;
LT
  cat > $T/lt_guess.sql <<'LT'
\set o random(1, 1000000)
\set g random(1, 1000000)
insert into core.guesses(tree_id, guesser_id, display_name, score, answers) select id, :g, 'Load', 5, '[]' from tid where owner = :o on conflict do nothing;
LT
  PB="pgbench -h 127.0.0.1 -p 5993 -U archajon -n -c 32 -j 8 -T 20"
  BAL0=$(psql $P -d $DB -At -c "select sum(balance) from ledger.accounts where user_id <= 100")
  stamp "load: apply_entry on random accounts, 32 clients, 20 s"
  OUT1=$($PB -f $T/lt_apply.sql@1 $DB 2>&1); echo "$OUT1" | grep -E "tps =|latency average|failed" | sed 's/^/    /'
  stamp "load: apply_entry on 100 hot accounts, 32 clients, 20 s"
  OUT2=$($PB -f $T/lt_hot.sql@1 $DB 2>&1); echo "$OUT2" | grep -E "tps =|latency average|failed" | sed 's/^/    /'
  stamp "load: 80% reads + 20% guess inserts, 32 clients, 20 s"
  OUT3=$($PB -f $T/lt_read.sql@8 -f $T/lt_guess.sql@2 $DB 2>&1); echo "$OUT3" | grep -E "tps =|latency average|failed" | sed 's/^/    /'
  BAL1=$(psql $P -d $DB -At -c "select sum(balance) from ledger.accounts where user_id <= 100")
  HOTN=$(psql $P -d $DB -At -c "select count(*) from ledger.entries where idempotency_key like 'lt-%' and user_id <= 100")
  BAD=$(psql $P -d $DB -At -c "select count(*) from ledger.accounts a where a.user_id <= 100 and a.balance <> coalesce((select e.balance_after from ledger.entries e where e.user_id = a.user_id order by e.id desc limit 1), a.balance)")
  tps() { echo "$1" | sed -n 's/^tps = \([0-9.]*\).*/\1/p' | head -1; }
  FAILS=$(echo "$OUT1$OUT2$OUT3" | grep -cE "number of failed transactions: [1-9]")
  T1=$(tps "$OUT1"); T2=$(tps "$OUT2"); T3=$(tps "$OUT3")
  stamp "load: tps random=$T1 hot=$T2 mixed=$T3; hot entries=$HOTN, balance moved by $((BAL1 - BAL0)); inconsistent hot accounts=$BAD; runs with failures=$FAILS"
  ok() { python3 -c "import sys; sys.exit(0 if float('${1:-0}') >= $2 else 1)"; }
  if ok "$T1" 300 && ok "$T2" 150 && ok "$T3" 300 && [ "$((BAL1 - BAL0))" = "$HOTN" ] && [ "$BAD" = 0 ] && [ "$FAILS" = 0 ]; then echo "LOAD CHECK PASS"; else echo "LOAD CHECK FAIL"; RC=4; fi
fi
exit $RC
REMOTE
