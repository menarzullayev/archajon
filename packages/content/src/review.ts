import { LANGS, MIN_PER_TOPIC, TOPICS, type Lang, type Question } from './schema.ts';

export interface Finding {
  lang: Lang;
  kind: 'near-duplicate' | 'length-outlier' | 'topic-balance' | 'option-duplicate' | 'uz-script';
  severity: 'error' | 'warn';
  ids: string[];
  detail: string;
}

export const normalise = (s: string): string =>
  s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

const bigrams = (s: string): Map<string, number> => {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) m.set(s.slice(i, i + 2), (m.get(s.slice(i, i + 2)) ?? 0) + 1);
  return m;
};

/** Sorensen-Dice similarity of character bigrams on normalised text, 0..1. */
export function similarity(a: string, b: string): number {
  const x = bigrams(normalise(a));
  const y = bigrams(normalise(b));
  let inter = 0;
  let nx = 0;
  let ny = 0;
  for (const [k, v] of x) {
    nx += v;
    inter += Math.min(v, y.get(k) ?? 0);
  }
  for (const v of y.values()) ny += v;
  return nx + ny === 0 ? 0 : (2 * inter) / (nx + ny);
}

export const NEAR_DUP_THRESHOLD = 0.8;

export function reviewLang(lang: Lang, qs: Question[]): Finding[] {
  const out: Finding[] = [];
  const add = (f: Omit<Finding, 'lang'>) => out.push({ lang, ...f });

  for (let i = 0; i < qs.length; i++)
    for (let j = i + 1; j < qs.length; j++) {
      const s = similarity(qs[i]!.body, qs[j]!.body);
      if (s >= NEAR_DUP_THRESHOLD)
        add({ kind: 'near-duplicate', severity: 'warn', ids: [qs[i]!.id, qs[j]!.id], detail: `body similarity ${s.toFixed(2)}` });
    }

  const lens = qs.map((q) => q.body.length);
  const mean = lens.reduce((a, b) => a + b, 0) / lens.length;
  const sd = Math.sqrt(lens.reduce((a, b) => a + (b - mean) ** 2, 0) / lens.length);
  for (const q of qs) {
    const z = (q.body.length - mean) / sd;
    if (Math.abs(z) > 2.5 || q.body.length < 15)
      add({ kind: 'length-outlier', severity: 'warn', ids: [q.id], detail: `body ${q.body.length} chars (mean ${mean.toFixed(0)}, z ${z.toFixed(1)})` });
    const long = q.options.filter((o) => o.length > 45);
    if (long.length) add({ kind: 'length-outlier', severity: 'warn', ids: [q.id], detail: `option > 45 chars: ${long.join(' / ')}` });
  }

  for (const t of TOPICS) {
    const n = qs.filter((q) => q.topic === t).length;
    if (n < MIN_PER_TOPIC[lang]) add({ kind: 'topic-balance', severity: 'error', ids: [], detail: `${t}: ${n} < ${MIN_PER_TOPIC[lang]}` });
  }

  const sets = new Map<string, string>();
  for (const q of qs) {
    const norm = q.options.map(normalise);
    if (new Set(norm).size < norm.length) add({ kind: 'option-duplicate', severity: 'error', ids: [q.id], detail: 'options equal after punctuation/case normalisation' });
    const key = [...norm].sort().join('|');
    const prev = sets.get(key);
    if (prev) add({ kind: 'option-duplicate', severity: 'warn', ids: [prev, q.id], detail: 'identical option set' });
    else sets.set(key, q.id);
  }

  if (lang === 'uz')
    for (const q of qs) {
      const text = [q.body, ...q.options].join(' ');
      if (/[\u0400-\u04FF]/.test(text)) add({ kind: 'uz-script', severity: 'error', ids: [q.id], detail: 'Cyrillic letters in Latin text' });
      if (/[ʻʼ‘’`´′]/.test(text)) add({ kind: 'uz-script', severity: 'error', ids: [q.id], detail: 'non-ASCII apostrophe' });
      if (/[öğşç]/i.test(text)) add({ kind: 'uz-script', severity: 'error', ids: [q.id], detail: '2026-alphabet letters (o-umlaut, g-breve, s/c-cedilla) mixed into current Latin' });
    }
  return out;
}

export const reviewAll = (load: (l: Lang) => Question[]): Finding[] => LANGS.flatMap((l) => reviewLang(l, load(l)));
