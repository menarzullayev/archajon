import { describe, expect, it } from 'vitest';
import { resultSource } from '../src/result-source.js';
import type { MaintenancePort, Schema } from '../src/scheduler.js';

// idea 2+3: the picture's numbers. A name the guesser hid is the viewer's label, never the name (the hidden-name rule).
const TREE = '11111111-2222-4333-8444-555555555555';
function fakePort(rows: { owner?: boolean; hidden?: boolean }) {
  const port: MaintenancePort = {
    tx: (s, fn) => fn((sql, params = []) => port.query(s, sql, params)),
    async query(schema: Schema, sql: string) {
      if (sql.includes('from core.trees t')) return rows.owner === false ? [] : [{ title: 'Archa', lang: 'uz' }];
      if (sql.includes('count(*)')) return [{ n: 2 }];
      if (sql.includes('from core.guesses')) return [
        { display_name: 'Ali', name_hidden: false, score: 9 },
        { display_name: 'Zarina', name_hidden: rows.hidden === true, score: 4 },
      ];
      return [];
    },
  };
  return port;
}

describe('result source (idea 2+3)', () => {
  it('reads the tree, the total and the ornaments; a hidden name becomes the viewer label', async () => {
    const snap = await resultSource(fakePort({ hidden: true })).snapshot(TREE);
    expect(snap).toMatchObject({ title: 'Archa', lang: 'uz', total: 2, ornaments: [{ name: 'Ali', score: 9 }, { name: 'Anonim', score: 4 }] });
    expect(JSON.stringify(snap)).not.toContain('Zarina');
    expect(snap!.url).toContain(`startapp=tree_${TREE}`);
  });
  it('a tree that is gone gives no picture', async () => {
    expect(await resultSource(fakePort({ owner: false })).snapshot(TREE)).toBeNull();
  });
});
