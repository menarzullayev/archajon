-- Broadcast engine seed (B4 item 6, migrations 0075-0076): synthetic people only (ids >= 9e12), every status of
-- bot.broadcasts and bot.broadcast_deliveries. Parked: every approved and running row has scheduled_at 2099, so
-- core.broadcast_tick never picks it up; the done and cancelled rows are not picked either. No notification rows are
-- created, so nothing can be sent. Idempotent: running it twice changes nothing.

insert into core.users(id, first_name)
  select x, 'Sintetik' from generate_series(9000000000001, 9000000000003) x
  on conflict (id) do nothing;

insert into core.admin_broadcasts(id, created_by, text, lang, audience) values
  (9000000090001, 9000000000001, 'Sintetik: qoralama', null, 0),
  (9000000090002, 9000000000001, 'Sintetik: tasdiqlangan', null, 0),
  (9000000090003, 9000000000001, 'Sintetik: ishlayapti', null, 0),
  (9000000090004, 9000000000001, 'Sintetik: tugagan', null, 3),
  (9000000090005, 9000000000001, 'Sintetik: bekor qilingan', null, 2)
  on conflict (id) do nothing;

insert into bot.broadcasts(id, title, texts, segment, status, scheduled_at, approved_by, approved_at, cursor_user_id, planned, cancelled_at, finished_at, created_by, admin_broadcast_id) values
  (9000000090001, 'Sintetik: qoralama', '{"any":"Sintetik qoralama"}', '{}', 'draft', null, null, null, 0, 0, null, null, 9000000000001, 9000000090001),
  (9000000090002, 'Sintetik: tasdiqlangan', '{"any":"Sintetik tasdiqlangan"}', '{}', 'approved', '2099-01-01 00:00+00', 9000000000001, now(), 0, 0, null, null, 9000000000001, 9000000090002),
  (9000000090003, 'Sintetik: ishlayapti', '{"any":"Sintetik ishlayapti"}', '{}', 'running', '2099-01-01 00:00+00', 9000000000001, now(), 9000000000003, 3, null, null, 9000000000001, 9000000090003),
  (9000000090004, 'Sintetik: tugagan', '{"any":"Sintetik tugagan"}', '{}', 'done', '2020-01-01 00:00+00', 9000000000001, now(), 9000000000003, 3, null, now(), 9000000000001, 9000000090004),
  (9000000090005, 'Sintetik: bekor qilingan', '{"any":"Sintetik bekor"}', '{}', 'cancelled', '2099-01-01 00:00+00', 9000000000001, now(), 9000000000002, 2, now(), null, 9000000000001, 9000000090005)
  on conflict (id) do nothing;

insert into bot.broadcast_deliveries(broadcast_id, user_id, status, sent_at, error, notification_id) values
  (9000000090002, 9000000000001, 'pending', null, null, null),
  (9000000090002, 9000000000002, 'pending', null, null, null),
  (9000000090003, 9000000000001, 'sent', now(), null, null),
  (9000000090003, 9000000000002, 'pending', null, null, null),
  (9000000090003, 9000000000003, 'pending', null, null, null),
  (9000000090004, 9000000000001, 'sent', now(), null, null),
  (9000000090004, 9000000000002, 'blocked', null, 'bot blocked by the user', null),
  (9000000090004, 9000000000003, 'failed', null, 'telegram: chat not found', null),
  (9000000090005, 9000000000001, 'sent', now(), null, null),
  (9000000090005, 9000000000002, 'failed', null, 'cancelled', null)
  on conflict (broadcast_id, user_id) do nothing;
