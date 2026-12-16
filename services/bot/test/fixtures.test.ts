import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { setup, uid } from './helpers.js';
import { t } from '../src/i18n.js';

const DIR = join(import.meta.dirname, 'fixtures/telegram');
const load = (name: string) => JSON.parse(readFileSync(join(DIR, name), 'utf8')) as Record<string, any>;
const h = setup();
afterAll(() => h.sql.end());

const TREE = '3f2b8c1e-5a47-4d0e-9b6a-1c2d3e4f5a6b';
const ME = 777000111;
const PACK_PAYLOAD = '{"v":1,"kind":"points_pack","itemId":"pack_10","userId":777000111}';
const lastText = () => h.tg.sent.at(-1)?.text;
const lastButton = () => (h.tg.sent.at(-1)?.buttons?.[0]?.[0] ?? {}) as Record<string, unknown>;

interface Case {
  file: string;
  /** a path inside the update that the bot must read; the drift test renames it and expects the effect to disappear */
  drift: string;
  prepare?: () => void;
  /** true when the bot understood the sample */
  understood: () => boolean;
}

const cases: Case[] = [
  { file: 'start.json', drift: 'message.entities', understood: () => !!lastText()?.includes(t('en', 'startPitch')) && typeof lastButton()['webApp'] === 'string' },
  { file: 'start-deeplink-tree.json', drift: 'message.text', prepare: () => h.api.byId.set(TREE, { treeId: TREE, title: null, guessCount: 0, ownerId: 1 }),
    understood: () => String(lastButton()['webApp']).endsWith(`?startapp=tree_${TREE}`) },
  { file: 'start-deeplink-sir.json', drift: 'message.text', understood: () => String(lastButton()['webApp']).endsWith('?startapp=g_-1001234567890') },
  { file: 'message-text.json', drift: 'message.text', understood: () => lastText() === t('en', 'unknown') },
  { file: 'pre_checkout_query.json', drift: 'pre_checkout_query.invoice_payload',
    understood: () => h.ledger.preCalls.length === 1 && JSON.stringify(h.ledger.preCalls[0]) === JSON.stringify({ userId: ME, invoicePayload: PACK_PAYLOAD, totalAmount: 35, currency: 'XTR' }) && h.tg.preCheckout[0]?.id === '5201841131977204' && h.tg.preCheckout[0].ok },
  { file: 'pre_checkout_query-inv.json', drift: 'pre_checkout_query.total_amount',
    understood: () => h.ledger.preCalls[0]?.invoicePayload === 'inv:7b1f4c2e-0a55-4e9a-8d3c-5f6a7b8c9d0e' && h.ledger.preCalls[0].totalAmount === 35 },
  { file: 'successful_payment.json', drift: 'message.successful_payment.telegram_payment_charge_id',
    understood: () => JSON.stringify(h.ledger.paidCalls[0]) === JSON.stringify({ userId: ME, telegramChargeId: 'stxn_fixture_0001', providerChargeId: 'prov_fixture_0001', invoicePayload: PACK_PAYLOAD, totalAmount: 35 }) && lastText() === t('en', 'paidThanks') },
  { file: 'successful_payment-subscription.json', drift: 'message.successful_payment.subscription_expiration_date',
    understood: () => h.ledger.paidCalls[0]?.subscriptionExpirationDate === 1768600000 && h.ledger.paidCalls[0].isRecurring === true && h.ledger.paidCalls[0].totalAmount === 59 },
  { file: 'chat_member.json', drift: 'chat_member.new_chat_member',
    understood: () => JSON.stringify(h.api.members) === JSON.stringify([{ chatId: -1001234567890, userId: ME, title: 'Friends', present: true }]) },
  { file: 'inline_query.json', drift: 'inline_query.id', understood: () => h.tg.inline.length === 1 && h.tg.inline[0]!.id === '1234567890123456789' && h.tg.inline[0]!.results[0]!.id === 'create' },
  { file: 'callback_query-lang.json', drift: 'callback_query.data',
    understood: () => h.tg.callbacks[0]?.id === '4382098111223344' && h.tg.callbacks[0].text === t('ru', 'langSet') },
];

function renamePath(update: Record<string, any>, path: string): Record<string, any> {
  const copy = structuredClone(update);
  const keys = path.split('.');
  const last = keys.pop()!;
  let node: any = copy;
  for (const k of keys) node = node[k];
  if (!(last in node)) throw new Error(`fixture has no ${path}`);
  node[`${last}_renamed`] = node[last];
  delete node[last];
  return copy;
}

beforeEach(() => {
  h.tg.sent.length = 0; h.tg.preCheckout.length = 0; h.tg.inline.length = 0; h.tg.callbacks.length = 0;
  h.ledger.paidCalls.length = 0; h.ledger.preCalls.length = 0; h.api.members.length = 0; h.api.byId.clear(); h.api.trees.clear();
});

describe('recorded Telegram update samples (test/fixtures/telegram)', () => {
  it('every fixture file has an expectation, and every expectation has a file', () => {
    const files = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
    expect(files).toEqual(cases.map((c) => c.file).sort());
  });

  it.each(cases.map((c) => [c.file, c] as const))('%s: the sample is understood and reaches the expected port call', async (_n, c) => {
    c.prepare?.();
    const r = await h.deliver({ ...load(c.file), update_id: uid() });
    expect(r.status).toBe(200);
    expect(c.understood()).toBe(true);
  });

  it.each(cases.map((c) => [c.file, c] as const))('%s: if the field the bot reads moves or is renamed, the sample is no longer understood (the test notices)', async (_n, c) => {
    c.prepare?.();
    await h.deliver({ ...renamePath(load(c.file), c.drift), update_id: uid() });
    expect(c.understood()).toBe(false);
  });

  it('the samples contain no bot token, no webhook secret and no phone number', () => {
    for (const f of readdirSync(DIR).filter((n) => n.endsWith('.json'))) {
      const raw = readFileSync(join(DIR, f), 'utf8');
      expect(raw, f).not.toMatch(/\d{6,}:[A-Za-z0-9_-]{30,}/);
      expect(raw, f).not.toMatch(/whsecret|pathsecret|secret_token|phone_number/);
    }
  });
});
