// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadLang } from '@archajon/shared/i18n/lazy';
import { I18nProvider } from '../i18n/index.tsx';
import { treeLife } from '../flows/levels.ts';
import { LevelProgress } from './LevelProgress.tsx';

beforeAll(() => loadLang('en'));
beforeEach(() => localStorage.setItem('archajon.lang', 'en'));
afterEach(cleanup);
const show = (count: number) => render(<I18nProvider><LevelProgress count={count} /></I18nProvider>);

describe('LevelProgress', () => {
  it.each([[0, 3, 'Silver'], [2, 1, 'Silver'], [3, 7, 'Gold'], [9, 1, 'Gold'], [10, 15, 'Diamond'], [24, 1, 'Diamond']])('with %i friends: %i more for %s, bar at the next goal', (count, need, level) => {
    show(count);
    expect(screen.getByText(`${level} stage: ${need} more ${need === 1 ? 'friend' : 'friends'}`)).toBeTruthy();
    expect(screen.getByText({ Silver: /silver sparks/, Gold: /glows with gold/, Diamond: /like a diamond/ }[level as 'Silver'])).toBeTruthy();
    expect(document.querySelector('[aria-current=step]')!.textContent).toBe({ Silver: 'Plain', Gold: 'Silver', Diamond: 'Gold' }[level as 'Silver']);
    const bar = screen.getByRole('progressbar', { name: 'Tree level progress' });
    expect(bar.getAttribute('aria-valuenow')).toBe(String(count));
    expect(bar.getAttribute('aria-valuemax')).toBe(String({ Silver: 3, Gold: 10, Diamond: 25 }[level as 'Silver']));
  });
  it('at the top level there is no bar, only the done message', () => {
    show(25);
    expect(screen.getByText('Top level!')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});

describe('treeLife: how alive the tree looks', () => {
  it('starts at 0, every friend adds life, full from 25 on', () => {
    expect(treeLife(0)).toBe(0);
    for (let n = 0; n < 25; n++) expect(treeLife(n + 1)).toBeGreaterThan(treeLife(n));
    expect(treeLife(25)).toBe(1);
    expect(treeLife(400)).toBe(1);
  });
});
