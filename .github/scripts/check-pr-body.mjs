// Owner decision 52: fails when a section of the PR template is missing, empty, or only holds the template's comment.
// Usage: BODY="<pr description>" node .github/scripts/check-pr-body.mjs   (exit 1 + the list of problems on failure)
export const SECTIONS = ['User-facing change', 'Decision', 'Acceptance criteria', 'Checks run', 'Data / money impact', 'Risks / not verified'];

/** The problems of a PR description: one line per missing or empty section. */
export function problems(body) {
  const text = String(body ?? '').replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, '');
  const out = [];
  for (const name of SECTIONS) {
    const re = new RegExp(`^##\\s+${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}\\s*$`, 'm');
    const m = re.exec(text);
    if (!m) { out.push(`missing section: ## ${name}`); continue; }
    const rest = text.slice(m.index + m[0].length);
    const next = rest.search(/^##\s+/m);
    const content = (next === -1 ? rest : rest.slice(0, next)).trim();
    if (!content) out.push(`empty section: ## ${name}`);
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('check-pr-body.mjs')) {
  const p = problems(process.env.BODY);
  if (p.length) { console.error(`PR description is incomplete (decision 52):\n- ${p.join('\n- ')}`); process.exit(1); }
  console.log('PR description: all sections filled');
}
