import { afterAll, describe, expect, it } from 'vitest';
import { GrammyError } from 'grammy';
import { countdownText, links, t, tn, LANG_NAMES, LANG_FLAGS, LANGS, type Lang } from '@archajon/shared';
import { COMMANDS_PER_MINUTE, NEWS_URL, PLAYERS_CACHE_MS, createBot, daysToNewYear, greetingName, newYearLeft, roundedPlayers } from '../src/bot.js';
import { grammyTelegram, httpApi } from '../src/http-ports.js';
import { botText } from '../src/bot-texts.js';
import { signInternal } from '../src/hmac.js';
import { createNotifier, VALUE_KINDS, type NotificationsPort, type QueuedNotification } from '../src/notifier.js';
import { BlockedError } from '../src/ports.js';
import { memoryState, pgState } from '../src/state.js';
import { BASE, FakeLedger, HMAC_KEY, U, USERNAME, FakeApi, FakeTelegram, SUMMER, connect, msg, newTreeId, setup, uid } from './helpers.js';

// lang: null = nobody is given a language beforehand: this file tests what a brand-new person sees
const h = setup({ lang: null, commandsPerMinute: COMMANDS_PER_MINUTE });
const anim = setup({ lang: null, startAnimation: 'AgACAgIAAxkBAAIB-file-id', commandsPerMinute: 1000 });
afterAll(async () => { await h.sql.end(); await anim.sql.end(); });
const last = (x = h) => x.tg.sent.at(-1)!;
const person = (extra: object = {}) => ({ ...U, id: uid(), ...extra });
const miniApp = (param?: string) => links.miniApp(BASE) + (param ? `?startapp=${param}` : '');
const callback = (from: typeof U, data: string, o: { id?: string; fromStart?: boolean } = {}) =>
  ({ update_id: uid(), callback_query: { id: o.id ?? `cb${uid()}`, from, chat_instance: 'x', data, message: msg('/start', { from }).message } });
/** ARCHA.57: the first line greets by name; the full menu follows the state button(s). */
const hello = (l: Lang, body: string, name = 'Ali') => `${t(l, 'startHello').replace('{name}', name)}\n\n${body}`;
/** Decision 60: main / group (red) / [card |] letters / points | news / how | language (no card feature in these tests: letters stand alone) */
const menu = (l: Lang, main: unknown[]) => [...main,
  [{ text: t(l, 'btnMenuGroup'), callbackData: 'group', style: 'danger' }],
  [{ text: t(l, 'btnMenuLetters'), callbackData: 'lt:home' }],
  [{ text: t(l, 'btnMenuPoints'), webApp: miniApp('wallet') }, { text: t(l, 'btnMenuNews'), url: NEWS_URL }],
  [{ text: t(l, 'btnHow'), callbackData: 'how' }, { text: t(l, 'btnLangMenu').replace('{lang}', LANG_NAMES[l]).replace('🌐', LANG_FLAGS[l]), callbackData: 'lang:menu' }]];
const stateRow = async (id: number) => (await h.sql`select lang, step, data from bot.user_state where user_id = ${id}`)[0];

describe('ARCHA.32: every person first sees Uzbek, whatever the Telegram client language is', () => {
  it('no language chosen -> uz for en, ru, fr, kk and a missing language_code', async () => {
    for (const code of ['en', 'ru', 'fr', 'kk', undefined]) {
      await h.deliver(msg('/help', { from: person(code ? { language_code: code } : {}) }));
      expect(last().text, String(code)).toBe(t('uz', 'help'));
    }
  });
});

describe('ARCHA.32: Uzbek is also the answer when the stored language cannot be read', () => {
  it('a broken state store does not stop the bot and the person sees uz', async () => {
    const broken = { ...pgState(h.sql), get: async () => { throw new Error('db down'); } };
    const tg = new FakeTelegram();
    const bot = createBot({ token: '123:t', username: USERNAME, baseUrl: BASE, ledger: new FakeLedger(), api: new FakeApi(), tg, state: broken });
    await bot.handleUpdate(msg('/help', { from: person({ language_code: 'ru' }) }) as never);
    expect(tg.sent.at(-1)!.text).toBe(t('uz', 'help'));
  });
});

describe('ARCHA.32: the first /start message', () => {
  it('value proposition, a big primary web_app button, "how it works" and one language button naming the current language', async () => {
    const me = person({ language_code: 'en' });
    await h.deliver(msg('/start', { from: me }));
    const m = last();
    expect(m.text).toBe(hello('uz', t('uz', 'startPitch')));
    // owner 2026-12-20 (replaces ARCHA.67-S2): short pitch = the question, a blank line, one paragraph (10 questions, link, named baubles); the longest first
    // message (32-char name + pitch + players + countdown) must still fit Telegram's 1 024-character animation caption in every language
    for (const l of LANGS) {
      const pitch = t(l, 'startPitch');
      expect(pitch.split('\n'), l).toHaveLength(3);
      expect(pitch.split('\n')[1], l).toBe('');
      const longest = [hello(l, pitch, 'W'.repeat(32)), '', t(l, 'startPlayers').replace('{n}', '999 999 999'), t(l, 'startCountdown').replace('{cd}', countdownText(l, { d: 45, h: 23, m: 59, s: 59 }))].join('\n');
      expect(longest.length, l).toBeLessThanOrEqual(1024);
    }
    // ARCHA.57: the primary button, then the same full menu for everybody; the 7 languages sit behind one button that names the current one
    expect(m.buttons).toEqual(menu('uz', [[{ text: t('uz', 'btnMakeTree'), webApp: miniApp(), style: 'success' }]]));
    expect(h.tg.animations.length).toBe(0);                                             // no animation configured: text only
  });
  it('pressing /start again sends exactly the same message and changes nothing stored (idempotent)', async () => {
    const me = person();
    await h.deliver(msg('/start', { from: me }));
    const first = { ...last() };
    const before = await stateRow(me.id);
    for (let i = 0; i < 3; i++) await h.deliver(msg('/start', { from: me }));
    expect(h.tg.sent.slice(-3).every((x) => x.text === first.text && JSON.stringify(x.buttons) === JSON.stringify(first.buttons))).toBe(true);
    expect(await stateRow(me.id)).toEqual(before);
  });
  it('in a group /start does not show language buttons or the animation: just the pitch and a button to the bot', async () => {
    await anim.deliver(msg('/start', { chat: 'group', from: person() }));
    expect(anim.tg.animations.length).toBe(0);
    expect(last(anim).text).toBe(t('uz', 'startPitch'));
    expect(last(anim).buttons).toEqual([[{ text: t('uz', 'btnMakeTree'), url: `https://t.me/${USERNAME}`, style: 'primary' }]]);
  });
  it('ARCHA.60: "how it works" rewrites the /start message in place (6 steps, no new message), with the state button and "Orqaga"', async () => {
    const me = person();
    const before = h.tg.sent.length;
    await h.deliver(callback(me, 'how', { id: 'how1' }));
    expect(h.tg.sent.length).toBe(before);
    const e = h.tg.textEdits.at(-1)!;
    expect(e).toMatchObject({ chatId: me.id, text: t('uz', 'howText'), media: false });
    expect(e.text.split('\n').filter((l) => /^[1-6]\. /.test(l))).toHaveLength(6);
    expect(e.text.length).toBeLessThanOrEqual(1024);
    expect(e.buttons).toEqual([[{ text: t('uz', 'btnMakeTree'), webApp: miniApp(), style: 'primary' }], [{ text: t('uz', 'btnBack'), callbackData: 'how:back' }]]);
    expect(h.tg.callbacks.at(-1)).toMatchObject({ id: 'how1' });
    await h.deliver(callback(me, 'how'));                         // a repeated press: the same edit, still no new message
    expect(h.tg.sent.length).toBe(before);
    expect(h.tg.textEdits.at(-1)).toEqual(e);
  });
  it('ARCHA.60: the state button under "how it works" follows the state: continue / share (inline) / results; "Orqaga" restores the first message', async () => {
    const fin = person(), tr = person(), ans = person();
    h.api.status.set(fin.id, { exists: true, banned: false, language: null, notificationsOn: true, draftAnswered: 4 });
    h.api.trees.set(tr.id, { treeId: newTreeId(), title: 'T', guessCount: 0 });
    h.api.trees.set(ans.id, { treeId: newTreeId(), title: 'T', guessCount: 3 });
    await h.deliver(callback(fin, 'how'));
    expect(h.tg.textEdits.at(-1)!.buttons[0]).toEqual([{ text: t('uz', 'btnContinueN').replace('{n}', '4'), webApp: miniApp(), style: 'primary' }]);
    await h.deliver(callback(tr, 'how'));
    expect(h.tg.textEdits.at(-1)!.buttons[0]).toEqual([{ text: t('uz', 'btnHowShare'), switchInline: '' }]);
    await h.deliver(callback(ans, 'how'));
    expect(h.tg.textEdits.at(-1)!.buttons[0]).toEqual([{ text: t('uz', 'btnHowResults'), webApp: miniApp() }]);
    await h.deliver(callback(ans, 'how:back'));
    expect(h.tg.textEdits.at(-1)).toMatchObject({ text: hello('uz', t('uz', 'startHasFriends').replace('{n}', '3')), media: false });
    expect(h.tg.textEdits.at(-1)!.buttons).toEqual(menu('uz', [[{ text: t('uz', 'btnOpenMyTree'), webApp: miniApp(), style: 'success' }], [{ text: t('uz', 'btnInvite'), switchInline: 'invite' }]]));
  });
  it('ARCHA.60: a message that is too old to edit gets the steps as a new message instead', async () => {
    const me = person();
    h.tg.editable = false;
    const before = h.tg.sent.length;
    await h.deliver(callback(me, 'how'));
    h.tg.editable = true;
    expect(h.tg.sent.length).toBe(before + 1);
    expect(last().text).toBe(t('uz', 'howText'));
  });
  it('ARCHA.60: /help groups the commands (Game / Settings / Support) with "how it works" as the first button; the button edits it in place and "Orqaga" brings /help back', async () => {
    const me = person();
    await h.deliver(msg('/help', { from: me }));
    expect(last().buttons).toEqual([[{ text: t('uz', 'btnHow'), callbackData: 'how:help' }]]);
    expect(last().text).toMatch(/🎮 O'yin\n\/start[\s\S]*⚙️ Sozlamalar\n\/lang[\s\S]*🆘 Yordam\n\/paysupport/);
    const before = h.tg.sent.length;
    await h.deliver(callback(me, 'how:help'));
    expect(h.tg.sent.length).toBe(before);
    expect(h.tg.textEdits.at(-1)).toMatchObject({ text: t('uz', 'howText') });
    expect(h.tg.textEdits.at(-1)!.buttons.at(-1)).toEqual([{ text: t('uz', 'btnBack'), callbackData: 'how:helpback' }]);
    await h.deliver(callback(me, 'how:helpback'));
    expect(h.tg.textEdits.at(-1)).toMatchObject({ text: t('uz', 'help'), buttons: [[{ text: t('uz', 'btnHow'), callbackData: 'how:help' }]] });
    await h.deliver(msg('/help', { chat: 'group', from: me }));
    expect(last().buttons).toEqual([[{ text: t('uz', 'btnOpen'), url: `https://t.me/${USERNAME}`, style: 'primary' }]]);   // in a group there is no first message to edit; decision 55a: the reply still has a button (the link to the bot)
  });
  it('decisions 62, 63: "how it works" is 6 numbered steps (the given emoji, in order) and a footer with /privacy and the inline mode; no /help line; fits a caption in all 7 languages', () => {
    const icons = ['🎄', '📤', '🎯', '🏆', '💌', '🎁'];
    for (const l of ['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar'] as const) {
      const x = t(l, 'howText');
      expect(x.length, l).toBeLessThanOrEqual(1024);
      const steps = x.split('\n').filter((r) => /^\d\. /.test(r));
      expect(steps.map((r) => r.slice(0, 5)), l).toEqual(icons.map((e, i) => `${i + 1}. ${e}`));
      const lines = x.split('\n');
      expect(lines.at(-2), l).toMatch(/^🔒 .*\/privacy$/);                           // decision 63: privacy line, then the inline-mode tip
      expect(lines.at(-1), l).toMatch(/^💡 .*@archajon_game/);
      expect(x, l).not.toContain('/help');
      expect(x, l).not.toMatch(/\n\/\w+: /);                                          // no "/command: ..." line left
    }
    // the Uzbek source of decisions 62-63, 69 and 70, word for word
    expect(t('uz', 'howText')).toBe([
      '❓ Qanday ishlaydi', '',
      '1. 🎄 10 ta savolga javob ber — archang tayyor.', '2. 📤 Havolangni do\'stlaringga, guruhlarga yoki Story\'ga yubor.',
      '3. 🎯 Do\'stlaring javoblaringni taxmin qilishadi. Har birining ismi yozilgan shar archangda paydo bo\'ladi.', '4. 🏆 Seni eng yaxshi bilgan do\'stlaring reytingda yuqoriga chiqadi.',
      '5. 💌 Maktublar anonim tarzda yuboriladi va 1-yanvar soat 00:00 da ochiladi.', '6. 🎁 Tabrik kartasi va guruh o\'yini ham bor.', '',
      '🔒 Javoblaringni faqat do\'stlaring ko\'ra oladi — /privacy', '💡 Istalgan chatda @archajon_game deb yozsang, archang kartasi chiqadi.',
    ].join('\n'));
  });
});

describe('ARCHA.32: the animation (sendAnimation) when a file_id / URL is configured', () => {
  it('first message = animation with the pitch as caption and the same buttons; no separate text message', async () => {
    const me = person();
    const before = anim.tg.sent.length;
    await anim.deliver(msg('/start', { from: me }));
    expect(anim.tg.animations.at(-1)).toMatchObject({ chatId: me.id, animation: 'AgACAgIAAxkBAAIB-file-id', caption: hello('uz', t('uz', 'startPitch')) });
    expect(anim.tg.animations.at(-1)!.buttons![0]![0]).toMatchObject({ webApp: miniApp(), style: 'success' });
    expect(anim.tg.sent.length).toBe(before);
  });
  it('a failing animation (bad file_id, Telegram 400) falls back to the text-only message; a blocked user is not retried as text', async () => {
    anim.tg.failAnimation = new Error('400 wrong file identifier');
    const me = person();
    await anim.deliver(msg('/start', { from: me }));
    expect(last(anim)).toMatchObject({ chatId: me.id, text: hello('uz', t('uz', 'startPitch')) });
    anim.tg.failAnimation = new BlockedError();
    const gone = person();
    const sent = anim.tg.sent.length;
    await anim.deliver(msg('/start', { from: gone }));
    expect(anim.tg.sent.length).toBe(sent);
    anim.tg.failAnimation = null;
  });
  it('the Telegram adapter sends the animation with caption and markup, retries without colour/icon on a 400, and maps 403 to BlockedError', async () => {
    const calls: { animation: string; o: Record<string, unknown> }[] = [];
    let mode: 'ok' | 'rich400' | '403' = 'ok';
    const api = {
      sendAnimation: async (_c: number, animation: string, o: Record<string, unknown>) => {
        calls.push({ animation, o });
        const markup = JSON.stringify(o['reply_markup']);
        if (mode === '403') throw new GrammyError('x', { ok: false, error_code: 403, description: 'blocked' }, 'sendAnimation', {});
        if (mode === 'rich400' && markup.includes('"style"')) throw new GrammyError('x', { ok: false, error_code: 400, description: 'bad style' }, 'sendAnimation', {});
        return {} as never;
      },
    } as never;
    const tgp = grammyTelegram(api);
    const btn = [[{ text: 'Go', webApp: 'https://x.test/', style: 'primary' as const }]];
    await tgp.sendAnimation(1, 'FILE', 'caption', btn);
    expect(calls[0]).toMatchObject({ animation: 'FILE', o: { caption: 'caption' } });
    expect(JSON.stringify(calls[0]!.o['reply_markup'])).toContain('web_app');
    mode = 'rich400'; calls.length = 0;
    await tgp.sendAnimation(1, 'FILE', 'caption', btn);
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(calls[1]!.o['reply_markup'])).not.toContain('"style"');
    mode = '403';
    await expect(tgp.sendAnimation(1, 'FILE', 'caption', btn)).rejects.toBeInstanceOf(BlockedError);
  });
});

describe('ARCHA.56: /start depends on where the person is', () => {
  const tree = (guessCount: number) => ({ treeId: newTreeId(), title: 'T', guessCount });
  const row = (i: number) => last().buttons![i];
  it('a tree with answers: how many came in, "open my tree" first, then invite (inline share), how, language', async () => {
    const me = person();
    h.api.trees.set(me.id, tree(3));
    await h.deliver(msg('/start', { from: me }));
    expect(last().text).toBe(hello('uz', t('uz', 'startHasFriends').replace('{n}', '3')));   // an API without `top` / `next` (older): only the count
    expect(last().buttons).toEqual(menu('uz', [[{ text: t('uz', 'btnOpenMyTree'), webApp: miniApp(), style: 'success' }], [{ text: t('uz', 'btnInvite'), switchInline: 'invite' }]]));
  });
  it('idea 43: with several trees the totals follow the current tree numbers; one tree adds nothing', async () => {
    const me = person();
    h.api.trees.set(me.id, { ...tree(7), top: { name: 'Jasur', score: 8 }, next: { level: 'gold', left: 3 }, trees: 3, friends: 11 });
    await h.deliver(msg('/start', { from: me }));
    expect(last().text).toBe(hello('uz', "🎄 Archangda 7 ta shar! Seni eng yaxshi bilgan: Jasur (8/10). Yana 3 ta do'st — va archang Oltin bo'ladi.\n🌲 Archalaring: 3 · do'stlar jami: 11"));
    const one = person();
    h.api.trees.set(one.id, { ...tree(2), trees: 1, friends: 2 });
    await h.deliver(msg('/start', { from: one }));
    expect(last().text).not.toContain('🌲');
  });
  it('decision 58: the tree with answers says the count, the best friend with the score and the friends left to the next level (real numbers)', async () => {
    const me = person();
    h.api.trees.set(me.id, { ...tree(7), top: { name: 'Jasur', score: 8 }, next: { level: 'gold', left: 3 } });
    await h.deliver(msg('/start', { from: me }));
    expect(last().text).toBe(hello('uz', "🎄 Archangda 7 ta shar! Seni eng yaxshi bilgan: Jasur (8/10). Yana 3 ta do'st — va archang Oltin bo'ladi."));
    const two = person();
    h.api.trees.set(two.id, { ...tree(1), top: { name: 'Dilnoza', score: 10 }, next: { level: 'silver', left: 2 } });
    await h.deliver(msg('/start', { from: two }));
    expect(last().text).toBe(hello('uz', "🎄 Archangda 1 ta shar! Seni eng yaxshi bilgan: Dilnoza (10/10). Yana 2 ta do'st — va archang Kumush bo'ladi."));
    const near = person();
    h.api.trees.set(near.id, { ...tree(24), top: { name: 'Ali', score: 6 }, next: { level: 'diamond', left: 1 } });
    await h.deliver(msg('/start', { from: near }));
    expect(last().text).toBe(hello('uz', "🎄 Archangda 24 ta shar! Seni eng yaxshi bilgan: Ali (6/10). Yana 1 ta do'st — va archang Olmos bo'ladi."));
  });
  it('decision 58: a hidden name is "anonim do\'st" in the person\'s language; at the top level the last sentence is dropped', async () => {
    const me = person();
    h.api.trees.set(me.id, { ...tree(30), top: { name: null, score: 9 }, next: null });
    await h.deliver(msg('/start', { from: me }));
    expect(last().text).toBe(hello('uz', "🎄 Archangda 30 ta shar! Seni eng yaxshi bilgan: anonim do'st (9/10)."));
    expect(last().text).not.toContain('Yana');
    for (const l of LANGS) {
      await h.state!.setLang(me.id, l);
      await h.deliver(msg('/start', { from: me }));
      expect(last().text, l).toContain(t(l, 'startAnonFriend'));
      expect(last().text, l).not.toMatch(/\{\w+\}/);
    }
    expect(new Set(LANGS.map((l) => t(l, 'startAnonFriend'))).size).toBe(7);   // really translated
    await h.state!.setLang(me.id, 'uz');
  });
  it('decision 58: the guesser\'s name is plain text (no markup, no `$&` tricks, cut at 32) and a blank name falls back to the anonymous friend', async () => {
    const me = person();
    h.api.trees.set(me.id, { ...tree(2), top: { name: '$& <b>x</b> {ball}', score: 5 }, next: { level: 'silver', left: 1 } });
    await h.deliver(msg('/start', { from: me }));
    expect(last().text).toContain('Seni eng yaxshi bilgan: $& <b>x</b> {ball} (5/10).');
    expect(JSON.stringify(last())).not.toMatch(/parse_mode|entities/);
    h.api.trees.set(me.id, { ...tree(2), top: { name: ' \n\t ', score: 5 }, next: null });
    await h.deliver(msg('/start', { from: me }));
    expect(last().text).toContain("anonim do'st (5/10)");
    h.api.trees.set(me.id, { ...tree(2), top: { name: 'W'.repeat(60), score: 5 }, next: null });
    await h.deliver(msg('/start', { from: me }));
    expect(last().text).toContain(`${'W'.repeat(32)} (5/10)`);
    expect(last().text).not.toContain('W'.repeat(33));
  });
  /** a new person (their own command budget) who speaks `l` */
  const speaker = async (l: Lang) => { const p = person(); await h.state!.setLang(p.id, l); return p; };
  it('decision 58 in Russian, English and Arabic: the noun follows the number (plural forms)', async () => {
    const text = async (l: Lang, n: number, left: number) => {
      const p = await speaker(l);
      h.api.trees.set(p.id, { ...tree(n), top: { name: 'Ali', score: 7 }, next: { level: 'gold', left } });
      await h.deliver(msg('/start', { from: p }));
      return last().text;
    };
    for (const [l, n, want] of [
      ['ru', 1, 'На твоей ёлке 1 шар! '], ['ru', 3, 'На твоей ёлке 3 шара! '], ['ru', 7, 'На твоей ёлке 7 шаров! '],
      ['en', 1, 'Your tree has 1 bauble! '], ['en', 7, 'Your tree has 7 baubles! '],
      ['ar', 1, 'على شجرتك كرة زينة واحدة! '], ['ar', 2, 'على شجرتك كرتا زينة! '], ['ar', 7, 'على شجرتك 7 كرات زينة! '], ['ar', 15, 'على شجرتك 15 كرة زينة! '],
    ] as const) expect(await text(l, n, 2), `${l} ${n}`).toContain(want);
    expect(await text('ru', 4, 1)).toContain('Ещё 1 друг — и твоя ёлка получит уровень «Золотая».');
    expect(await text('ru', 4, 6)).toContain('Ещё 6 друзей — и твоя ёлка получит уровень «Золотая».');
    expect(await text('en', 4, 1)).toContain('1 more friend — and your tree becomes Gold.');
    expect(await text('en', 4, 6)).toContain('6 more friends — and your tree becomes Gold.');
    expect(await text('ar', 4, 2)).toContain('بقي صديقان — وترتقي شجرتك إلى مستوى «ذهبي».');
    expect(await text('ar', 4, 6)).toContain('بقي 6 أصدقاء — وترتقي شجرتك إلى مستوى «ذهبي».');
  });
  it('decision 57: a tree nobody answered yet says it is empty and asks for 3 close friends or a group; "invite friends" is the green button, "open my tree" second', async () => {
    const me = person();
    h.api.trees.set(me.id, tree(0));
    await h.deliver(msg('/start', { from: me }));
    expect(last().text).toBe(hello('uz', "🎄 Archang tayyor, lekin hali bo'sh. Havolani 3 ta yaqin do'stingga yoki guruhga yubor."));
    expect(row(0)).toEqual([{ text: t('uz', 'btnInvite'), switchInline: 'invite', style: 'success' }]);
    expect(row(1)).toEqual([{ text: t('uz', 'btnOpenMyTree'), webApp: miniApp() }]);
  });
  it('decision 87: a saved draft (1+ answers) asks to finish it with "Davom ettirish · N/10"; the status the ban gate read is reused, not asked twice', async () => {
    const me = person();
    h.api.status.set(me.id, { exists: true, banned: false, language: null, notificationsOn: true, draftAnswered: 3 });
    const calls = h.api.statusCalls;
    await h.deliver(msg('/start', { from: me }));
    expect(row(0)).toEqual([{ text: t('uz', 'btnContinueN').replace('{n}', '3'), webApp: miniApp(), style: 'success' }]);
    expect(h.api.statusCalls - calls).toBe(1);
  });
  it('decision 87: no saved answer and no known count = the "make my tree" view, never "continue"', async () => {
    const me = person();
    h.api.status.set(me.id, { exists: true, banned: false, language: null, notificationsOn: true });
    await h.deliver(msg('/start', { from: me }));
    expect(last().text).toBe(hello('uz', t('uz', 'startPitch')));
    expect(row(0)).toEqual([{ text: t('uz', 'btnMakeTree'), webApp: miniApp(), style: 'success' }]);
  });
  it('decision 56: with the answered count known, the text says how many questions are left (10 - answered), in every language', async () => {
    const me = person();
    for (const [answered, left] of [[1, 9], [6, 4], [9, 1]] as const) {
      h.api.status.set(me.id, { exists: true, banned: false, language: null, notificationsOn: true, draftAnswered: answered });
      await h.deliver(msg('/start', { from: me }));
      expect(last().text, String(answered)).toBe(hello('uz', `✍️ Archang deyarli tayyor: yana ${left} ta savol qoldi. Tugatsang, do'stlaringga yubora olasan.`));
      expect(row(0)).toEqual([{ text: t('uz', 'btnContinueN').replace('{n}', String(answered)), webApp: miniApp(), style: 'success' }]);
    }
    const text = async (l: Lang, answered: number) => {
      const p = await speaker(l);
      h.api.status.set(p.id, { exists: true, banned: false, language: null, notificationsOn: true, draftAnswered: answered });
      await h.deliver(msg('/start', { from: p }));
      return last().text;
    };
    for (const l of LANGS) {
      const x = await text(l, 4);
      expect(x, l).toContain('6');
      expect(x, l).not.toMatch(/\{\w+\}/);
      expect(x, l).not.toContain(t(l, 'startContinue'));
    }
    for (const [answered, want] of [[9, 'остался ещё 1 вопрос'], [8, 'осталось ещё 2 вопроса'], [5, 'осталось ещё 5 вопросов']] as const) expect(await text('ru', answered), String(answered)).toContain(want);
    for (const [answered, want] of [[9, 'بقي سؤال واحد'], [8, 'بقي سؤالان'], [5, 'بقيت 5 أسئلة']] as const) expect(await text('ar', answered), String(answered)).toContain(want);
    expect(await text('en', 9)).toContain('1 more question to go');
    expect(await text('en', 5)).toContain('5 more questions to go');
  });
  it('decision 56/87: an unknown count (null) is no draft = the pitch; all 10 answered (only the name missing) = the generic "not ready" text with "Davom ettirish · 10/10"', async () => {
    const me = person();
    for (const draftAnswered of [null, undefined]) {
      h.api.status.set(me.id, { exists: true, banned: false, language: null, notificationsOn: true, draftAnswered });
      await h.deliver(msg('/start', { from: me }));
      expect(last().text, String(draftAnswered)).toBe(hello('uz', t('uz', 'startPitch')));
    }
    h.api.status.set(me.id, { exists: true, banned: false, language: null, notificationsOn: true, draftAnswered: 10 });
    await h.deliver(msg('/start', { from: me }));
    expect(last().text).toBe(hello('uz', t('uz', 'startContinue')));
    expect(row(0)).toEqual([{ text: t('uz', 'btnContinueN').replace('{n}', '10'), webApp: miniApp(), style: 'success' }]);
  });
  it('the owner (no ban gate) is still recognised: the status is asked once by /start itself', async () => {
    const ownerId = uid();
    const tg = new FakeTelegram(); const api = new FakeApi();
    api.status.set(ownerId, { exists: true, banned: false, language: null, notificationsOn: true });
    const bot = createBot({ token: '123:t', username: USERNAME, baseUrl: BASE, ledger: new FakeLedger(), api, tg, state: memoryState(),
      admin: { ownerId, port: {} as never }, now: () => SUMMER });
    await bot.handleUpdate(msg('/start', { from: person({ id: ownerId }) }) as never);
    expect(tg.sent.at(-1)!.text).toBe(hello('uz', t('uz', 'startPitch')));   // decision 87: no saved answer
    expect(api.statusCalls).toBe(1);
  });
  it('the API down or slower than 700 ms: the person gets the pitch, never an error or a wrong state', async () => {
    const me = person();
    h.api.trees.set(me.id, tree(5));
    h.api.fail = true;
    await h.deliver(msg('/start', { from: me }));
    expect(last().text).toBe(hello('uz', t('uz', 'startPitch')));
    h.api.fail = false; h.api.treeDelayMs = 900;
    await h.deliver(msg('/start', { from: me }));
    expect(last().text).toBe(hello('uz', t('uz', 'startPitch')));
    h.api.treeDelayMs = 0;
  });
  it('the animation carries the state-aware text as its caption', async () => {
    const me = person();
    anim.api.trees.set(me.id, tree(2));
    await anim.deliver(msg('/start', { from: me }));
    expect(anim.tg.animations.at(-1)).toMatchObject({ chatId: me.id, caption: hello('uz', t('uz', 'startHasFriends').replace('{n}', '2')) });
  });
  it('the menu button gets the localized name and opens the Mini App; a refused menu call does not stop the answer', async () => {
    const me = person();
    await h.deliver(msg('/start', { from: me }));
    expect(h.tg.menus.at(-1)).toEqual({ chatId: me.id, text: t('uz', 'menuButtonNew'), url: miniApp() });
    const owner = person();                                          // owner 2026-12-20: a person with a tree sees "My tree", not "Make a tree"
    h.api.trees.set(owner.id, { treeId: newTreeId(), title: 'T', guessCount: 0 });
    await h.deliver(msg('/start', { from: owner }));
    expect(h.tg.menus.at(-1)).toEqual({ chatId: owner.id, text: t('uz', 'menuButton'), url: miniApp() });
    h.tg.failMenu = true;
    const n = h.tg.sent.length;
    await h.deliver(msg('/start', { from: me }));
    expect(h.tg.sent.length).toBe(n + 1);
    h.tg.failMenu = false;
    await h.deliver(callback(me, 'lang:en'));                       // /lang: the menu follows the new language
    expect(h.tg.menus.at(-1)).toEqual({ chatId: me.id, text: t('en', 'menuButtonNew'), url: miniApp() });
  });
});

describe('ARCHA.56: the language button opens the list in place', () => {
  const cbMsg = (from: typeof U, data: string) => {
    const u = callback(from, data);
    return { ...u, callback_query: { ...u.callback_query, message: { ...u.callback_query.message, message_id: 77 } } };
  };
  it('"language" turns the buttons into the 7 languages (current one ticked) and a back button; back restores the state buttons', async () => {
    const me = person();
    await h.deliver(cbMsg(me, 'lang:menu'));
    const e = h.tg.textEdits.at(-1)!;
    expect(e).toMatchObject({ chatId: me.id, messageId: 77, text: t('uz', 'lang'), media: false });   // ARCHA.58: the text asks for a language
    expect(e.buttons.map((r) => r.length)).toEqual([2, 2, 2, 1, 1]);                                   // 2 columns, Arabic alone, then "Orqaga"
    const flat = e.buttons.flat() as { text: string; callbackData: string }[];
    expect(flat.map((b) => b.callbackData)).toEqual(['lang:uz:s', 'lang:ru:s', 'lang:en:s', 'lang:kk:s', 'lang:tg:s', 'lang:tr:s', 'lang:ar:s', 'lang:back']);
    expect(flat[0]!.text).toBe("🇺🇿 ✓ O'zbekcha");   // ARCHA.59: the flag leads, the tick follows it
    expect(flat.slice(0, 7).map((b) => b.text.split(' ')[0])).toEqual(['🇺🇿', '🇷🇺', '🇬🇧', '🇰🇿', '🇹🇯', '🇹🇷', '🇸🇦']);
    expect(flat.slice(1, 7).every((b) => !b.text.includes('✓'))).toBe(true);
    expect(flat[7]!.text).toBe(t('uz', 'btnBack'));
    await h.deliver(cbMsg(me, 'lang:back'));
    // back restores the original text and the whole bigger keyboard (ARCHA.57)
    expect(h.tg.textEdits.at(-1)).toMatchObject({ text: hello('uz', t('uz', 'startPitch')), buttons: menu('uz', [[{ text: t('uz', 'btnMakeTree'), webApp: miniApp(), style: 'success' }]]) });
  });
  it('ARCHA.58: picking a language rewrites that same message in it (no new message), updates the menu button; the animation caption is edited as a caption', async () => {
    const me = person();
    const before = h.tg.sent.length;
    await h.deliver(cbMsg(me, 'lang:tr:s'));
    expect(h.tg.sent.length).toBe(before);
    expect(h.tg.textEdits.at(-1)).toMatchObject({ chatId: me.id, messageId: 77, text: hello('tr', t('tr', 'startPitch')), media: false });
    expect(h.tg.menus.at(-1)).toEqual({ chatId: me.id, text: t('tr', 'menuButtonNew'), url: miniApp() });
    // an animation message has a caption, not a text
    const u = cbMsg(me, 'lang:ru:s');
    const message = { ...u.callback_query.message, message_id: 78 } as Record<string, unknown>;
    delete message['text']; message['caption'] = 'x'; message['animation'] = { file_id: 'f' };
    await h.deliver({ ...u, callback_query: { ...u.callback_query, id: `cb${uid()}`, message } });
    expect(h.tg.textEdits.at(-1)).toMatchObject({ messageId: 78, media: true, text: hello('ru', t('ru', 'startPitch')) });
  });
  it('ARCHA.58: a message that is too old to edit: the first message is sent again in the new language and the old one loses its buttons', async () => {
    const me = person();
    h.tg.editable = false;
    await h.deliver(cbMsg(me, 'lang:tr:s'));
    h.tg.editable = true;
    expect(last().text).toBe(hello('tr', t('tr', 'startPitch')));
    expect(h.tg.edits.at(-1)).toEqual({ chatId: me.id, messageId: 77, buttons: [] });
  });
  it('ARCHA.58: /lang is the same selector: 2 columns, the current one ticked, Arabic alone, "Yopish" deletes the menu, a pick turns it into "Til almashtirildi"', async () => {
    const me = person();
    await h.deliver(msg('/lang', { from: me }));
    expect(last().text).toBe(t('uz', 'lang'));
    expect(last().buttons!.map((r) => r.length)).toEqual([2, 2, 2, 1, 1]);
    expect((last().buttons!.flat() as { callbackData: string }[]).map((b) => b.callbackData)).toEqual(['lang:uz', 'lang:ru', 'lang:en', 'lang:kk', 'lang:tg', 'lang:tr', 'lang:ar', 'lang:close']);
    expect(last().buttons![0]![0]).toMatchObject({ text: "🇺🇿 ✓ O'zbekcha" });
    expect(last().buttons![4]).toEqual([{ text: t('uz', 'btnClose'), callbackData: 'lang:close' }]);
    await h.deliver(cbMsg(me, 'lang:close'));
    expect(h.tg.deleted.at(-1)).toEqual({ chatId: me.id, messageId: 77 });
    const before = h.tg.sent.length;
    await h.deliver(cbMsg(me, 'lang:en'));
    expect(h.tg.sent.length).toBe(before);
    expect(h.tg.textEdits.at(-1)).toEqual({ chatId: me.id, messageId: 77, text: t('en', 'langSet'), buttons: [[{ text: t('en', 'btnOpen'), webApp: miniApp(), style: 'primary' }]], media: false });   // decision 55a: no message without a button
    expect(h.tg.menus.at(-1)).toEqual({ chatId: me.id, text: t('en', 'menuButtonNew'), url: miniApp() });
    expect((await stateRow(me.id))!.lang).toBe('en');
  });
});

describe('ARCHA.56: the Telegram adapter for editing buttons and the menu button', () => {
  const err = (code: number, description: string) => new GrammyError('x', { ok: false, error_code: code, description }, 'editMessageReplyMarkup', {});
  it('edits the markup (empty list = no keyboard), ignores "not modified", retries without colour on a 400, maps 403 to BlockedError', async () => {
    const calls: { chat: number; id: number; markup: string }[] = [];
    let fail: Error | null = null; let richFail = false;
    const tgp = grammyTelegram({ editMessageReplyMarkup: async (chat: number, id: number, o: { reply_markup: unknown }) => {
      const markup = JSON.stringify(o.reply_markup); calls.push({ chat, id, markup });
      if (fail) throw fail;
      if (richFail && markup.includes('"style"')) throw err(400, 'bad style');
      return true;
    } } as never);
    await tgp.editButtons(5, 9, []);
    expect(calls.at(-1)).toEqual({ chat: 5, id: 9, markup: '{"inline_keyboard":[]}' });
    await tgp.editButtons(5, 9, [[{ text: 'A', callbackData: 'a' }]]);
    expect(calls.at(-1)!.markup).toContain('"callback_data":"a"');
    fail = err(400, 'Bad Request: message is not modified');
    await expect(tgp.editButtons(5, 9, [[{ text: 'A', callbackData: 'a' }]])).resolves.toBeUndefined();
    fail = null; richFail = true; calls.length = 0;
    await tgp.editButtons(5, 9, [[{ text: 'A', callbackData: 'a', style: 'primary' }]]);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.markup).not.toContain('"style"');
    fail = err(403, 'blocked');
    await expect(tgp.editButtons(5, 9, [])).rejects.toBeInstanceOf(BlockedError);
  });
  it('sets the chat menu button as a web_app with the given text and URL; 403 is BlockedError', async () => {
    const calls: unknown[] = []; let blocked = false;
    const tgp = grammyTelegram({ setChatMenuButton: async (o: unknown) => { calls.push(o); if (blocked) throw err(403, 'blocked'); return true; } } as never);
    await tgp.setMenuButton(5, 'Archam', 'https://x.test/app/');
    expect(calls[0]).toEqual({ chat_id: 5, menu_button: { type: 'web_app', text: 'Archam', web_app: { url: 'https://x.test/app/' } } });
    blocked = true;
    await expect(tgp.setMenuButton(5, 'Archam', 'https://x.test/app/')).rejects.toBeInstanceOf(BlockedError);
  });
});

describe('ARCHA.32: the language choice is stored, not kept in memory', () => {
  it('a language button on the first message stores it, shows the first message again in that language and tells the account', async () => {
    const me = person({ language_code: 'en' });
    await h.deliver(msg('/start', { from: me }));
    h.api.languages.length = 0;
    await h.deliver(callback(me, 'lang:ru:s', { id: 'ru1' }));
    expect((await stateRow(me.id))!.lang).toBe('ru');
    expect(h.tg.textEdits.at(-1)).toMatchObject({ text: hello('ru', t('ru', 'startPitch')) });   // ARCHA.58: the message is rewritten, not re-sent
    expect(h.tg.textEdits.at(-1)!.buttons[0]![0]).toMatchObject({ text: t('ru', 'btnMakeTree') });
    expect(h.tg.callbacks.at(-1)).toEqual({ id: 'ru1', text: t('ru', 'langSet') });
    expect(h.api.languages).toEqual([{ userId: me.id, lang: 'ru' }]);
    await h.deliver(msg('/help', { from: me }));
    expect(last().text).toBe(t('ru', 'help'));
  });
  it('survives a restart: a brand-new bot instance (new process) on the same database still answers in the chosen language', async () => {
    const me = person();
    await h.deliver(callback(me, 'lang:en'));
    const tg2 = new FakeTelegram();
    const bot2 = createBot({ token: '123:test-token', username: USERNAME, baseUrl: BASE, ledger: new FakeLedger(), api: new FakeApi(), tg: tg2, state: pgState(connect()) });
    await bot2.handleUpdate(msg('/help', { from: me }) as never);
    expect(tg2.sent.at(-1)!.text).toBe(t('en', 'help'));
  });
  it('/lang (not from the first message) stores it too but does not resend the first message; an unknown language changes nothing', async () => {
    const me = person();
    const before = h.tg.sent.length;
    await h.deliver(callback(me, 'lang:en'));
    expect((await stateRow(me.id))!.lang).toBe('en');
    expect(h.tg.sent.length).toBe(before);
    await h.deliver(callback(me, 'lang:zz'));
    await h.deliver(callback(me, 'lang:xx:s'));
    expect((await stateRow(me.id))!.lang).toBe('en');
  });
  it('a language change does not erase an open payment-support step', async () => {
    const me = person();
    await h.sql`insert into bot.user_state(user_id, step) values (${me.id}, 'support:payment')`;
    await h.deliver(callback(me, 'lang:ru'));
    expect(await stateRow(me.id)).toMatchObject({ lang: 'ru', step: 'support:payment' });
  });
  it('language_changed is tracked with the language only; a failing API never breaks the answer', async () => {
    const me = person();
    h.api.events.length = 0;
    await h.deliver(callback(me, 'lang:ru'));
    expect(h.api.events).toEqual([{ userId: me.id, name: 'language_changed', props: { lang: 'ru' } }]);
    const bad = person();
    h.api.setLanguage = async () => { throw new Error('api down'); };
    h.api.track = async () => { throw new Error('api down'); };
    await h.deliver(callback(bad, 'lang:en', { id: 'down1' }));
    expect(h.tg.callbacks.at(-1)).toEqual({ id: 'down1', text: t('en', 'langSet') });
    expect((await stateRow(bad.id))!.lang).toBe('en');
    h.api.setLanguage = FakeApi.prototype.setLanguage; h.api.track = FakeApi.prototype.track;
  });
});

describe('ARCHA.32: deep link tree_<uuid> greets by the owner and goes straight to guessing', () => {
  it('names the owner, primary "guess" button opens the tree, start_pressed(deep_link) is tracked', async () => {
    const id = newTreeId();
    h.api.byId.set(id, { treeId: id, title: 'X', guessCount: 2, ownerId: 9, ownerName: 'Dilnoza' });
    const me = person();
    h.api.events.length = 0;
    await h.deliver(msg(`/start tree_${id}`, { from: me }));
    expect(last().text).toBe(t('uz', 'startTreeNamed').replace('{name}', 'Dilnoza'));
    expect(last().text).toContain("Do'sting");
    expect(last().buttons).toEqual([[{ text: t('uz', 'btnGuess'), webApp: miniApp(`tree_${id}`), style: 'primary' }]]);
    expect(h.api.events).toEqual([{ userId: me.id, name: 'start_pressed', props: { source: 'deep_link' } }]);
  });
  it('without an owner name (hidden, or the API is down) the greeting is the generic "your friend made a tree"; an unknown tree says so', async () => {
    const id = newTreeId();
    h.api.byId.set(id, { treeId: id, title: 'X', guessCount: 0, ownerId: 9, ownerName: null });
    await h.deliver(msg(`/start tree_${id}`, { from: person() }));
    expect(last().text).toBe(t('uz', 'startTree'));
    h.api.fail = true;
    await h.deliver(msg(`/start tree_${newTreeId()}`, { from: person() }));
    h.api.fail = false;
    expect(last().text).toBe(t('uz', 'startTree'));
    await h.deliver(msg(`/start tree_${newTreeId()}`, { from: person() }));
    expect(last().text).toBe(t('uz', 'treeMissing'));
  });
  it('a hostile owner name cannot break the message: it is plain text, trimmed to 32 characters', async () => {
    const id = newTreeId();
    h.api.byId.set(id, { treeId: id, title: 'X', guessCount: 0, ownerId: 9, ownerName: '  <b>' + 'x'.repeat(100) + '  ' });
    await h.deliver(msg(`/start tree_${id}`, { from: person() }));
    expect(last().text.length).toBeLessThan(t('uz', 'startTreeNamed').length + 40);
    expect(last().text).toContain('<b>');
  });
  it('start_pressed source: plain, referral (ref_<id>), deep_link (sir_); a malformed payload is plain', async () => {
    const cases: [string, string][] = [['', 'plain'], ['ref_12345', 'referral'], ['sir_-1001234567890', 'deep_link'], ['tree_nonsense', 'plain'], ['ref_', 'plain'], ['ref_abc', 'plain']];
    for (const [payload, source] of cases) {
      const me = person();
      h.api.events.length = 0;
      await h.deliver(msg(`/start ${payload}`.trim(), { from: me }));
      expect(h.api.events, payload).toEqual([{ userId: me.id, name: 'start_pressed', props: { source, ...(payload === 'ref_12345' ? { src: 'ref' } : {}) } }]);
    }
  });
  it('marketing source: src_<code> is recorded once with the code only; ref_<id> as \'ref\' with the inviter\'s id (decision 102 A); everything else records nothing', async () => {
    const cases: [string, string | null][] = [['src_ig', 'ig'], ['src_yt_anna_01', 'yt_anna_01'], ['src_' + 'a'.repeat(32), 'a'.repeat(32)], ['ref_12345', 'ref'],
      ['src_', null], ['src_IG', null], ['src_a-b', null], ['src_' + 'a'.repeat(33), null], ['src_ig extra', null], ['', null], ['tree_nonsense', null]];
    for (const [payload, src] of cases) {
      const me = person();
      h.api.sources.length = 0; h.api.events.length = 0;
      await h.deliver(msg(`/start ${payload}`.trim(), { from: me }));
      expect(h.api.sources, payload).toEqual(src ? [{ userId: me.id, src, ...(payload === 'ref_12345' ? { referrerId: 12345 } : {}) }] : []);
      expect(h.api.events[0]!.props, payload).toEqual(src ? { source: payload.startsWith('ref_') ? 'referral' : 'plain', src } : h.api.events[0]!.props);
      if (!src) expect(h.api.events[0]!.props, payload).not.toHaveProperty('src');
    }
  });
  it('tree_<uuid> and sir_ deep links record no source and keep working', async () => {
    const id = newTreeId(); const me = person();
    h.api.byId.set(id, { treeId: id, title: 'X', guessCount: 0, ownerId: 9, ownerName: 'Ali' });
    h.api.sources.length = 0;
    await h.deliver(msg(`/start tree_${id}`, { from: me }));
    await h.deliver(msg('/start sir_-1001234567890', { from: me }));
    expect(h.api.sources).toEqual([]);
    expect(last().text).toBe(t('uz', 'sirOpen'));
  });
  it('a start in a group records no source, and an API that is down does not stop the first message', async () => {
    const me = person();
    h.api.sources.length = 0;
    await h.deliver(msg('/start src_ig', { from: me, chat: 'group' }));
    expect(h.api.sources).toEqual([]);
    h.api.failSource = true;
    await h.deliver(msg('/start src_ig', { from: person() }));
    h.api.failSource = false;
    expect(last().text).toBe(hello('uz', t('uz', 'startPitch')));
  });
});

describe('ARCHA.32: abuse', () => {
  it('a bot (is_bot) gets no answer, no event and no stored state', async () => {
    const robot = { ...person(), is_bot: true };
    const before = h.tg.sent.length;
    h.api.events.length = 0;
    await h.deliver(msg('/start', { from: robot as never }));
    await h.deliver(callback(robot as never, 'lang:ru'));
    expect(h.tg.sent.length).toBe(before);
    expect(h.api.events).toEqual([]);
    expect(await stateRow(robot.id)).toBeUndefined();
  });
  it(`${COMMANDS_PER_MINUTE} commands a minute per person: the next ones are ignored without any answer; another person and non-command messages are not affected`, async () => {
    const me = person(), other = person();
    const before = h.tg.sent.length;
    for (let i = 0; i < COMMANDS_PER_MINUTE + 5; i++) await h.deliver(msg('/help', { from: me }));
    expect(h.tg.sent.length - before).toBe(COMMANDS_PER_MINUTE);
    await h.deliver(msg('/help', { from: other }));
    expect(last().chatId).toBe(other.id);
    const n = h.tg.sent.length;
    await h.deliver(callback(me, 'how'));   // a button is not a command
    expect(h.tg.textEdits.length).toBeGreaterThan(0);
    const [row] = await h.sql`select count from bot.rate_limit_counters where key = ${`cmd:${me.id}`}`;
    expect(Number(row!.count)).toBe(COMMANDS_PER_MINUTE + 5);
  });
  it('the limit fails open: if the rate-limit store is broken the bot still answers', async () => {
    const broken = { ...pgState(h.sql), hit: async () => { throw new Error('db down'); } };
    const tg = new FakeTelegram();
    const bot = createBot({ token: '123:t', username: USERNAME, baseUrl: BASE, ledger: new FakeLedger(), api: new FakeApi(), tg, state: broken });
    await bot.handleUpdate(msg('/help') as never);
    expect(tg.sent).toHaveLength(1);
  });
  it('memoryState (used when no database is wired) counts per key and window and a new window starts clean', async () => {
    let now = 1_000_000;
    const m = memoryState(() => now);
    const r = [] as boolean[];
    for (let i = 0; i < 4; i++) r.push(await m.hit('k', 60, 3));
    expect(r).toEqual([true, true, true, false]);
    expect(await m.hit('other', 60, 3)).toBe(true);
    now += 61_000;
    expect(await m.hit('k', 60, 3)).toBe(true);
    expect(await m.setNotifyOff(1, true)).toBe(true);
    expect(await m.setNotifyOff(1, true)).toBe(false);
    await m.setLang(1, 'ru');
    expect(await m.get(1)).toEqual({ lang: 'ru', notifyOff: true });
  });
});

describe('ARCHA.32: a banned person', () => {
  const ban = (id: number) => h.api.status.set(id, { exists: true, banned: true, language: 'uz', notificationsOn: true });
  it('gets one short neutral message with the appeal link; only /privacy and /help work', async () => {
    const me = person(); ban(me.id);
    for (const cmd of ['/start', '/archa', '/top', '/lang', '/paysupport', '/stop', '/nonsense']) {
      await h.deliver(msg(cmd, { from: me }));
      expect(last(), cmd).toMatchObject({ chatId: me.id, text: t('uz', 'bannedShort') });
      expect(last().buttons, cmd).toEqual([[{ text: t('uz', 'btnAppeal'), webApp: miniApp('appeal'), style: 'primary' }]]);
    }
    await h.deliver(msg('/privacy', { from: me }));
    expect(last().text).toContain(`${BASE}/privacy/uz`);
    await h.deliver(msg('/help', { from: me }));
    expect(last().text).toBe(t('uz', 'help'));
    expect(await stateRow(me.id)).toBeUndefined();   // /stop and /lang did nothing
  });
  it('their button presses are answered but do nothing; in a group they get silence (except /help and /privacy); the message names no reason', async () => {
    const me = person(); ban(me.id);
    await h.deliver(callback(me, 'lang:ru', { id: 'ban-cb' }));
    expect(h.tg.callbacks.at(-1)).toMatchObject({ id: 'ban-cb' });
    expect(await stateRow(me.id)).toBeUndefined();
    const n = h.tg.sent.length;
    await h.deliver(msg('/start', { chat: 'group', from: me }));
    await h.deliver(msg('/archa', { chat: 'group', from: me }));
    expect(h.tg.sent.length).toBe(n);
    await h.deliver(msg('/help', { chat: 'group', from: me }));
    expect(h.tg.sent.length).toBe(n + 1);
    expect(t('uz', 'bannedShort')).not.toMatch(/\d{3}|ban|spam|abuse/i);
  });
  it('payments are never blocked by a ban: pre_checkout and successful_payment still reach the ledger', async () => {
    const me = person(); ban(me.id);
    await h.deliver({ update_id: uid(), pre_checkout_query: { id: `pq${me.id}`, from: me, currency: 'XTR', total_amount: 35, invoice_payload: JSON.stringify({ kind: 'pack', item: 'pack_5', user: me.id }) } });
    expect(h.ledger.preCalls.at(-1)).toMatchObject({ userId: me.id });
    expect(h.tg.preCheckout.at(-1)!.id).toBe(`pq${me.id}`);
  });
  it('fails open when the API is down or answers slower than 700 ms (the Mini App and the API enforce the ban themselves)', async () => {
    const me = person(); ban(me.id);
    h.api.statusFail = true;
    await h.deliver(msg('/archa', { from: me }));
    expect(last().text).not.toBe(t('uz', 'bannedShort'));
    h.api.statusFail = false; h.api.statusDelayMs = 900;
    await h.deliver(msg('/archa', { from: me }));
    h.api.statusDelayMs = 0;
    expect(last().text).not.toBe(t('uz', 'bannedShort'));
  });
  it('a person who is not banned (or has no account) is not affected', async () => {
    const me = person();
    await h.deliver(msg('/archa', { from: me }));
    expect(last().text).not.toBe(t('uz', 'bannedShort'));
  });
});

describe('ARCHA.32: /stop switches every value notification off, one button switches them back on', () => {
  it('/stop stores the switch, tells the account, tracks notifications_opt_out once, and offers the way back', async () => {
    const me = person();
    h.api.events.length = 0; h.api.switches.length = 0;
    await h.deliver(msg('/stop', { from: me }));
    expect(last()).toMatchObject({ chatId: me.id, text: t('uz', 'stopDone') });
    expect(last().buttons).toEqual([[{ text: t('uz', 'btnResume'), callbackData: 'notif:on' }]]);
    expect((await stateRow(me.id))!.data).toEqual({ notifyOff: true });
    await h.deliver(msg('/stop', { from: me }));
    expect(last().text).toBe(t('uz', 'stopDone'));
    expect(h.api.events).toEqual([{ userId: me.id, name: 'notifications_opt_out', props: {} }]);   // a repeat is not a second opt-out
    expect(h.api.switches).toEqual([{ userId: me.id, on: false }, { userId: me.id, on: false }]);
  });
  it('the button turns them back on (stored + account) and answers with the quiet-hours promise', async () => {
    const me = person();
    await h.deliver(msg('/stop', { from: me }));
    h.api.switches.length = 0;
    await h.deliver(callback(me, 'notif:on', { id: 'on1' }));
    expect((await stateRow(me.id))!.data).toEqual({ notifyOff: false });
    expect(h.api.switches).toEqual([{ userId: me.id, on: true }]);
    expect(h.tg.callbacks.at(-1)).toEqual({ id: 'on1', text: t('uz', 'resumeDone') });
    expect(t('uz', 'resumeDone')).toMatch(/3/);
    expect(t('uz', 'resumeDone')).toContain('22:00-08:00');
  });
  it('idea 47: the buttons under friend-answer pushes switch to a digest and back; the account keeps it; a failing API says so', async () => {
    const me = person();
    await h.deliver(callback(me, 'gm:digest', { id: 'gm1' }));
    expect(h.api.friendModes).toEqual([{ userId: me.id, mode: 'digest' }]);
    expect(h.tg.callbacks.at(-1)).toEqual({ id: 'gm1', text: botText('uz', 'digestDone') });
    await h.deliver(callback(me, 'gm:each', { id: 'gm2' }));
    expect(h.api.friendModes.at(-1)).toEqual({ userId: me.id, mode: 'each' });
    expect(h.tg.callbacks.at(-1)).toEqual({ id: 'gm2', text: botText('uz', 'eachDone') });
    h.api.setFriendMode = async () => { throw new Error('api down'); };
    await h.deliver(callback(me, 'gm:digest', { id: 'gm3' }));
    expect(h.tg.callbacks.at(-1)).toEqual({ id: 'gm3', text: t('uz', 'uiErrorTitle') });
  });
  it('/stop works for a person who has no account yet (the API says updated=false: the bot keeps its own copy) and for a failing API', async () => {
    const me = person();
    h.api.setNotifications = async () => { throw new Error('api down'); };
    await h.deliver(msg('/stop', { from: me }));
    h.api.setNotifications = FakeApi.prototype.setNotifications;
    expect(last().text).toBe(t('uz', 'stopDone'));
    expect((await stateRow(me.id))!.data).toEqual({ notifyOff: true });
  });
  it('pgState.setNotifyOff reports whether the value changed and never touches lang or step', async () => {
    const st = pgState(h.sql);
    const id = uid();
    await h.sql`insert into bot.user_state(user_id, lang, step) values (${id}, 'ru', 'support:payment')`;
    expect(await st.setNotifyOff(id, false)).toBe(false);   // off was never set: unchanged
    expect(await st.setNotifyOff(id, true)).toBe(true);
    expect(await st.setNotifyOff(id, true)).toBe(false);
    expect(await st.setNotifyOff(id, false)).toBe(true);
    expect(await stateRow(id)).toMatchObject({ lang: 'ru', step: 'support:payment' });
    expect(await st.get(uid())).toEqual({ lang: null, notifyOff: false });
    const garbage = uid();
    await h.sql`insert into bot.user_state(user_id, lang) values (${garbage}, 'xx')`;   // an unknown stored language is ignored
    expect((await st.get(garbage)).lang).toBeNull();
  });
});

describe('ARCHA.32: the notifier honours /stop at send time, but only for value notifications', () => {
  const mk = (id: number, kind: string, payload: Record<string, unknown> = {}): QueuedNotification => ({ id, userId: 77, kind, payload });
  const store = (queue: QueuedNotification[]) => {
    const done: { id: number; status: string; error?: string | undefined }[] = [];
    const port: NotificationsPort = { claim: async () => queue.splice(0), finish: async (id, status, error) => { done.push({ id, status, error }); } };
    return { port, done };
  };
  it('guess / gift / job notifications of a person who pressed /stop are cancelled, not sent; moderation, export and refund ones are still sent', async () => {
    const tg = new FakeTelegram();
    const q = [mk(1, 'guess_received'), mk(2, 'gift_received'), mk(3, 'job_done'), mk(4, 'moderation_action', { kind: 'ban', actionId: 3 }), mk(5, 'export_ready'), mk(6, 'payment_refunded'), mk(7, 'refund_rejected')];
    const s = store(q);
    const n = createNotifier({ store: s.port, tg, baseUrl: BASE, isOff: async () => true });
    expect(await n.drain()).toBe(4);
    expect(s.done.filter((d) => d.status === 'cancelled').map((d) => d.id)).toEqual([1, 2, 3]);
    expect(s.done.filter((d) => d.status === 'sent').map((d) => d.id)).toEqual([4, 5, 6, 7]);
    expect(tg.sent).toHaveLength(4);
    expect([...VALUE_KINDS].sort()).toEqual(['broadcast', 'gift_claimed', 'gift_received', 'gift_reply', 'guess_digest', 'guess_received', 'job_done', 'letter_received', 'link_letter_claimed']);   // decision 53: the answer to a gift is a value push too
  });
  it('owner 2026-12-20: a delivered guess_received turns the menu button into "My tree" in the person\'s language; other kinds leave it', async () => {
    const tg = new FakeTelegram();
    const s = store([mk(1, 'job_done'), mk(2, 'guess_received')]);
    await createNotifier({ store: s.port, tg, baseUrl: BASE, langOf: async () => 'ru' }).drain();
    await new Promise((r) => setTimeout(r, 0));
    expect(tg.menus).toEqual([{ chatId: 77, text: t('ru', 'menuButton'), url: miniApp() }]);
  });
  it('without /stop (or without the check wired) everything is sent', async () => {
    for (const isOff of [async () => false, undefined]) {
      const tg = new FakeTelegram();
      const s = store([mk(1, 'guess_received'), mk(2, 'job_done')]);
      expect(await createNotifier({ store: s.port, tg, baseUrl: BASE, ...(isOff ? { isOff } : {}) }).drain()).toBe(2);
    }
  });
});

describe('ARCHA.32: the HTTP port to the API', () => {
  const calls: { url: string; method: string; body: string; headers: Record<string, string> }[] = [];
  const fake = (answer: (url: string) => { status?: number; json: unknown }) => (async (url: string, init: RequestInit) => {
    calls.push({ url, method: init.method ?? 'GET', body: String(init.body ?? ''), headers: init.headers as Record<string, string> });
    const a = answer(url);
    return new Response(JSON.stringify(a.json), { status: a.status ?? 200 });
  }) as unknown as typeof fetch;
  it('every new call is HMAC-signed over `${timestamp}.${rawBody}` and parses the answer strictly', async () => {
    calls.length = 0;
    const api = httpApi('http://api.test', HMAC_KEY, fake((u) => (u.endsWith('/status') ? { json: { exists: true, banned: true, language: 'ru', notificationsOn: false } } : { json: { updated: true } })));
    expect(await api.userStatus(5)).toEqual({ exists: true, banned: true, language: 'ru', notificationsOn: false });
    expect(await api.setLanguage(5, 'ru')).toBe(true);
    expect(await api.setNotifications(5, false)).toBe(true);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['GET http://api.test/internal/users/5/status', 'POST http://api.test/internal/users/5/language', 'POST http://api.test/internal/users/5/notifications']);
    for (const c of calls) {
      const ts = c.headers['x-internal-timestamp']!;
      expect(c.headers['x-internal-signature']).toBe(signInternal(HMAC_KEY, ts, c.body));
    }
    expect(JSON.parse(calls[1]!.body)).toEqual({ lang: 'ru' });
  });
  it('recordSource posts only the code to the person\'s source route, signed, and reads the answer strictly', async () => {
    calls.length = 0;
    const api = httpApi('http://api.test', HMAC_KEY, fake(() => ({ json: { recorded: true } })));
    expect(await api.recordSource(5, 'ig')).toBe(true);
    expect(calls.map((c) => `${c.method} ${c.url} ${c.body}`)).toEqual(['POST http://api.test/internal/users/5/source {"src":"ig"}']);
    expect(calls[0]!.headers['x-internal-signature']).toBe(signInternal(HMAC_KEY, calls[0]!.headers['x-internal-timestamp']!, calls[0]!.body));
    await expect(httpApi('http://api.test', HMAC_KEY, fake(() => ({ json: { nope: 1 } }))).recordSource(5, 'ig')).rejects.toThrow();
  });
  it('decisions 56, 58: the own-tree summary carries the best guesser and the next level, the status carries the answered count; an old API without them still parses, garbage is refused', async () => {
    const tree = { treeId: newTreeId(), title: 'T', guessCount: 4, ownerId: 5, ownerName: null, top: { name: null, score: 7 }, next: { level: 'gold', left: 6 } };
    const status = { exists: true, banned: false, language: null, notificationsOn: true, timezone: null, draftAnswered: 6 };
    const api = httpApi('http://api.test', HMAC_KEY, fake((u) => ({ json: u.endsWith('/tree') ? tree : status })));
    expect(await api.getTreeByOwner(5)).toMatchObject({ top: { name: null, score: 7 }, next: { level: 'gold', left: 6 } });
    expect((await api.userStatus(5)).draftAnswered).toBe(6);
    const old = httpApi('http://api.test', HMAC_KEY, fake((u) => ({ json: u.endsWith('/tree') ? { treeId: tree.treeId, title: 'T', guessCount: 4, ownerId: 5 } : { exists: true, banned: false, language: null, notificationsOn: true } })));
    expect((await old.getTreeByOwner(5))!.top).toBeUndefined();
    expect((await old.userStatus(5)).draftAnswered).toBeUndefined();
    const bad = (t: object, s: object) => httpApi('http://api.test', HMAC_KEY, fake((u) => ({ json: u.endsWith('/tree') ? { ...tree, ...t } : { ...status, ...s } })));
    await expect(bad({ next: { level: 'platinum', left: 1 } }, {}).getTreeByOwner(5)).rejects.toThrow();
    await expect(bad({ next: { level: 'gold', left: 0 } }, {}).getTreeByOwner(5)).rejects.toThrow();
    await expect(bad({ top: { name: 7, score: 1 } }, {}).getTreeByOwner(5)).rejects.toThrow();
    await expect(bad({}, { draftAnswered: 11 }).userStatus(5)).rejects.toThrow();
    await expect(bad({}, { draftAnswered: -1 }).userStatus(5)).rejects.toThrow();
    await expect(bad({}, { draftAnswered: 'six' }).userStatus(5)).rejects.toThrow();
  });
  it('track posts the event and swallows every failure; userStatus with a garbage answer throws (the bot then fails open)', async () => {
    calls.length = 0;
    const ok = httpApi('http://api.test', HMAC_KEY, fake(() => ({ json: { tracked: true } })));
    await ok.track(5, 'start_pressed', { source: 'plain' });
    expect(calls[0]).toMatchObject({ url: 'http://api.test/internal/funnel' });
    expect(JSON.parse(calls[0]!.body)).toEqual({ userId: 5, name: 'start_pressed', props: { source: 'plain' } });
    await httpApi('http://api.test', HMAC_KEY, fake(() => ({ status: 500, json: {} }))).track(5, 'miniapp_opened', {});
    await httpApi('http://api.test', HMAC_KEY, (async () => { throw new Error('net'); }) as never).track(5, 'miniapp_opened', {});
    await expect(httpApi('http://api.test', HMAC_KEY, fake(() => ({ json: { nope: 1 } }))).userStatus(5)).rejects.toThrow();
  });
});

describe('ARCHA.57 G1: /start greets by name in every state', () => {
  it('"Salom, <first_name>!" is the first line for a new person, a person with a tree and a person with answers', async () => {
    const a = person({ first_name: 'Dilnoza' }), b = person({ first_name: 'Sardor' }), c = person({ first_name: 'Jasur' });
    h.api.trees.set(b.id, { treeId: newTreeId(), title: 'T', guessCount: 0 });
    h.api.trees.set(c.id, { treeId: newTreeId(), title: 'T', guessCount: 4 });
    for (const [p, n] of [[a, 'Dilnoza'], [b, 'Sardor'], [c, 'Jasur']] as const) {
      await h.deliver(msg('/start', { from: p }));
      expect(last().text.split('\n')[0]).toBe(`Salom, ${n}! 🎄`);
      expect(last().text.split('\n')[1]).toBe('');
    }
  });
  it('the name is plain text: cut at 32 characters (not in the middle of an emoji), control characters and line breaks collapsed, an empty name is skipped', () => {
    expect(greetingName('A'.repeat(40))).toBe('A'.repeat(32));
    expect([...greetingName('🎄'.repeat(40))!]).toHaveLength(32);
    expect(greetingName('Ali\nVali\u0000\t <b>x</b>')).toBe('Ali Vali <b>x</b>');
    expect(greetingName('   ')).toBeNull();
    expect(greetingName(undefined)).toBeNull();
  });
  it('markup in a name is never interpreted: no parse_mode, no entities in the sent message', async () => {
    await h.deliver(msg('/start', { from: person({ first_name: '<b>Ali</b> @admin https://x.test' }) }));
    expect(last().text.split('\n')[0]).toBe('Salom, <b>Ali</b> @admin https://x.test! 🎄');
    expect(JSON.stringify(last())).not.toMatch(/parse_mode|entities/);
  });
  it('in all 7 languages the greeting has the name placeholder', () => {
    for (const l of ['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar'] as const) expect(t(l, 'startHello'), l).toContain('{name}');
  });
});

describe('ARCHA.57 G2: the real players count', () => {
  it('decision 59: shown from 1000 (999 and fewer: nothing), rounded DOWN, with a non-breaking space between thousands and a "+"', async () => {
    const api = new FakeApi(); const tg = new FakeTelegram();
    const mk = () => createBot({ token: '123:t', username: USERNAME, baseUrl: BASE, ledger: new FakeLedger(), api, tg, state: memoryState(), now: () => SUMMER });
    for (const n of [0, 1, 999]) {
      api.playersN = n;
      await mk().handleUpdate(msg('/start', { from: person() }) as never);
      expect(tg.sent.at(-1)!.text, String(n)).not.toContain('👥');
    }
    api.playersN = 12_345;
    await mk().handleUpdate(msg('/start', { from: person() }) as never);
    expect(tg.sent.at(-1)!.text).toContain(t('uz', 'startPlayers').replace('{n}', '12\u00a0000+'));   // decision 59: 12 345 is shown rounded down
    api.playersN = 1001;
    await mk().handleUpdate(msg('/start', { from: person() }) as never);
    expect(tg.sent.at(-1)!.text).toContain(t('uz', 'startPlayers').replace('{n}', '1\u00a0000+'));   // 1 001 -> 1 000+
  });
  it('decision 59: the rounding table: [real number -> shown], hundreds below 10 000, thousands below 100 000, ten-thousands above, always rounded down', async () => {
    const api = new FakeApi(); const tg = new FakeTelegram();
    const mk = () => createBot({ token: '123:t', username: USERNAME, baseUrl: BASE, ledger: new FakeLedger(), api, tg, state: memoryState(), now: () => SUMMER });
    const nb = (s: string) => s.replace(/ /g, ' ');   // the thousands are separated by a non-breaking space
    for (const [n, shown] of [
      [1000, '1 000+'], [1199, '1 100+'], [1200, '1 200+'], [9999, '9 900+'],
      [10_000, '10 000+'], [15_999, '15 000+'], [99_999, '99 000+'],
      [100_000, '100 000+'], [123_456, '120 000+'], [999_999, '990 000+'], [1_234_567, '1 230 000+'],
    ] as const) {
      api.playersN = n;
      await mk().handleUpdate(msg('/start', { from: person() }) as never);
      expect(tg.sent.at(-1)!.text, String(n)).toContain(t('uz', 'startPlayers').replace('{n}', nb(shown)));
    }
  });
  it('decision 59: roundedPlayers is the one rule (null below 1 000, floors to the step, never above the real number)', () => {
    expect([0, 999, -5, Number.NaN].map(roundedPlayers)).toEqual([null, null, null, null]);
    expect([1000, 1099, 1100, 9950, 10_000, 10_999, 99_999, 100_000, 109_999].map((n) => roundedPlayers(n))).toEqual([1000, 1000, 1100, 9900, 10_000, 10_000, 99_000, 100_000, 100_000]);
    for (let n = 1000; n < 400_000; n += 137) { const r = roundedPlayers(n)!; expect(r).toBeLessThanOrEqual(n); expect(n - r).toBeLessThan(n < 10_000 ? 100 : n < 100_000 ? 1000 : 10_000); }
  });
  it('decision 59: the line reads right in every language (the rounded number with "+", the noun form for the rounded number)', async () => {
    const api = new FakeApi(); const tg = new FakeTelegram();
    api.playersN = 15_432;
    for (const l of LANGS) {
      const p = person();
      const state = memoryState(); await state.setLang(p.id, l);
      await createBot({ token: '123:t', username: USERNAME, baseUrl: BASE, ledger: new FakeLedger(), api, tg, state, now: () => SUMMER }).handleUpdate(msg('/start', { from: p }) as never);
      expect(tg.sent.at(-1)!.text, l).toContain(tn(l, 'startPlayers', 15_000).replace('{n}', '15 000+'));
    }
  });
  it('asked of the API at most once per 10 minutes by one bot, even for parallel /start; a failing API never shows a made-up number', async () => {
    const api = new FakeApi(); const tg = new FakeTelegram();
    let now = SUMMER.getTime();
    const bot = createBot({ token: '123:t', username: USERNAME, baseUrl: BASE, ledger: new FakeLedger(), api, tg, state: memoryState(), now: () => new Date(now) });
    api.playersN = 5000;
    await Promise.all([1, 2, 3].map(() => bot.handleUpdate(msg('/start', { from: person() }) as never)));
    await bot.handleUpdate(msg('/start', { from: person() }) as never);
    expect(api.playersCalls).toBe(1);
    api.playersN = 6000;
    now += PLAYERS_CACHE_MS - 1000;
    await bot.handleUpdate(msg('/start', { from: person() }) as never);
    expect(api.playersCalls).toBe(1);
    expect(tg.sent.at(-1)!.text).toContain('5\u00a0000+');
    now += 2000;
    await bot.handleUpdate(msg('/start', { from: person() }) as never);
    expect(api.playersCalls).toBe(2);
    expect(tg.sent.at(-1)!.text).toContain('6\u00a0000+');
    api.playersFail = true; now += PLAYERS_CACHE_MS + 1;
    await bot.handleUpdate(msg('/start', { from: person() }) as never);
    expect(tg.sent.at(-1)!.text).toContain('6\u00a0000+');   // the last real value, never a guess
    const fresh = createBot({ token: '123:t', username: USERNAME, baseUrl: BASE, ledger: new FakeLedger(), api, tg, state: memoryState(), now: () => SUMMER });
    await fresh.handleUpdate(msg('/start', { from: person() }) as never);
    expect(tg.sent.at(-1)!.text).not.toContain('👥');         // no value known: no line at all
  });
  it('the HTTP port reads GET /internal/stats/players strictly and signed', async () => {
    const calls: string[] = [];
    const api = httpApi('http://api.test', HMAC_KEY, (async (u: string) => { calls.push(u); return new Response(JSON.stringify({ players: 1234 })); }) as never);
    expect(await api.playersCount()).toBe(1234);
    expect(calls).toEqual(['http://api.test/internal/stats/players']);
    await expect(httpApi('http://api.test', HMAC_KEY, (async () => new Response(JSON.stringify({ players: -1 }))) as never).playersCount()).rejects.toThrow();
  });
});

describe('ARCHA.57 G3: days to New Year, by the person\'s time zone', () => {
  it('whole days to 1 January by the local date; hidden from 31 Dec 00:00, outside the 45-day window and for a zone that cannot be read it falls back to Tashkent', () => {
    expect(daysToNewYear(new Date('2026-12-16T05:00:00Z'), 'Asia/Tashkent')).toBe(16);
    expect(daysToNewYear(new Date('2026-12-29T12:00:00Z'), 'Asia/Tashkent')).toBe(3);
    expect(daysToNewYear(new Date('2026-12-30T12:00:00Z'), 'Asia/Tashkent')).toBe(2);
    expect(daysToNewYear(new Date('2026-12-31T00:00:00+05:00'), 'Asia/Tashkent')).toBeNull();
    expect(daysToNewYear(new Date('2027-01-01T12:00:00Z'), 'Asia/Tashkent')).toBeNull();
    expect(daysToNewYear(new Date('2026-06-01T12:00:00Z'), 'Asia/Tashkent')).toBeNull();
    expect(daysToNewYear(new Date('2026-11-17T12:00:00+05:00'), 'Asia/Tashkent')).toBe(45);
    expect(daysToNewYear(new Date('2026-11-16T12:00:00+05:00'), 'Asia/Tashkent')).toBeNull();
    expect(daysToNewYear(new Date('2026-12-16T05:00:00Z'), 'Not/AZone')).toBe(16);
    expect(daysToNewYear(new Date('2026-12-16T05:00:00Z'), null)).toBe(16);
  });
  it('the zone decides the day: 30 Dec 20:00 UTC is already 31 Dec in Tashkent (hidden) but still 30 Dec in New York (2 days)', () => {
    const t0 = new Date('2026-12-30T20:00:00Z');
    expect(daysToNewYear(t0, 'Asia/Tashkent')).toBeNull();
    expect(daysToNewYear(t0, 'America/New_York')).toBe(2);
  });
  it('/start shows the line from the stored zone of the person and hides it on 31 Dec', async () => {
    const api = new FakeApi(); const tg = new FakeTelegram();
    const me = person(), ny = person();
    api.status.set(me.id, { exists: true, banned: false, language: null, notificationsOn: true, timezone: 'Asia/Tashkent' });
    api.status.set(ny.id, { exists: true, banned: false, language: null, notificationsOn: true, timezone: 'America/New_York' });
    const at = (iso: string) => createBot({ token: '123:t', username: USERNAME, baseUrl: BASE, ledger: new FakeLedger(), api, tg, state: memoryState(), now: () => new Date(iso) });
    await at('2026-12-16T05:00:00Z').handleUpdate(msg('/start', { from: me }) as never);
    expect(tg.sent.at(-1)!.text).toContain(t('uz', 'startCountdown').replace('{cd}', countdownText('uz', { d: 15, h: 14, m: 0, s: 0 })));   // 10:00 on 16 Dec in Tashkent to 1 Jan 00:00
    await at('2026-12-30T20:00:00Z').handleUpdate(msg('/start', { from: me }) as never);
    expect(tg.sent.at(-1)!.text).not.toContain('⏳');
    await at('2026-12-30T20:00:00Z').handleUpdate(msg('/start', { from: ny }) as never);
    expect(tg.sent.at(-1)!.text).toContain(t('uz', 'startCountdown').replace('{cd}', countdownText('uz', { d: 1, h: 9, m: 0, s: 0 })));   // 15:00 on 30 Dec in New York to 1 Jan 00:00 there
  });
});

describe('ARCHA.57 G4+G5: the same full menu for everybody', () => {
  it('letters and points are Mini App buttons (startapp=letters / wallet), news is a url button, the other rows are group and how/language', async () => {
    const me = person();
    await h.deliver(msg('/start', { from: me }));
    const rows = last().buttons!;
    expect(rows.slice(-4)).toEqual(menu('uz', []));
    expect(NEWS_URL).toBe('https://t.me/archajon_news');
  });
  it('decision 60: the same order and styles in every state (main green / group red / letters / points + news / how + language), the first main button is always the green one', async () => {
    const states: [string, (id: number) => void][] = [
      ['new', () => {}],
      ['draft', (id) => { h.api.status.set(id, { exists: true, banned: false, language: null, notificationsOn: true, draftAnswered: 3 }); }],
      ['empty tree', (id) => { h.api.trees.set(id, { treeId: newTreeId(), title: 'T', guessCount: 0 }); }],
      ['with answers', (id) => { h.api.trees.set(id, { treeId: newTreeId(), title: 'T', guessCount: 5, top: { name: 'Ali', score: 7 }, next: { level: 'gold', left: 5 } }); }],
    ];
    for (const [name, arrange] of states) {
      const p = person(); arrange(p.id);
      await h.deliver(msg('/start', { from: p }));
      const rows = last().buttons!;
      const tail = rows.slice(-4);
      expect(tail, name).toEqual(menu('uz', []));   // order, actions, labels and styles of the fixed part
      expect(tail.map((r) => r.length), name).toEqual([1, 1, 2, 2]);
      expect(rows[0]![0]!.style, name).toBe('success');
      expect(rows.flat().filter((b) => b.style === 'success'), name).toHaveLength(1);
      expect(rows.flat().filter((b) => b.style === 'danger').map((b) => b.text), name).toEqual([t('uz', 'btnMenuGroup')]);
    }
  });
  it('decision 61: "⭐ Ballarim" (never 🎯) in every language; the group button is 🎅 everywhere except Arabic, which has 🎉', () => {
    for (const l of LANGS) {
      expect(t(l, 'btnMenuPoints'), l).toMatch(/^⭐ /);
      expect(t(l, 'btnMenuPoints'), l).not.toContain('🎯');
      expect(t(l, 'ptsHome'), l).toMatch(/^⭐ /);
      expect(t(l, 'btnMenuGroup'), l).toMatch(l === 'ar' ? /^🎉 / : /^🎅 /);
    }
    expect(t('uz', 'btnMenuPoints')).toBe('⭐ Ballarim');
    expect(t('ar', 'btnMenuGroup')).not.toContain('🎅');
  });
  it('decision 60 + 61 in the chat: the Arabic first message carries the 🎉 group button, the others 🎅', async () => {
    for (const l of ['ar', 'ru'] as const) {
      const p = person(); await h.state!.setLang(p.id, l);
      await h.deliver(msg('/start', { from: p }));
      const group = last().buttons!.flat().find((b) => 'callbackData' in b && b.callbackData === 'group')!;
      expect(group.text.startsWith(l === 'ar' ? '🎉' : '🎅'), l).toBe(true);
      expect(group.style).toBe('danger');
    }
  });
  it('the longest /start text of EVERY state fits the 1 024-character animation caption in all 7 languages (decisions 56-59)', () => {
    const name = 'W'.repeat(32);
    const level = (l: Lang) => [t(l, 'uiLevelSilver'), t(l, 'uiLevelGold'), t(l, 'uiLevelDiamond')].sort((a, b) => b.length - a.length)[0]!;
    for (const l of LANGS) {
      const tail = [t(l, 'startPlayers').replace('{n}', '999 999+'), t(l, 'startCountdown').replace('{cd}', countdownText(l, { d: 45, h: 23, m: 59, s: 59 }))];
      const answers = [tn(l, 'startHasFriends', 100).replace('{n}', '100'), t(l, 'startBest').replace('{ball}', '10').replace('{top}', name), tn(l, 'startNextLevel', 22).replace('{n}', '22').replace('{level}', level(l))].join(' ');
      for (const body of [t(l, 'startPitch'), t(l, 'startContinue'), tn(l, 'startContinueK', 10).replace('{n}', '10'), t(l, 'startTreeReady'), answers, `${answers} ${t(l, 'startAnonFriend')}`]) {
        const longest = [hello(l, body, name), '', ...tail].join('\n');
        expect(longest.length, `${l}: ${body.slice(0, 30)}`).toBeLessThanOrEqual(1024);
      }
    }
  });
  it('"play in a group" explains /qorbobo and offers the add-to-group link; the button is answered', async () => {
    const me = person();
    await h.deliver(callback(me, 'group', { id: 'grp1' }));
    expect(last()).toMatchObject({ chatId: me.id, text: t('uz', 'qorboboPrivate') });
    expect(last().buttons).toEqual([[{ text: t('uz', 'btnPickGroup'), url: `https://t.me/${USERNAME}?startgroup=qorbobo` }]]);
    expect(h.tg.callbacks.at(-1)).toMatchObject({ id: 'grp1' });
  });
  it('all new texts exist in the 7 languages and are not left as the Uzbek copy', () => {
    for (const k of ['startPlayers', 'startCountdown', 'btnMenuLetters', 'btnMenuPoints', 'btnMenuGroup', 'btnMenuNews'] as const) {
      for (const l of ['ru', 'en', 'kk', 'tg', 'tr', 'ar'] as const) expect(t(l, k), `${l}.${k}`).not.toBe(t('uz', k));
    }
    for (const l of ['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar'] as const) { expect(t(l, 'startPlayers')).toContain('{n}'); expect(t(l, 'startCountdown')).toContain('{cd}'); }
  });
});

describe('ARCHA.58: the Telegram adapter for editing and deleting a message', () => {
  const err = (code: number, description: string) => new GrammyError('x', { ok: false, error_code: code, description }, 'editMessageText', {});
  const mk = () => {
    const calls: { m: string; id: number; text: string; o: Record<string, unknown> }[] = [];
    const st = { fail: null as Error | null, richFail: false };
    const rec = (m: string) => async (_c: number, id: number, text: string | Record<string, unknown>, o?: Record<string, unknown>) => {
      const opts = (typeof text === 'string' ? o : text) ?? {};
      calls.push({ m, id, text: typeof text === 'string' ? text : String(opts['caption']), o: opts });
      if (st.fail) throw st.fail;
      if (st.richFail && JSON.stringify(opts['reply_markup']).includes('"style"')) throw err(400, 'bad style');
      return true as never;
    };
    const api = { editMessageText: rec('text'), editMessageCaption: rec('caption'), deleteMessage: async (_c: number, id: number) => { calls.push({ m: 'delete', id, text: '', o: {} }); if (st.fail) throw st.fail; return true as never; } } as never;
    return { calls, st, tgp: grammyTelegram(api) };
  };
  const btn = [[{ text: 'A', callbackData: 'a', style: 'primary' as const }]];
  it('a text message is edited with editMessageText, a media message with editMessageCaption; both carry the buttons', async () => {
    const { calls, tgp } = mk();
    expect(await tgp.editMessage(5, 9, 'hello', btn, false)).toBe(true);
    expect(await tgp.editMessage(5, 9, 'cap', btn, true)).toBe(true);
    expect(calls.map((c) => [c.m, c.text])).toEqual([['text', 'hello'], ['caption', 'cap']]);
    expect(JSON.stringify(calls[0]!.o['reply_markup'])).toContain('"callback_data":"a"');
  });
  it('"not modified" counts as done; a 400 that cannot be edited (too old, not found) answers false; a rich 400 is retried without colour', async () => {
    const { calls, st, tgp } = mk();
    st.fail = err(400, 'Bad Request: message is not modified: specified new message content and reply markup are exactly the same');
    expect(await tgp.editMessage(5, 9, 'x', btn, false)).toBe(true);
    st.fail = err(400, "Bad Request: message can't be edited");
    expect(await tgp.editMessage(5, 9, 'x', btn, false)).toBe(false);
    st.fail = err(400, 'Bad Request: message to edit not found');
    expect(await tgp.editMessage(5, 9, 'x', [[{ text: 'A', callbackData: 'a' }]], true)).toBe(false);
    st.fail = null; st.richFail = true; calls.length = 0;
    expect(await tgp.editMessage(5, 9, 'x', btn, false)).toBe(true);
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(calls[1]!.o['reply_markup'])).not.toContain('"style"');
  });
  it('403 is BlockedError (edit and delete); any other failure is thrown, not hidden as "cannot edit"', async () => {
    const { st, tgp } = mk();
    st.fail = err(403, 'Forbidden: bot was blocked by the user');
    await expect(tgp.editMessage(5, 9, 'x', btn, false)).rejects.toBeInstanceOf(BlockedError);
    await expect(tgp.deleteMessage(5, 9)).rejects.toBeInstanceOf(BlockedError);
    st.fail = err(500, 'Internal Server Error');
    await expect(tgp.editMessage(5, 9, 'x', btn, false)).rejects.toThrow();
  });
  it('deleteMessage ignores a message that is already gone (400)', async () => {
    const { calls, st, tgp } = mk();
    await tgp.deleteMessage(5, 9);
    expect(calls.at(-1)).toMatchObject({ m: 'delete', id: 9 });
    st.fail = err(400, 'Bad Request: message to delete not found');
    await expect(tgp.deleteMessage(5, 9)).resolves.toBeUndefined();
  });
});

describe('newYearLeft: days and hours to 1 January 00:00 (UTC+5)', () => {
  it('counts to the Tashkent midnight, never negative', () => {
    expect(newYearLeft(new Date('2026-12-18T00:00:00+05:00'))).toEqual({ d: 14, h: 0 });
    expect(newYearLeft(new Date('2026-12-31T20:30:00+05:00'))).toEqual({ d: 0, h: 3 });
    expect(newYearLeft(new Date('2027-01-01T00:00:00+05:00'))).toEqual({ d: 365, h: 0 });   // the new year has come: the next one is counted
    expect(newYearLeft(new Date('2026-12-31T23:59:59+05:00'))).toEqual({ d: 0, h: 0 });
  });
});
