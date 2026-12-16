// ARCHA.65: sets the bot profile (name, descriptions, command menus per language and scope, default menu button)
// from @archajon/shared and reads every value back to check it.
// Usage (on the server, token from the env file, never printed):
//   BOT_TOKEN=... npx tsx scripts/apply-profile.ts [--dry-run] [--skip ballar,...]
import {
  BOT_NAME, BOT_PROFILE, CANONICAL_COMMANDS, DEFAULT_MENU_BUTTON, LANGS, menuCommands, type CanonicalCommand, type Lang,
} from '@archajon/shared';

type Call = { method: string; params: Record<string, unknown> };

/** Every setter call, in order. `lang` undefined = the fallback for languages we do not support (Uzbek texts). */
export function plan(skip: readonly CanonicalCommand[] = []): Call[] {
  const calls: Call[] = [];
  for (const lang of [undefined, ...LANGS] as (Lang | undefined)[]) {
    const l: Lang = lang ?? 'uz';
    const lc = lang ? { language_code: lang } : {};
    calls.push({ method: 'setMyName', params: { name: BOT_NAME, ...lc } });
    calls.push({ method: 'setMyDescription', params: { description: BOT_PROFILE[l].description, ...lc } });
    calls.push({ method: 'setMyShortDescription', params: { short_description: BOT_PROFILE[l].short, ...lc } });
    calls.push({ method: 'setMyCommands', params: { commands: menuCommands(l, 'private', skip), scope: { type: 'all_private_chats' }, ...lc } });
    calls.push({ method: 'setMyCommands', params: { commands: menuCommands(l, 'group', skip), scope: { type: 'all_group_chats' }, ...lc } });
    if (!lang) calls.push({ method: 'setMyCommands', params: { commands: menuCommands('uz', 'private', skip) } });   // default scope
  }
  return calls;
}

/** The getter that reads back what a setter wrote, and the value it must return. */
export function verifyOf(call: Call): Call & { expect: unknown } {
  const { method, params } = call;
  const lc = 'language_code' in params ? { language_code: params['language_code'] } : {};
  switch (method) {
    case 'setMyName': return { method: 'getMyName', params: lc, expect: { name: params['name'] } };
    case 'setMyDescription': return { method: 'getMyDescription', params: lc, expect: { description: params['description'] } };
    case 'setMyShortDescription': return { method: 'getMyShortDescription', params: lc, expect: { short_description: params['short_description'] } };
    case 'setMyCommands': return { method: 'getMyCommands', params: { ...lc, ...('scope' in params ? { scope: params['scope'] } : {}) }, expect: params['commands'] };
    default: throw new Error(`no getter for ${method}`);
  }
}

export async function apply(o: { token: string; dryRun?: boolean; skip?: CanonicalCommand[]; fetchImpl?: typeof fetch; log?: (s: string) => void }): Promise<{ calls: number; mismatches: string[] }> {
  const log = o.log ?? ((s: string) => console.log(s));
  const f = o.fetchImpl ?? fetch;
  const call = async (method: string, params: Record<string, unknown>) => {
    const res = await f(`https://api.telegram.org/bot${o.token}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params), signal: AbortSignal.timeout(15_000),
    });
    const body = await res.json() as { ok: boolean; result?: unknown; description?: string };
    if (!body.ok) throw new Error(`${method} failed: ${body.description ?? res.status}`);   // the token is never part of the message
    return body.result;
  };
  const calls = plan(o.skip);
  const mismatches: string[] = [];
  let i = 0;
  for (const c of calls) {
    i++;
    const tag = `${c.method} ${String(c.params['language_code'] ?? 'default')}${c.params['scope'] ? ` ${(c.params['scope'] as { type: string }).type}` : ''}`;
    if (o.dryRun) { log(`Progress: ${i}/${calls.length} (dry run) ${tag}`); continue; }
    await call(c.method, c.params);
    const v = verifyOf(c);
    const got = await call(v.method, v.params);
    const ok = JSON.stringify(got) === JSON.stringify(v.expect);
    if (!ok) mismatches.push(`${tag}: got ${JSON.stringify(got).slice(0, 200)}`);
    log(`Progress: ${i}/${calls.length} ${tag} ${ok ? 'OK' : 'MISMATCH'}`);
  }
  if (!o.dryRun) {
    const current = await call('getChatMenuButton', {}) as { type: string; web_app?: { url: string } };
    if (current.type === 'web_app' && current.web_app) {
      await call('setChatMenuButton', { menu_button: { type: 'web_app', text: DEFAULT_MENU_BUTTON, web_app: current.web_app } });
      const after = await call('getChatMenuButton', {}) as { text?: string };
      if (after.text !== DEFAULT_MENU_BUTTON) mismatches.push(`default menu button: got ${String(after.text)}`);
      log(`default menu button -> ${String(after.text)}`);
    } else {
      mismatches.push(`default menu button is ${current.type}, not web_app: left unchanged`);
    }
  }
  return { calls: calls.length, mismatches };
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/apply-profile.ts')) {
  const token = process.env['BOT_TOKEN'];
  if (!token) { console.error('BOT_TOKEN is not set'); process.exit(2); }
  const args = process.argv.slice(2);
  const skipArg = args[args.indexOf('--skip') + 1];
  const skip = (args.includes('--skip') && skipArg ? skipArg.split(',') : []) as CanonicalCommand[];
  const bad = skip.filter((s) => !CANONICAL_COMMANDS.includes(s));
  if (bad.length) { console.error(`unknown command(s) in --skip: ${bad.join(', ')}`); process.exit(2); }
  apply({ token, dryRun: args.includes('--dry-run'), skip }).then((r) => {
    console.log(r.mismatches.length ? `MISMATCHES:\n${r.mismatches.join('\n')}` : `Done: ${r.calls} calls, all values read back equal`);
    process.exit(r.mismatches.length ? 1 : 0);
  }, (e: unknown) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
}
