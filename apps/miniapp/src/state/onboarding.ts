import { useSyncExternalStore } from 'react';
import { store } from './storage.ts';

export type AgeBand = 'u13' | '13' | '16' | '18';
export interface Onboarding { consent: boolean; age: Exclude<AgeBand, 'u13'> | null }
const KEY = 'archajon.onboarding';
const empty: Onboarding = { consent: false, age: null };

let state: Onboarding = read();
const listeners = new Set<() => void>();
function read(): Onboarding {
  try {
    const v = JSON.parse(store.get(KEY) ?? 'null') as Partial<Onboarding> | null;
    return { consent: v?.consent === true, age: v?.age === '13' || v?.age === '16' || v?.age === '18' ? v.age : null };
  } catch { return empty; }
}
export function setOnboarding(patch: Partial<Onboarding>) {
  state = { ...state, ...patch };
  store.set(KEY, JSON.stringify(state));
  listeners.forEach((f) => f());
}
/** Under-13 answers are never stored (the stop screen promises it): this only resets what was stored before. */
export function resetOnboarding() { state = empty; store.del(KEY); listeners.forEach((f) => f()); }
export const useOnboarding = () => useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => state);
/** First run: only the language is asked up front. */
export const nextStep = (_o: Onboarding, langChosen: boolean): '/language' | null => (langChosen ? null : '/language');
/** What a person still owes before the app saves anything for them: asked at "make my tree" and at the first answer sent (onboarding v2, 2026-12-18), never before the first screen. */
export const gateStep = (o: Onboarding): '/consent' | '/age' | null => (!o.consent ? '/consent' : o.age === null ? '/age' : null);
