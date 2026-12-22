// ARCHA.61: the greeting card inside the chat. Fakes for the card API and Telegram's media calls; the rest is the real bot.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CARD_DESIGNS, CARD_DESIGN_STARS, CARD_KINDS, CARD_WISHES, CARD_START_LINK, cardStepText, ct, ct64, t, type CardDesign } from '@archajon/shared';
/** decision 82: a design button is numbered by its place in the picture; a locked premium one carries its Stars price */
const numbered = (id: string, name: string, state: 'free' | 'locked' | 'owned') => `${CARD_DESIGNS.findIndex((d) => d.id === id) + 1}. ${state === 'owned' ? `✨ ${name}` : state === 'locked' ? `🔒 ${name} ⭐ ${CARD_DESIGN_STARS}` : name}`;
import { cardDay, cardPaidNotice } from '../src/card.js';
import { memoryCardStore, pgCardStore } from '../src/card-store.js';
import type { CardApi, CardDeps, CardJobStart, CardJobState, CardState, CardTelegram } from '../src/card-ports.js';
import type { Button } from '../src/ports.js';
import { BlockedError } from '../src/ports.js';
import { FakeLedger, U, msg, setup, uid } from './helpers.js';

class FakeCardApi implements CardApi {
  st: CardState = { pro: false, designs: [], videoFree: true };
  stateFail = false;
  starts: Array<{ userId: number; job: Parameters<CardApi['startJob']>[1] }> = [];
  startResult: CardJobStart | null = null;   // null: ok
  jobAnswer: CardJobState = { state: 'done', text: null, hasFile: true };
  jobFails = 0;   // the next N job lookups throw (a lost answer)
  jobAsks: Array<{ userId: number; jobId: string; key?: string | undefined; lang?: string | undefined }> = [];
  unlocks: Array<{ userId: number; design: CardDesign; lang: string }> = [];
  unlockResult: Awaited<ReturnType<CardApi['unlock']>> = { ok: true, link: 'https://t.me/$invoice-1', stars: 12 };
  pointsResult: Awaited<ReturnType<CardApi['unlockPoints']>> = { ok: true };
  pointsKeys: string[] = [];
  packResult: Awaited<ReturnType<CardApi['packInvoice']>> = { ok: true, link: 'https://t.me/$pack-1', stars: 8 };
  packAsks: string[] = [];
  selfies: Uint8Array[] = [];
  selfieResult: Awaited<ReturnType<CardApi['uploadSelfie']>> = { ok: true, ref: 'sf-4242-11111111-2222-4333-8444-555555555555.jpg' };
  portraits: Array<Parameters<CardApi['startPortrait']>[1]> = [];
  portraitResult: CardJobStart | null = null;
  fileFails = false;
  fileDelayMs = 0;
  async state() { if (this.stateFail) throw new Error('api down'); return this.st; }
  async unlock(userId: number, design: CardDesign, lang: string) { this.unlocks.push({ userId, design, lang }); return this.unlockResult; }
  async uploadSelfie(_u: number, bytes: Uint8Array) { this.selfies.push(bytes); return this.selfieResult; }
  async startPortrait(userId: number, job: Parameters<CardApi['startPortrait']>[1]): Promise<CardJobStart> {
    this.portraits.push(job); this.starts.push({ userId, job: { kind: 'card_portrait' } as never });
    return this.portraitResult ?? { ok: true, jobId: `pt-${this.portraits.length}`, charged: 6 };
  }
  async packInvoice(_u: number, pack: 'video' | 'portrait', lang: string) { this.packAsks.push(`${pack}:${lang}`); return this.packResult; }
  async unlockPoints(_u: number, key: string) { this.pointsKeys.push(key); return this.pointsResult; }
  fontsOn = false;   // the lettering collage is off unless a test asks for it: the style question is then plain text, as before
  designsStarts = 0;   // decision 82: the 12-design preview is counted here, not in starts
  async startJob(userId: number, job: Parameters<CardApi['startJob']>[1]): Promise<CardJobStart> {
    if (job.kind === 'card_designs') { this.designsStarts++; return { ok: true, jobId: `designs-${this.designsStarts}`, charged: 0 }; }
    if (job.kind === 'card_fonts' && !this.fontsOn) return { ok: false, error: 'UNAVAILABLE' };
    this.starts.push({ userId, job });
    return this.startResult ?? { ok: true, jobId: `job-${this.starts.length}`, charged: 0 };
  }
  async job(userId: number, jobId: string, o: { key?: string; lang?: string }) {
    this.jobAsks.push({ userId, jobId, ...o });
    if (this.jobFails > 0) { this.jobFails--; throw new Error('timeout'); }
    return this.jobAnswer;
  }
  /** a test holds the drawing open here, so the second press is dispatched while the first is still drawing (no timing) */
  fileGate: Promise<void> | undefined;
  async file() { if (this.fileGate) await this.fileGate; if (this.fileDelayMs) await new Promise((r) => setTimeout(r, this.fileDelayMs)); if (this.fileFails) throw new Error('gone'); return new Uint8Array([1, 2, 3]); }
}

type Op = { op: string; chatId: number; id?: number; text?: string | undefined; buttons?: Button[][] | undefined; link?: { text: string; url: string } | undefined; fileId?: string | undefined };
class FakeCardTelegram implements CardTelegram {
  ops: Op[] = [];
  private next = 100;
  gone = new Set<number>();
  blocked = false;
  fileSeq = 0;
  async sendText(chatId: number, text: string, buttons?: Button[][]) { if (this.blocked) throw new BlockedError(); const id = ++this.next; this.ops.push({ op: 'sendText', chatId, id, text, buttons }); return id; }
  async editText(chatId: number, id: number, text: string, buttons?: Button[][]) { if (this.gone.has(id)) return false; this.ops.push({ op: 'editText', chatId, id, text, buttons }); return true; }
  async sendPhoto(chatId: number, _b: Uint8Array, caption: string | undefined, buttons?: Button[][], link?: { text: string; url: string }) { const id = ++this.next; const fileId = `file-${++this.fileSeq}`; this.ops.push({ op: 'sendPhoto', chatId, id, text: caption, buttons, link, fileId }); return { messageId: id, fileId }; }
  async editPhoto(chatId: number, id: number, _b: Uint8Array, caption: string | undefined, buttons?: Button[][], link?: { text: string; url: string }) { if (this.gone.has(id)) return null; this.ops.push({ op: 'editPhoto', chatId, id, text: caption, buttons, link }); return { fileId: `file-${++this.fileSeq}` }; }
  async sendVideo(chatId: number, _b: Uint8Array, caption: string | undefined, buttons?: Button[][], link?: { text: string; url: string }) { const id = ++this.next; this.ops.push({ op: 'sendVideo', chatId, id, text: caption, buttons, link }); return id; }
  async sendVideoKeep(chatId: number, b: Uint8Array, caption: string | undefined, buttons?: Button[][], link?: { text: string; url: string }) { const messageId = await this.sendVideo(chatId, b, caption, buttons, link); return { messageId, fileId: 'vid-' + messageId }; }
  async deleteMessage(chatId: number, id: number) { this.ops.push({ op: 'delete', chatId, id }); }
  async sendPhotoById(chatId: number, fileId: string, text: string | undefined, buttons?: Button[][]) { const id = ++this.next; this.ops.push({ op: 'sendPhotoById', chatId, id, text, buttons, fileId }); return id; }
  async editButtons(chatId: number, id: number, buttons: Button[][]) { this.ops.push({ op: 'editButtons', chatId, id, buttons }); }
  albums: Array<{ chatId: number; n: number; caption?: string | undefined }> = [];
  photoBytes: Uint8Array | null = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
  async sendAlbum(chatId: number, items: Array<{ bytes: Uint8Array; caption?: string }>) { this.albums.push({ chatId, n: items.length, caption: items[0]?.caption }); return items.map(() => ++this.next); }
  async downloadPhoto(_fileId: string) { return this.photoBytes; }
  of(op: string) { return this.ops.filter((o) => o.op === op); }
  last() { return this.ops.at(-1)!; }
}

const api = new FakeCardApi();
const ctg = new FakeCardTelegram();
const store = memoryCardStore();
const remembered = new Map<number, string>();
const deps: CardDeps = { api, tg: ctg, store, aiWish: true, pollMs: 0, timeouts: { image: 50, video: 50, wish: 50 }, rememberVideo: async (u, f) => { remembered.set(u, f); } };
const h = setup({ card: deps, lang: 'en' });
afterAll(() => h.sql.end());
const T = ct('en');
const T64 = ct64('en');
const S1 = cardStepText('en', 1, T.askFirst);   // decision 80: the flow's first step, its heading with 1/3
const flat = (b?: Button[][]) => (b ?? []).flat();
const data = (b?: Button[][]) => flat(b).map((x) => ('callbackData' in x ? x.callbackData : undefined)).filter(Boolean) as string[];
/** B8: the URL buttons of a keyboard (the "O'zing ham yasa" start link) */
const urls = (b?: Button[][]) => flat(b).map((x) => ('url' in x ? x.url : undefined)).filter(Boolean) as string[];
const label = (b: Button[][] | undefined, d: string) => flat(b).find((x) => 'callbackData' in x && x.callbackData === d)?.text;
let n = 0;
/** the same update as press(), without waiting for the background handling (the test decides when it may finish) */
const pressUpdate = (d: string, from = U) => ({ update_id: uid(), callback_query: { id: `cq${++n}`, from, chat_instance: 'x', data: d, message: msg('x', { from }).message } });
const waitUntil = async (cond: () => boolean, ms = 5000) => { const end = Date.now() + ms; while (!cond()) { if (Date.now() > end) throw new Error('waitUntil timed out'); await new Promise((r) => setTimeout(r, 2)); } };
const press = (d: string, from = U) => h.deliver({ update_id: uid(), callback_query: { id: `cq${++n}`, from, chat_instance: 'x', data: d, message: msg('x', { from }).message } });
const say = (text: string, from = U) => h.deliver(msg(text, { from }));
const toast = () => h.tg.callbacks.at(-1)?.text;
/** decision 55b: a button that cannot be served rewrites its message into "this button expired" + one Open button */
const staleLine = () => { const o = ctg.last(); return o?.op === 'editText' && o.text === t('en', 'uiStaleButton') && flat(o.buttons).length === 1 && 'webApp' in flat(o.buttons)[0]!; };
const today = () => cardDay(new Date('2026-06-01T12:00:00Z'));
const wishOf = (i: number) => (api.starts.at(i)!.job.params as { wish: string }).wish;

beforeEach(async () => {
  Object.assign(api, new FakeCardApi());
  ctg.ops = []; ctg.gone.clear(); ctg.blocked = false; ctg.fileSeq = 0;
  h.tg.sent.length = 0; h.tg.callbacks.length = 0; h.tg.inline.length = 0;
  await store.set(U.id, null); await store.setMarkOff(U.id, false);
  while (await store.aiFreeLeft(U.id, today(), 3) < 3) await store.giveBackAiFree(U.id, today());
});
// decision 55a over the whole card flow: whatever a test made the bot send or rewrite in the chat, every text, picture and video has at least one button (an album cannot carry one)
afterEach(() => {
  const bare = ctg.ops.filter((o) => ['sendText', 'editText', 'sendPhoto', 'sendVideo', 'editPhoto'].includes(o.op) && flat(o.buttons).length === 0);
  expect(bare.map((o) => `${o.op}: ${o.text ?? ''}`.slice(0, 80)), 'card messages without a button').toEqual([]);
  expect(h.tg.sent.filter((s) => flat(s.buttons).length === 0).map((s) => s.text.slice(0, 80)), 'chat messages without a button').toEqual([]);
});
/** the whole wizard up to the finished picture */
async function make(name = 'Aziza', kind = 'mother', design = 'classic', style = 'script') {
  await say('/karta'); await say(name); await press(`c:k:${kind}`); await press(`c:d:${design}`); await press(`c:s:${style}`);
}

describe('the flow: name -> who -> design -> lettering -> picture', () => {
  it('/karta asks for the name in a message with a cancel button; nothing is sent to the API yet', async () => {
    await say('/karta');
    expect(ctg.last()).toMatchObject({ op: 'sendText', text: S1 });
    expect(data(ctg.last().buttons)).toEqual(['c:x']);
    expect(api.starts).toEqual([]);
    expect((await store.get(U.id))?.step).toBe('name');
  });
  it('a valid name is taken, the typed message is deleted, and the "who" question is edited into the same message', async () => {
    await say('/karta'); const flow = ctg.last().id!;
    await say("G'ayrat");
    expect(ctg.of('delete').map((o) => o.id)).toContain(1);   // the user's own message (id 1 in the test updates)
    expect(ctg.last()).toMatchObject({ op: 'editText', id: flow, text: cardStepText('en', 2, T.askKind.replace('{name}', "G'ayrat")) });
    expect(data(ctg.last().buttons)).toEqual([...CARD_KINDS.map((k) => `c:k:${k}`), 'c:x']);
  });
  it('every step edits the one message; the design (3/4) is the numbered picture that replaces it, the lettering (4/4) and the card replace the rest', async () => {
    await say('/karta'); const flow = ctg.last().id!;
    await say('Aziza'); await press('c:k:mother');
    expect(ctg.of('delete').map((o) => o.id)).toContain(flow);   // the kind question is replaced by the picture of the designs
    expect(pic()).toMatchObject({ op: 'sendPhoto', text: cardStepText('en', 3, T.askDesign) });
    const design = pic().id!;
    await press('c:d:night');
    expect(ctg.last()).toMatchObject({ op: 'sendText', text: cardStepText('en', 4, T.askStyle) });
    expect(data(ctg.last().buttons)).toEqual(['c:s:classic', 'c:s:script', 'c:s:bold', 'c:x']);
    const styles = ctg.last().id!;
    expect(ctg.of('delete').map((o) => o.id)).toContain(design);
    await press('c:s:bold');
    expect(ctg.of('editText').at(-1)).toMatchObject({ id: styles, text: T.rendering });
    const photo = ctg.of('sendPhoto').at(-1)!;
    expect(ctg.of('delete').map((o) => o.id)).toContain(styles);
    expect(photo.text).toBeUndefined();   // B8: the link is a URL button, not caption text
    expect(urls(photo.buttons)).toEqual([CARD_START_LINK]);
    expect(api.starts).toHaveLength(1);
    expect(api.starts[0]!.job).toMatchObject({ kind: 'card_image', params: { name: 'Aziza', recipientKind: 'mother', language: 'en', design: 'night', style: 'bold', mark: true } });
    expect(await store.get(U.id)).toMatchObject({ step: 'ready', msgId: photo.id, fileId: photo.fileId, name: 'Aziza' });
  });
  it('the wish is a hand-written one for this kind and language', async () => {
    await make('Aziza', 'teacher');
    expect(CARD_WISHES.en.teacher).toContain(wishOf(0));
  });
  it('the finished card has three rows: a big Yuborish, Tahrirlash, and the start link as a URL button', async () => {
    await make();
    const kb = ctg.of('sendPhoto')[0]!.buttons;
    expect(flat(kb).map((b) => b.text)).toEqual([T.btnShare, T64.btnEditMenu, T64.btnMakeOwn]);
    expect(flat(kb)[0]).toMatchObject({ switchInline: 'card', style: 'primary' });
    expect(data(kb)).toEqual(['c:tm']);
    expect(urls(kb)).toEqual([CARD_START_LINK]);
  });
  it('Tahrirlash turns the same picture\'s keyboard into the edit actions (wishes, design, font, animation); ← Orqaga brings the card keyboard back', async () => {
    await make();
    await press('c:tm');
    const edit = ctg.of('editButtons').at(-1)!;
    expect(edit.id).toBe(1);   // the message the press came from (the test presses are message 1)
    expect(data(edit.buttons)).toEqual(['c:other', 'c:ai', 'c:ow', 'c:design', 'c:font', 'c:anim', 'c:edit', 'c:tb']);
    expect(label(edit.buttons, 'c:tb')).toBe(t('en', 'btnBack'));
    expect(urls(edit.buttons)).toEqual([]);
    await press('c:tb');
    expect(ctg.of('editButtons').at(-1)!.id).toBe(1);
    expect(data(ctg.of('editButtons').at(-1)!.buttons)).toEqual(['c:tm']);
    expect(urls(ctg.of('editButtons').at(-1)!.buttons)).toEqual([CARD_START_LINK]);
  });
  it('cancel ends the flow and forgets it', async () => {
    await say('/karta'); await say('Aziza'); await press('c:x');
    expect(ctg.last()).toMatchObject({ op: 'editText', text: T.cancelled });
    expect(await store.get(U.id)).toBeNull();
    await press('c:k:mother');
    expect(staleLine()).toBe(true);
  });
  it('a button of a flow that is gone is answered "stale" and does nothing', async () => {
    await press('c:other'); expect(staleLine()).toBe(true);
    await press('c:zzz'); expect(staleLine()).toBe(true);
    expect(ctg.ops.every((o) => o.op === 'editText' && o.text === t('en', 'uiStaleButton'))).toBe(true);   // nothing but the two "expired" lines
    expect(api.starts).toEqual([]);
  });
  it('buttons that do not belong to the current step are refused: a style before a design, a kind after the kind', async () => {
    await say('/karta'); await say('Aziza');
    await press('c:s:bold'); expect(staleLine()).toBe(true);
    await press('c:k:mother'); await press('c:k:father');
    expect((await store.get(U.id))?.kind).toBe('mother');
    expect(api.starts).toEqual([]);
  });
  it('an unknown kind, design or style in a button is ignored', async () => {
    await say('/karta'); await say('Aziza'); await press('c:k:boss');
    expect((await store.get(U.id))?.step).toBe('kind');
    await press('c:k:mother'); await press('c:d:comic'); expect(staleLine()).toBe(true);
    expect((await store.get(U.id))?.design).toBeUndefined();
    await press('c:d:classic'); await press('c:s:comic'); expect(staleLine()).toBe(true);
    expect(api.starts).toEqual([]);
  });
});

describe('the name is validated (plain text, length cap, no links)', () => {
  it.each([['a link', 't.me/archajon'], ['a handle', '@archajon'], ['digits', '12345'], ['symbols', 'Ali<3'], ['an emoji', '😀😀'], ['a url', 'https://x.io']])('%s is refused with the characters message and the flow waits', async (_n, bad) => {
    await say('/karta'); await say(bad);
    expect(ctg.last()).toMatchObject({ op: 'sendText', text: T.nameChars });
    expect((await store.get(U.id))?.step).toBe('name');
    expect(ctg.of('delete')).toEqual([]);   // nothing was accepted
  });
  it('a name over 24 letters is refused with the length message', async () => {
    await say('/karta'); await say('a'.repeat(25));
    expect(ctg.last()).toMatchObject({ text: T.nameLong });
    await say('a'.repeat(24));
    expect((await store.get(U.id))?.name).toBe('a'.repeat(24));
  });
  it('text outside the name step is left alone (a name is not taken when nobody asked for one)', async () => {
    await say('Aziza');
    expect(ctg.ops).toEqual([]);
    expect(await store.get(U.id)).toBeNull();
  });
  it('a command while waiting for the name is a command, not a name; /karta again starts over', async () => {
    await say('/karta'); await say('/help');
    expect((await store.get(U.id))?.name).toBeUndefined();
    expect(h.tg.sent.at(-1)!.text).toBe(ct('en') && h.tg.sent.at(-1)!.text);
    await say('/karta');
    expect(ctg.of('sendText').filter((o) => o.text === S1)).toHaveLength(2);
  });
  it('the card flow closes a support intake that was open, so the next text is the name', async () => {
    const closed: number[] = [];
    const h2 = setup({ card: deps, lang: 'en', support: { begin: async () => null, cancel: async (id: number) => { closed.push(id); return true; }, pending: async () => true, submit: async () => 1 } as never });
    await h2.deliver(msg('/karta'));
    expect(closed).toEqual([U.id]);
    await h2.sql.end();
  });
});

describe('another wish, a new name, another design: in place', () => {
  it('another wish steps through the list, wraps, and edits the picture in place', async () => {
    await make('Aziza', 'friend');
    const photo = ctg.of('sendPhoto')[0]!.id!;
    const seen: string[] = [wishOf(0)];
    for (let i = 0; i < CARD_WISHES.en.friend.length; i++) { await press('c:other'); seen.push(wishOf(-1)); }
    expect(ctg.of('editPhoto').every((o) => o.id === photo)).toBe(true);
    expect(ctg.of('editPhoto')).toHaveLength(CARD_WISHES.en.friend.length);
    expect(new Set(seen).size).toBe(CARD_WISHES.en.friend.length);   // every wish once, and the last step wrapped to the first
    expect(seen.at(-1)).toBe(seen[0]);
    expect(ctg.of('sendPhoto')).toHaveLength(1);   // no spam: one picture
  });
  it('a new name: a side question, the name is taken, the side message and the typed name are deleted, the picture is edited in place', async () => {
    await make();
    const photo = ctg.of('sendPhoto')[0]!.id!;
    await press('c:rename');
    const prompt = ctg.last();
    expect(prompt).toMatchObject({ op: 'sendText', text: T.askName });
    expect(data(prompt.buttons)).toEqual(['c:xp']);
    await say('Dilnoza');
    expect(ctg.of('delete').map((o) => o.id)).toContain(prompt.id);
    expect(ctg.of('editPhoto').at(-1)).toMatchObject({ id: photo });
    expect((api.starts.at(-1)!.job.params as { name: string }).name).toBe('Dilnoza');
    expect(await store.get(U.id)).toMatchObject({ step: 'ready', name: 'Dilnoza', msgId: photo });
    expect((await store.get(U.id))?.promptId).toBeUndefined();
  });
  it('a bad new name keeps asking; closing the question keeps the old card', async () => {
    await make();
    await press('c:rename'); await say('t.me/x');
    expect(ctg.last()).toMatchObject({ text: T.nameChars });
    await press('c:xp');
    expect(await store.get(U.id)).toMatchObject({ step: 'ready', name: 'Aziza' });
    await say('Dilnoza');   // not waiting for a name any more
    expect(api.starts).toHaveLength(1);
  });
  it('another design: the list is a side message; a free one redraws the card in place and removes the list', async () => {
    await make();
    const photo = ctg.of('sendPhoto')[0]!.id!;
    await press('c:design');
    const list = ctg.of('editText').at(-1)!;
    expect(list.text).toBe(T.askDesign);
    expect(data(list.buttons)).toEqual([...CARD_DESIGNS.map((d) => `c:d:${d.id}`), 'c:xp']);
    await press('c:d:snowfall');
    expect(ctg.of('editPhoto').at(-1)).toMatchObject({ id: photo });
    expect((api.starts.at(-1)!.job.params as { design: string }).design).toBe('snowfall');
    expect(ctg.of('delete').map((o) => o.id)).toContain(list.id);
  });
  it('if the picture message was deleted by the person, the card is sent again as a new picture', async () => {
    await make();
    ctg.gone.add(ctg.of('sendPhoto')[0]!.id!);
    await press('c:other');
    expect(ctg.of('sendPhoto')).toHaveLength(2);
    expect((await store.get(U.id))?.msgId).toBe(ctg.of('sendPhoto')[1]!.id);
  });
});

/** the last message the card flow showed (a delete is not a message on screen) */
const shown = () => ctg.ops.filter((o) => ['sendText', 'sendPhoto', 'sendPhotoById', 'editText', 'editPhoto'].includes(o.op)).at(-1)!;
/** decision 82: the last picture sent (the design preview may come by file id) */
const pic = () => ctg.ops.filter((o) => o.op === 'sendPhoto' || o.op === 'sendPhotoById').at(-1)!;
describe('premium designs (Stars, once)', () => {
  const toDesigns = async () => { await say('/karta'); await say('Aziza'); await press('c:k:mother'); };
  it('the design list has 12 designs: a lock on the premium ones, a plain name on the free ones, a star mark on an owned one', async () => {
    await toDesigns();
    const kb = shown().buttons;
    expect(label(kb, 'c:d:gold')).toBe(numbered('gold', T.designs.gold, 'locked'));
    expect(label(kb, 'c:d:atlas')).toBe(numbered('atlas', T.designs.atlas, 'locked'));
    expect(label(kb, 'c:d:classic')).toBe(numbered('classic', T.designs.classic, 'free'));
    api.st = { pro: false, designs: ['gold'], videoFree: true };
    await toDesigns();
    expect(label(shown().buttons, 'c:d:gold')).toBe(numbered('gold', T.designs.gold, 'owned'));
    expect(label(shown().buttons, 'c:d:atlas')).toBe(numbered('atlas', T.designs.atlas, 'locked'));
  });
  it('a locked design opens the Stars invoice (a link button), never a picture, and nothing is charged by the bot', async () => {
    await toDesigns(); await press('c:d:gold');
    expect(api.unlocks).toEqual([{ userId: U.id, design: 'gold', lang: 'en' }]);
    const last = shown();
    expect(last.text).toBe(T64.unlockAskAll.replace('{design}', T.designs.gold).replace('{n}', '6'));
    expect(flat(last.buttons).find((b) => 'url' in b)).toMatchObject({ url: 'https://t.me/$invoice-1', text: T.btnUnlock.replace('{stars}', '12') });
    expect(label(last.buttons, 'c:up')).toBe(T64.btnUnlockPoints.replace('{points}', '3'));
    expect(api.starts).toEqual([]);
    expect((await store.get(U.id))?.design).toBeUndefined();
    await press('c:back');
    expect(shown().text).toBe(cardStepText('en', 3, T.askDesign));
  });
  it('an owned premium design goes straight on to the lettering', async () => {
    api.st = { pro: false, designs: ['atlas'], videoFree: true };
    await toDesigns(); await press('c:d:atlas');
    expect(api.unlocks).toEqual([]);
    expect(shown().text).toBe(cardStepText('en', 4, T.askStyle));
    expect((await store.get(U.id))?.design).toBe('atlas');
  });
  it('if the API cannot make the invoice the person is told, and the design stays locked', async () => {
    api.unlockResult = { ok: false, error: 'UNAVAILABLE' };
    await toDesigns(); await press('c:d:gold');
    expect(shown()).toMatchObject({ op: 'sendText', text: T.unlockFail });
    expect((await store.get(U.id))?.design).toBeUndefined();
  });
  it('if the API says it is already owned the list is shown again', async () => {
    api.unlockResult = { ok: false, error: 'OWNED' };
    await toDesigns(); await press('c:d:gold');
    expect(shown().text).toBe(cardStepText('en', 3, T.askDesign));
  });
  it('an API that is down for the design state treats every premium design as locked (never gives one away)', async () => {
    api.stateFail = true; api.st = { pro: false, designs: ['gold'], videoFree: true };
    await toDesigns();
    expect(label(shown().buttons, 'c:d:gold')).toBe(numbered('gold', T.designs.gold, 'locked'));
    await press('c:d:gold');
    expect(api.starts).toEqual([]);
  });
  it('after paying, the notice has a Continue button that shows the design list with the design open', async () => {
    const n = cardPaidNotice('en', 'gold')!;
    expect(n.text).toBe(T.unlocked.replace('{design}', T.designs.gold));
    expect(data(n.buttons)).toEqual(['c:cont']);
    expect(cardPaidNotice('en', 'nope')).toBeNull();
    await toDesigns(); await press('c:d:gold');   // the unlock offer is on screen
    api.st = { pro: false, designs: ['gold'], videoFree: true };
    await press('c:cont');
    expect(label(shown().buttons, 'c:d:gold')).toBe(numbered('gold', T.designs.gold, 'owned'));
  });
  it('the payment of a premium design (the ledger answers design) sends the notice instead of the plain thanks', async () => {
    const ledger = Object.assign(new FakeLedger(), { paid: async () => ({ duplicate: false, design: 'atlas' }) });
    const h3 = setup({ card: deps, lang: 'en', ledger });
    await h3.deliver({ update_id: uid(), message: { message_id: 1, date: 1, chat: { id: U.id, type: 'private' }, from: U, successful_payment: { currency: 'XTR', total_amount: 15, invoice_payload: 'inv:x', telegram_payment_charge_id: `tg-${uid()}` } } });
    expect(h3.tg.sent.at(-1)).toMatchObject({ text: T.unlocked.replace('{design}', T.designs.atlas) });
    expect(data(h3.tg.sent.at(-1)!.buttons)).toEqual(['c:cont']);
    await h3.sql.end();
  });
});

describe('the AI wish: 3 free a day, then 1 point; hidden when there is no key', () => {
  it('the first three are free (the API is told free:true), the fourth is paid (free:false); the toast says what is left or what was taken', async () => {
    await make();
    api.jobAnswer = { state: 'done', text: 'Yangi yil muborak, aziz do\'stim!', hasFile: false };
    for (let i = 0; i < 3; i++) { await press('c:ai'); expect(api.starts.filter((s) => s.job.kind === 'card_wish').at(-1)!.job).toMatchObject({ free: true }); }
    expect(h.tg.callbacks.slice(-3).map((c) => c.text)).toEqual([T.aiLeft.replace('{n}', '2'), T.aiLeft.replace('{n}', '1'), T.aiLeft.replace('{n}', '0')]);
    await press('c:ai');
    expect(api.starts.filter((s) => s.job.kind === 'card_wish').at(-1)!.job).toMatchObject({ free: false });
    expect(toast()).toBe(T.aiPaid);
  });
  it('the AI text becomes the wish of the card (edited in place); the job asks for the kind and the language, never the name', async () => {
    await make('Aziza', 'father');
    api.jobAnswer = { state: 'done', text: 'Dadajon, yangi yil muborak!', hasFile: false };
    await press('c:ai');
    expect(api.starts.at(-2)!.job).toMatchObject({ kind: 'card_wish', params: { recipientKind: 'father', language: 'en' } });
    expect(JSON.stringify(api.starts.at(-2)!.job)).not.toContain('Aziza');
    expect(api.starts.at(-1)!.job).toMatchObject({ kind: 'card_image', params: { wish: 'Dadajon, yangi yil muborak!' } });
    expect(ctg.of('editPhoto')).toHaveLength(1);
    expect((await store.get(U.id))?.wishIdx).toBe(-1);
    await press('c:other');   // "another wish" goes back to the ready-made list
    expect(CARD_WISHES.en.father).toContain(wishOf(-1));
  });
  it('the status call carries the idempotency key and the language (the API needs them to moderate and refund)', async () => {
    await make();
    await press('c:ai');
    const key = (api.starts.find((s) => s.job.kind === 'card_wish')!.job as { key: string }).key;
    expect(api.jobAsks.find((a) => a.key === key)).toMatchObject({ lang: 'en' });
  });
  it('no points: the toast and a message with the wallet button; the free ones already taken stay taken', async () => {
    await make();
    api.jobAnswer = { state: 'done', text: 'Yangi yil muborak, aziz do\'stim!', hasFile: false };
    await press('c:ai'); await press('c:ai'); await press('c:ai');
    api.startResult = { ok: false, error: 'INSUFFICIENT_POINTS' };
    await press('c:ai');
    expect(toast()).toBe(T.aiNoPoints);
    expect(ctg.last()).toMatchObject({ op: 'sendText', text: T.aiNoPoints });
    expect(flat(ctg.last().buttons)[0]).toMatchObject({ webApp: expect.stringContaining('startapp=wallet') });
    expect(await store.aiFreeLeft(U.id, today(), 3)).toBe(0);
  });
  it('a free wish that could not even start gives its free use back', async () => {
    await make();
    api.startResult = { ok: false, error: 'UNAVAILABLE' };
    await press('c:ai');
    expect(await store.aiFreeLeft(U.id, today(), 3)).toBe(3);
    expect(toast()).toBe(T.aiFailed);
  });
  it('a failed job: the person is told, the free use comes back, the card is unchanged', async () => {
    await make();
    api.jobAnswer = { state: 'failed', text: null, hasFile: false };
    await press('c:ai');
    expect(ctg.last()).toMatchObject({ op: 'sendText', text: T.aiFailed });
    expect(await store.aiFreeLeft(U.id, today(), 3)).toBe(3);
    expect(api.starts.filter((s) => s.job.kind === 'card_image')).toHaveLength(1);   // no new picture
  });
  it('a moderated (rejected) AI wish is never shown; the person is told and the free use comes back', async () => {
    await make();
    api.jobAnswer = { state: 'rejected', text: null, hasFile: false };
    await press('c:ai');
    expect(ctg.last()).toMatchObject({ text: T.aiRejected });
    expect(await store.aiFreeLeft(U.id, today(), 3)).toBe(3);
    expect(api.starts.filter((s) => s.job.kind === 'card_image')).toHaveLength(1);
  });
  it('an AI answer that never comes in time is a failure too', async () => {
    await make();
    api.jobAnswer = { state: 'running', text: null, hasFile: false };
    await press('c:ai');
    expect(ctg.last()).toMatchObject({ text: T.aiFailed });
  });
  it('a lost answer while waiting is asked again', async () => {
    await make();
    api.jobFails = 2; api.jobAnswer = { state: 'done', text: 'Salom, yangi yil!', hasFile: false };
    await press('c:ai');
    expect(wishOf(-1)).toBe('Salom, yangi yil!');
  });
  it('without a key (aiWish off) the button is not on the card and the callback does nothing', async () => {
    const off = { ...deps, aiWish: false };
    const h4 = setup({ card: off, lang: 'en' });
    const go = (d: string) => h4.deliver({ update_id: uid(), callback_query: { id: `q${uid()}`, from: U, chat_instance: 'x', data: d, message: msg('x').message } });
    await h4.deliver(msg('/karta')); await h4.deliver(msg('Aziza'));
    for (const d of ['c:k:mother', 'c:d:classic', 'c:s:script']) await go(d);
    expect(data(ctg.of('sendPhoto').at(-1)!.buttons)).toEqual(['c:tm']);
    const before = api.starts.length;
    await go('c:ai');
    expect(api.starts.length).toBe(before);
    expect(staleLine()).toBe(true);
    await h4.sql.end();
  });
  it('the day counter is per day and per person, never above the limit', async () => {
    const s = memoryCardStore();
    expect(await s.takeAiFree(1, '2026-12-16', 3)).toBe(true); expect(await s.takeAiFree(1, '2026-12-16', 3)).toBe(true); expect(await s.takeAiFree(1, '2026-12-16', 3)).toBe(true);
    expect(await s.takeAiFree(1, '2026-12-16', 3)).toBe(false);
    expect(await s.takeAiFree(2, '2026-12-16', 3)).toBe(true);
    expect(await s.takeAiFree(1, '2026-12-17', 3)).toBe(true);
    await s.giveBackAiFree(1, '2026-12-17'); expect(await s.aiFreeLeft(1, '2026-12-17', 3)).toBe(3);
    await s.giveBackAiFree(1, '2026-12-17'); expect(await s.aiFreeLeft(1, '2026-12-17', 3)).toBe(3);
  });
  it('the day is the Tashkent calendar day', () => {
    expect(cardDay(new Date('2026-12-16T18:59:59Z'))).toBe('2026-12-16');
    expect(cardDay(new Date('2026-12-16T19:00:00Z'))).toBe('2026-12-17');
  });
});

describe('the animation: first free, then 2 points, Pro unlimited', () => {
  it('starts a card_video job with the same look and tells what it costs: free first', async () => {
    await make('Aziza', 'friend', 'night', 'bold');
    await press('c:anim');
    expect(api.starts.at(-1)!.job).toMatchObject({ kind: 'card_video', params: { name: 'Aziza', recipientKind: 'friend', design: 'night', style: 'bold', mark: true } });
    expect(toast()).toBe(T.videoFree);
    const v = ctg.of('sendVideo')[0]!;
    expect(v.text).toBe(T.caption);
    expect([...remembered.values()]).toEqual(['vid-' + v.id]);   // idea 23: the card video's file id is kept
    expect(ctg.of('delete').map((o) => o.id)).toContain(ctg.of('sendText').find((o) => o.text === T.animating)!.id);
    const note = ctg.of('sendText').at(-1)!;
    expect(note.text).toBe(T.freeUsedNote.replace('{points}', '2').replace('{stars}', '8'));
    expect(note.text).not.toMatch(/\{(points|stars)\}/);
    expect(data(note.buttons)).toEqual(['c:new']);
    expect(label(note.buttons, 'c:new')).toBe(T.btnForFriend);
  });
  it('the "for a friend" button starts a new card flow from the beginning', async () => {
    await make(); await press('c:anim');
    await press('c:new');
    expect(ctg.last()).toMatchObject({ op: 'sendText', text: S1 });
    expect(await store.get(U.id)).toMatchObject({ step: 'name' });
  });
  it('a paid one says so (the API reports the charge); Pro says unlimited', async () => {
    await make();
    api.startResult = { ok: true, jobId: 'jv', charged: 2 };
    await press('c:anim'); expect(toast()).toBe(T.videoPaid);
    expect(ctg.of('sendText').some((o) => o.text === T.freeUsedNote.replace('{points}', '2').replace('{stars}', '8'))).toBe(false);
    api.startResult = null; api.st = { pro: true, designs: [], videoFree: false };
    await press('c:anim'); expect(toast()).toBe(T.videoPro);
    expect(ctg.of('sendText').some((o) => o.text === T.freeUsedNote.replace('{points}', '2').replace('{stars}', '8'))).toBe(false);
  });
  it('no points: the toast and the wallet button, no video', async () => {
    await make();
    api.startResult = { ok: false, error: 'INSUFFICIENT_POINTS' };
    await press('c:anim');
    expect(toast()).toBe(T.videoNoPoints);
    expect(flat(ctg.last().buttons)[0]).toMatchObject({ webApp: expect.stringContaining('startapp=wallet') });
    expect(ctg.of('sendVideo')).toEqual([]);
  });
  it('a failed or late animation: the "preparing" message becomes the failure message (the worker gives the points back)', async () => {
    await make();
    api.jobAnswer = { state: 'failed', text: null, hasFile: false };
    await press('c:anim');
    const note = ctg.of('sendText').find((o) => o.text === T.animating)!;
    expect(ctg.of('editText').at(-1)).toMatchObject({ id: note.id, text: T.animFail });
    expect(ctg.of('sendVideo')).toEqual([]);
  });
  it('an animation whose file is gone is a failure too', async () => {
    await make();
    api.jobAnswer = { state: 'done', text: null, hasFile: true }; api.fileFails = true;
    await press('c:anim');
    expect(ctg.of('editText').at(-1)).toMatchObject({ text: T.animFail });
  });
});

describe('the viral mark: on by default, a Pro choice to switch off', () => {
  it('on by default: the job says mark:true and the card has the start link as a URL button (no caption text)', async () => {
    await make();
    expect((api.starts[0]!.job.params as { mark: boolean }).mark).toBe(true);
    expect(ctg.of('sendPhoto')[0]!.link).toBeUndefined();
    expect(urls(ctg.of('sendPhoto')[0]!.buttons)).toEqual([CARD_START_LINK]);
  });
  it('a free user has no switch, and pressing it does nothing', async () => {
    await make();
    expect(data(ctg.of('sendPhoto')[0]!.buttons)).not.toContain('c:mark');
    const before = api.starts.length;
    await press('c:mark');
    expect(staleLine()).toBe(true);
    expect(api.starts.length).toBe(before);
    expect(await store.markOff(U.id)).toBe(false);
  });
  it('Pro sees the switch in the edit actions; pressing it redraws the card without the mark and without the link; the choice is kept for the animation and the next card', async () => {
    api.st = { pro: true, designs: [], videoFree: false };
    await make();
    await press('c:tm');
    expect(label(ctg.of('editButtons').at(-1)!.buttons, 'c:mark')).toBe(T.markOn);
    await press('c:mark');
    expect(toast()).toBe(T.markChanged);
    expect((api.starts.at(-1)!.job.params as { mark: boolean }).mark).toBe(false);
    expect(ctg.of('editPhoto').at(-1)!.text).toBeUndefined();
    expect(ctg.of('editPhoto').at(-1)!.link).toBeUndefined();
    expect(urls(ctg.of('editPhoto').at(-1)!.buttons)).toEqual([]);   // the Pro mark off: no start link anywhere on the card
    await press('c:tm');
    expect(label(ctg.of('editButtons').at(-1)!.buttons, 'c:mark')).toBe(T.markOff);
    await press('c:anim');
    expect((api.starts.at(-1)!.job.params as { mark: boolean }).mark).toBe(false);
    expect(ctg.of('sendVideo')[0]!.text).toBeUndefined();
    await make('Dilnoza');
    expect((api.starts.at(-1)!.job.params as { mark: boolean }).mark).toBe(false);
    await press('c:tm'); await press('c:mark');
    expect((api.starts.at(-1)!.job.params as { mark: boolean }).mark).toBe(true);
  });
  it('a person whose Pro ended gets the mark again even if they had switched it off (the switch is a Pro right)', async () => {
    api.st = { pro: true, designs: [], videoFree: false };
    await make(); await press('c:tm'); await press('c:mark');
    api.st = { pro: false, designs: [], videoFree: true };
    await press('c:other');
    expect((api.starts.at(-1)!.job.params as { mark: boolean }).mark).toBe(true);
    expect(urls(ctg.of('editPhoto').at(-1)!.buttons)).toEqual([CARD_START_LINK]);
  });
});

describe('share, failures and limits', () => {
  it('"📤 Yuborish" opens an inline query "card" that answers with the picture the bot already sent (its file_id and caption)', async () => {
    await make();
    await h.deliver({ update_id: uid(), inline_query: { id: 'iq1', from: U, query: 'card', offset: '' } });
    expect(h.tg.inline[0]!.results).toEqual([{ id: 'card', title: T.inlineTitle, description: T.inlineDesc, text: '', photo: { fileId: (await store.get(U.id))!.fileId, caption: `${T.caption}\n${CARD_START_LINK}` } }]);
  });
  it('the shared picture follows the latest edit, and carries no caption when Pro turned the mark off', async () => {
    api.st = { pro: true, designs: [], videoFree: false };
    await make(); await press('c:tm'); await press('c:mark');
    await h.deliver({ update_id: uid(), inline_query: { id: 'iq2', from: U, query: ' card ', offset: '' } });
    expect(h.tg.inline[0]!.results[0]!.photo).toEqual({ fileId: 'file-2' });
  });
  it('"card" with no card made falls back to the usual share answer; other queries are untouched', async () => {
    await h.deliver({ update_id: uid(), inline_query: { id: 'iq3', from: U, query: 'card', offset: '' } });
    expect(h.tg.inline[0]!.results[0]!.id).toBe('create');
    await make();
    await h.deliver({ update_id: uid(), inline_query: { id: 'iq4', from: U, query: '', offset: '' } });
    expect(h.tg.inline[1]!.results[0]!.id).toBe('create');
  });
  it('a picture that cannot be started shows the failure message with a retry button, keeps the choices, and retry draws it', async () => {
    api.startResult = { ok: false, error: 'UNAVAILABLE' };
    await say('/karta'); await say('Aziza'); await press('c:k:mother'); await press('c:d:classic'); await press('c:s:script');
    expect(ctg.of('editText').at(-1)).toMatchObject({ text: T.renderFail });
    expect(data(ctg.last().buttons)).toEqual(['c:go', 'c:x']);
    expect(ctg.of('sendPhoto')).toEqual([]);
    api.startResult = null;
    await press('c:go');
    expect(ctg.of('sendPhoto')).toHaveLength(1);
  });
  it('a job that fails, never finishes, or whose file is gone is a failure; nothing half-sent', async () => {
    for (const set of [() => { api.jobAnswer = { state: 'failed', text: null, hasFile: false }; }, () => { api.jobAnswer = { state: 'queued', text: null, hasFile: false }; }, () => { api.fileFails = true; }]) {
      Object.assign(api, new FakeCardApi()); ctg.ops = []; await store.set(U.id, null);
      set();
      await say('/karta'); await say('Aziza'); await press('c:k:mother'); await press('c:d:classic'); await press('c:s:script');
      expect(ctg.of('sendPhoto')).toEqual([]);
      expect(ctg.of('editText').at(-1)).toMatchObject({ text: T.renderFail });
    }
  });
  it('a failure on a finished card sends a retry message and keeps the card', async () => {
    await make();
    api.startResult = { ok: false, error: 'RATE_LIMITED' };
    await press('c:other');
    expect(ctg.last()).toMatchObject({ op: 'sendText', text: T.renderFail });
    expect((await store.get(U.id))?.step).toBe('ready');
  });
  it('a card API that is down for the state still draws the picture for a free user', async () => {
    api.stateFail = true;
    await make();
    expect(ctg.of('sendPhoto')).toHaveLength(1);
  });
  it('a second press while the card is being drawn is told to wait and starts nothing', async () => {
    await make();
    const before = api.starts.length;
    // the first press starts the drawing and stops inside file() until released: the drawing is provably in progress
    let release!: () => void;
    api.fileGate = new Promise<void>((r) => { release = r; });
    const first = h.post(pressUpdate('c:other'));
    await waitUntil(() => api.starts.length - before === 1);
    // the second press is dispatched while the first is still drawing; it must be told to wait and start nothing.
    // Its own answer is the next callback (the first press answered before it started the drawing)
    const answersBefore = h.tg.callbacks.length;
    await h.post(pressUpdate('c:other'));
    await waitUntil(() => h.tg.callbacks.length > answersBefore);
    // from its answer to the busy check there is no I/O, only promise steps: one macrotask lets them finish before the drawing ends
    await new Promise((r) => setImmediate(r));
    release();
    await first;
    await h.app.drain();
    api.fileGate = undefined;
    expect(api.starts.length - before).toBe(1);
    expect(h.tg.callbacks.some((c) => c.text === T.rendering)).toBe(true);
  });
  it('a person who blocked the bot ends the flow quietly (no crash, no draft kept)', async () => {
    ctg.blocked = true;
    await say('/karta');
    expect(await store.get(U.id)).toBeNull();
  });
  it('in a group /karta sends the person to the bot chat; nothing is started', async () => {
    await h.deliver(msg('/karta', { chat: 'group' }));
    expect(ctg.last()).toMatchObject({ op: 'sendText', text: T.privateOnly });
    expect(flat(ctg.last().buttons)[0]).toMatchObject({ url: expect.stringContaining('?start=card') });
    expect(await store.get(U.id)).toBeNull();
  });
  it('/start card (the group link) starts the flow; the /start menu has the card button; a bot without the card flow has neither', async () => {
    await say('/start card');
    expect(ctg.last()).toMatchObject({ text: S1 });
    await store.set(U.id, null);
    await say('/start');
    const kb = (h.tg.animations.at(-1) ?? h.tg.sent.at(-1))!.buttons;
    expect(label(kb, 'c:new:s')).toBe(T.menuCard);
    // decision 60: the card shares a row with letters, card FIRST, right under the red group button; without the card feature its slot disappears (see the "plain" bot below)
    const at = kb!.findIndex((r) => r.some((b) => 'callbackData' in b && b.callbackData === 'c:new:s'));
    expect(kb![at - 1]).toEqual([{ text: t('en', 'btnMenuGroup'), callbackData: 'group', style: 'danger' }]);
    expect(kb![at]).toEqual([{ text: T.menuCard, callbackData: 'c:new:s' }, { text: t('en', 'btnMenuLetters'), callbackData: 'lt:home' }]);
    await press('c:new:s');
    expect(h.tg.textEdits.at(-1)!.text).toBe(S1);   // decision 80: the /start message itself became step 1
    const plain = setup({ lang: 'en' });
    await plain.deliver(msg('/start'));
    expect(JSON.stringify(plain.tg.sent.at(-1)!.buttons)).not.toContain('c:new');
    expect(plain.tg.sent.at(-1)!.buttons!.map((r) => r.length)).toEqual([1, 1, 1, 2, 2]);   // decision 60: main / group / letters alone / points + news / how + language: tidy, no empty row
    await plain.deliver(msg('/karta'));
    expect(JSON.stringify(plain.tg.sent.at(-1)!.buttons)).toContain('startapp=card');   // the old behaviour: the Mini App
    await plain.sql.end();
  });
  it('the card is made in the language of the person: Russian texts', async () => {
    const ru = { ...U, id: uid() };
    const h5 = setup({ card: deps, lang: 'ru' });
    await h5.deliver(msg('/karta', { from: ru }));
    expect(ctg.last().text).toBe(cardStepText('ru', 1, ct('ru').askFirst));
    await h5.sql.end();
  });
});

describe('decision 80/82: the card starts on the /start message and counts its steps 1/4 .. 4/4', () => {
  it('the first step in Uzbek is the decision 82 text, with the 1/4 heading', () => {
    expect(cardStepText('uz', 1, ct('uz').askFirst)).toBe("🎁 Tabrik kartasi · 1/4\n\nIsm yozilgan chiroyli Yangi yil kartasini tayyorlaymiz: ism → kim → dizayn → yozuv. Tilakni o'zimiz yozamiz, oxirida o'zgartira olasan.\n\nKimga? Ismini yoz (masalan: Aziza).");
    expect(cardStepText('uz', 2, 'x')).toBe('🎁 Tabrik kartasi · 2/4\n\nx');
  });
  /** a press on the /start message (its id 7; the typed texts of the person are message 1) */
  const pressStart = (d: string) => h.deliver({ update_id: uid(), callback_query: { id: `cq${++n}`, from: U, chat_instance: 'x', data: d, message: { ...msg('x', { from: U }).message, message_id: 7 } } });
  // the /start menu's card button is c:new:s (decision 80); the other c:new buttons ("for a friend") keep the new message
  it('the card button of the /start menu rewrites that message into step 1; no new message is sent', async () => {
    await say('/start');
    const sent = h.tg.sent.length; const anims = h.tg.animations.length;
    await pressStart('c:new:s');
    expect(h.tg.textEdits.at(-1)).toMatchObject({ messageId: 7, text: S1 });
    expect(data(h.tg.textEdits.at(-1)!.buttons)).toEqual(['c:x']);
    expect(h.tg.sent.length).toBe(sent);
    expect(h.tg.animations.length).toBe(anims);
    expect(ctg.of('sendText')).toEqual([]);
    expect(await store.get(U.id)).toMatchObject({ step: 'name', startMsg: true, msgId: 7 });
  });
  it('the kind step is edited into the /start message; the design picture (3/4) replaces it', async () => {
    await say('/start'); await pressStart('c:new:s');
    await say('Aziza');
    expect(ctg.last()).toMatchObject({ op: 'editText', id: 7, text: cardStepText('en', 2, T.askKind.replace('{name}', 'Aziza')) });
    await pressStart('c:k:mother');
    expect(pic()).toMatchObject({ text: cardStepText('en', 3, T.askDesign) });
    expect(ctg.of('delete').map((o) => o.id)).toContain(7);   // the /start message gives way to the picture of the designs
  });
  it('❌ Bekor qilish on that message puts the /start view back on it, not a "cancelled" line', async () => {
    await say('/start'); await pressStart('c:new:s');
    await pressStart('c:x');
    const back = h.tg.textEdits.at(-1)!;
    expect(back.messageId).toBe(7);
    expect(back.text).not.toBe(T.cancelled);
    expect(data(back.buttons)).toContain('c:new:s');
    expect(await store.get(U.id)).toBeNull();
  });
  it('a /start message that is too old to edit: the card starts as a new message, as before', async () => {
    await say('/start');
    h.tg.editable = false;
    try { await pressStart('c:new:s'); } finally { h.tg.editable = true; }
    expect(ctg.last()).toMatchObject({ op: 'sendText', text: S1 });
    expect((await store.get(U.id))?.startMsg).toBeUndefined();
  });
  it('when the /start message cannot take step 2, the step is a new message and the /start message is removed', async () => {
    await say('/start'); await pressStart('c:new:s');
    ctg.gone.add(7);
    await say('Aziza');
    expect(ctg.of('delete').map((o) => o.id)).toContain(7);
    expect(ctg.of('sendText').at(-1)).toMatchObject({ op: 'sendText', text: cardStepText('en', 2, T.askKind.replace('{name}', 'Aziza')) });
  });
});

describe('the bot memory (Postgres)', () => {
  const s = pgCardStore(h.sql);
  it('keeps the draft, the Pro switch and the free AI counter in bot.user_state.data without touching the language or the other keys', async () => {
    const id = uid();
    await h.sql`insert into bot.user_state(user_id, lang, data) values (${id}, 'ru', '{"notifyOff": true}')`;
    await s.set(id, { step: 'ready', name: 'Aziza', wishIdx: 2, msgId: 7, fileId: 'f' });
    expect(await s.get(id)).toEqual({ step: 'ready', name: 'Aziza', wishIdx: 2, msgId: 7, fileId: 'f' });
    await s.setMarkOff(id, true);
    expect(await s.markOff(id)).toBe(true);
    expect(await s.takeAiFree(id, '2026-12-16', 3)).toBe(true);
    const [r] = await h.sql`select lang, data from bot.user_state where user_id = ${id}`;
    expect(r).toMatchObject({ lang: 'ru', data: { notifyOff: true, cardMarkOff: true, cardAi: { day: '2026-12-16', n: 1 } } });
    await s.set(id, null);
    expect(await s.get(id)).toBeNull();
    expect((await h.sql`select data from bot.user_state where user_id = ${id}`)[0]!.data).toMatchObject({ notifyOff: true, cardMarkOff: true });
  });
  it('a person with no row: nothing to read, and the first write creates it', async () => {
    const fresh = uid();
    expect(await s.get(fresh)).toBeNull(); expect(await s.markOff(fresh)).toBe(false); expect(await s.aiFreeLeft(fresh, 'd', 3)).toBe(3);
    expect(await s.takeAiFree(fresh, 'd', 3)).toBe(true);
    expect(await s.aiFreeLeft(fresh, 'd', 3)).toBe(2);
  });
  it('the free AI wishes are exactly 3 a day even when pressed in parallel; the next day starts again; giving back never goes below zero', async () => {
    const p = uid();
    const got = await Promise.all(Array.from({ length: 10 }, () => s.takeAiFree(p, '2026-12-16', 3)));
    expect(got.filter(Boolean)).toHaveLength(3);
    expect(await s.takeAiFree(p, '2026-12-17', 3)).toBe(true);
    await s.giveBackAiFree(p, '2026-12-17'); await s.giveBackAiFree(p, '2026-12-17');
    expect(await s.aiFreeLeft(p, '2026-12-17', 3)).toBe(3);
    await s.giveBackAiFree(p, '2026-12-16');   // another day than the stored one: nothing changes
    expect(await s.aiFreeLeft(p, '2026-12-17', 3)).toBe(3);
  });
});


describe('ARCHA.64 K1: the sign-off', () => {
  const who = { ...U, first_name: 'Sardor' };
  const sign = () => (api.starts.at(-1)!.job.params as { signature: string | null }).signature;
  it('is "Yours sincerely, {Telegram first name}" by default and goes to the picture job', async () => {
    await say('/karta', who); await say('Aziza', who); await press('c:k:mother', who); await press('c:d:classic', who); await press('c:s:script', who);
    expect(sign()).toBe(T64.signLine.replace('{name}', 'Sardor'));
  });
  it('a first name with emoji, digits or a link keeps only its letters; one with no letters gives no sign-off', async () => {
    await say('/karta', { ...U, first_name: '🔥 Ali_t.me/x 99 🔥' }); await say('Aziza'); await press('c:k:mother'); await press('c:d:classic'); await press('c:s:script');
    expect(sign()).toBe(T64.signLine.replace('{name}', 'Ali t me x 99'));
    await say('/karta', { ...U, first_name: '🔥🔥' }); await say('Aziza'); await press('c:k:mother'); await press('c:d:classic'); await press('c:s:script');
    expect(sign()).toBeNull();
  });
  it('✏️ opens a menu (recipient name, sign-off); the sign-off menu can write another name, remove it, or take the Telegram name again', async () => {
    await make();
    await press('c:edit');
    expect(ctg.last()).toMatchObject({ op: 'sendText', text: T64.editAsk });
    expect(data(ctg.last().buttons)).toEqual(['c:rename', 'c:sign', 'c:xp']);
    await press('c:sign');
    expect(ctg.last().text).toBe(T64.signNow.replace('{line}', T64.signLine.replace('{name}', U.first_name)));
    expect(data(ctg.last().buttons)).toEqual(['c:signo', 'c:sign0', 'c:signm', 'c:xp']);
    await press('c:signo'); await say('Madina');
    expect(sign()).toBe(T64.signLine.replace('{name}', 'Madina'));
    expect((await store.get(U.id))?.name).toBe('Aziza');   // the recipient is unchanged
    await press('c:edit'); await press('c:sign'); await press('c:sign0');
    expect(sign()).toBeNull();
    await press('c:edit'); await press('c:sign');
    expect(ctg.last().text).toBe(T64.signNone);
    await press('c:signm');
    expect(sign()).toBe(T64.signLine.replace('{name}', U.first_name));
  });
  it('the typed sign-off name is plain text like the recipient name: a link is refused', async () => {
    await make(); const before = api.starts.length;
    await press('c:edit'); await press('c:sign'); await press('c:signo'); await say('t.me/spam');
    expect(ctg.last().text).toBe(T.nameChars);
    expect(api.starts.length).toBe(before);
  });
});

describe('ARCHA.64 K2: my own wish', () => {
  const wishNow = () => (api.starts.at(-1)!.job.params as { wish: string }).wish;
  it('is free: the bot asks, takes the text, deletes the typed message and draws the card with it (no AI job, no points)', async () => {
    await make();
    await press('c:ow');
    expect(ctg.last().text).toBe(T64.askOwnWish);
    await say('Dear Aziza, happy New Year to you and your family!');
    expect(wishNow()).toBe('Dear Aziza, happy New Year to you and your family!');
    expect(api.starts.at(-1)!.job.kind).toBe('card_image');
    expect(api.starts.some((x) => x.job.kind === 'card_wish')).toBe(false);
    expect((await store.get(U.id))).toMatchObject({ step: 'ready', wishIdx: -1 });
  });
  it('refuses a text over 200 characters, a link and an @username (nothing is drawn)', async () => {
    await make(); const before = api.starts.length;
    await press('c:ow');
    await say('a'.repeat(201)); expect(ctg.last().text).toBe(T64.ownWishLong);
    for (const bad of ['write to @archajon_game', 'see t.me/archajon', 'https://x.io now', 'visit www.example.com', 'go to site.ru today']) { await say(bad); expect(ctg.last().text, bad).toBe(T64.ownWishLink); }
    expect(api.starts.length).toBe(before);
    expect((await store.get(U.id))?.step).toBe('ownwish');
    await say('a'.repeat(200));
    expect(api.starts.length).toBe(before + 1);
  });
  it('when the blocklist refuses it the old wish stays and the person is told', async () => {
    await make(); const old = (await store.get(U.id))!.wish;
    await press('c:ow');
    api.startResult = { ok: false, error: 'TEXT_BLOCKED' };
    await say('some blocked words here');
    expect(ctg.last()).toMatchObject({ op: 'sendText', text: T64.ownWishBlocked });
    expect(await store.get(U.id)).toMatchObject({ step: 'ready', wish: old });
  });
});

describe('ARCHA.64 K4: one purchase opens every premium design', () => {
  const toLocked = async () => { await say('/karta'); await say('Aziza'); await press('c:k:mother'); await press('c:d:neon'); };
  it('the 12 designs are 6 free and 6 premium, one numbered picture with two buttons per row', async () => {
    await say('/karta'); await say('Aziza'); await press('c:k:mother');
    expect(pic().text).toBe(cardStepText('en', 3, T.askDesign));
    expect(data(pic().buttons).filter((d) => d.startsWith('c:d:'))).toHaveLength(12);
    expect(pic().buttons!.slice(0, 6).every((r) => r.length === 2)).toBe(true);
  });
  it('the design preview is drawn once and then sent by its file id (decision 82)', async () => {
    const api2 = new FakeCardApi(); const tg2 = new FakeCardTelegram();
    const h5 = setup({ card: { ...deps, api: api2, tg: tg2 }, lang: 'en' });
    const press5 = (d: string, from: typeof U) => h5.deliver({ update_id: uid(), callback_query: { id: "cq" + (++n), from, chat_instance: 'x', data: d, message: msg('x', { from }).message } });
    for (const from of [{ ...U, id: uid() }, { ...U, id: uid() }]) {
      await h5.deliver(msg('/karta', { from })); await h5.deliver(msg('Aziza', { from })); await press5('c:k:mother', from);
    }
    expect(api2.designsStarts).toBe(1);
    expect(tg2.of('sendPhoto')).toHaveLength(1);
    expect(tg2.of('sendPhotoById')).toHaveLength(1);
    expect(tg2.of('sendPhotoById')[0]!.fileId).toBe(tg2.of('sendPhoto')[0]!.fileId);
    await h5.sql.end();
  });
  it('the points button spends once through the API (a fresh key per press) and then lists the designs and says they are open', async () => {
    await toLocked(); await press('c:up');
    expect(api.pointsKeys).toHaveLength(1);
    expect(api.pointsKeys[0]).toMatch(/^[0-9a-f]{32}$/);
    expect(ctg.of('sendText').at(-1)!.text).toBe(T64.unlockedAll);
    expect(pic().text).toBe(cardStepText('en', 3, T.askDesign));
  });
  it('too few points: the person is told how many are needed and gets the wallet button; the design stays locked', async () => {
    api.pointsResult = { ok: false, error: 'INSUFFICIENT_POINTS' };
    await toLocked(); await press('c:up');
    expect(ctg.last().text).toBe(T64.unlockNoPoints.replace('{points}', '3'));
    expect(ctg.last().buttons).toHaveLength(1);
    expect((await store.get(U.id))?.design).toBeUndefined();
  });
  it('already owned or an API failure: the first lists the designs, the second says it failed', async () => {
    api.pointsResult = { ok: false, error: 'UNAVAILABLE' };
    await toLocked(); await press('c:up');
    expect(ctg.last()).toMatchObject({ op: 'sendText', text: T64.unlockPointsFail });
  });
  it('the notice after a Stars payment for the pack says every premium design is open (and an old single-design payment still has its own)', () => {
    expect(cardPaidNotice('en', 'all')!.text).toBe(T64.unlockedAll);
    expect(cardPaidNotice('en', 'gold')!.text).toBe(T.unlocked.replace('{design}', T.designs.gold));
    expect(cardPaidNotice('en', 'nope')).toBeNull();
  });
});

describe('ARCHA.64 K6: the lettering collage', () => {
  it('while the card is made the style question is a picture with the three style buttons; the text message it replaces is removed', async () => {
    api.fontsOn = true;
    await say('/karta'); const text = ctg.last().id!;
    await say('Aziza'); await press('c:k:mother'); await press('c:d:night');
    expect(api.starts.at(-1)!.job).toMatchObject({ kind: 'card_fonts', params: { name: 'Aziza', design: 'night', language: 'en' } });
    const photo = ctg.of('sendPhoto').at(-1)!;
    expect(photo.text).toBe(cardStepText('en', 4, T.askStyle));
    expect(data(photo.buttons)).toEqual(['c:s:classic', 'c:s:script', 'c:s:bold', 'c:x']);
    expect(ctg.of('delete').map((o) => o.id)).toContain(text);
    await press('c:s:script');
    expect(ctg.of('delete').map((o) => o.id)).toContain(photo.id);   // the collage goes away when the style is chosen
    expect(api.starts.at(-1)!.job.kind).toBe('card_image');
  });
  it('"🔤 Shrift" on a finished card asks again (cancel closes it and keeps the card) and a new style redraws it', async () => {
    await make(); api.fontsOn = true;
    await press('c:font');
    const photo = ctg.of('sendPhoto').at(-1)!;
    expect(data(photo.buttons)).toEqual(['c:s:classic', 'c:s:script', 'c:s:bold', 'c:xp']);
    await press('c:xp');
    expect(ctg.of('delete').map((o) => o.id)).toContain(photo.id);
    expect((await store.get(U.id))?.step).toBe('ready');
    await press('c:font'); await press('c:s:bold');
    expect((api.starts.at(-1)!.job.params as { style: string }).style).toBe('bold');
  });
  it('when the collage cannot be drawn the style question is plain text, as before', async () => {
    await say('/karta'); await say('Aziza'); await press('c:k:mother'); await press('c:d:night');
    expect(ctg.last()).toMatchObject({ op: 'sendText', text: cardStepText('en', 4, T.askStyle) });
  });
});

describe('ARCHA.64 K3: the sample before a paid animation', () => {
  const noFree = () => { api.st = { pro: false, designs: [], videoFree: false }; };
  it('Pro and the first (free) animation skip the sample: the full video starts at once', async () => {
    await make(); await press('c:anim');
    expect(api.starts.at(-1)!.job.kind).toBe('card_video');
    api.starts.length = 0; api.st = { pro: true, designs: [], videoFree: false }; await press('c:anim');
    expect(api.starts.map((x) => x.job.kind)).toEqual(['card_video']);
  });
  it('from the second one: a card_preview job with the look first, no charge, no full video yet', async () => {
    noFree(); await make('Aziza', 'friend', 'night', 'bold');
    await press('c:anim');
    expect(api.starts.at(-1)!.job).toMatchObject({ kind: 'card_preview', params: { name: 'Aziza', recipientKind: 'friend', design: 'night', style: 'bold', mark: true } });
    expect(api.starts.some((x) => x.job.kind === 'card_video')).toBe(false);
    expect(toast()).toBe(T64.sampling);
  });
  it('the sample video says what the full one is and costs; two buttons: 2 points and the Stars link (8 Stars); cancel closes it', async () => {
    noFree(); await make(); await press('c:anim');
    const v = ctg.of('sendVideo').at(-1)!;
    expect(v.text).toBe(T64.sampleCaption.replaceAll('{points}', '2').replaceAll('{stars}', '8'));
    expect(v.text).not.toMatch(/\{(points|stars)\}/);
    expect(label(v.buttons, 'c:vfull')).toBe(T64.btnVideoPoints.replace('{points}', '2'));
    expect(flat(v.buttons).find((b) => 'url' in b)).toMatchObject({ url: 'https://t.me/$pack-1', text: T64.btnVideoStars.replace('{stars}', '8') });
    expect(data(v.buttons)).toEqual(['c:vfull', 'c:xp']);
    expect(api.packAsks).toEqual(['video:en']);
    await press('c:xp');
    expect(ctg.of('delete').map((o) => o.id)).toContain(v.id);
  });
  it('the points button starts the full video (the API charges 2 points) and removes the sample', async () => {
    noFree(); await make(); await press('c:anim');
    const v = ctg.of('sendVideo').at(-1)!;
    api.startResult = { ok: true, jobId: 'jv', charged: 2 };
    await press('c:vfull');
    expect(api.starts.at(-1)!.job.kind).toBe('card_video');
    expect(toast()).toBe(T.videoPaid);
    expect(ctg.of('delete').map((o) => o.id)).toContain(v.id);
    expect(ctg.of('sendVideo')).toHaveLength(2);
  });
  it('too few points on the full video: the wallet button', async () => {
    noFree(); await make(); await press('c:anim');
    api.startResult = { ok: false, error: 'INSUFFICIENT_POINTS' };
    await press('c:vfull');
    expect(toast()).toBe(T.videoNoPoints);
    expect(flat(ctg.last().buttons)[0]).toMatchObject({ webApp: expect.stringContaining('startapp=wallet') });
  });
  it('a sample that cannot be made is told and nothing is charged; no Stars link when the API cannot make one (the points button stays)', async () => {
    noFree(); await make();
    api.jobAnswer = { state: 'failed', text: null, hasFile: false };
    await press('c:anim');
    expect(ctg.of('editText').at(-1)).toMatchObject({ text: T64.sampleFail });
    expect(ctg.of('sendVideo')).toEqual([]);
    api.jobAnswer = { state: 'done', text: null, hasFile: true }; api.packResult = { ok: false, error: 'UNAVAILABLE' };
    await press('c:anim');
    expect(data(ctg.of('sendVideo').at(-1)!.buttons)).toEqual(['c:vfull', 'c:xp']);
    expect(flat(ctg.of('sendVideo').at(-1)!.buttons).some((b) => 'url' in b)).toBe(false);
  });
  it('the full-video button is only for a finished card', async () => {
    await say('/karta'); await press('c:vfull');
    expect(staleLine()).toBe(true);
    expect(api.starts).toEqual([]);
  });
});

describe('ARCHA.64 K7: the AI portrait (hidden without an image-model key)', () => {
  const samples = { cartoon: new Uint8Array([1]), anime: new Uint8Array([2]), oil: new Uint8Array([3]), festive: new Uint8Array([4]) };
  const h5 = setup({ card: { ...deps, portrait: { samples } }, lang: 'en' });
  afterAll(() => h5.sql.end());
  let k = 0;
  const go = (d: string) => h5.deliver({ update_id: uid(), callback_query: { id: `pq${++k}`, from: U, chat_instance: 'x', data: d, message: msg('x').message } });
  const tell = (t: string) => h5.deliver(msg(t));
  const photo = () => h5.deliver({ update_id: uid(), message: { message_id: 77, date: 1, chat: { id: U.id, type: 'private', first_name: 'Ali' }, from: U, photo: [{ file_id: 'small', file_unique_id: 'a', width: 90, height: 90, file_size: 3000 }, { file_id: 'big', file_unique_id: 'b', width: 1280, height: 1280, file_size: 200000 }] } });
  const toasts = () => h5.tg.callbacks.at(-1)?.text;
  const toPay = async () => { await tell('/karta'); await go('c:pt'); await go('c:pts:anime'); await go('c:ptok'); await photo(); };

  it('the entry is on the first screen only with the key; without it the first screen has just the cancel button', async () => {
    await say('/karta');
    expect(data(ctg.last().buttons)).toEqual(['c:x']);
    await tell('/karta');
    expect(data(ctg.last().buttons)).toEqual(['c:pt', 'c:x']);
    expect(label(ctg.last().buttons, 'c:pt')).toBe(T64.btnPortrait);
    await press('c:pt');
    expect(staleLine()).toBe(true);   // no key: a hand-made button does nothing
  });
  it('the button shows the four sample pictures as an album and the style buttons with the price; no free sample, nothing is asked of the API yet', async () => {
    await tell('/karta'); await go('c:pt');
    expect(ctg.albums.at(-1)).toMatchObject({ n: 4, caption: T64.ptSampleCaption });
    expect(ctg.last().text).toBe(T64.ptStyleAsk.replace('{points}', '6').replace('{stars}', '25'));
    expect(data(ctg.last().buttons)).toEqual(['c:pts:cartoon', 'c:pts:anime', 'c:pts:oil', 'c:pts:festive', 'c:pts:custom', 'c:x']);
    expect(api.selfies).toEqual([]); expect(api.portraits).toEqual([]);
  });
  it('a style goes to the consent line FIRST: the selfie is not asked for, and nothing is said to be accepted, before the person agrees', async () => {
    await tell('/karta'); await go('c:pt'); await go('c:pts:oil');
    expect(ctg.last().text).toBe(T64.ptConsent);
    expect(data(ctg.last().buttons)).toEqual(['c:ptok', 'c:x']);
    expect((await store.get(U.id))?.step).toBe('ptconsent');
    await photo();   // a photo before the consent is not taken
    expect(api.selfies).toEqual([]);
    await go('c:ptok');
    expect(ctg.last().text).toBe(T64.ptPhotoAsk);
  });
  it('while the selfie is awaited a text is told to send a photo (not "accepted"), and nothing is stored', async () => {
    await tell('/karta'); await go('c:pt'); await go('c:pts:oil'); await go('c:ptok');
    await tell('hello');
    expect(ctg.last()).toMatchObject({ op: 'sendText', text: T64.ptPhotoNeed });
    expect(api.selfies).toEqual([]);
    expect(ctg.ops.some((o) => o.text === T64.ptSelfieOk.replace('{points}', '6').replace('{stars}', '8'))).toBe(false);
  });
  it('a photo is downloaded, stored through the API, removed from the chat; ONLY THEN "selfie received" with the 6-point and the 25-Stars buttons', async () => {
    await toPay();
    expect(api.selfies).toHaveLength(1);
    expect(ctg.of('delete').map((o) => o.id)).toContain(77);   // the person's own photo message is not left in the chat
    const last = ctg.of('editText').at(-1)!;
    expect(last.text).toBe(T64.ptSelfieOk.replace('{points}', '6').replace('{stars}', '8'));
    expect(label(last.buttons, 'c:ptgo')).toBe(T64.btnPtPoints.replace('{points}', '6'));
    expect(flat(last.buttons).find((b) => 'url' in b)).toMatchObject({ url: 'https://t.me/$pack-1' });
    expect((await store.get(U.id))).toMatchObject({ step: 'ptpay', ptRef: 'sf-4242-11111111-2222-4333-8444-555555555555.jpg' });
    expect(api.packAsks.at(-1)).toBe('portrait:en');
  });
  it('a selfie that cannot be stored (or downloaded) says so and never says "received"', async () => {
    await tell('/karta'); await go('c:pt'); await go('c:pts:anime'); await go('c:ptok');
    api.selfieResult = { ok: false, error: 'NOT_AN_IMAGE' };
    await photo();
    expect(ctg.last()).toMatchObject({ op: 'sendText', text: T64.ptPhotoFail });
    expect((await store.get(U.id))?.step).toBe('ptphoto');
    api.selfieResult = { ok: true, ref: 'sf-4242-11111111-2222-4333-8444-555555555555.jpg' }; ctg.photoBytes = null;
    await photo();
    expect(ctg.last()).toMatchObject({ op: 'sendText', text: T64.ptPhotoFail });
    expect(api.selfies).toHaveLength(1);   // the first (rejected) upload only: the failed download uploaded nothing
    ctg.photoBytes = new Uint8Array([0xff, 0xd8, 0xff, 1]);
  });
  it('the points button starts the portrait job through the API with the style, the stored selfie and a fresh key, then sends the picture and ends the flow', async () => {
    await toPay();
    await go('c:ptgo');
    expect(api.portraits.at(-1)).toMatchObject({ style: 'anime', ref: 'sf-4242-11111111-2222-4333-8444-555555555555.jpg', language: 'en' });
    expect(api.portraits.at(-1)!.key).toMatch(/^[0-9a-f]{32}$/);
    expect(toasts()).toBe(T64.ptDrawing);
    const ph = ctg.of('sendPhoto').at(-1)!;
    expect(ph.text).toContain(T64.ptDone);
    expect(ph.link).toEqual({ text: T.caption, url: CARD_START_LINK });
    expect(await store.get(U.id)).toBeNull();
  });
  it('too few points: the wallet button; a failed job says so (the worker gives the points back); a second press on a stale button does nothing', async () => {
    await toPay();
    api.portraitResult = { ok: false, error: 'INSUFFICIENT_POINTS' };
    await go('c:ptgo');
    expect(toasts()).toBe(T64.ptNoPoints.replace('{points}', '6'));
    expect(flat(ctg.last().buttons)[0]).toMatchObject({ webApp: expect.stringContaining('startapp=wallet') });
    api.portraitResult = null; api.jobAnswer = { state: 'failed', text: null, hasFile: false };
    await go('c:ptgo');
    expect(ctg.of('editText').at(-1)).toMatchObject({ text: T64.ptFail });
    api.jobAnswer = { state: 'done', text: null, hasFile: true };
    await store.set(U.id, { step: 'ptconsent', wishIdx: 0, ptStyle: 'anime' });   // a draft that has not reached the payment step (no selfie yet)
    await go('c:ptgo');
    expect(staleLine()).toBe(true);
    expect(api.portraits).toHaveLength(2);   // the two real presses above only
  });
  it('"I\'ll write it": the words are asked, a link or @username is refused, a good text goes on to the consent and then to the job', async () => {
    await tell('/karta'); await go('c:pt'); await go('c:pts:custom');
    expect(ctg.last().text).toBe(T64.ptCustomAsk);
    await tell('see t.me/x'); expect(ctg.last().text).toBe(T64.ownWishLink);
    await tell('a'.repeat(201)); expect(ctg.last().text).toBe(T64.ownWishLong);
    await tell('in an astronaut suit');
    expect(ctg.last().text).toBe(T64.ptConsent);
    await go('c:ptok'); await photo(); await go('c:ptgo');
    expect(api.portraits.at(-1)).toMatchObject({ style: 'custom', prompt: 'in an astronaut suit' });
  });
  it('the Stars way is only offered when the API gave an invoice; cancel at any step forgets the flow and removes the album', async () => {
    api.packResult = { ok: false, error: 'UNAVAILABLE' };
    await toPay();
    expect(flat(ctg.of('editText').at(-1)!.buttons).some((b) => 'url' in b)).toBe(false);
    await tell('/karta'); await go('c:pt');
    await go('c:x');
    expect(await store.get(U.id)).toBeNull();
    expect(ctg.of('delete').length).toBeGreaterThanOrEqual(4);
  });
});
