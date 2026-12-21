import type { ReactNode } from 'react';

/** Idea 45: inside a sentence a person's name is shown in its own colour (and isolated for right-to-left text), so the suffix after it reads as a suffix ("narzullayev.me-ning"). `text` is already translated. */
export function Named({ text, names }: { text: string; names: readonly (string | null | undefined)[] }): ReactNode {
  const list = [...new Set(names.filter((n): n is string => !!n && n.trim().length > 0))].sort((a, b) => b.length - a.length);
  if (list.length === 0) return text;
  const re = new RegExp(`(${list.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gu');
  return text.split(re).map((part, i) => (i % 2 === 1 ? <bdi key={i} className="name-mark">{part}</bdi> : part));
}
