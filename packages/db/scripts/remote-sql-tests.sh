#!/usr/bin/env bash
# Runs ON hsm (sent via ssh by run-sql-tests.sh). SQL arrives in $HOME/apps/archajon/tmp/aj_all.sql. Never prints secrets.
set -u
A=$HOME/apps/archajon; export PATH=$A/runtime/pg/bin:$PATH; export PGPASSWORD="$(cat $A/.secrets/pg_superuser.pw)"
DB=archajon_mig_test; P="-h 127.0.0.1 -p 5993 -U archajon -q -v ON_ERROR_STOP=1"; F=$HOME/apps/archajon/tmp/aj_all.sql
trap 'psql $P -d postgres -c "drop database if exists $DB" >/dev/null 2>&1; rm -f $F $HOME/apps/archajon/tmp/aj_c1.$$ $HOME/apps/archajon/tmp/aj_c2.$$' EXIT
psql $P -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
psql $P -d $DB -f $F 2>&1 | grep -E "PASS|ERROR|FAIL|assert"; [ "${PIPESTATUS[0]}" = 0 ] || { echo "SQL TESTS FAILED"; exit 1; }

# concurrency 1: two sessions claim from 6 jobs while each holds its lock for 2 s -> no overlap
psql $P -d $DB -f - >/dev/null <<'SQL'
insert into jobs.jobs(user_id,kind,params,idempotency_key) select 7,'poem','{}','c'||g from generate_series(1,6) g;
delete from jobs.jobs where idempotency_key not like 'c%';
SQL
claim() { psql $P -d $DB -At -c "begin; select id from jobs.claim('$1', 3); select pg_sleep(2); commit;" 2>&1 | grep -E "^[0-9a-f-]{36}$"; }
T0=$(date +%s.%N)
claim w1 > $HOME/apps/archajon/tmp/aj_c1.$$ & claim w2 > $HOME/apps/archajon/tmp/aj_c2.$$ & wait
WALL=$(echo "$(date +%s.%N) - $T0" | bc -l 2>/dev/null || python3 -c "import time;print(0)")
N1=$(wc -l < $HOME/apps/archajon/tmp/aj_c1.$$); N2=$(wc -l < $HOME/apps/archajon/tmp/aj_c2.$$); OV=$(sort $HOME/apps/archajon/tmp/aj_c1.$$ $HOME/apps/archajon/tmp/aj_c2.$$ | uniq -d | wc -l)
FAST=$(python3 -c "print(1 if float('${WALL:-99}') < 3.5 else 0)")
if [ "$N1" = 3 ] && [ "$N2" = 3 ] && [ "$OV" = 0 ] && [ "$FAST" = 1 ]; then echo "CONCURRENT JOB CLAIM PASS (3+3, overlap 0, wall ${WALL}s: sessions did not block each other)"; else echo "CONCURRENT JOB CLAIM FAIL ($N1+$N2, overlap $OV, wall ${WALL}s; blocking suggests missing SKIP LOCKED)"; exit 1; fi

# concurrency 2: 30 parallel sessions, same idempotency key, on an EXISTING account (a new account would serialize via the insert)
TD=$HOME/apps/archajon/tmp
psql $P -d $DB -At -c "select balance from ledger.apply_entry(5005, 1, 'signup_bonus', null, 'pre')" >/dev/null
# barrier: a holder session keeps an advisory lock; the 30 sessions connect, queue on the shared lock, and all start together on release
psql $P -d $DB -At -c "select pg_advisory_lock(42); select pg_sleep(3)" >/dev/null 2>&1 &
sleep 0.7
seq 30 | xargs -P 30 -I{} psql $P -d $DB -At -c "select pg_advisory_lock_shared(42)" -c "select duplicate from ledger.apply_entry(5005, 10, 'referral', null, 'race1')" >$TD/aj_r.$$ 2>&1
wait
F_CNT=$(grep -c '^f$' $TD/aj_r.$$); T_CNT=$(grep -c '^t$' $TD/aj_r.$$); ERR=$(grep -ci 'error' $TD/aj_r.$$); rm -f $TD/aj_r.$$
BAL=$(psql $P -d $DB -At -c "select balance from ledger.accounts where user_id=5005")
ENT=$(psql $P -d $DB -At -c "select count(*) from ledger.entries where idempotency_key='race1'")
if [ "$BAL" = 11 ] && [ "$ENT" = 1 ] && [ "$F_CNT" = 1 ] && [ "$T_CNT" = 29 ] && [ "$ERR" = 0 ]; then echo "CONCURRENT IDEMPOTENCY PASS (30 sessions: 1 original + 29 duplicates, balance 11, no errors)"; else echo "CONCURRENT IDEMPOTENCY FAIL (original=$F_CNT duplicates=$T_CNT errors=$ERR balance=$BAL entries=$ENT)"; exit 1; fi
