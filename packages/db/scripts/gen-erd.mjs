// Generates Mermaid ER diagrams (one per schema + overview) from the migrations, so docs cannot drift from the database.
// Usage: node scripts/gen-erd.mjs  -> docs/db/erd-<schema>.mmd and docs/db/README.md
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../../..');
const migDir = join(root, 'packages/db/migrations');
const outDir = join(root, 'docs/db');
mkdirSync(outDir, { recursive: true });

const tables = new Map(); // "schema.table" -> { schema, name, cols: Map, fks: [] }
const key = (s, n) => `${s}.${n}`;
const stripComments = (sql) => sql.replace(/--[^\n]*/g, '');
const splitTop = (body) => {
  const parts = []; let depth = 0, cur = '', q = false;
  for (const ch of body) {
    if (ch === "'") q = !q;
    if (!q) { if (ch === '(') depth++; if (ch === ')') depth--; }
    if (ch === ',' && depth === 0 && !q) { parts.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
};
const simpleType = (t) => t.split(/\s+/)[0].replace(/[^a-zA-Z0-9_]/g, '').toLowerCase();

for (const f of readdirSync(migDir).filter((n) => n.endsWith('.sql')).sort()) {
  const sql = stripComments(readFileSync(join(migDir, f), 'utf8'));
  for (const m of sql.matchAll(/create table (?:if not exists )?([a-z_]+)\.([a-z_]+)\s*\(([\s\S]*?)\n\)(?:\s+partition by [^;]*)?;/g)) {
    const [, schema, name, body] = m;
    const t = { schema, name, cols: new Map(), fks: [] };
    const pkCols = new Set(); const ukCols = new Set();
    for (const part of splitTop(body)) {
      const lower = part.toLowerCase();
      let mm;
      if ((mm = /^primary key\s*\(([^)]+)\)/.exec(lower))) { mm[1].split(',').forEach((c) => pkCols.add(c.trim())); continue; }
      if ((mm = /^unique\s*\(([^)]+)\)/.exec(lower))) { mm[1].split(',').forEach((c) => ukCols.add(c.trim())); continue; }
      if ((mm = /^foreign key\s*\(([^)]+)\)\s*references\s+([a-z_]+)\.([a-z_]+)/.exec(lower))) { t.fks.push({ cols: mm[1].split(',').map((c) => c.trim()), to: key(mm[2], mm[3]) }); continue; }
      if (/^(check|constraint|exclude)\b/.test(lower)) continue;
      const cm = /^([a-z_][a-z0-9_]*)\s+([a-z_]+(?:\s*\(\s*\d+\s*(?:,\s*\d+\s*)?\))?(?:\[\])?)/i.exec(part);
      if (!cm) continue;
      const col = { name: cm[1], type: simpleType(cm[2]), pk: /primary key/i.test(part), uk: /\bunique\b/i.test(part), fk: null };
      const ref = /references\s+([a-z_]+)\.([a-z_]+)/i.exec(part);
      if (ref) { col.fk = key(ref[1], ref[2]); t.fks.push({ cols: [col.name], to: col.fk }); }
      t.cols.set(col.name, col);
    }
    for (const c of pkCols) if (t.cols.has(c)) t.cols.get(c).pk = true;
    for (const c of ukCols) if (t.cols.has(c)) t.cols.get(c).uk = true;
    tables.set(key(schema, name), t);
  }
  for (const m of sql.matchAll(/drop table (?:if exists )?([a-z_]+)\.([a-z_]+)\s*;/gi)) tables.delete(key(m[1], m[2]));
  // one ALTER may add several columns: split the action list at top-level commas
  for (const m of sql.matchAll(/alter table ([a-z_]+)\.([a-z_]+)\s+((?:add|alter|drop)\s[^;]*);/gi)) {
    const t = tables.get(key(m[1], m[2])); if (!t) continue;
    for (const act of splitTop(m[3])) {
      const dm = /^drop column (?:if exists )?([a-z_][a-z0-9_]*)/i.exec(act.trim());
      if (dm) { t.cols.delete(dm[1]); continue; }
      const am = /^add column (?:if not exists )?([a-z_][a-z0-9_]*)\s+([a-z_]+(?:\[\])?)([\s\S]*)$/i.exec(act.trim());
      if (!am) continue;
      const col = { name: am[1], type: simpleType(am[2]), pk: false, uk: false, fk: null };
      const ref = /references\s+([a-z_]+)\.([a-z_]+)/i.exec(am[3]);
      if (ref) { col.fk = key(ref[1], ref[2]); t.fks.push({ cols: [col.name], to: col.fk }); }
      t.cols.set(col.name, col);
    }
  }
  for (const m of sql.matchAll(/alter table ([a-z_]+)\.([a-z_]+)\s+add constraint [a-z_]+\s+foreign key \(([a-z_,\s]+)\)\s+references\s+([a-z_]+)\.([a-z_]+)/gi)) {
    const t = tables.get(key(m[1], m[2])); if (!t) continue;
    t.fks.push({ cols: m[3].split(',').map((c) => c.trim()), to: key(m[4], m[5]) });
    for (const c of m[3].split(',').map((x) => x.trim())) if (t.cols.has(c)) t.cols.get(c).fk = key(m[4], m[5]);
  }
}

const ent = (t) => `${t.schema}_${t.name}`.toUpperCase();
const schemas = [...new Set([...tables.values()].map((t) => t.schema))];
let readme = `# Ma'lumotlar bazasi diagrammalari (avtomatik)\n\nManba: \`packages/db/migrations\`. Qayta yaratish: \`node packages/db/scripts/gen-erd.mjs\`.\nSchema'lar orasida FK yo'q (servis chegarasi); \`user_id\` bog'lanishlari mantiqiy.\n\n| Schema | Jadvallar |\n|---|---|\n`;
for (const schema of schemas) {
  const ts = [...tables.values()].filter((t) => t.schema === schema);
  readme += `| \`${schema}\` | ${ts.length} |\n`;
  const lines = ['erDiagram'];
  for (const t of ts) {
    lines.push(`  ${ent(t)} {`);
    for (const c of t.cols.values()) {
      const marks = [c.pk && 'PK', c.fk && 'FK', c.uk && 'UK'].filter(Boolean).join(',');
      lines.push(`    ${c.type} ${c.name}${marks ? ' ' + marks : ''}`);
    }
    lines.push('  }');
  }
  const seen = new Set();
  for (const t of ts) for (const fk of t.fks) {
    const target = tables.get(fk.to); if (!target || target.schema !== schema) continue;
    const id = `${ent(t)}>${ent(target)}:${fk.cols.join(',')}`; if (seen.has(id)) continue; seen.add(id);
    lines.push(`  ${ent(target)} ||--o{ ${ent(t)} : "${fk.cols.join(',')}"`);
  }
  writeFileSync(join(outDir, `erd-${schema}.mmd`), lines.join('\n') + '\n');
}
const total = tables.size;
readme += `| **jami** | **${total}** |\n\nFayllar: ${schemas.map((s) => `\`erd-${s}.mmd\``).join(', ')} (PNG: \`erd-<schema>.png\`).\n`;
writeFileSync(join(outDir, 'README.md'), readme);
console.log(`tables: ${total}; schemas: ${schemas.join(', ')}`);
for (const s of schemas) console.log(`  ${s}: ${[...tables.values()].filter((t) => t.schema === s).length}`);
