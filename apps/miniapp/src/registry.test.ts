// @vitest-environment node
// Owner decision 51: the component registry (docs/COMPONENTS.md) is generated from the sources by scripts/components.mjs.
// This test fails when the file is stale, a control has no `data-name`, a name repeats or breaks the pattern, or a command has no bot registry entry.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { CANONICAL_COMMANDS, CARD_TEXT, CARD_TEXT64, DICTS } from '@archajon/shared';
import { describe, expect, it } from 'vitest';

const SCRIPT = join(__dirname, '../../../scripts/components.mjs');
const PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)+$/;
interface Entry { name: string; kind: string; where: string; i18n: string }
interface Scan { entries: Entry[]; missing: string[]; issues: string[] }

const run = (arg: string) => execFileSync(process.execPath, [SCRIPT, arg], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
const scan: Scan = JSON.parse(run('--json'));
const bot = scan.entries.filter((e) => e.kind.startsWith('bot-'));
const app = scan.entries.filter((e) => !e.kind.startsWith('bot-'));

describe('component registry (decision 51)', () => {
  it('docs/COMPONENTS.md is current (run `node scripts/components.mjs`)', () => {
    expect(() => run('--check')).not.toThrow();
  });
  it('every name is unique and follows <screen>.<element> in lowercase kebab parts', () => {
    const names = scan.entries.map((e) => e.name);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    // a `{family}` placeholder stands for one value
    expect(names.filter((n) => !PATTERN.test(n.replace(/\{[^}]*\}/g, 'x')))).toEqual([]);
    expect(scan.issues).toEqual([]);
  });
  it('every interactive element, sheet and screen of the Mini App has a data-name', () => {
    expect(scan.missing).toEqual([]);
    expect(app.length).toBeGreaterThan(300);
  });
  it('the Mini App names use their own kinds only', () => {
    const kinds = new Set(['screen', 'button', 'link', 'input', 'switch', 'tab', 'text', 'image', 'sheet']);
    expect(app.filter((e) => !kinds.has(e.kind)).map((e) => e.name)).toEqual([]);
  });
  it('every canonical bot command has a registry entry', () => {
    const names = new Map(bot.map((e) => [e.name, e]));
    for (const c of CANONICAL_COMMANDS) expect(names.get(`bot.cmd.${c}`)?.kind, c).toBe('bot-command');
  });
  it('every bot name starts with bot. and every i18n key it points to exists', () => {
    expect(bot.filter((e) => !e.name.startsWith('bot.')).map((e) => e.name)).toEqual([]);
    // the bot's texts live in the shared dictionary and, for the greeting card, in the card texts
    const keys = new Set([...Object.keys(DICTS.uz), ...Object.keys(CARD_TEXT.uz), ...Object.keys(CARD_TEXT64.uz)]);
    const bad = bot.flatMap((e) => [...e.i18n.matchAll(/(?<!cb )`([A-Za-z]\w*)`/g)].map((m) => m[1]!).filter((k) => !keys.has(k)).map((k) => `${e.name}: ${k}`));
    expect(bad).toEqual([]);
  });
});
