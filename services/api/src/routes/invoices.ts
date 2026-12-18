import type { Hono } from 'hono';
import { z } from 'zod';
import { ApiError } from '../errors.ts';
import { parseBody, type AppEnv, type Deps } from '../http.ts';
import { LANGS } from '@archajon/shared';
import { LedgerError } from '../ledger-client.ts';

export const InvoiceBody = z.strictObject({ itemId: z.string().regex(/^[a-z0-9_]{2,40}$/), treeId: z.string().uuid().optional() });

// what the ledger says -> what the Mini App sees
const MAP: Record<string, [ApiError['status'], string]> = {
  UNKNOWN_ITEM: [404, 'UNKNOWN_ITEM'], GIFT_TARGET_REQUIRED: [422, 'GIFT_TARGET_REQUIRED'], GIFT_TO_SELF: [422, 'GIFT_TO_SELF'], LETTER_TARGET_REQUIRED: [422, 'LETTER_TARGET_REQUIRED'],
  TOO_MANY_OPEN_INVOICES: [429, 'TOO_MANY_OPEN_INVOICES'], TELEGRAM_INVOICE_FAILED: [502, 'PAYMENT_UNAVAILABLE'],
};

/** Buying: the Mini App asks for an invoice link and opens it with Telegram.WebApp.openInvoice. The price is decided by the ledger. */
export function registerInvoices(app: Hono<AppEnv>, { sql, ledger }: Deps): void {
  app.post('/v1/invoices', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, InvoiceBody);
    const [me] = await sql<{ language_code: string }[]>`select language_code from core.users where id = ${uid}`;
    const lang = (LANGS as readonly string[]).includes(me?.language_code ?? '') ? (me!.language_code as (typeof LANGS)[number]) : 'uz';
    let ownerId: number | undefined;
    if (b.treeId) {
      // a gift goes to the owner of a live tree; the ledger never reads core, so the API tells it who that is
      const [t] = await sql<{ owner_id: number }[]>`select owner_id from core.trees where id = ${b.treeId} and deleted_at is null`;
      if (!t) throw new ApiError(404, 'NOT_FOUND');
      if (t.owner_id === uid) throw new ApiError(422, 'GIFT_TO_SELF');
      ownerId = t.owner_id;
    }
    try {
      const inv = await ledger.createInvoice({ userId: uid, itemId: b.itemId, lang, ...(b.treeId ? { treeId: b.treeId } : {}), ...(ownerId ? { ownerId } : {}) });
      return c.json({ invoiceId: inv.invoiceId, link: inv.link, stars: inv.stars, expiresAt: inv.expiresAt }, 201);
    } catch (e) { if (e instanceof ApiError) throw e;
      if (e instanceof LedgerError) { const m = MAP[e.code]; throw new ApiError(m?.[0] ?? 502, m?.[1] ?? 'PAYMENT_UNAVAILABLE'); }
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');   // the ledger is down or answered garbage: the cause stays in the logs of the ledger
    }
  });
}
