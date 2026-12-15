import { cleanup } from '@testing-library/react';
import { afterEach, expect } from 'vitest';

// the four DOM matchers the tests use (instead of a jest-dom dependency)
const el = (x: unknown) => x as HTMLElement;
expect.extend({
  toBeInTheDocument: (x) => ({ pass: !!x && el(x).isConnected, message: () => 'expected the element to be in the document' }),
  toBeDisabled: (x) => ({ pass: (el(x) as HTMLButtonElement).disabled === true, message: () => 'expected the element to be disabled' }),
  toBeEnabled: (x) => ({ pass: (el(x) as HTMLButtonElement).disabled === false, message: () => 'expected the element to be enabled' }),
  toHaveTextContent: (x, t: string) => ({ pass: (el(x).textContent ?? '').includes(t), message: () => `expected "${el(x).textContent}" to contain "${t}"` }),
});
afterEach(() => { cleanup(); if (typeof localStorage !== 'undefined') { localStorage.clear(); sessionStorage.clear(); } });
declare module 'vitest' {
  interface Assertion { toBeInTheDocument(): void; toBeDisabled(): void; toBeEnabled(): void; toHaveTextContent(t: string): void }
}
