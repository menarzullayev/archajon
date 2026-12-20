-- 0066 share cards (B4 item 2): core.share_cards (0007) caches one card per tree, kind, language and tree version.
-- Tracking: each time a card is fetched its views grow; each time someone shares it, tree_stats.shares grows.

alter table core.share_cards add column views bigint not null default 0 check (views >= 0);
alter table core.share_cards add column last_viewed_at timestamptz;

-- one card row per (tree, kind, lang, version); returns the row's views after the hit
create function core.share_card_view(p_tree uuid, p_kind text, p_lang text, p_version integer) returns bigint
language sql as $$
  insert into core.share_cards(tree_id, kind, lang, asset_path, tree_version, views, last_viewed_at)
  values (p_tree, p_kind, p_lang, 'share/' || p_tree::text || '/' || p_kind || '-' || p_lang || '-v' || p_version || '.svg', p_version, 1, now())
  on conflict (tree_id, kind, lang, tree_version) do update set views = core.share_cards.views + 1, last_viewed_at = now()
  returning views;
$$;

-- a share of a tree's card counts once in the tree's stats
create function core.tree_record_share(p_tree uuid) returns void language sql as $$
  insert into core.tree_stats(tree_id, shares) values (p_tree, 1)
  on conflict (tree_id) do update set shares = core.tree_stats.shares + 1, updated_at = now();
$$;
