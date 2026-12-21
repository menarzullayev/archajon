-- 0082 (2026-12-21, scheduled-job rewrite): indexes so each scheduled scan reads only its own window instead of the whole table.
-- ledger.scan_fraud 'velocity' counts earn entries of the last hour; without this index it scanned all ledger.entries (21.8 s on prod, limit 10 s).
create index ledger_entries_earn_created_idx on ledger.entries (created_at, user_id)
  where delta > 0 and reason in ('referral', 'daily_marathon', 'achievement', 'promo_redeem');

-- core.marathon_invite_scores looks up the personal trees created in one local day (0084).
create index trees_personal_created_idx on core.trees (created_at) where kind = 'personal';
