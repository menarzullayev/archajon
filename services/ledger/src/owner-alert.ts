/** Decision 47: the ledger's way to tell the owner something (the grouped error summary). Plain sendMessage; the URL holds the token, so no error ever carries the original message. */
export function telegramOwnerAlert(botToken: string, ownerChatId: number, doFetch: typeof fetch = fetch): (text: string) => Promise<void> {
  return async (text) => {
    const res = await doFetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: ownerChatId, text: `⚠️ Archajon: ${text}`.slice(0, 1000) }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => { throw new Error('telegram request failed'); });
    if (!res.ok) throw new Error(`owner alert failed (HTTP ${res.status})`);
  };
}
