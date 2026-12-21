// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadLang } from '@archajon/shared/i18n/lazy';
import { I18nProvider, useI18n } from '../i18n/index.tsx';
import { Tree } from './Tree.tsx';

const h = vi.hoisted(() => ({
  scene: { setFriends: vi.fn(), setGrowth: vi.fn(), setRibbon: vi.fn(), setPlaceLabel: vi.fn(), celebrate: vi.fn(), skipIntro: vi.fn(), dispose: vi.fn() },
  createGlowScene: vi.fn(),
}));
vi.mock('./glowScene.ts', () => ({ createGlowScene: h.createGlowScene }));

let i18n: ReturnType<typeof useI18n>;
function Probe() { i18n = useI18n(); return null; }

beforeAll(() => loadLang('ru'));
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('archajon.lang', 'uz');
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never);
  h.createGlowScene.mockReset();
  h.createGlowScene.mockImplementation(() => h.scene);
  Object.values(h.scene).forEach((f) => f.mockClear());
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Tree glow scene wiring', () => {
  it('updates the ribbon and place label on a language switch without recreating the scene', async () => {
    render(<I18nProvider><Tree ornaments={[]} owner="Aziz" /><Probe /></I18nProvider>);
    await waitFor(() => expect(h.createGlowScene).toHaveBeenCalledTimes(1));
    expect(h.createGlowScene).toHaveBeenCalledWith(expect.anything(), [], expect.objectContaining({
      ribbon: 'Sen (Aziz)', placeLabel: "Bo'sh joy: do'stingni chaqir",
    }));

    act(() => i18n.setLang('ru'));
    await waitFor(() => expect(h.scene.setRibbon).toHaveBeenCalledWith('Ты (Aziz)'));
    expect(h.scene.setPlaceLabel).toHaveBeenCalledWith('Пустое место: позови друга');
    expect(h.createGlowScene).toHaveBeenCalledTimes(1);
  });
  it('passes the tier moment to the scene when the owner crosses a tier', async () => {
    const { rerender } = render(<I18nProvider><Tree ornaments={[]} celebrate={null} /></I18nProvider>);
    await waitFor(() => expect(h.createGlowScene).toHaveBeenCalledTimes(1));
    expect(h.scene.celebrate).not.toHaveBeenCalled();
    rerender(<I18nProvider><Tree ornaments={[]} celebrate={15} /></I18nProvider>);
    expect(h.scene.celebrate).toHaveBeenCalledTimes(1);
    expect(h.scene.celebrate).toHaveBeenCalledWith(15);
    rerender(<I18nProvider><Tree ornaments={[]} celebrate={null} /></I18nProvider>);
    rerender(<I18nProvider><Tree ornaments={[]} celebrate={25} /></I18nProvider>);
    expect(h.scene.celebrate).toHaveBeenLastCalledWith(25);
    expect(h.scene.celebrate).toHaveBeenCalledTimes(2);
  });
});
