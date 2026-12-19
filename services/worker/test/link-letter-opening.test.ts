// Letters by link (migration 0046): the schedule handler core.notify_opened_link_letters runs every minute and queues the opening-day pushes.
import { afterAll, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { HANDLERS, type HandlerCtx } from '../src/scheduler.js';
import { mediaDir, quiet, realPort, uid } from './helpers.js';

const admin = quiet(inject('adminUrl'), 5);
const jobs = quiet(inject('jobsUrl'), 3);
const port = realPort({ core: inject('coreUrl') }, jobs);
afterAll(async () => { await port.close(); await admin.end(); await jobs.end(); });

describe('core.notify_opened_link_letters', () => {
  it('the handler queues the pushes of a letter whose date passed, logs counts only, and a second run queues nothing; the schedule exists', async () => {
    const a = uid(), b = uid();
    await admin`insert into core.users(id, first_name) values (${a}, 'A'), (${b}, 'B')`;
    await admin`insert into core.link_letters(code, author_id, body, recipient_id, claimed_at, opens_at) values ('AAAAAAAAAAAAAAAA', ${a}, 'Yangi yil muborak, do''st', ${b}, now() - interval '1 day', now() - interval '1 minute')`;
    const logs: string[] = [];
    const c: HandlerCtx = { port, sql: jobs, mediaDir: mediaDir(), log: (m) => logs.push(m) };
    const run = () => (HANDLERS['core.notify_opened_link_letters'] as { run: (c: HandlerCtx) => Promise<unknown> }).run(c);
    expect(Number(await run())).toBeGreaterThanOrEqual(1);
    const kinds = await admin`select user_id, payload->>'role' as role from core.notifications where kind = 'link_letter_opened' and user_id in (${a}, ${b}) order by user_id`;
    expect(kinds.map((r) => [Number(r.user_id), r.role])).toEqual([[a, 'author'], [b, 'recipient']].sort((x, y) => Number(x[0]) - Number(y[0])));
    expect(logs.join(' ')).toMatch(/link letters opened: \d+/);
    expect(logs.join(' ')).not.toContain(String(a));
    await run();
    expect(await admin`select 1 from core.notifications where kind = 'link_letter_opened' and user_id in (${a}, ${b})`).toHaveLength(2);
    expect((await admin`select cron from jobs.schedules where name = 'core.notify_opened_link_letters'`)[0]!.cron).toBe('* * * * *');
  });
});
