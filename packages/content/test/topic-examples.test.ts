import { describe, expect, it } from 'vitest';
import { LANGS, TOPICS, type Lang, type Question } from '../src/schema.ts';
import { loadQuestions } from '../src/seed.ts';
import { TOPIC_EXAMPLE } from '../../shared/src/topic-examples.ts';

// Decision 101: the topic picker shows one example per topic. Each must be a real question of that topic in that language's bank.
const BANKED = TOPICS; // the nine banked topics; mixed and own draw from all of them

/** Every problem with one language's examples against its bank; an empty list means all examples are right. */
function exampleProblems(lang: Lang, examples: Record<string, string | undefined>, bank: readonly Question[]): string[] {
  const problems: string[] = [];
  for (const topic of BANKED) {
    const body = examples[topic];
    if (!body) { problems.push(`${lang} ${topic}: no example`); continue; }
    if (!/[?؟]$/.test(body.trim())) problems.push(`${lang} ${topic}: example is not a question: "${body}"`);
    const hit = bank.find((q) => q.body === body);
    if (!hit) problems.push(`${lang} ${topic}: example is not in the bank: "${body}"`);
    else if (hit.topic !== topic) problems.push(`${lang} ${topic}: example "${body}" is in the bank under ${hit.topic} (${hit.id})`);
  }
  return problems;
}

describe('topic picker examples (decision 101)', () => {
  it.each(LANGS)('%s: every example is a question of its own topic in the bank', (lang) => {
    expect(exampleProblems(lang, TOPIC_EXAMPLE[lang] ?? {}, loadQuestions(lang))).toEqual([]);
  });

  it('negative: a wrong-topic example is reported, a missing one too', () => {
    const bank = loadQuestions('uz');
    const wrong = { ...TOPIC_EXAMPLE.uz, students: bank.find((q) => q.topic === 'sport')!.body };
    expect(exampleProblems('uz', wrong, bank).join('\n')).toMatch(/students: example .* is in the bank under sport/);
    const missing = { ...TOPIC_EXAMPLE.uz, family: undefined };
    expect(exampleProblems('uz', missing, bank)).toContain('uz family: no example');
    expect(exampleProblems('uz', { ...TOPIC_EXAMPLE.uz, sport: 'Bu savol bankda yo‘q?' }, bank).join('\n')).toMatch(/sport: example is not in the bank/);
  });
});
