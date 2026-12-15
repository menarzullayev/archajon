-- 0027 tests: core.record_consent, core.declare_age (ARCHA.32) and jobs.job_status (ARCHA.28).
do $$
declare r record; id1 bigint; id2 bigint; d bigint; failed boolean; res text; j uuid;
begin
  insert into core.users(id, first_name, region) values (9101, 'Cons1', 'samarqand'), (9102, 'Age1', 'samarqand'), (9103, 'Age2', null), (9104, 'Under13', 'samarqand'), (9105, 'Owner1', null), (9106, 'Other1', null), (9107, 'Pending1', null);

  -- ===== record_consent =====
  select consent_id, created into r from core.record_consent(9101, 'terms', 'v1', true, 'miniapp', 'uz');
  assert r.created and r.consent_id is not null, '0027: a first consent is written';
  id1 := r.consent_id;
  select consent_id, created into r from core.record_consent(9101, 'terms', 'v1', true, 'miniapp', 'uz');
  assert not r.created and r.consent_id = id1, '0027: the same decision again writes nothing and returns the same id';
  select consent_id, created into r from core.record_consent(9101, 'terms', 'v1', false, 'miniapp', 'uz');
  assert r.created and r.consent_id > id1, '0027: revoking appends a new row';
  select consent_id, created into r from core.record_consent(9101, 'terms', 'v2', false, 'miniapp', 'uz');
  assert r.created, '0027: another version is another decision, even with the same granted value';
  assert (select count(*) from core.user_consents where user_id = 9101 and kind = 'terms') = 3, '0027: the log keeps every change';
  assert (select granted from core.user_consents_current where user_id = 9101 and kind = 'terms') = false, '0027: the current view shows the latest';
  select consent_id into id2 from core.record_consent(9101, 'privacy', 'v1', true, 'bot', 'uz');
  assert (select source from core.user_consents where id = id2) = 'bot', '0027: the source is stored';
  assert (select count(*) from core.user_consents where user_id = 9101 and kind = 'privacy') = 1, '0027: kinds are independent';
  begin perform core.record_consent(9101, 'cookies', 'v1', true, 'miniapp', 'uz'); failed := false; exception when others then failed := true; end;
  assert failed, '0027: an unknown kind is refused';
  begin perform core.record_consent(9101, 'terms', 'v1', true, 'api', 'uz'); failed := false; exception when others then failed := true; end;
  assert failed, '0027: an unknown source is refused by the table check';
  begin perform core.record_consent(999999, 'terms', 'v1', true, 'miniapp', 'uz'); failed := false; exception when others then failed := true; end;
  assert failed, '0027: a missing user is refused by the foreign key';

  -- the published document of the person's language is linked; marketing never is
  insert into core.legal_documents(kind, version, lang, url, effective_at) values ('privacy', 'doc1', 'uz', 'https://example.org/p-uz', now() - interval '1 day') returning id into d;
  select consent_id into id1 from core.record_consent(9102, 'privacy', 'doc1', true, 'miniapp', 'uz');
  assert (select document_id from core.user_consents where id = id1) = d, '0027: the legal document is linked';
  select consent_id into id1 from core.record_consent(9102, 'marketing', 'm1', true, 'miniapp', 'uz');
  assert (select document_id from core.user_consents where id = id1) is null, '0027: marketing has no legal document';
  select consent_id into id1 from core.record_consent(9102, 'terms', 'doc1', true, 'miniapp', 'uz');
  assert (select document_id from core.user_consents where id = id1) is null, '0027: no document of that kind is published: null, not an error';
  delete from core.user_consents where user_id = 9102;
  delete from core.legal_documents where id = d;

  -- ===== declare_age =====
  assert core.declare_age(9102, '13_15') = 'ok', '0027: a band is stored';
  assert (select age_band from core.users where id = 9102) = '13_15' and (select age_confirmed_at from core.users where id = 9102) is not null, '0027: band and time are stored together';
  assert core.declare_age(9102, '13_15') = 'same', '0027: the same band again is "same"';
  assert core.declare_age(9102, '18plus') = 'locked' and core.declare_age(9102, 'under13') = 'locked', '0027: another band is "locked"';
  assert (select age_band from core.users where id = 9102) = '13_15', '0027: a locked answer changes nothing';
  assert (select count(*) from core.audit_log where action = 'age.declared' and target_id = '9102') = 1, '0027: declaring is audited once';
  begin perform core.declare_age(9103, 'teen'); failed := false; exception when others then failed := true; end;
  assert failed, '0027: an unknown band is refused';
  begin perform core.declare_age(999999, '18plus'); failed := false; exception when others then failed := true; end;
  assert failed, '0027: a missing user is refused';
  assert (select age_band from core.users where id = 9103) is null, '0027: a refused call stores nothing';

  -- under13: everything identifying goes, only id + band stay
  update core.users set username = 'child_u', last_name = 'Familiya' where id = 9104;
  insert into core.trees(owner_id, title, topic) values (9104, 'Child tree', 'friends');
  insert into core.user_settings(user_id) values (9104);
  perform core.record_consent(9104, 'terms', 'v1', true, 'miniapp', 'uz');
  perform core.record_consent(9104, 'marketing', 'm1', true, 'miniapp', 'uz');
  assert core.declare_age(9104, 'under13') = 'blocked', '0027: under13 is blocked';
  select first_name, last_name, username, region, age_band, deleted_at is not null as deleted, sessions_revoked_at is not null as revoked, age_confirmed_at is not null as stamped into r from core.users where id = 9104;
  assert r.first_name = 'Deleted user' and r.last_name is null and r.username is null and r.region is null, '0027: under13 names and region are wiped';
  assert r.age_band = 'under13' and r.deleted and r.revoked and r.stamped, '0027: the row keeps the band, is marked deleted and its sessions are revoked';
  assert not exists (select 1 from core.trees where owner_id = 9104) and not exists (select 1 from core.user_settings where user_id = 9104), '0027: under13 tree and settings are gone';
  assert not exists (select 1 from core.user_consents where user_id = 9104), '0027: under13 consents are gone';
  assert exists (select 1 from core.outbox where topic = 'user.deleted.v1' and payload->>'userId' = '9104'), '0027: the other services are told to anonymise';
  assert exists (select 1 from core.audit_log where action = 'age.blocked_under13' and target_id = '9104' and actor_id is null), '0027: the block is audited without a name';
  assert (select status from core.deletion_requests where user_id = 9104) = 'done', '0027: the deletion request is closed';
  assert core.declare_age(9104, 'under13') = 'same' and core.declare_age(9104, '18plus') = 'locked', '0027: under13 is final';

  -- a deletion already in its grace period does not get in the way
  perform core.request_deletion(9107);
  assert core.declare_age(9107, 'under13') = 'blocked', '0027: under13 works while a deletion is pending';
  assert (select count(*) from core.deletion_requests where user_id = 9107) = 1 and (select status from core.deletion_requests where user_id = 9107) = 'done', '0027: the pending request is the one that is closed, no second one';
  -- a user already deleted the ordinary way (no age) cannot declare
  update core.users set deleted_at = now() where id = 9103;
  begin perform core.declare_age(9103, '18plus'); failed := false; exception when others then failed := true; end;
  assert failed, '0027: a deleted account without a band cannot declare one';

  -- ===== roles: the API role may call both functions but still cannot rewrite the consent log or read jobs tables =====
  set local role archajon_core;
  assert core.declare_age(9106, '16_17') = 'ok', '0027: the API role can call declare_age';
  assert (select consent_id from core.record_consent(9106, 'terms', 'v1', true, 'miniapp', 'uz')) is not null, '0027: the API role can call record_consent';
  begin update core.user_consents set granted = false where user_id = 9106; failed := false; exception when insufficient_privilege then failed := true; end;
  assert failed, '0027: the API role cannot update consents';
  begin delete from core.user_consents where user_id = 9106; failed := false; exception when insufficient_privilege then failed := true; end;
  assert failed, '0027: the API role cannot delete consents';
  begin perform count(*) from jobs.jobs; failed := false; exception when insufficient_privilege then failed := true; end;
  assert failed, '0027: the API role cannot read jobs.jobs';
  reset role;
  set local role archajon_bot;
  begin perform core.declare_age(9106, '18plus'); failed := false; exception when insufficient_privilege then failed := true; end;
  assert failed, '0027: another role cannot call declare_age';
  reset role;

  -- ===== jobs.job_status =====
  insert into jobs.jobs(user_id, kind, params, idempotency_key, spend_key) values (9105, 'ai_image', '{"prompt":"p-secret"}', 'job:9105:status-key-1', 'job:9105:status-key-1') returning id into j;
  select * into r from jobs.job_status(9105, j);
  assert r.job_id = j and r.kind = 'ai_image' and r.state = 'queued' and r.finished_at is null and r.result_text is null and not r.has_file and not r.refunded, '0027: the owner sees a queued job';
  assert not exists (select 1 from jobs.job_status(9106, j)), '0027: another user sees nothing';
  assert not exists (select 1 from jobs.job_status(9105, gen_random_uuid())), '0027: a missing id sees nothing';
  update jobs.jobs set state = 'done', finished_at = now(), result = '{"file":"jobs/x.png","text":"must-not-leak-for-image"}' where id = j;
  select * into r from jobs.job_status(9105, j);
  assert r.state = 'done' and r.has_file and r.result_text is null and not r.refunded, '0027: a done image has a file flag and no text';
  update jobs.jobs set kind = 'poem', result = '{"text":"a poem"}' where id = j;
  select * into r from jobs.job_status(9105, j);
  assert r.result_text = 'a poem' and not r.has_file, '0027: a done poem returns its text';
  update jobs.jobs set state = 'failed', result = null, error = 'provider-secret' where id = j;
  select * into r from jobs.job_status(9105, j);
  assert r.state = 'failed' and r.refunded and r.result_text is null, '0027: a failed paid job is flagged refunded';
  update jobs.jobs set spend_key = null where id = j;
  assert not (select refunded from jobs.job_status(9105, j)), '0027: a failed free job is not flagged refunded';
  set local role archajon_core;
  assert (select count(*) from jobs.job_status(9105, j)) = 1, '0027: the API role can call job_status';
  reset role;

  raise notice 'V11 CONSENT AGE JOBS-STATUS PASS';
end $$;
