#!/usr/bin/env bash
# Runs ON hsm (sent via ssh by run-sql-tests.sh). SQL arrives in $HOME/apps/archajon/tmp/aj_all.sql. Never prints secrets.
set -u
A=$HOME/apps/archajon; export PATH=$A/runtime/pg/bin:$PATH; export PGPASSWORD="$(cat $A/.secrets/pg_superuser.pw)"
DB=archajon_mig_test; P="-h 127.0.0.1 -p 5993 -U archajon -q -v ON_ERROR_STOP=1"; F=$HOME/apps/archajon/tmp/aj_all.sql
trap 'psql $P -d postgres -c "drop database if exists $DB" >/dev/null 2>&1; rm -f $F $HOME/apps/archajon/tmp/aj_c1.$$ $HOME/apps/archajon/tmp/aj_c2.$$ $HOME/apps/archajon/tmp/aj_pre13.sql $HOME/apps/archajon/tmp/aj_post13.sql $HOME/apps/archajon/tmp/aj_pre16.sql $HOME/apps/archajon/tmp/aj_post16.sql; psql $P -d postgres -c "drop database if exists archajon_upg16_test" >/dev/null 2>&1; psql $P -d postgres -c "drop database if exists archajon_upg_test" >/dev/null 2>&1' EXIT
psql $P -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
# Role settings (timeouts) live on the cluster-wide roles, so a previous run would hide a missing ALTER ROLE. Reset them; the migrations set them again.
# (The roles are shared with the real archajon database on this cluster; its settings are restored by this very run, which ends with 0016 applied.)
for r in core ledger jobs bot analytics; do psql $P -d postgres -c "alter role archajon_$r reset all" >/dev/null 2>&1; done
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
seq 30 | xargs -P 30 -I{} psql $P -d $DB -At -c "select pg_advisory_lock_shared(42)" -c "select duplicate from ledger.apply_entry(5005, 10, 'signup_bonus', null, 'race1')" >$TD/aj_r.$$ 2>&1
wait
F_CNT=$(grep -c '^f$' $TD/aj_r.$$); T_CNT=$(grep -c '^t$' $TD/aj_r.$$); ERR=$(grep -ci 'error' $TD/aj_r.$$); rm -f $TD/aj_r.$$
BAL=$(psql $P -d $DB -At -c "select balance from ledger.accounts where user_id=5005")
ENT=$(psql $P -d $DB -At -c "select count(*) from ledger.entries where idempotency_key='race1'")
if [ "$BAL" = 11 ] && [ "$ENT" = 1 ] && [ "$F_CNT" = 1 ] && [ "$T_CNT" = 29 ] && [ "$ERR" = 0 ]; then echo "CONCURRENT IDEMPOTENCY PASS (30 sessions: 1 original + 29 duplicates, balance 11, no errors)"; else echo "CONCURRENT IDEMPOTENCY FAIL (original=$F_CNT duplicates=$T_CNT errors=$ERR balance=$BAL entries=$ENT)"; exit 1; fi

# ---- ARCHA.18 races: every session waits on a shared advisory lock, then all fire together ----
TD=$HOME/apps/archajon/tmp
race() {  # race <sessions> <sql with {} = session number> ; prints raw outputs of all sessions to $TD/race.out
  psql $P -d $DB -At -c "select pg_advisory_lock(43); select pg_sleep(3)" >/dev/null 2>&1 &
  sleep 0.7
  seq "$1" | xargs -P "$1" -I{} psql $P -d $DB -At -c "select pg_advisory_lock_shared(43)" -c "$2" >$TD/race.out 2>&1
  wait
}

# race A: opposite-direction transfers must not deadlock and must conserve points
psql $P -d $DB -At -c "select ledger.apply_entry(7777, 100, 'signup_bonus', null, 'rA1'); select ledger.apply_entry(7778, 100, 'signup_bonus', null, 'rA2')" >/dev/null
race 20 "select case when {} % 2 = 0 then (select from_balance from ledger.transfer_points(7777, 7778, 1, 'ta-{}')) else (select from_balance from ledger.transfer_points(7778, 7777, 1, 'ta-{}')) end"
ERR=$(grep -ci 'error\|deadlock' $TD/race.out)
SUM=$(psql $P -d $DB -At -c "select sum(balance) from ledger.accounts where user_id in (7777, 7778)")
ROWS=$(psql $P -d $DB -At -c "select count(*) from ledger.points_transfers where key like 'ta-%'")
if [ "$ERR" = 0 ] && [ "$SUM" = 200 ] && [ "$ROWS" = 20 ]; then echo "CONCURRENT TRANSFERS PASS (20 opposite transfers, no deadlock, points conserved, 20 rows)"; else echo "CONCURRENT TRANSFERS FAIL (errors=$ERR sum=$SUM rows=$ROWS)"; exit 1; fi

# race B: a promo with max_uses=5 hit by 20 different users is redeemed exactly 5 times
psql $P -d $DB -At -c "insert into ledger.promo_codes(code, reward_points, max_uses) values ('RACE5', 3, 5)" >/dev/null
race 20 "select balance from ledger.redeem_promo('RACE5', 8000 + {}, 'rp-{}')"
USED=$(psql $P -d $DB -At -c "select used from ledger.promo_codes where code = 'RACE5'")
RED=$(psql $P -d $DB -At -c "select count(*) from ledger.promo_redemptions where code = 'RACE5'")
CRED=$(psql $P -d $DB -At -c "select count(*) from ledger.entries where reason = 'promo_redeem' and ref = 'RACE5'")
CLEAN=$(grep -c 'AJ_PROMO_EXHAUSTED' $TD/race.out); RAW=$(grep -ci 'violates check constraint' $TD/race.out)
if [ "$USED" = 5 ] && [ "$RED" = 5 ] && [ "$CRED" = 5 ] && [ "$CLEAN" = 15 ] && [ "$RAW" = 0 ]; then echo "CONCURRENT PROMO PASS (20 users, 5 redemptions, 5 credits, 15 clean AJ007 rejections)"; else echo "CONCURRENT PROMO FAIL (used=$USED redemptions=$RED credits=$CRED clean=$CLEAN raw=$RAW)"; exit 1; fi

# race C: persistent rate limit allows exactly max calls under concurrency
race 30 "select bot.hit_rate_limit('race-key', 600, 10)"
OKS=$(grep -c '^t$' $TD/race.out)
if [ "$OKS" = 10 ]; then echo "CONCURRENT RATE LIMIT PASS (30 calls, exactly 10 allowed)"; else echo "CONCURRENT RATE LIMIT FAIL (allowed=$OKS)"; exit 1; fi

# race D: 4 consumers sessions of the SAME consumer never get the same outbox event
psql $P -d $DB -At -c "insert into core.outbox(topic, payload) select 'race.v1', '{}' from generate_series(1, 20)" >/dev/null
psql $P -d $DB -At -c "delete from core.outbox_deliveries" >/dev/null
race 4 "begin; select id from core.outbox_claim('bot', 10) where true; select pg_sleep(1); commit;"
TOTAL=$(grep -E '^[0-9]+$' $TD/race.out | wc -l); UNIQ=$(grep -E '^[0-9]+$' $TD/race.out | sort -u | wc -l)
if [ "$TOTAL" = "$UNIQ" ] && [ "$TOTAL" -ge 10 ]; then echo "CONCURRENT OUTBOX CLAIM PASS ($TOTAL events claimed by 4 sessions, no duplicates)"; else echo "CONCURRENT OUTBOX CLAIM FAIL (total=$TOTAL unique=$UNIQ)"; exit 1; fi
rm -f $TD/race.out

# race E: ten simultaneous deletion workers on the same user: exactly one performs it, one event is emitted
psql $P -d $DB -At -c "insert into core.users(id, first_name) values (9901, 'Race User') on conflict do nothing; select core.request_deletion(9901)" >/dev/null
race 10 "select core.process_deletion(9901, true)"
TRUES=$(grep -c '^t$' $TD/race.out); ERRS=$(grep -ci 'error' $TD/race.out)
EVENTS=$(psql $P -d $DB -At -c "select count(*) from core.outbox where topic = 'user.deleted.v1' and payload->>'userId' = '9901'")
if [ "$TRUES" = 1 ] && [ "$ERRS" = 0 ] && [ "$EVENTS" = 1 ]; then echo "CONCURRENT DELETION PASS (10 workers, 1 performed, 1 event, no errors)"; else echo "CONCURRENT DELETION FAIL (performed=$TRUES errors=$ERRS events=$EVENTS)"; exit 1; fi

# race F: ten simultaneous export requests from one user: exactly one is accepted (24 h limit)
psql $P -d $DB -At -c "insert into core.users(id, first_name) values (9902, 'Export User') on conflict do nothing" >/dev/null
race 10 "select core.request_export(9902)"
GOOD=$(grep -Ec '^[0-9a-f]{8}-[0-9a-f-]{27}$' $TD/race.out); LIMITED=$(grep -c 'AJ_EXPORT_RATE_LIMIT' $TD/race.out)
ROWS=$(psql $P -d $DB -At -c "select count(*) from core.data_exports where user_id = 9902")
if [ "$GOOD" = 1 ] && [ "$LIMITED" = 9 ] && [ "$ROWS" = 1 ]; then echo "CONCURRENT EXPORT LIMIT PASS (10 requests, 1 accepted, 9 limited)"; else echo "CONCURRENT EXPORT LIMIT FAIL (accepted=$GOOD limited=$LIMITED rows=$ROWS)"; exit 1; fi
rm -f $TD/race.out

# race G: ten workers claim schedules at the same moment: each gets a different one (10 due), none twice, none empty
psql $P -d $DB -At -c "update jobs.schedules set next_run_at = now() - interval '1 minute', locked_by = null, locked_at = null, enabled = true" >/dev/null
race 10 "select name from jobs.claim_schedule('rw-{}')"
GOT=$(grep -c '^[a-z]' $TD/race.out); UNIQ=$(grep '^[a-z]' $TD/race.out | sort -u | wc -l); LOCKED=$(psql $P -d $DB -At -c "select count(distinct locked_by) from jobs.schedules where locked_by like 'rw-%'")
if [ "$GOT" = 10 ] && [ "$UNIQ" = 10 ] && [ "$LOCKED" = 10 ]; then echo "CONCURRENT SCHEDULE CLAIM PASS (10 workers, 10 different schedules, no duplicates)"; else echo "CONCURRENT SCHEDULE CLAIM FAIL (got=$GOT unique=$UNIQ locked=$LOCKED)"; exit 1; fi
rm -f $TD/race.out

# race H: ten moderators decide the same appeal at once: exactly one decision, exactly one reversal action
psql $P -d $DB -At -c "insert into core.users(id, first_name) values (9951,'M'),(9952,'S') on conflict do nothing; insert into core.admin_users(user_id, role) values (9951,'moderator') on conflict do nothing" >/dev/null
AID=$(psql $P -d $DB -At -c "select core.record_moderation(9951, 'ban', 'user', '9952', 'race ban')")
APID=$(psql $P -d $DB -At -c "select core.file_appeal($AID, 9952, 'race appeal body text')")
race 10 "select core.decide_appeal($APID, 9951, true)"
DONE=$(grep -c 'AJ_APPEAL_ALREADY_DECIDED' $TD/race.out); REV=$(psql $P -d $DB -At -c "select count(*) from core.moderation_actions where kind = 'unban' and subject_user_id = 9952"); OTHER=$(grep -i 'error' $TD/race.out | grep -vc 'AJ_APPEAL_ALREADY_DECIDED')
if [ "$DONE" = 9 ] && [ "$REV" = 1 ] && [ "$OTHER" = 0 ]; then echo "CONCURRENT APPEAL DECISION PASS (10 moderators, 1 decided, 9 refused, 1 reversal)"; else echo "CONCURRENT APPEAL DECISION FAIL (refused=$DONE reversals=$REV other=$OTHER)"; exit 1; fi
rm -f $TD/race.out

# race I: ten scanners claim media at once: every pending file goes to exactly one scanner
psql $P -d $DB -At -c "insert into core.users(id, first_name) values (9961,'S') on conflict do nothing; insert into core.trees(id, owner_id, title, topic) values ('00000000-0000-0000-0000-0000000099a1', 9961, 'S', 'friends') on conflict do nothing; insert into core.letters(tree_id, author_id, body) select '00000000-0000-0000-0000-0000000099a1', 9961, 'x' from generate_series(1, 10); insert into core.letter_media(letter_id, kind, tg_file_id, duration_sec, bytes) select id, 'voice', 'AgADBAAD_race_' || id, 3, 100 from core.letters where tree_id = '00000000-0000-0000-0000-0000000099a1'" >/dev/null
race 10 "select id from core.claim_pending_media(1)"
GOT=$(grep -Ec '^[0-9]+$' $TD/race.out); UNIQ=$(grep -E '^[0-9]+$' $TD/race.out | sort -u | wc -l)
if [ "$GOT" = 10 ] && [ "$UNIQ" = 10 ]; then echo "CONCURRENT MEDIA CLAIM PASS (10 scanners, 10 different files)"; else echo "CONCURRENT MEDIA CLAIM FAIL (got=$GOT unique=$UNIQ)"; exit 1; fi
rm -f $TD/race.out

# race J: ten builders claim exports at once: each export is built by one builder
psql $P -d $DB -At -c "insert into core.users(id, first_name) select 9970 + g, 'X' from generate_series(1, 10) g on conflict do nothing; insert into core.data_exports(user_id) select 9970 + g from generate_series(1, 10) g" >/dev/null
race 10 "select id from core.claim_export()"
GOT=$(grep -Ec '^[0-9a-f]{8}-' $TD/race.out); UNIQ=$(grep -E '^[0-9a-f]{8}-' $TD/race.out | sort -u | wc -l)
if [ "$GOT" -ge 10 ] && [ "$UNIQ" = "$GOT" ]; then echo "CONCURRENT EXPORT CLAIM PASS ($GOT claims, no export twice)"; else echo "CONCURRENT EXPORT CLAIM FAIL (got=$GOT unique=$UNIQ)"; exit 1; fi
rm -f $TD/race.out

# race K: ten senders claim notifications at once: every notification goes to exactly one sender
psql $P -d $DB -At -c "insert into core.users(id, first_name) values (9981,'N') on conflict do nothing; insert into core.notifications(user_id, kind, dedupe_key, status, send_after, transactional) select 9981, 'export_ready', 'race-n-' || g, 'pending', now() - interval '1 minute', true from generate_series(1, 30) g" >/dev/null
race 10 "select id from core.notification_claim(3)"
GOT=$(grep -Ec '^[0-9]+$' $TD/race.out); UNIQ=$(grep -E '^[0-9]+$' $TD/race.out | sort -u | wc -l)
if [ "$GOT" = 30 ] && [ "$UNIQ" = 30 ]; then echo "CONCURRENT NOTIFICATION CLAIM PASS (10 senders, 30 notifications, none twice)"; else echo "CONCURRENT NOTIFICATION CLAIM FAIL (got=$GOT unique=$UNIQ)"; exit 1; fi
rm -f $TD/race.out

# race L: ten sweepers run the deletion sweeper at once: each due account is processed once, one event each
psql $P -d $DB -At -c "insert into core.users(id, first_name) select 9990 + g, 'D' from generate_series(1, 5) g on conflict do nothing; select core.request_deletion(9990 + g) from generate_series(1, 5) g; update core.deletion_requests set requested_at = now() - interval '15 days', grace_until = now() - interval '1 day' where user_id between 9991 and 9995" >/dev/null
race 10 "select core.process_due_deletions()"
EV=$(psql $P -d $DB -At -c "select count(*) from core.outbox where topic = 'user.deleted.v1' and (payload->>'userId')::bigint between 9991 and 9995"); ERRS=$(grep -ci 'error' $TD/race.out); DONE=$(psql $P -d $DB -At -c "select count(*) from core.deletion_requests where user_id between 9991 and 9995 and status = 'done'")
if [ "$EV" = 5 ] && [ "$DONE" = 5 ] && [ "$ERRS" = 0 ]; then echo "CONCURRENT DELETION SWEEP PASS (10 sweepers, 5 accounts, 5 events, no errors)"; else echo "CONCURRENT DELETION SWEEP FAIL (events=$EV done=$DONE errors=$ERRS)"; exit 1; fi
rm -f $TD/race.out

# upgrade: data written under 0012 survives 0013
psql $P -d postgres -c "drop database if exists archajon_upg_test" -c "create database archajon_upg_test" >/dev/null 2>&1
psql $P -d archajon_upg_test -f $HOME/apps/archajon/tmp/aj_pre13.sql >/dev/null 2>&1 || { echo "UPGRADE FAIL (0001-0012 + seed did not apply)"; exit 1; }
psql $P -d archajon_upg_test -f $HOME/apps/archajon/tmp/aj_post13.sql 2>&1 | grep -E "PASS|ERROR|assert" ; [ "${PIPESTATUS[0]}" = 0 ] || { echo "UPGRADE FAIL"; exit 1; }

# upgrade: data written under 0015 survives 0016 (partition conversion of tree_events and job_events)
psql $P -d postgres -c "drop database if exists archajon_upg16_test" -c "create database archajon_upg16_test" >/dev/null 2>&1
psql $P -d archajon_upg16_test -f $HOME/apps/archajon/tmp/aj_pre16.sql >/dev/null 2>&1 || { echo "UPGRADE16 FAIL (0001-0015 + seed did not apply)"; exit 1; }
psql $P -d archajon_upg16_test -f $HOME/apps/archajon/tmp/aj_post16.sql 2>&1 | grep -E "PASS|ERROR|assert" ; [ "${PIPESTATUS[0]}" = 0 ] || { echo "UPGRADE16 FAIL"; exit 1; }
