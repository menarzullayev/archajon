-- 0047: a link letter paid for with Telegram Stars is opened by the worker (outbox letter.unlock_paid.v1 with link = true).
-- Idempotent: an already open letter is left alone, so a replayed event changes nothing.
create function core.unlock_link_letters_paid(p_owner bigint, p_letter bigint) returns integer language plpgsql as $$
declare n integer;
begin
  update core.link_letters set unlocked_at = now()
   where recipient_id = p_owner and id = p_letter and deleted_at is null and unlocked_at is null and opens_at > now();
  get diagnostics n = row_count;
  return n;
end $$;
