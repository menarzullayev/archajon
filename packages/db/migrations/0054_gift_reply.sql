-- 0054: the receiver of a gift answers it (owner decision 53, 2026-12-20). Additive.
-- One reply per gift (the primary key IS that rule), at most 200 characters; the sender is told in the chat (notification kind `gift_reply`).
-- The reply row keeps only the author (the receiver) and the text: nothing here, and nothing the API returns to the receiver, carries the sender's
-- id or name, so a gift whose sender stays hidden stays hidden. The reply text is checked against core.text_blocked by the API before it is stored.

create table core.gift_replies (
  gift_id     uuid primary key references core.tree_gifts(id) on delete cascade,   -- = ledger.gift_orders.id
  author_id   bigint not null references core.users(id) on delete cascade,         -- the receiver: the owner of the tree the gift sits on
  body        text not null check (char_length(body) between 1 and 200),
  created_at  timestamptz not null default now()
);
create index gift_replies_author_idx on core.gift_replies(author_id);

-- the "gift received" push now carries the order id, so the chat's "Javob yozish" button can point at the gift (older pushes simply have no such button)
create or replace function core.record_gift(p_order uuid, p_tree uuid, p_sender bigint, p_gift text, p_stars integer) returns boolean language plpgsql as $$
declare v_owner bigint;
begin
  select owner_id into v_owner from core.trees where id = p_tree and deleted_at is null;
  if not found then return false; end if;
  if v_owner = p_sender then raise exception 'AJ_GIFT_TO_SELF' using errcode = 'AJ019'; end if;
  insert into core.tree_gifts(id, tree_id, sender_id, gift_id, stars) values (p_order, p_tree, p_sender, p_gift, p_stars) on conflict (id) do nothing;
  if not found then return false; end if;
  insert into core.tree_events(tree_id, kind, actor_id, payload) values (p_tree, 'ornament', null, jsonb_build_object('gift', p_gift));
  perform core.enqueue_notification(v_owner, 'gift_received', jsonb_build_object('treeId', p_tree, 'giftId', p_gift, 'orderId', p_order), 'gift:' || p_order::text);
  return true;
end $$;

-- the reply: only the owner of the tree the gift sits on, only for a gift that still stands (a refunded one is gone), only once.
-- Returns the reply's time, or null when this gift already has a reply. The sender gets one push (it follows their /stop and settings like any value push).
create function core.reply_to_gift(p_user bigint, p_gift uuid, p_body text) returns timestamptz language plpgsql as $$
declare v_sender bigint; v_gift text; v_at timestamptz;
begin
  select g.sender_id, g.gift_id into v_sender, v_gift
    from core.tree_gifts g join core.trees t on t.id = g.tree_id
   where g.id = p_gift and g.deleted_at is null and t.owner_id = p_user and t.deleted_at is null;
  if not found then raise exception 'AJ_NOT_FOUND' using errcode = 'AJ015'; end if;
  insert into core.gift_replies(gift_id, author_id, body) values (p_gift, p_user, p_body) on conflict (gift_id) do nothing returning created_at into v_at;
  if v_at is null then return null; end if;
  perform core.enqueue_notification(v_sender, 'gift_reply', jsonb_build_object('giftId', v_gift, 'body', p_body), 'gift-reply:' || p_gift::text);
  return v_at;
end $$;

-- account deletion takes the replies the person wrote with it, in the same transaction
create function core.erase_gift_replies() returns trigger language plpgsql as $$
begin
  delete from core.gift_replies where author_id = new.id;
  return new;
end $$;
create trigger users_erase_gift_replies after update of deleted_at on core.users
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function core.erase_gift_replies();
