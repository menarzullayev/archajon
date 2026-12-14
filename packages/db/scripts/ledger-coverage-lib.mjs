// Ledger coverage: a capability x layer matrix where every "ok" cell must point at evidence that really exists.
// Evidence kinds:  file:<path>            the file exists
//                  grep:<path>::<text>    the file contains the text
//                  test:<path>::<name>    the test file contains the test name (it('<name>') / assert message / race banner)
//                  mutation:<id>          docs/ledger/mutations.json defines the mutation AND docs/ledger/mutation-report.json says the tests caught it
// Cell statuses:   ok (needs valid evidence) | partial (needs valid evidence + note) | gap (note) | na (needs "why").
// A layer that a capability does not mention counts as a gap: nothing is silently skipped.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const LAYERS = ['schema', 'dbfn', 'service', 'caller', 'test', 'race', 'mutation', 'docs', 'ops'];
export const LAYER_NAMES = { route: 'Marshrut', validation: 'Validats.', auth: 'Auth/ban', errors: 'Xatolar', effect: 'Ta\'sir', openapi: 'OpenAPI', schema: 'Sxema', dbfn: 'DB funk.', service: 'Servis', caller: 'Chaqiruvchi', test: 'Test', race: 'Poyga/yuk', mutation: 'Mutatsiya', docs: 'Hujjat', ops: 'Operatsiya' };

export function checkEvidence(ev, root, docs = 'docs/ledger') {
  const m = /^(file|grep|test|mutation):(.+)$/s.exec(ev);
  if (!m) return { ok: false, why: `unknown evidence kind: ${ev.slice(0, 40)}` };
  const [kind, rest] = [m[1], m[2]];
  if (kind === 'mutation') {
    const read = (f) => { try { return JSON.parse(readFileSync(join(root, f), 'utf8')); } catch { return null; } };
    const cat = read(`${docs}/mutations.json`); const rep = read(`${docs}/mutation-report.json`);
    if (!cat?.mutations?.some((x) => x.id === rest)) return { ok: false, why: `mutation ${rest} is not in mutations.json` };
    return rep?.results?.some((x) => x.id === rest && x.caught === true) ? { ok: true } : { ok: false, why: `mutation ${rest} has no "caught" result in mutation-report.json (run mutate-ledger.mjs)` };
  }
  if (kind === 'file') return existsSync(join(root, rest)) ? { ok: true } : { ok: false, why: `missing file ${rest}` };
  const [path, text] = rest.split('::');
  if (!path || !text) return { ok: false, why: `${kind}: needs <path>::<text>` };
  const abs = join(root, path);
  if (!existsSync(abs)) return { ok: false, why: `missing file ${path}` };
  return readFileSync(abs, 'utf8').includes(text) ? { ok: true } : { ok: false, why: `"${text.slice(0, 50)}" not found in ${path}` };
}

/** Returns every cell with its verdict, the list of lies (ok/partial cells whose evidence is missing) and the totals. */
export function evaluate(manifest, root) {
  const layers = manifest.layers ?? LAYERS;
  const rows = []; const invalid = []; const gaps = []; const moneyWithoutMutation = [];
  let applicable = 0; let ok = 0;
  for (const cap of manifest.capabilities) {
    const cells = {};
    for (const layer of layers) {
      const c = cap.cells?.[layer] ?? { status: 'gap', note: 'not classified' };
      const cell = { status: c.status, note: c.note ?? c.why ?? '', problems: [] };
      if (c.status === 'ok' || c.status === 'partial') {
        if (!c.evidence?.length) cell.problems.push('no evidence');
        for (const ev of c.evidence ?? []) { const r = checkEvidence(ev, root, manifest.docs); if (!r.ok) cell.problems.push(r.why); }
        if (c.status === 'partial' && !c.note) cell.problems.push('partial needs a note');
      } else if (c.status === 'na') {
        if (!c.why) cell.problems.push('na needs a reason');
      } else if (c.status !== 'gap') cell.problems.push(`unknown status ${c.status}`);
      for (const p of cell.problems) invalid.push(`${cap.id}/${layer}: ${p}`);
      if (c.status !== 'na') { applicable++; if (c.status === 'ok' && !cell.problems.length) ok++; else gaps.push(`${cap.id}/${layer}`); }
      cells[layer] = cell;
    }
    if ((cap.moneyCritical || cap.securityCritical) && cells.mutation && !(cells.mutation.status === 'ok' && !cells.mutation.problems.length)) moneyWithoutMutation.push(cap.id);
    rows.push({ id: cap.id, name: cap.name, moneyCritical: !!(cap.moneyCritical || cap.securityCritical), cells });
  }
  return { layers, rows, invalid, gaps, moneyWithoutMutation, applicable, ok, percent: applicable ? Math.round((ok / applicable) * 1000) / 10 : 0 };
}

const SYMBOL = { ok: 'OK ', partial: '.. ', gap: '-- ', na: '   ' };
export function render(result) {
  const LAYERS = result.layers;
  const head = ['id ', ...LAYERS.map((l) => (LAYER_NAMES[l] ?? l).slice(0, 6).padEnd(6))].join(' ');
  const lines = [head];
  for (const r of result.rows) {
    const cells = LAYERS.map((l) => (r.cells[l] ? (r.cells[l].problems.length ? '!!    ' : (SYMBOL[r.cells[l].status] ?? '?? ') + '   ') : '      '));
    lines.push(`${r.id} ${cells.join(' ')} ${r.moneyCritical ? '$ ' : '  '}${r.name}`);
  }
  lines.push('', `applicable cells: ${result.applicable}, with valid evidence: ${result.ok} (${result.percent}%)`);
  if (result.invalid.length) lines.push(`INVALID evidence (${result.invalid.length}):`, ...result.invalid.map((x) => `  ${x}`));
  if (result.moneyWithoutMutation.length) lines.push(`money-critical rows without a mutation proof: ${result.moneyWithoutMutation.join(', ')}`);
  return lines.join('\n');
}
