// Regression: on prod every schema pool has ONE connection. The outbox claim transaction holds it while the handler queries the same
// schema through the maintenance port, so with shared pools a core pass waited on itself until Postgres killed the idle transaction.
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { createOutboxSources, pumpOutboxes } from '../src/outbox-consumer.js';
import { pgMaintenance } from '../src/scheduler.js';
import { quiet, uid } from './helpers.js';

const one = (u: string) => postgres(u, { max: 1, onnotice: () => {} });
const urls = { core: inject('coreUrl'), ledger: inject('ledgerUrl'), bot: inject('botUrl'), analytics: inject('analyticsUrl') };
const admin = quiet(inject('adminUrl'), 2);
const jobs = quiet(inject('jobsUrl'), 2);
const port = pgMaintenance(urls, jobs, one);
const outbox = createOutboxSources(urls, jobs, one);
afterAll(async () => { await port.close(); await outbox.close(); await admin.end(); await jobs.end(); });

const within = <T>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(`still waiting after ${ms} ms`)), ms))]);

describe('outbox consumer with one-connection pools (the prod setting)', () => {
  it('a core query from the handler does not wait for the claim transaction', async () => {
    const core = outbox.sources('core')!;
    await expect(within(core.tx(async () => port.query('core', 'select 1 as n')), 5_000)).resolves.toEqual([{ n: 1 }]);
  });

  it('a core event is handled and acked in one pass', async () => {
    const u = uid();
    await admin`insert into core.users(id, first_name) values (${u}, 'Pool')`;
    const [t] = await admin<{ id: string }[]>`insert into core.trees(owner_id, title, topic) values (${u}, 'Pool', 'friends') returning id`;
    const [e] = await admin<{ id: string }[]>`insert into core.outbox(topic, payload) values ('tree.created.v1', ${admin.json({ treeId: t!.id, ownerId: u })}) returning id`;
    const r = await within(pumpOutboxes({ port, log: () => {}, sources: (s) => (s === 'core' ? outbox.sources(s) : null) }), 20_000);
    expect([r.failed, r.deadLettered]).toEqual([0, 0]);
    const left = await admin`select 1 from core.outbox o where o.id = ${e!.id} and not exists (select 1 from core.outbox_deliveries d where d.outbox_id = o.id)`;
    expect(left).toHaveLength(0);
  });
});
