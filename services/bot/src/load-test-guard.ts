import type { Transformer } from 'grammy';
import { isLoadTestUser } from '@archajon/shared';

// Load test on prod (owner, 2026-12-21): a Bot API call addressed to a synthetic load-test person (chat_id or user_id in the reserved
// range) is answered locally with { ok: true, result: true } and never leaves the server.
export const loadTestGuard: Transformer = async (prev, method, payload, signal) => {
  const p = (payload ?? {}) as { chat_id?: unknown; user_id?: unknown };
  if (isLoadTestUser(p.chat_id) || isLoadTestUser(p.user_id)) return { ok: true, result: true } as never;
  return prev(method, payload, signal);
};

/** The same rule for the raw calls that bypass grammY (rawCall). */
export const isLoadTestParams = (params: Record<string, unknown>): boolean => isLoadTestUser(params['chat_id']) || isLoadTestUser(params['user_id']);
