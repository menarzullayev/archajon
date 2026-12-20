-- 0066 seed: share cards of the seed tree from 0065, one per kind, with views; re-runnable. Synthetic data only.
insert into core.share_cards(tree_id, kind, lang, asset_path, tree_version, views, last_viewed_at) values
  ('b4000000-0000-4000-8000-000000000001', 'story', 'uz', 'share/b4000000-0000-4000-8000-000000000001/story-uz-v8.svg', 8, 17, now()),
  ('b4000000-0000-4000-8000-000000000001', 'og',    'en', 'share/b4000000-0000-4000-8000-000000000001/og-en-v8.svg',    8, 9,  now()),
  ('b4000000-0000-4000-8000-000000000001', 'qr',    'ru', 'share/b4000000-0000-4000-8000-000000000001/qr-ru-v8.svg',    8, 0,  null)
on conflict (tree_id, kind, lang, tree_version) do nothing;
