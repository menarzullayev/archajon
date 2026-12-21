-- 0074 Qurilmalar: the client platform of each sign-in (core.user_sessions), next to the existing user_clients row. Additive: one nullable column.
alter table core.user_sessions add column platform text check (platform in ('ios','android','tdesktop','macos','web','other'));
