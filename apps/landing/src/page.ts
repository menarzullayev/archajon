import { LANDING_LANGS, TEXTS, type LandingLang } from './texts.ts';

/** Placeholders the API fills in for each request (services/api routes/landing.ts). */
export const TOKENS = { base: '@@BASE@@', players: '@@PLAYERS@@', playersHidden: '@@PH@@', days: '@@DAYS@@', daysHidden: '@@DH@@' } as const;
export const BOT_URL = 'https://t.me/archajon_game?start=src_web';   // src_web: the API counts it as the marketing source "web"

export interface Assets { js: string; css: string[]; preload?: string[] }
export interface RenderInput { lang: LandingLang; qrPath: string; qrSize: number; assets: Assets }

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const RTL: readonly LandingLang[] = ['ar'];
export const dirOf = (l: LandingLang): 'rtl' | 'ltr' => (RTL.includes(l) ? 'rtl' : 'ltr');

const check = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="m7.8 12.4 2.9 2.9 5.6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const plane = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M21.5 3.2 2.9 10.4c-.9.4-.9 1.1-.2 1.3l4.600 1.500 1.800 5.500c.2.600.1.800.7.800.4 0 .6-.2.900-.5l2.200-2.100 4.500 3.300c.8.5 1.400.2 1.600-.8l3-14.400c.3-1.200-.5-1.800-1.500-1.300ZM8.300 13.100l9.800-6.200c.5-.3.9-.1.500.2l-8.100 7.300-.3 3.400-1.900-4.700Z" fill="currentColor"/></svg>';
const envelope = '<svg class="envelope" viewBox="0 0 160 120" aria-hidden="true"><rect x="10" y="22" width="140" height="92" rx="12" fill="#157670" stroke="#FDBB41" stroke-width="4"/><path d="M14 30 80 80 146 30" fill="none" stroke="#FDBB41" stroke-width="4" stroke-linejoin="round"/><circle cx="80" cy="76" r="15" fill="#E4572E" stroke="#FDBB41" stroke-width="3"/><path d="m80 68 2.400 5 5.400.7-4 3.700 1 5.300-4.800-2.700-4.800 2.700 1-5.300-4-3.700 5.400-.7L80 68Z" fill="#FDBB41"/><path d="M22 12v10M17 17h10M140 8v8M136 12h8" stroke="#FDBB41" stroke-width="2.500" stroke-linecap="round"/></svg>';

function langPills(current: LandingLang): string {
  return LANDING_LANGS.map((l) => {
    const on = l === current;
    return `<a class="pill${on ? ' on' : ''}" href="/?lang=${l}" hreflang="${l}" lang="${l}"${on ? ' aria-current="true"' : ''} title="${esc(TEXTS[l].name)}">${l.toUpperCase()}</a>`;
  }).join('');
}

/** The whole page for one language as a static HTML string (tokens still to be filled by the API). No inline style and no inline script: the page is served under a strict CSP. */
export function renderPage({ lang, qrPath, qrSize, assets }: RenderInput): string {
  const t = TEXTS[lang];
  const n = qrSize + 8;
  const cta = (cls: string): string => `<a class="btn ${cls}" href="${BOT_URL}" rel="noopener">${esc(t.cta)}<span class="ic">${plane}</span></a>`;
  const body = t.resultBody.split('{score}');
  const alternates = LANDING_LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${TOKENS.base}/?lang=${l}">`).join('\n');
  return `<!doctype html>
<html lang="${lang}" dir="${dirOf(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#012727">
<title>${esc(t.title)}</title>
<meta name="description" content="${esc(t.description)}">
<link rel="canonical" href="${TOKENS.base}/?lang=${lang}">
${alternates}
<link rel="alternate" hreflang="x-default" href="${TOKENS.base}/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Archajon">
<meta property="og:title" content="${esc(t.title)}">
<meta property="og:description" content="${esc(t.description)}">
<meta property="og:url" content="${TOKENS.base}/?lang=${lang}">
<meta property="og:image" content="${TOKENS.base}/l/og.jpg?v=1">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/l/favicon.png" type="image/png">
${assets.css.map((h) => `<link rel="stylesheet" href="${h}">`).join('\n')}
<script type="module" src="${assets.js}"></script>
</head>
<body>
<header class="top"><div class="wrap bar">
<a class="brand" href="/?lang=${lang}" aria-label="Archajon"><img src="/l/favicon.png" width="40" height="40" alt=""><span>Archajon</span></a>
<nav class="langs" aria-label="Language">${langPills(lang)}</nav>
<a class="btn btn-sm" href="${BOT_URL}" rel="noopener">${esc(t.cta)}<span class="ic">${plane}</span></a>
</div></header>
<main>
<section class="hero wrap">
<div class="hero-copy">
<h1>${esc(t.h1)}</h1>
<p class="lead">${esc(t.sub)}</p>
<div class="actions">${cta('btn-lg')}
<div class="qr"><svg viewBox="-4 -4 ${n} ${n}" role="img" aria-label="QR" shape-rendering="crispEdges"><path d="${qrPath}" fill="#000"/></svg><span>${esc(t.qr)}</span></div></div>
<ul class="chips">
<li class="chip" ${TOKENS.playersHidden}><i class="dot"></i>${esc(t.players).replace('{n}', `<b>${TOKENS.players}</b>`)}</li>
<li class="chip" ${TOKENS.daysHidden}><i class="flake" aria-hidden="true">❄</i>${esc(t.days).replace('{n}', `<b>${TOKENS.days}</b>`)}</li>
</ul>
</div>
<div class="hero-tree" id="tree" data-label="${esc(t.treeAlt)}"><img class="tree-art" src="/l/tree-fallback.jpg" width="768" height="768" alt="${esc(t.treeAlt)}" fetchpriority="high"><div class="tree3d" id="tree3d" aria-hidden="true"></div></div>
</section>
<section class="how wrap" aria-labelledby="how-h">
<h2 id="how-h">${esc(t.howTitle)}</h2>
<ol class="steps">
${t.steps.map(([h, p], i) => `<li class="card step"><span class="num">${i + 1}</span><h3>${esc(h)}</h3><p>${esc(p)}</p></li>`).join('\n')}
</ol>
<img class="how-art" src="/l/how-it-works.jpg" width="1200" height="900" loading="lazy" alt="">
</section>
<section class="result wrap card">
<div class="result-copy"><span class="badge">${esc(t.resultBadge)}</span><h2>${esc(t.resultTitle)}</h2><p>${esc(body[0] ?? '')}<strong class="score">9/10</strong>${esc(body[1] ?? '')}</p></div>
<div class="phone" role="img" aria-label="${esc(t.mockTree)} 9/10">
<div class="phone-head"><span>${esc(t.mockApp)}</span><span class="gold">${esc(t.mockBaubles)}</span></div>
<div class="phone-row"><span class="avs"><i class="av c1">${esc([...t.names[1]][0] ?? '')}</i><i class="av c2">${esc([...t.names[2]][0] ?? '')}</i><i class="av c3">${esc([...t.names[3]][0] ?? '')}</i></span><span class="muted">${esc(t.mockBaublesLabel)}</span></div>
<div class="phone-card"><div class="phone-title"><b>${esc(t.mockTree)}</b><span class="tag">${esc(t.mockTop)}</span></div>
${[1, 2, 3].map((i) => `<div class="rank"><i class="av c${i}">${esc([...t.names[i]!][0] ?? '')}</i><span>${esc(t.names[i]!)}</span><b class="${i === 1 ? 'gold' : ''}">${10 - i}/10</b></div>`).join('')}
</div></div>
</section>
<section class="letters wrap card">${envelope}<div><h2>${esc(t.lettersTitle)}</h2><p>${esc(t.lettersBody)}</p><p class="date">${esc(t.lettersDate)}</p></div></section>
<section class="wrap"><ul class="trust">
${t.trust.map((s, i) => `<li class="card">${check}<span>${esc(s)}${i === 3 ? ` · <a href="/privacy?lang=${lang}">${esc(t.privacy)}</a>` : ''}</span></li>`).join('\n')}
</ul></section>
<section class="final wrap card"><h2>${esc(t.finalTitle)}</h2><p>${esc(t.finalBenefit)}</p>${cta('btn-lg')}</section>
</main>
<footer class="foot"><div class="wrap bar"><span>© 2026 Archajon · ${esc(t.footerRights)}</span><span class="links"><a href="/privacy?lang=${lang}">${esc(t.privacy)}</a><a href="/terms?lang=${lang}">${esc(t.terms)}</a></span></div></footer>
</body>
</html>
`;
}
