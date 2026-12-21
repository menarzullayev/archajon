import { DICTS, pickLang } from '@archajon/shared';
import type { MaintenancePort } from './scheduler.js';
import type { ResultSource } from './ports.js';

/** idea 2+3: the numbers of a tree's picture, read now. Names a guesser hid come as the viewer's label, never as the name. */
export function resultSource(port: MaintenancePort): ResultSource {
  return {
    async snapshot(treeId) {
      const [t] = await port.query('core', `select t.title, coalesce(us.language, u.language_code, 'uz') as lang
        from core.trees t join core.users u on u.id = t.owner_id left join core.user_settings us on us.user_id = u.id
        where t.id = $1::uuid and t.deleted_at is null`, [treeId]);
      if (!t) return null;
      const lang = pickLang(String(t['lang']));
      const [c] = await port.query('core', 'select count(*)::int as n from core.guesses where tree_id = $1::uuid and deleted_at is null', [treeId]);
      const rows = await port.query('core', `select display_name, name_hidden, score from core.guesses
        where tree_id = $1::uuid and deleted_at is null order by score desc, created_at, id limit 60`, [treeId]);
      const anon = DICTS[lang].resultAnon;
      return {
        title: String(t['title']), lang, total: Number(c?.['n'] ?? 0), url: `https://t.me/archajon_game?startapp=tree_${treeId}`,
        ornaments: rows.map((r) => ({ name: r['name_hidden'] === true ? anon : String(r['display_name']), score: Number(r['score']) })),
      };
    },
  };
}
