-- Moslik testi (B2): an invite is a test with no partner yet. The partner is set when the second person opens the link.
-- Additive: relaxes user_b to nullable, and only while the test has no partner (invited, or expired before anyone joined).
alter table core.compat_tests alter column user_b drop not null;
alter table core.compat_tests add constraint compat_tests_partner_when_open check (state not in ('answering','done') or user_b is not null);
create index compat_tests_user_a_idx on core.compat_tests(user_a, created_at desc);
create index compat_tests_user_b_idx on core.compat_tests(user_b, created_at desc) where user_b is not null;
