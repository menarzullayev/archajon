import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { BASE, U, msg, setup, uid } from './helpers.js';

const h = setup();
afterAll(() => h.sql.end());
beforeEach(() => { h.tg.sent.length = 0; h.api.members.length = 0; h.api.fail = false; });

const memberUpdate = (status: string, o: { isMember?: boolean; user?: number } = {}) => ({
  update_id: uid(),
  chat_member: {
    chat: { id: -1001, type: 'supergroup', title: 'Friends' }, from: { id: 1, is_bot: false, first_name: 'Admin' }, date: 1,
    old_chat_member: { status: 'left', user: { id: o.user ?? 77, is_bot: false, first_name: 'Z' } },
    new_chat_member: { status, user: { id: o.user ?? 77, is_bot: false, first_name: 'Z' }, ...(o.isMember === undefined ? {} : { is_member: o.isMember }) },
  },
});

describe('/sir (membership confirmation)', () => {
  it('in a group: the bot records the sender as a member and answers with a deep link into a private chat', async () => {
    await h.deliver(msg('/sir', { chat: 'group' }));
    expect(h.api.members).toEqual([{ chatId: -1001, userId: U.id, title: 'g', present: true }]);
    const s = h.tg.sent.at(-1)!;
    expect(s.text).toContain('confirmed');
    expect(s.buttons![0]![0]).toMatchObject({ url: 'https://t.me/archajon_test_bot?start=sir_-1001' });
  });
  it('in a private chat it only explains; nothing is recorded', async () => {
    await h.deliver(msg('/sir'));
    expect(h.api.members).toHaveLength(0);
    expect(h.tg.sent.at(-1)!.text).toContain('group');
  });
  it('if the API is down the user is not told they are confirmed', async () => {
    h.api.fail = true;
    await h.deliver(msg('/sir', { chat: 'group' }));
    expect(h.tg.sent.at(-1)!.text).not.toContain('confirmed');
    // decision 55a: every reply has a button, but never the "open the group's secrets" one (the person is not confirmed)
    const btns = h.tg.sent.at(-1)!.buttons!.flat();
    expect(btns.length).toBeGreaterThanOrEqual(1);
    expect(btns.every((b) => !('url' in b) || !b.url.includes('start=sir_'))).toBe(true);
  });
  it('/start sir_<chat> in private opens the Mini App on that group; a malformed payload is a plain start', async () => {
    await h.deliver(msg('/start sir_-1001'));
    const b = h.tg.sent.at(-1)!.buttons![0]![0] as { webApp: string };
    expect(b.webApp).toBe(`${BASE}/app/?startapp=g_-1001`);
    await h.deliver(msg('/start sir_abc;drop'));
    expect((h.tg.sent.at(-1)!.buttons![0]![0] as { webApp: string }).webApp).toBe(`${BASE}/app/`);
  });
});

describe('chat_member updates', () => {
  it.each([['member', undefined, true], ['administrator', undefined, true], ['creator', undefined, true], ['restricted', true, true], ['restricted', false, false], ['left', undefined, false], ['kicked', undefined, false]] as const)(
    'status %s (is_member=%s) -> present=%s', async (status, isMember, present) => {
      await h.deliver(memberUpdate(status, isMember === undefined ? {} : { isMember }));
      expect(h.api.members).toEqual([{ chatId: -1001, userId: 77, title: 'Friends', present }]);
    });
  it('an API failure never breaks update processing', async () => {
    h.api.fail = true;
    const r = await h.deliver(memberUpdate('member'));
    expect(r.status).toBe(200);
  });
});
