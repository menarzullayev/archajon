// The flat tree shown first and whenever the 3D scene cannot run (no WebGL, reduced motion, slow connection). Brand palette from docs/design/tokens.json.
const BAUBLES: [number, number, string, string][] = [
  [196, 270, '#FDBB41', 'A'], [262, 262, '#E4572E', 'M'], [168, 330, '#DBF2F3', 'D'],
  [238, 348, '#B7E4E4', 'S'], [130, 396, '#FDBB41', 'J'], [296, 384, '#E4572E', 'Z'],
];

/** One SVG (viewBox 400x520). Every id is prefixed so two copies on a page never clash. */
export function treeSvg(alt: string): string {
  const baubles = BAUBLES.map(([x, y, fill, ch], i) =>
    `<g class="bauble d${i}"><line x1="${x}" y1="${y - 26}" x2="${x}" y2="${y - 14}" stroke="#DBF2F3" stroke-width="2" opacity=".7"/><circle cx="${x}" cy="${y}" r="17" fill="${fill}" stroke="#012727" stroke-opacity=".4" stroke-width="2"/><text x="${x}" y="${y + 6}" text-anchor="middle" font-size="17" font-weight="700" font-family="Rubik Variable,Rubik,sans-serif" fill="#012727">${ch}</text></g>`).join('');
  const sparkles = [[120, 150], [300, 130], [90, 300], [330, 310], [210, 90], [340, 220]]
    .map(([x, y], i) => `<circle class="twinkle d${i}" cx="${x}" cy="${y}" r="2.5" fill="#FDBB41"/>`).join('');
  return `<svg class="tree-art" viewBox="0 0 400 520" role="img" aria-label="${alt}" xmlns="http://www.w3.org/2000/svg">
<defs><radialGradient id="ta-glow" cx="50%" cy="42%" r="55%"><stop offset="0" stop-color="#FDBB41" stop-opacity=".30"/><stop offset="1" stop-color="#FDBB41" stop-opacity="0"/></radialGradient></defs>
<ellipse cx="200" cy="250" rx="200" ry="235" fill="url(#ta-glow)"/>
<ellipse cx="200" cy="478" rx="105" ry="12" fill="#062120"/>
<rect x="178" y="430" width="44" height="46" rx="8" fill="#6B4A3C"/>
<path d="M200 214 L346 430 Q354 444 336 444 H64 Q46 444 54 430 Z" fill="#157670" stroke="#157670" stroke-width="14" stroke-linejoin="round"/>
<path d="M200 132 L318 318 Q324 330 308 330 H92 Q76 330 82 318 Z" fill="#157670" stroke="#157670" stroke-width="14" stroke-linejoin="round"/>
<path d="M200 66 L282 222 Q287 232 272 232 H128 Q113 232 118 222 Z" fill="#157670" stroke="#157670" stroke-width="14" stroke-linejoin="round"/>
<path d="M200 60 L236 112 Q218 104 200 114 Q182 104 164 112 Z" fill="#DBF2F3"/><path d="M92 300 Q146 330 200 304 Q254 330 308 300 L318 322 H82 Z" fill="#DBF2F3" opacity=".9"/><path d="M70 420 Q135 450 200 424 Q265 450 330 420 L340 440 H60 Z" fill="#DBF2F3" opacity=".85"/>
<path d="M104 258 Q200 296 296 258" fill="none" stroke="#FDBB41" stroke-width="3" stroke-dasharray="2 8" stroke-linecap="round"/>
<path d="M86 382 Q200 426 314 382" fill="none" stroke="#FDBB41" stroke-width="3" stroke-dasharray="2 8" stroke-linecap="round"/>
<g class="star"><circle cx="200" cy="46" r="34" fill="#FDBB41" opacity=".22"/><path d="M200 14l9.600 21 22.400 2.400-16.800 15 4.900 22.200L200 63l-20.100 11.600 4.900-22.200-16.800-15 22.400-2.400L200 14Z" fill="#FDBB41" stroke="#FDBB41" stroke-width="4" stroke-linejoin="round"/></g>
<path d="M330 70a26 26 0 1 0 0 52 20 20 0 0 1 0-52Z" fill="#FDBB41"/>
${sparkles}${baubles}
</svg>`;
}
