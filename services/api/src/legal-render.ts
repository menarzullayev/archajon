// Renders the published legal texts (legal/<kind>.<lang>.md) to static HTML. A deliberately tiny markdown subset, because the texts use only: # and ## headings, paragraphs, "- " lists, pipe tables, **bold** and `code`.
// No scripts, no inline styles, no external requests: the pages carry only a link to one same-origin stylesheet, so a CSP of `default-src 'none'; style-src 'self'` is enough.
import { LANG_NAMES, LANGS, LEGAL_KINDS, LEGAL_VERSION, dirOf, type Lang, type LegalKind } from '@archajon/shared';

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Inline markup: `code` first (its content is literal), then **bold**, then a bare e-mail address becomes a mailto link (wrapped in Cloudflare's email_off marks: its address obfuscation would turn it into "[email protected]" and the page carries no script to undo that). */
export function inline(s: string): string {
  return s.split(/(`[^`]*`)/).map((part, i) => {
    if (i % 2 === 1) return `<code>${esc(part.slice(1, -1))}</code>`;
    return esc(part).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, (m) => `<!--email_off--><a href="mailto:${m}">${m}</a><!--/email_off-->`);
  }).join('');
}

const cells = (line: string): string[] => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

/** Markdown -> { title (the # heading), body (HTML) }. */
export function renderMarkdown(md: string): { title: string; body: string } {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let title = '';
  for (let i = 0; i < lines.length;) {
    const line = lines[i]!;
    if (line.trim() === '') { i++; continue; }
    if (line.startsWith('# ')) { title = line.slice(2).trim(); out.push(`<h1>${inline(title)}</h1>`); i++; continue; }
    if (line.startsWith('## ')) { out.push(`<h2>${inline(line.slice(3).trim())}</h2>`); i++; continue; }
    if (line.startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.startsWith('|')) { rows.push(cells(lines[i]!)); i++; }
      const [head = [], , ...body] = rows;   // rows[1] is the |---|---| separator
      out.push(`<div class="table-wrap"><table><thead><tr>${head.map((c) => `<th scope="col">${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (line.startsWith('- ')) {
      const items: string[] = [];
      while (i < lines.length && lines[i]!.startsWith('- ')) { items.push(`<li>${inline(lines[i]!.slice(2).trim())}</li>`); i++; }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() !== '' && !/^(#|\||- )/.test(lines[i]!)) { para.push(lines[i]!.trim()); i++; }
    out.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return { title, body: out.join('\n') };
}

/** What is wrong with one published text; empty = fine. Used by the build and by the test over the real files. */
export function problemsOf(md: string): string[] {
  const p: string[] = [];
  if (!md.includes(`: ${LEGAL_VERSION}`)) p.push(`does not carry the version ${LEGAL_VERSION} (LEGAL_VERSION in packages/shared)`);
  if (/\[(?:LAWYER|YURIST|ЮРИСТ|PLACEHOLDER|OWNER|EGASI|ВЛАДЕЛ)[^\]]*\]|\b(?:DRAFT|QORALAMA|ЧЕРНОВИК)\b/.test(md)) p.push('still has a draft marker');
  if (!md.startsWith('# ')) p.push('does not start with a # title');
  return p;
}

/** The shape of a text: the heading lines' numbers and the table/list line counts. Every language must have the same one as English. */
export function shapeOf(md: string): string {
  return md.split('\n').map((l) => (l.startsWith('## ') ? `H${/^\d+/.exec(l.slice(3))?.[0] ?? '?'}` : l.startsWith('|') ? 'T' : l.startsWith('- ') ? 'L' : l.trim() === '' ? '' : 'P')).join(',');
}

export const legalPath = (kind: LegalKind, lang: Lang): string => `/${kind}/${lang}`;

/** One full page. `titles` = the # title of every (kind, lang) so the switcher can name the other document in the page's own language. */
export function renderPage(kind: LegalKind, lang: Lang, md: string, titles: Record<LegalKind, string>): string {
  const { title, body } = renderMarkdown(md);
  const other = LEGAL_KINDS.find((k) => k !== kind)!;
  const langs = LANGS.map((l) => (l === lang
    ? `<li><a href="${legalPath(kind, l)}" lang="${l}" hreflang="${l}" aria-current="page">${esc(LANG_NAMES[l])}</a></li>`
    : `<li><a href="${legalPath(kind, l)}" lang="${l}" hreflang="${l}">${esc(LANG_NAMES[l])}</a></li>`)).join('');
  return `<!doctype html>
<html lang="${lang}" dir="${dirOf(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(title)}</title>
<link rel="stylesheet" href="/${kind}/legal.css">
${LANGS.filter((l) => l !== lang).map((l) => `<link rel="alternate" hreflang="${l}" href="${legalPath(kind, l)}">`).join('\n')}
</head>
<body>
<nav class="top" aria-label="Language"><ul>${langs}</ul></nav>
<main>
${body}
</main>
<footer><a href="${legalPath(other, lang)}">${esc(titles[other])}</a></footer>
</body>
</html>
`;
}

type Tokens = { color: { light: Record<string, string>; dark: Record<string, string> }; radius: { base: string } };

/** The stylesheet, from docs/design/tokens.json: light by default, dark under prefers-color-scheme. System fonts only (no font requests). Logical properties, so Arabic (RTL) needs no second sheet. */
export function renderCss(tokens: Tokens): string {
  const vars = (c: Record<string, string>): string => ['bg', 'surface', 'surface-2', 'border', 'text', 'text-muted', 'primary', 'accent-text', 'focus'].map((k) => `--c-${k}:${c[k]};`).join('');
  return `:root{${vars(tokens.color.light)}--link:${tokens.color.light.primary};}
@media (prefers-color-scheme:dark){:root{${vars(tokens.color.dark)}--link:${tokens.color.dark['accent-text']};}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--c-bg);color:var(--c-text);font:16px/1.65 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans","Noto Naskh Arabic",sans-serif}
main,.top,footer{max-width:46rem;margin-inline:auto;padding-inline:20px}
main{padding-block:8px 24px}
h1{font-size:2rem;line-height:1.2;margin:24px 0 8px;color:var(--c-primary)}
h2{font-size:1.25rem;line-height:1.3;margin:32px 0 8px;padding-block-start:16px;border-block-start:1px solid var(--c-border)}
p,ul{margin:8px 0}
ul{padding-inline-start:1.4rem}
li{margin:4px 0}
a{color:var(--link);text-underline-offset:2px}
a:focus-visible{outline:2px solid var(--c-focus);outline-offset:2px;border-radius:4px}
code{font:.9em ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:var(--c-surface-2);padding:1px 6px;border-radius:6px;unicode-bidi:isolate;direction:ltr}
.table-wrap{overflow-x:auto;margin:12px 0;border:1px solid var(--c-border);border-radius:${tokens.radius.base}}
table{border-collapse:collapse;width:100%;min-width:34rem;font-size:14px;line-height:1.5}
th,td{padding:10px 12px;text-align:start;vertical-align:top;border-block-end:1px solid var(--c-border)}
thead th{background:var(--c-surface-2)}
tbody tr:last-child td{border-block-end:0}
.top{padding-block:12px 0}
.top ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:8px}
.top a{display:inline-flex;align-items:center;min-height:44px;padding:0 14px;border:1px solid var(--c-border);border-radius:999px;background:var(--c-surface);text-decoration:none;color:var(--c-text);font-size:14px}
.top a[aria-current="page"]{background:var(--c-primary);border-color:var(--c-primary);color:#fff}
footer{padding-block:16px 48px;border-block-start:1px solid var(--c-border);font-size:14px}
@media (max-width:480px){h1{font-size:1.6rem}}
`;
}
