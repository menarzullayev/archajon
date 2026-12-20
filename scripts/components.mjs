#!/usr/bin/env node
// Owner decision 51: the registry of every screen, button, text, image and icon.
//   node scripts/components.mjs            writes docs/COMPONENTS.md
//   node scripts/components.mjs --check    exits 1 when docs/COMPONENTS.md is stale (the vitest registry test runs this)
//   node scripts/components.mjs --json     prints { entries, missing, issues } for the test
// Mini App: the sources under apps/miniapp/src are scanned for `data-name` (and the `name` prop of the shared ui components).
// Bot: services/bot/src/registry.ts is a plain constant map (name -> kind, i18n key, callback prefix).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'apps/miniapp/src');
const OUT = join(ROOT, 'docs/COMPONENTS.md');
const BOT_REGISTRY = join(ROOT, 'services/bot/src/registry.ts');

/** The elements that must carry a name: every control, every sheet and every screen root. */
const REQUIRED = new Set([
  'button', 'a', 'input', 'textarea', 'select',
  'Button', 'IconButton', 'NavRow', 'DangerButton', 'SolidDangerButton', 'Option', 'ChoiceRow', 'CheckRow', 'GlassChoice', 'Field',
  'Switch.Root', 'Checkbox.Root', 'RadioGroup.Item', 'Radio.Item', 'Dialog.Close', 'Dialog.Content', 'Sheet', 'ConfirmDialog', 'Screen',
  'Toast.Action', 'Toast.Close',
]);
const TEXTISH = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'img', 'svg', 'video', 'label', 'dt', 'dd', 'b', 'output']);
const KIND_BY_TAG = {
  button: 'button', a: 'link', input: 'input', textarea: 'input', select: 'input', img: 'image', svg: 'image', picture: 'image',
  Button: 'button', IconButton: 'button', NavRow: 'button', DangerButton: 'button', SolidDangerButton: 'button', 'Dialog.Close': 'button', 'Toast.Close': 'button', 'Toast.Action': 'button',
  Option: 'input', ChoiceRow: 'input', CheckRow: 'input', GlassChoice: 'input', Field: 'input', 'RadioGroup.Item': 'input', 'Radio.Item': 'input', 'Checkbox.Root': 'input',
  'Switch.Root': 'switch', Sheet: 'sheet', ConfirmDialog: 'sheet', 'Dialog.Content': 'sheet', Screen: 'screen',
};
const SUFFIX_KINDS = [
  [/(^|[.-])screen$/, 'screen'], [/(^|[.-])switch$/, 'switch'], [/(^|[.-])tab$/, 'tab'], [/(^|[.-])(sheet|dialog)$/, 'sheet'],
  [/(^|[.-])button$/, 'button'], [/(^|[.-])link$/, 'link'], [/(^|[.-])input$/, 'input'],
  [/(^|[.-])(icon|art|image|avatar|photo|globe|coin|logo|flag)$/, 'image'],
];
export const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)+$/;

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const posix = (p) => p.split('\\').join('/');
const blank = (m) => m.replace(/[^\n]/g, ' ');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/(^|[ \t])\/\/[^\n]*/g, (m, a) => a + blank(m.slice(a.length)));

/** the index after the `}` that closes the `{` at `i` (strings, templates and nested braces are skipped) */
function skipBraces(s, i) {
  let depth = 0;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return i + 1; }
    else if (c === '"' || c === "'") {
      // a quote that does not close on its line is an apostrophe in JSX text, not a string
      let j = i + 1;
      while (j < s.length && s[j] !== c && s[j] !== '\n') j += s[j] === '\\' ? 2 : 1;
      if (s[j] === c) i = j;
    } else if (c === '`') {
      let j = i + 1;
      while (j < s.length && s[j] !== '`') {
        if (s[j] === '\\') j += 2;
        else if (s[j] === '$' && s[j + 1] === '{') j = skipBraces(s, j + 1);
        else j++;
      }
      i = j;
    }
  }
  return s.length;
}

/** every JSX opening tag of a source: its name, its top-level attributes and where its children start */
function parseTags(src) {
  const tags = [];
  const re = /<([A-Za-z][\w.]*)(?=[\s/>])/g;
  let m;
  while ((m = re.exec(src))) {
    const prev = src[m.index - 1] ?? '';
    if (/[\w$)\]]/.test(prev)) continue;   // a generic: Array<string>, useState<X>()
    let i = m.index + m[0].length;
    const attrs = {};
    let selfClosed = false;
    for (; i < src.length; i++) {
      const c = src[i];
      if (/\s/.test(c)) continue;
      if (c === '>') break;
      if (c === '/' && src[i + 1] === '>') { selfClosed = true; i++; break; }
      if (c === '{') { i = skipBraces(src, i) - 1; continue; }   // {...spread}
      const am = /^[\w:.-]+/.exec(src.slice(i, i + 80));
      if (!am) continue;
      i += am[0].length;
      let j = i;
      while (/\s/.test(src[j] ?? '')) j++;
      if (src[j] !== '=') { attrs[am[0]] = { type: 'bool', value: '' }; i--; continue; }
      j++;
      while (/\s/.test(src[j] ?? '')) j++;
      if (src[j] === '"' || src[j] === "'") {
        const q = src[j];
        const e = src.indexOf(q, j + 1);
        attrs[am[0]] = { type: 'str', value: src.slice(j + 1, e) };
        i = e;
      } else if (src[j] === '{') {
        const e = skipBraces(src, j);
        attrs[am[0]] = { type: 'expr', value: src.slice(j + 1, e - 1).trim() };
        i = e - 1;
      } else i = j - 1;
    }
    const end = i;
    const raw = src.slice(m.index, end + 1);
    const tail = selfClosed ? '' : src.slice(end + 1, end + 260);
    const keyIn = (text) => /\bt\(\s*'(\w+)'/.exec(text)?.[1];
    const attrKey = Object.values(attrs).map((a) => (a.type === 'expr' ? keyIn(a.value) : undefined)).find(Boolean);
    const childKey = keyIn((/^\s*\{([^}]*)\}/.exec(tail)?.[1]) ?? '');
    tags.push({ tag: m[1], index: m.index, attrs, i18n: attrKey ?? childKey, childIdent: /^\s*\{(\w+)\}\s*<\//.exec(tail)?.[1], raw });
  }
  return tags;
}

/** the literal names an attribute value carries: absolute (`a.b`), relative to this component's own name (`${name}-x`) or a pass-through (`name`) */
function nameCandidates(attr) {
  if (attr.type === 'str') return [{ kind: 'abs', text: attr.value }];
  if (attr.type !== 'expr') return [];
  if (attr.value === 'name' || attr.value === 'regName') return [{ kind: 'pass', text: '' }];
  const out = [];
  for (const m of attr.value.matchAll(/`((?:[^`\\]|\\.)*)`|'([^'\n]*)'|"([^"\n]*)"/g)) {
    const text = m[1] ?? m[2] ?? m[3];
    const rel = /^\$\{(?:name|regName)\}/.exec(text);
    const sub = (t) => t.replace(/\$\{([^}]*)\}/g, (_, e) => `{${/(\w+)\W*$/.exec(e)?.[1] ?? 'x'}}`);
    if (rel) out.push({ kind: 'rel', text: sub(text.slice(rel[0].length)) });
    else out.push({ kind: 'abs', text: sub(text) });
  }
  return out;
}

export function collectMiniapp() {
  const files = walk(SRC).filter((f) => /\.tsx$/.test(f) && !/\.test\./.test(f)).sort();
  const imageComps = new Set();
  const parsed = [];
  for (const f of files) {
    const rel = posix(relative(ROOT, f));
    const src = stripComments(readFileSync(f, 'utf8'));
    for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*'@phosphor-icons\/react'/g)) for (const n of m[1].split(',')) imageComps.add(n.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop());
    if (rel.endsWith('/ui/art.tsx')) for (const m of src.matchAll(/^export function (\w+)/gm)) imageComps.add(m[1]);
    const lineAt = (idx) => src.slice(0, idx).split('\n').length;
    const fns = [...src.matchAll(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function|const)\s+(\w+)/gm)].map((m) => ({ at: m.index, name: m[1] }));
    const fnAt = (idx) => { let n = ''; for (const fn of fns) { if (fn.at > idx) break; n = fn.name; } return n; };
    const tags = parseTags(src).map((t) => ({ ...t, file: rel, line: lineAt(t.index), fn: fnAt(t.index) }));
    parsed.push(...tags);
  }
  const cap = (tag) => /^[A-Z]/.test(tag);
  // `regName` is the registry name where `name` is a person's name (BaubleAvatar)
  const nameAttrs = (t) => (cap(t.tag) ? (t.attrs.regName ? ['data-name', 'regName'] : ['data-name', 'name']) : ['data-name']).map((k) => t.attrs[k]).filter(Boolean);

  // pass 1: what each component renders under its own `name`
  const defs = new Map();
  const issues = [];
  for (const t of parsed) {
    if (!t.fn) continue;
    for (const a of nameAttrs(t)) {
      for (const c of nameCandidates(a)) {
        if (c.kind === 'abs') continue;
        if (!defs.has(t.fn)) defs.set(t.fn, []);
        defs.get(t.fn).push({ suffix: c.kind === 'pass' ? '' : c.text, tag: t.tag, i18n: t.i18n, childIdent: t.childIdent, attrs: t.attrs });
      }
    }
  }
  const tagKind = (tag) => KIND_BY_TAG[tag] ?? (imageComps.has(tag) ? 'image' : 'text');
  const kindOf = (name, tag) => {
    const last = name.replace(/\{[^}]*\}/g, 'x');
    for (const [re, k] of SUFFIX_KINDS) if (re.test(last)) return k;
    return tagKind(tag);
  };
  // pass 2: every name, from the absolute names at the usage sites and what the components derive from them
  const found = new Map();
  const add = (name, tag, t, i18n) => {
    const e = { name, kind: kindOf(name, tag), where: t.file, i18n: i18n ?? '' };
    const prev = found.get(name);
    if (!prev) { found.set(name, e); return; }
    if (prev.where !== e.where) issues.push(`duplicate name ${name}: ${prev.where} and ${e.where}`);
    else if (prev.kind !== e.kind) issues.push(`name ${name} has two kinds (${prev.kind}, ${e.kind}) in ${e.where}`);
    else if (!prev.i18n && e.i18n) prev.i18n = e.i18n;
  };
  const expand = (tag, base, t, usage, depth) => {
    const els = defs.get(tag);
    if (!els || depth > 6) { add(base, tag, t, usage.i18n); return; }
    for (const el of els) {
      // `{hint}` / `{footer}` render only when the usage passes that prop
      if (el.childIdent && el.childIdent !== 'children' && usage.attrs && !(el.childIdent in usage.attrs)) continue;
      const n = base + el.suffix;
      const key = el.i18n ?? (el.childIdent ? keyOf(usage.attrs?.[el.childIdent]) : undefined);
      if (el.tag === tag || !defs.has(el.tag)) add(n, el.tag, t, key ?? (el.suffix === '' ? usage.i18n : undefined));
      else expand(el.tag, n, t, { attrs: el.attrs, i18n: key ?? (el.suffix === '' ? usage.i18n : undefined) }, depth + 1);
    }
  };
  const keyOf = (a) => (a?.type === 'expr' ? /\bt\(\s*'(\w+)'/.exec(a.value)?.[1] : undefined);
  for (const t of parsed) {
    // `name` is a registry name only on the components that take one (not `<Icon name="lock">`)
    const attrs = cap(t.tag) && !defs.has(t.tag) ? [t.attrs['data-name']].filter(Boolean) : nameAttrs(t);
    for (const a of attrs) {
      for (const c of nameCandidates(a)) {
        if (c.kind !== 'abs') continue;
        if (cap(t.tag)) expand(t.tag, c.text, t, t, 0);
        else add(c.text, t.tag, t, t.i18n);
      }
      if (!cap(t.tag) && a.type === 'expr' && nameCandidates(a).length === 0) issues.push(`${t.file}:${t.line} <${t.tag}> has a data-name that is not a literal`);
    }
  }
  // the controls, sheets and screens that have no name at all
  const missing = [];
  for (const t of parsed) {
    if (!REQUIRED.has(t.tag)) continue;
    if (t.tag === 'input' && ['hidden'].includes(t.attrs.type?.value)) continue;
    if (nameAttrs(t).length === 0) missing.push(`${t.file}:${t.line} <${t.tag}>`);
  }
  // informational: text blocks and images that are not named (not an error: decorative wrappers and the generic ones inside shared components)
  const unnamed = parsed.filter((t) => TEXTISH.has(t.tag) && nameAttrs(t).length === 0).map((t) => `${t.file}:${t.line} <${t.tag}>`);
  return { entries: [...found.values()], missing, issues, unnamed };
}

export async function collectBot() {
  const mod = await import(pathToFileURL(BOT_REGISTRY).href);
  return Object.entries(mod.BOT_REGISTRY).map(([name, e]) => ({
    name, kind: e.kind, where: e.where, i18n: [e.i18n, e.callback ? `cb \`${e.callback}\`` : ''].filter(Boolean).map((x) => (x.startsWith('cb ') ? x : `\`${x}\``)).join(' · '),
  }));
}

const esc = (s) => s.replace(/\|/g, '\\|');
export function render(entries) {
  const sorted = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const count = {};
  for (const e of sorted) count[e.kind] = (count[e.kind] ?? 0) + 1;
  const kinds = ['screen', 'sheet', 'button', 'link', 'input', 'switch', 'tab', 'text', 'image', 'bot-command', 'bot-response', 'bot-button'];
  const lines = [
    '# Component registry',
    '',
    '<!-- generated by scripts/components.mjs (owner decision 51): do not edit by hand; run `node scripts/components.mjs` and commit the result -->',
    '',
    'Every screen, button, text, image and icon of the Mini App has a `data-name="<screen>.<element>"` (lowercase kebab parts); every command, reply and inline button of the bot has a name in `services/bot/src/registry.ts`.',
    'A name in `{braces}` is a family: one name per value (for example `settings.language-{l}` is one row per language).',
    'The `apps/miniapp/src/registry.test.ts` test fails when this file, the sources and the bot registry disagree (`node scripts/components.mjs --check`).',
    '',
    '| kind | count |',
    '|---|---|',
    ...kinds.filter((k) => count[k]).map((k) => `| ${k} | ${count[k]} |`),
    `| **total** | **${sorted.length}** |`,
    '',
    '| name | kind | where | i18n key |',
    '|---|---|---|---|',
    ...sorted.map((e) => `| \`${e.name}\` | ${e.kind} | ${e.where} | ${esc(e.i18n)} |`),
    '',
  ];
  return lines.join('\n');
}

export async function collectAll() {
  const mini = collectMiniapp();
  const bot = await collectBot();
  const issues = [...mini.issues];
  const seen = new Set(mini.entries.map((e) => e.name));
  for (const b of bot) { if (seen.has(b.name)) issues.push(`duplicate name ${b.name}`); seen.add(b.name); }
  return { entries: [...mini.entries, ...bot], missing: mini.missing, issues, unnamed: mini.unnamed };
}

const isMain = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isMain) {
  const arg = process.argv[2];
  const all = await collectAll();
  if (arg === '--json') {
    process.stdout.write(JSON.stringify({ ...all, entries: all.entries.sort((a, b) => (a.name < b.name ? -1 : 1)) }));
  } else {
    const text = render(all.entries);
    if (arg === '--check') {
      const have = existsSync(OUT) ? readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') : '';
      if (have !== text) { console.error('docs/COMPONENTS.md is stale: run `node scripts/components.mjs` and commit it'); process.exit(1); }
      console.log(`docs/COMPONENTS.md is current (${all.entries.length} names)`);
    } else {
      writeFileSync(OUT, text);
      console.log(`wrote docs/COMPONENTS.md (${all.entries.length} names)`);
      if (all.missing.length) console.log(`${all.missing.length} controls without a name:\n${all.missing.join('\n')}`);
      if (all.issues.length) console.log(`${all.issues.length} issues:\n${all.issues.join('\n')}`);
      if (all.unnamed.length) console.log(`${all.unnamed.length} text/image tags without a name (informational):\n${all.unnamed.join('\n')}`);
    }
  }
}
