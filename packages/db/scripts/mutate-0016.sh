#!/usr/bin/env bash
# Mutation proof for migration 0016: every mutation below breaks one rule; the SQL suite must FAIL for each one.
# Usage: bash scripts/mutate-0016.sh   (runs on the dev host through run-sql-tests.sh; prints CAUGHT / SURVIVED per mutation)
cd "$(dirname "$0")/.."
declare -a NAMES EXPRS
add() { NAMES+=("$1"); EXPRS+=("$2"); }
add "notification claim: no SKIP LOCKED"     's#order by x.send_after, x.id limit p_n for update skip locked#order by x.send_after, x.id limit p_n#'
add "moderation does not notify"             's#and new.kind in (.warn.,.hide.,.remove.,.ban.,.unban.,.restore.) then#and false then#'
add "notify preference ignored"              's#if not p_transactional and p_kind in (.guess_received., .gift_received.) then#if false then#'
add "retention accepts zero days"            's#if p_events_days < 1 or p_jobs_days < 1 then#if false then#'
add "job-event drop not a definer"           's#language sql security definer set search_path = pg_catalog, jobs, public#language sql set search_path = pg_catalog, jobs, public#'
add "gift replay not idempotent"             's#values (p_order, p_tree, p_sender, p_gift, p_stars) on conflict (id) do nothing;#values (p_order, p_tree, p_sender, p_gift, p_stars);#'
add "gift price not checked"                 's#if v_price is null or v_price <> v_pay.stars then#if v_price is null then#'
add "notifications retry forever"            's#status = case when attempts >= 5 then .failed. else .pending. end#status = '"'"'pending'"'"'#'
add "job-event partitions keep DELETE"       's#execute format(.revoke update, delete on %s from archajon_jobs., r.part);#null;#'
add "rate limit never refuses"               's#return c <= p_max;#return true;#'
add "retention drops every month"            's#if (to_date(substr(r.relname, length(rel) + 2), .YYYY_MM.) + interval .1 month.) < cutoff then#if true then#'
add "sweeper skips due check"                's#where status = .grace. and grace_until <= now() order by grace_until#where status = '"'"'grace'"'"' order by grace_until#'
add "role timeouts missing"                  's#alter role archajon_core      set statement_timeout = .15s.;##'
caught=0; survived=0
for i in "${!NAMES[@]}"; do
  if [ -n "${ONLY:-}" ] && [[ ! "${NAMES[$i]}" =~ ${ONLY} ]]; then continue; fi
  out=$(MUTATE_SED="${EXPRS[$i]}" bash scripts/run-sql-tests.sh 2>&1)
  if grep -qE "SQL TESTS FAILED|UPGRADE FAIL|CONCURRENT .* FAIL|ERROR" <<<"$out"; then echo "CAUGHT   ${NAMES[$i]}"; caught=$((caught+1)); else echo "SURVIVED ${NAMES[$i]}"; survived=$((survived+1)); fi
done
echo "mutations: caught=$caught survived=$survived of ${#NAMES[@]}"
[ "$survived" = 0 ]
# the mutated runs reset the shared role settings: finish with a normal run so every role has its timeouts again
bash scripts/run-sql-tests.sh >/dev/null 2>&1 && echo "roles restored by a clean run" || echo "WARNING: the clean run failed; role timeouts may be missing until the next clean run"
