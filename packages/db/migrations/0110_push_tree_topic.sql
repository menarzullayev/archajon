-- 0110: the tree's topic in pushes (idea 43). A person with several trees learns which tree a push is about: the claim adds
-- `treeTopic` to a push that carries the id of one of the person's own trees, and only when they have more than one personal tree.
-- One-tree people get the payload exactly as before. Only the topic is added: nothing about the friend.
create or replace function core.notification_claim(p_n integer default 20) returns table(id bigint, user_id bigint, kind text, payload jsonb)
language plpgsql security definer set search_path = pg_catalog, core as $$
begin
  update core.notifications n set status = 'cancelled', error = 'muted by the person', send_after = now()
   where n.status = 'pending' and n.send_after <= now() and core.push_muted(n.user_id, n.kind, n.transactional);
  return query
    with c as (
      update core.notifications n set status = 'sending', attempts = n.attempts + 1, send_after = now()
       where n.id in (select x.id from core.notifications x
                       where (x.status = 'pending' and x.send_after <= now()) or (x.status = 'sending' and x.send_after < now() - interval '10 minutes')
                       order by x.send_after, x.id limit p_n for update skip locked)
      returning n.id, n.user_id, n.kind, n.payload)
    select c.id, c.user_id, c.kind,
           c.payload || coalesce((
             select jsonb_build_object('treeTopic', t.topic) from core.trees t
              where (c.payload->>'treeId') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                and t.id = (c.payload->>'treeId')::uuid and t.owner_id = c.user_id and t.kind = 'personal'
                and exists (select 1 from core.trees o where o.owner_id = c.user_id and o.kind = 'personal' and o.deleted_at is null and o.id <> t.id)), '{}'::jsonb)
      from c;
end $$;
