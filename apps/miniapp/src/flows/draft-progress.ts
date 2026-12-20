import { useCallback, useEffect, useRef } from 'react';
import { api } from '../api/index.ts';
import { unwrap } from '../api/client.ts';

/** Decision 56: how long the number of answered questions must stay unchanged before it is reported (the answers come one tap at a time). */
export const PROGRESS_DEBOUNCE_MS = 1500;

/**
 * Decision 56: reports how many of the 10 questions are answered while the tree is being created (PUT /v1/me/draft-progress), so the bot's /start can say
 * "N questions left". Only this one number leaves the phone. Debounced; a number the server already has is not sent again; "0, nothing reported yet"
 * is not sent; the last number goes out at once when the screen is left. A failure is ignored (the bot then uses its generic text).
 */
export function useDraftProgress(answered: number): void {
  const sent = useRef<number | null>(null);
  const latest = useRef(answered);
  latest.current = answered;
  const send = useCallback(() => {
    const n = latest.current;
    if (sent.current === n || (sent.current === null && n === 0)) return;
    sent.current = n;
    void unwrap(api.PUT('/v1/me/draft-progress', { body: { answered: n } })).catch(() => { sent.current = null; });
  }, []);
  useEffect(() => {
    const timer = setTimeout(send, PROGRESS_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [answered, send]);
  useEffect(() => send, [send]);
}
