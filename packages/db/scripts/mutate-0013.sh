#!/usr/bin/env bash
# Mutation proof for migration 0013: every mutation below breaks one rule; the SQL suite must FAIL for each one.
# Usage: bash scripts/mutate-0013.sh   (runs on the dev host through run-sql-tests.sh; prints CAUGHT / SURVIVED per mutation)
cd "$(dirname "$0")/.."
declare -a NAMES EXPRS
add() { NAMES+=("$1"); EXPRS+=("$2"); }
add "schedule claim: no SKIP LOCKED"        's#for update skip locked limit 1#limit 1#'
add "appeal decision: no row lock"          's#select \* into ap from core.moderation_appeals where id = p_appeal for update;#select * into ap from core.moderation_appeals where id = p_appeal;#'
add "retention floor removed"               's#greatest(1, round(#greatest(0, round(#'
add "soft delete: ownership not checked"    's#if not (allowed or p_moderation) then#if false then#'
add "restore: moderation removal undoable"  's#if by_mod then raise#if false then raise#'
add "restore: window not enforced"          's#if del_at < now() - make_interval(days => core.retention_days(.soft_delete.restore_days., 30)) then#if false then#'
add "letter_is_open ignores deletion"       's#l.id = p_letter and l.deleted_at is null and t.deleted_at is null#l.id = p_letter#'
add "personal tree unique ignores deleted"  's#on core.trees(owner_id) where kind = .personal. and deleted_at is null#on core.trees(owner_id) where kind = '"'"'personal'"'"'#'
add "scan status can regress"               's#if old.scan_status = .blocked. or new.scan_status = .pending. then#if false then#'
add "audit partitions keep DELETE"          's#execute format(.revoke update, delete on %s from archajon_core., r.part);#null;#'
add "default-partition rows not moved"      's#      if parked then#      if false then#'
add "drop_old drops every month"            's#if (month_start + interval .1 month.) < (now() - make_interval(days => p_keep_days)) then#if true then#'
add "unban does not lift the ban"           's#update core.user_bans set lifted_at = now() where user_id = subj and lifted_at is null;#null;#'
add "appeal window not enforced"            's#if a.created_at < now() - make_interval(days => core.retention_days(.moderation.appeal_days., 30)) then#if false then#'
add "anonymize leaves ciphertext"           's#set body = .\[deleted\]., body_enc = null, key_id = null from#set body = '"'"'[deleted]'"'"' from#'
add "secret plain/enc xor dropped"          's#add constraint anon_secrets_body_xor check ((body is not null) <> (body_enc is not null))#add constraint anon_secrets_body_xor check (true)#'
add "report can be reused"                  's#if not found then raise exception .AJ_REPORT_NOT_OPEN#if false then raise exception '"'"'AJ_REPORT_NOT_OPEN#'
add "upgrade drops old audit rows"          's#target_id, details from core.audit_log_old;#target_id, details from core.audit_log_old where false;#'
add "sequence ownership not moved"          's#alter sequence analytics.events_id_seq owned by analytics.events.id;##'
add "schedule lease not checked"            's#where name = p_name and locked_by = p_worker;#where name = p_name;#'
add "media can be scanned twice"            's# where id = p_media and scan_status = .pending.;# where id = p_media;#'
add "soft-deleted guess blocks a new one"   's#create unique index guesses_one_per_user on core.guesses(tree_id, guesser_id) where deleted_at is null;#create unique index guesses_one_per_user on core.guesses(tree_id, guesser_id);#'
caught=0; survived=0
for i in "${!NAMES[@]}"; do
  out=$(MUTATE_SED="${EXPRS[$i]}" bash scripts/run-sql-tests.sh 2>&1)
  if grep -qE "SQL TESTS FAILED|UPGRADE FAIL|CONCURRENT .* FAIL|ERROR" <<<"$out"; then echo "CAUGHT   ${NAMES[$i]}"; caught=$((caught+1)); else echo "SURVIVED ${NAMES[$i]}"; survived=$((survived+1)); fi
done
echo "mutations: caught=$caught survived=$survived of ${#NAMES[@]}"
[ "$survived" = 0 ]
