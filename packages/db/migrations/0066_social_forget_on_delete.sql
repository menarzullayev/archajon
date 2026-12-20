-- B3 (2026-12-21): when an account is deleted, its friend requests and blocks go too. core.process_deletion
-- anonymises the user row but did not know about these tables, so the links would have stayed behind.
-- Additive: a trigger only; nothing existing changes.

create function core.social_forget() returns trigger language plpgsql as $$
begin
  delete from core.friend_requests where from_user = new.id or to_user = new.id;
  delete from core.user_blocks where blocker = new.id or blocked = new.id;
  return new;
end $$;

create trigger users_social_forget after update of deleted_at on core.users
  for each row when (new.deleted_at is not null and old.deleted_at is null)
  execute function core.social_forget();
