import type { Transformer } from 'grammy';
import { isLoadTestId } from '@archajon/shared';

// Load test on prod (owner, 2026-12-21): a Bot API call addressed to a synthetic load-test person (chat_id or user_id in the reserved
// range, or a synthetic group chat) is answered locally with { ok: true, result: true } and never leaves the server.
export const loadTestGuard: Transformer = async (prev, method, payload, signal) => {
  const p = (payload ?? {}) as { chat_id?: unknown; user_id?: unknown; from_chat_id?: unknown };
  if (isLoadTestId(p.chat_id) || isLoadTestId(p.user_id) || isLoadTestId(p.from_chat_id)) return { ok: true, result: true } as never;
  return prev(method, payload, signal);
};

/** The same rule for the raw calls that bypass grammY (rawCall). */
export const isLoadTestParams = (params: Record<string, unknown>): boolean => isLoadTestId(params['chat_id']) || isLoadTestId(params['user_id']) || isLoadTestId(params['from_chat_id']);
