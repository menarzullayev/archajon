// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiFailure } from '../api/errors.ts';
import { I18nProvider } from '../i18n/index.tsx';
import { ErrorState, InlineError } from './States.tsx';

// decision 84: the error screens say something human; the code never reaches the person (it goes to the console).
const mount = (ui: React.ReactElement) => render(<I18nProvider>{ui}</I18nProvider>);
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

describe('error states without the code', () => {
  it('a server error shows no code and writes the code to the console', () => {
    localStorage.setItem('archajon.lang', 'uz');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { container } = mount(<ErrorState error={new ApiFailure(404, 'NOT_FOUND')} />);
    expect(container.textContent).not.toContain('NOT_FOUND');
    expect(container.textContent).not.toContain('Xato kodi');
    expect(warn).toHaveBeenCalledWith('[miniapp] request failed', 404, 'NOT_FOUND');
  });

  it('InlineError keeps the screen title out of it: one human line and a retry button that works', () => {
    localStorage.setItem('archajon.lang', 'uz');
    const retry = vi.fn();
    mount(<InlineError text="Maktublarni yuklab bo'lmadi. Qayta urinib ko'r." onRetry={retry} />);
    expect(screen.getByRole('alert').textContent).toContain("Maktublarni yuklab bo'lmadi. Qayta urinib ko'r.");
    expect(screen.queryByRole('heading')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Qayta urinish' }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
