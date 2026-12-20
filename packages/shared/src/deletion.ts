// decision 90: the grace period of an account deletion, in days. Mirrors the default of core.deletion_requests in packages/db/migrations/0011_global_privacy.sql (grace_until default now() + 14 days); the Mini App shows it in the delete text.
export const DELETION_GRACE_DAYS = 14;
