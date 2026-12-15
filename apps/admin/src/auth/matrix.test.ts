// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MATRIX } from './matrix.ts';

// The matrix in docs/admin/STATUS.md is the written source; the Roles screen carries a copy and must not drift from it.
const md = readFileSync(new URL('../../../../docs/admin/STATUS.md', import.meta.url), 'utf8');
const parsed = new Map<string, [string, string]>();
for (const line of md.split('\n')) {
  const m = /^\| `([a-z_]+\.[a-z_]+)` \| (low|medium|high) \|(.*)\|\s*$/.exec(line);
  if (!m) continue;
  const cells = m[3]!.split('|').map((c) => c.trim());   // O M S V F
  parsed.set(m[1]!, [m[2]!, ['o', 'm', 's', 'v', 'f'].filter((_, i) => cells[i] === 'ha').join('')]);
}
describe('role x action matrix on the Roles screen', () => {
  it('lists the same actions, risks and roles as docs/admin/STATUS.md', () => {
    expect(parsed.size).toBe(57);
    expect(Object.keys(MATRIX).sort()).toEqual([...parsed.keys()].sort());
    for (const [name, [risk, who]] of Object.entries(MATRIX)) {
      expect(parsed.get(name), name).toEqual([risk, [...who].sort((a, b) => 'omsvf'.indexOf(a) - 'omsvf'.indexOf(b)).join('')]);
    }
  });
});
