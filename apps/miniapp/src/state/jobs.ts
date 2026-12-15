import { store } from './storage.ts';

// The API has no "list my jobs" route (API-GAPS.md #16), so the app remembers the ids of jobs it started and asks the API for each one.
const KEY = 'archajon.jobs';
const MAX = 20;
export const savedJobs = (): string[] => {
  try { const v: unknown = JSON.parse(store.get(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, MAX) : []; } catch { return []; }
};
export const rememberJob = (id: string) => store.set(KEY, JSON.stringify([id, ...savedJobs().filter((x) => x !== id)].slice(0, MAX)));
