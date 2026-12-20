// Decision 89: the Mini App's Help page opens the bot with /start paysupport or /start feedback; both reach the same intake as the commands.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { parseKeyRing } from '@archajon/shared';
import { pgSupport } from '../src/support.js';
import { t } from '../src/i18n.js';
import { U, msg, setup } from './helpers.js';

const support = pgSupport(setup().sql, parseKeyRing(JSON.stringify({ current: 1, keys: { 1: randomBytes(32).toString('base64') } })));
const w = setup({ support });
afterAll(async () => { await w.sql.end(); });
beforeEach(async () => { w.tg.sent.length = 0; await w.sql`delete from bot.user_state`; });
const stepOf = async () => (await w.sql`select step from bot.user_state where user_id = ${U.id}`)[0]?.step ?? null;

describe('Help page deep links', () => {
  it('/start paysupport gives the payment intake, the same as /paysupport', async () => {
    await w.deliver(msg('/start paysupport'));
    expect(w.tg.sent.at(-1)!.text).toBe(t('en', 'supportAsk'));
    expect(await stepOf()).toBe('support:payment');
  });
  it('/start feedback gives the general intake, the same as /feedback', async () => {
    await w.deliver(msg('/start feedback'));
    expect(await stepOf()).toBe('support:feedback');
    expect(w.tg.sent.at(-1)!.text).toBe(t('en', 'feedbackAsk'));
  });
  it('the payloads do nothing in a group', async () => {
    await w.deliver(msg('/start paysupport', { chat: 'group' }));
    expect(await stepOf()).toBeNull();
  });
});
