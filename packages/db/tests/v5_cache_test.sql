-- ARCHA.20 tests (migration 0015): leaderboard cache, media scan queue, export queue, group members.
do $$
declare
  t uuid; t2 uuid; t3 uuid; n int; r record; m1 bigint; m2 bigint; e1 uuid; e2 uuid; paths text[]; lid bigint;
begin
  insert into core.users(id, first_name, region) values (9501,'A','samarqand'),(9502,'B','samarqand'),(9503,'C','buxoro'),(9504,'D',null),(9505,'E','buxoro'),(9506,'G1',null),(9507,'G2',null),(9508,'G3',null);
  insert into core.trees(id, owner_id, title, topic, created_at) values
    ('00000000-0000-0000-0000-0000000095a1', 9501, 'A', 'friends', now() - interval '3 days'),
    ('00000000-0000-0000-0000-0000000095a2', 9502, 'B', 'friends', now() - interval '2 days'),
    ('00000000-0000-0000-0000-0000000095a3', 9503, 'C', 'friends', now() - interval '1 day'),
    ('00000000-0000-0000-0000-0000000095a4', 9504, 'D', 'friends', now()),
    ('00000000-0000-0000-0000-0000000095a5', 9505, 'E', 'friends', now());
  -- guesses: A gets 3 (two old), B gets 2, C gets 2 (tie with B on count, but newer tree), D gets 1, E gets 1 deleted
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at) values
    ('00000000-0000-0000-0000-0000000095a1', 9506, 'x', 1, '[]', now() - interval '3 days'),
    ('00000000-0000-0000-0000-0000000095a1', 9507, 'x', 1, '[]', now() - interval '2 days'),
    ('00000000-0000-0000-0000-0000000095a1', 9508, 'x', 1, '[]', now() - interval '1 hour'),
    ('00000000-0000-0000-0000-0000000095a2', 9506, 'x', 1, '[]', now() - interval '1 hour'),
    ('00000000-0000-0000-0000-0000000095a2', 9507, 'x', 1, '[]', now() - interval '2 hours'),
    ('00000000-0000-0000-0000-0000000095a3', 9506, 'x', 1, '[]', now() - interval '1 hour'),
    ('00000000-0000-0000-0000-0000000095a3', 9507, 'x', 1, '[]', now() - interval '2 hours'),
    ('00000000-0000-0000-0000-0000000095a4', 9506, 'x', 1, '[]', now() - interval '1 hour');
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at, deleted_at) values ('00000000-0000-0000-0000-0000000095a5', 9506, 'x', 1, '[]', now(), now());

  select array_agg(x order by x) into paths from (select scope_name || ':' || n_rows as x from core.refresh_leaderboard()) s;
  assert paths is not null and array_length(paths, 1) = 2, 'both scopes refreshed';
  -- day: only guesses of the last 24 h and live trees: A=1, B=2, C=2, D=1  -> B, C (older tree first), then A, D
  assert (select array_agg(tree_id order by rank) from core.leaderboard_cache where scope = 'day' and tree_id::text like '%95a%') =
         array['00000000-0000-0000-0000-0000000095a2','00000000-0000-0000-0000-0000000095a3','00000000-0000-0000-0000-0000000095a1','00000000-0000-0000-0000-0000000095a4']::uuid[], 'day order: count desc, then older tree, then id';
  -- region: all-time counts, only users that have a region: samarqand A=3, B=2 ; buxoro C=2, E=0 (deleted guess does not count); D has no region
  assert (select array_agg(tree_id order by rank) from core.leaderboard_cache where scope = 'region' and scope_value = 'samarqand' and tree_id::text like '%95a%') =
         array['00000000-0000-0000-0000-0000000095a1','00000000-0000-0000-0000-0000000095a2']::uuid[], 'samarqand region order';
  assert (select array_agg(guess_count order by rank) from core.leaderboard_cache where scope = 'region' and scope_value = 'buxoro' and tree_id::text like '%95a%') = array[2, 0], 'buxoro counts: the deleted guess is not counted';
  assert not exists (select 1 from core.leaderboard_cache where tree_id = '00000000-0000-0000-0000-0000000095a4' and scope = 'region'), 'users without a region are not in a region board';
  -- a deleted tree and a team tree never appear; a second refresh replaces rows instead of adding to them
  update core.trees set deleted_at = now() where id = '00000000-0000-0000-0000-0000000095a2';
  select count(*) into n from core.leaderboard_cache;
  perform core.refresh_leaderboard();
  assert not exists (select 1 from core.leaderboard_cache where tree_id = '00000000-0000-0000-0000-0000000095a2'), 'deleted tree dropped on refresh';
  assert (select count(*) from core.leaderboard_cache) <= n, 'refresh replaces, never accumulates';
  assert (select max(rank) from core.leaderboard_cache) <= 100, 'at most 100 per board';

  -- ===== media scan queue =====
  insert into core.letters(tree_id, author_id, body) values ('00000000-0000-0000-0000-0000000095a1', 9506, 'm1') returning id into lid;
  insert into core.letter_media(letter_id, kind, tg_file_id, duration_sec, bytes) values (lid, 'voice', 'AgADBAADmedia_95_1', 3, 500) returning id into m1;
  insert into core.letters(tree_id, author_id, body) values ('00000000-0000-0000-0000-0000000095a1', 9507, 'm2') returning id into lid;
  insert into core.letter_media(letter_id, kind, tg_file_id, duration_sec, bytes) values (lid, 'video', 'AgADBAADmedia_95_2', 3, 500) returning id into m2;
  assert (select count(*) from core.claim_pending_media(1)) = 1, 'claims one';
  assert (select count(*) from core.claim_pending_media(10)) = 1, 'the claimed one is not handed out again; the other is';
  assert (select count(*) from core.claim_pending_media(10)) = 0, 'nothing left while both are leased';
  update core.letter_media set scan_claimed_at = now() - interval '11 minutes' where id = m1;
  assert (select id from core.claim_pending_media(10)) = m1, 'an unfinished lease is taken over after 10 minutes';
  assert core.record_media_scan(m1, 'clean', 'audio/ogg', repeat('d', 64)) = 'clean', 'clean recorded';
  assert (select mime || ':' || scan_status from core.letter_media where id = m1) = 'audio/ogg:clean', 'mime stored';
  assert core.record_media_scan(m1, 'blocked', null, null) is null, 'a decided file is not decided twice';
  assert core.record_media_scan(m2, 'blocked', 'video/mp4', repeat('e', 64), 'engine: Eicar') = 'blocked', 'blocked recorded';
  insert into core.letters(tree_id, author_id, body) values ('00000000-0000-0000-0000-0000000095a1', 9508, 'm3') returning id into lid;
  insert into core.letter_media(letter_id, kind, tg_file_id, duration_sec, bytes) values (lid, 'video', 'AgADBAADmedia_95_3', 3, 500) returning id into m2;
  assert core.record_media_scan(m2, 'clean', 'video/mp4', repeat('e', 64)) = 'blocked', 'the same bytes as a blocked file can never be clean';
  begin perform core.record_media_scan(m2, 'maybe', null, null); raise exception 'bad status'; exception when sqlstate 'AJ017' then null; end;

  -- ===== group members =====
  perform core.confirm_member(-9501, 'Friends', 9506, true);
  assert core.is_member(-9501, 9506) and not core.is_member(-9501, 9507) and not core.is_member(-9502, 9506), 'membership is per chat and per user';
  assert (select title from core.groups where chat_id = -9501) = 'Friends', 'group row created';
  perform core.confirm_member(-9501, null, 9506, true);
  assert (select title from core.groups where chat_id = -9501) = 'Friends', 'an unknown title never wipes the stored one';
  perform core.confirm_member(-9501, 'Friends 2', 9506, false);
  assert not core.is_member(-9501, 9506), 'leaving removes access';
  assert (select title from core.groups where chat_id = -9501) = 'Friends 2', 'title updates';
  perform core.confirm_member(-9501, 'Friends 2', 9506, true);
  assert core.is_member(-9501, 9506), 'rejoining restores access';
  update core.group_members set verified_at = now() - interval '31 days';
  assert not core.is_member(-9501, 9506), 'a confirmation older than 30 days is not enough';
  update core.group_members set verified_at = now() - interval '91 days';
  assert (select deleted from core.purge_expired() where item = 'group_members') = 1, 'old memberships purged';

  -- ===== export queue =====
  delete from core.data_exports;   -- earlier suites leave their own rows
  e1 := core.request_export(9501);
  e2 := core.request_export(9502);
  assert (select count(*) from core.claim_export()) = 1 and (select count(*) from core.claim_export()) = 1, 'two exports, two claims';
  assert (select count(*) from core.claim_export()) = 0, 'nothing left while both are being built';
  assert core.fail_export(e2, 'boom'), 'failure accepted';
  assert (select status || ':' || error from core.data_exports where id = e2) = 'failed:boom', 'failure recorded';
  assert core.finish_export(e1, 'exports/' || e1 || '.json', 1234) = true, 'finish';
  assert core.finish_export(e1, 'exports/x.json', 1) = false, 'finishing twice is a no-op';
  assert (select status from core.data_exports where id = e1) = 'ready' and (select expires_at - ready_at from core.data_exports where id = e1) = interval '7 days', 'ready for 7 days';
  begin perform core.finish_export(e1, '../etc/passwd', 1); exception when others then null; end;
  assert (select count(*) from core.expire_exports()) = 0, 'nothing expired yet';
  update core.data_exports set ready_at = now() - interval '8 days', expires_at = now() - interval '1 day' where id = e1;
  assert (select array_agg(asset_path) from core.expire_exports()) = array['exports/' || e1 || '.json'], 'the expired file is returned for deletion';
  assert (select status || ':' || coalesce(asset_path, 'none') from core.data_exports where id = e1) = 'expired:none', 'row keeps no file reference';
  update core.data_exports set status = 'building', claimed_at = now() - interval '16 minutes' where id = e2;
  assert (select id from core.claim_export()) = e2, 'a build that died is picked up again';

  raise notice 'V5 CACHE/MEDIA/EXPORT/MEMBERS TESTS PASS';
end $$;
do $$
begin
  set local role archajon_core;
  perform * from core.refresh_leaderboard();
  perform * from core.claim_pending_media(1);
  perform core.confirm_member(-9503, 'g', 9506, true);
  perform * from core.claim_export();
  perform * from core.expire_exports();
  reset role;
  set local role archajon_jobs;
  begin perform 1 from core.leaderboard_cache; raise exception 'jobs reads core'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'V5 ROLE TESTS PASS';
end $$;
