// @vitest-environment jsdom
import * as Radio from '@radix-ui/react-radio-group';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { LANGS, LANG_NAMES } from '@archajon/shared/i18n/lazy';
import { ChoiceRow } from './Option.tsx';

afterEach(cleanup);

describe('ChoiceRow compact', () => {
  it('keeps every language name on one line with the check badge out of the flex flow', () => {
    render(
      <Radio.Root value="uz" onValueChange={() => {}} aria-label="Language" className="grid grid-cols-2 gap-2">
        {LANGS.map((l) => <ChoiceRow key={l} value={l} compact leading={<span aria-hidden className="h-10 w-10 shrink-0" />}>{LANG_NAMES[l]}</ChoiceRow>)}
      </Radio.Root>,
    );
    const rows = screen.getAllByRole('radio');
    expect(rows).toHaveLength(LANGS.length);
    rows.forEach((_, i) => {
      const label = screen.getByText(LANG_NAMES[LANGS[i]!]);
      expect(label.className).toContain('whitespace-nowrap');
      expect(label.className).not.toContain('truncate');
    });
    const checked = rows[LANGS.indexOf('uz')]!;
    expect(checked.getAttribute('data-state')).toBe('checked');
    expect(checked.className).toContain('relative');
    expect(checked.className).toContain('data-[state=checked]:border-accent');
    const badge = checked.querySelector('svg')!.parentElement!;
    expect(badge.getAttribute('aria-hidden')).toBe('true');
    expect(badge.className).toContain('absolute');
    expect(badge.className).toContain('end-1');
    expect(badge.className).toContain('top-1');
  });

  it('leaves non-compact rows as they were', () => {
    render(
      <Radio.Root value="a" onValueChange={() => {}} aria-label="Options">
        <ChoiceRow value="a">Alpha</ChoiceRow>
      </Radio.Root>,
    );
    const row = screen.getByRole('radio');
    expect(row.className).not.toContain('relative');
    expect(row.className).toContain('gap-3');
    expect(row.className).toContain('px-4');
    const label = screen.getByText('Alpha');
    expect(label.className).toContain('flex-wrap');
    expect(label.className).not.toContain('whitespace-nowrap');
    const badge = row.querySelector('svg')!.parentElement!;
    expect(badge.className).toBe('text-accent-text');
  });
});
