import type postgres from 'postgres';

/** Decision 94: the AI kinds this worker can serve, decided from its own provider keys. greeting_video renders on this machine (Remotion), so it needs no key. */
export const AI_KINDS = ['poem', 'ai_image', 'ai_video', 'greeting_video'] as const;
export type AiKind = (typeof AI_KINDS)[number];

export interface ProviderKeys {
  LLM_PROVIDER?: 'openai' | 'gemini' | 'anthropic' | undefined;
  OPENAI_API_KEY?: string | undefined;
  GEMINI_API_KEY?: string | undefined;
  ANTHROPIC_API_KEY?: string | undefined;
}

/** The same choice as main.ts: the poem uses the language model of LLM_PROVIDER, the picture the OpenAI image model, the video the Gemini video model. */
export function availability(env: ProviderKeys): Record<AiKind, boolean> {
  const llmKey = env.LLM_PROVIDER === 'gemini' ? env.GEMINI_API_KEY : env.LLM_PROVIDER === 'anthropic' ? env.ANTHROPIC_API_KEY : env.OPENAI_API_KEY;
  return { poem: Boolean(llmKey), ai_image: Boolean(env.OPENAI_API_KEY), ai_video: Boolean(env.GEMINI_API_KEY), greeting_video: true };
}

/** Writes the report (one row per kind). Called once at start-up: a key added later takes effect with the next worker start. */
export async function reportAvailability(sql: postgres.Sql, report: Record<AiKind, boolean>): Promise<void> {
  for (const kind of AI_KINDS) {
    await sql`insert into jobs.kind_availability(kind, available) values (${kind}, ${report[kind]})
              on conflict (kind) do update set available = excluded.available, reported_at = now()`;
  }
}
