import { isLoadTestUser } from '@archajon/shared';

// decision 90: the export file goes to the person's bot chat. The Telegram Bot API call lives behind this port so tests use a fake.
export interface DocumentPort {
  /** 'sent'; 'blocked' when the person has not started the bot (or blocked it): Telegram answers 403; 'failed' otherwise. `caption` is plain text shown under the file (B4). */
  send(chatId: number, bytes: Uint8Array, filename: string, opts?: { caption?: string; mime?: string }): Promise<'sent' | 'blocked' | 'failed'>;
}

export function telegramDocumentPort(botToken: string, f: typeof fetch = fetch): DocumentPort {
  return {
    async send(chatId, bytes, filename, opts) {
      if (isLoadTestUser(chatId)) return 'blocked';   // a synthetic load-test person has no bot chat
      const form = new FormData();
      form.set('chat_id', String(chatId));
      if (opts?.caption) form.set('caption', opts.caption);
      form.set('document', new Blob([new Uint8Array(bytes)], { type: opts?.mime ?? 'application/json' }), filename);
      const res = await f(`https://api.telegram.org/bot${botToken}/sendDocument`, { method: 'POST', body: form, signal: AbortSignal.timeout(20_000) }).catch(() => null);
      if (!res) return 'failed';
      if (res.ok) return 'sent';
      const j = (await res.json().catch(() => null)) as { error_code?: number } | null;
      return j?.error_code === 403 ? 'blocked' : 'failed';
    },
  };
}
