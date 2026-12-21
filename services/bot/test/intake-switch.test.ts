// B6: one open intake per person. /feedback and /paysupport share one slot in bot.user_state: opening one closes the other, and the reply says which one is active now.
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

describe('one open intake at a time (B6)', () => {
  it('opening the other intake closes the first one and says which one is active now', async () => {
    await w.deliver(msg('/feedback'));
    await w.deliver(msg('/paysupport'));
    const text = w.tg.sent.at(-1)!.text;
    expect(text.startsWith(t('en', 'intakeSwitched').replace('{prev}', t('en', 'topicFeedback')).replace('{now}', t('en', 'topicSupport')))).toBe(true);
    expect(text).toContain(t('en', 'supportAsk'));
    expect(await stepOf()).toBe('support:payment');
  });

  it('opening the feedback intake while the payment one is open says the same', async () => {
    await w.deliver(msg('/paysupport'));
    await w.deliver(msg('/feedback'));
    const text = w.tg.sent.at(-1)!.text;
    expect(text).toContain(t('en', 'intakeSwitched').replace('{prev}', t('en', 'topicSupport')).replace('{now}', t('en', 'topicFeedback')));
    expect(text).toContain(t('en', 'feedbackAsk'));
    expect(await stepOf()).toBe('support:feedback');
  });

  it('opening the same intake again shows no switch message', async () => {
    await w.deliver(msg('/feedback'));
    await w.deliver(msg('/feedback'));
    expect(w.tg.sent.at(-1)!.text).toBe(t('en', 'feedbackAsk'));
  });

  it('the first intake of a person says nothing about another one', async () => {
    await w.deliver(msg('/paysupport'));
    expect(w.tg.sent.at(-1)!.text).toBe(t('en', 'supportAsk'));
  });

  it('an intake that expired (30 minutes without a message) is not called open', async () => {
    await w.deliver(msg('/feedback'));
    await w.sql`update bot.user_state set updated_at = now() - interval '31 minutes' where user_id = ${U.id}`;
    await w.deliver(msg('/paysupport'));
    expect(w.tg.sent.at(-1)!.text).toBe(t('en', 'supportAsk'));
  });
});
