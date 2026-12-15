import { createContext, useContext, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { audio } from '../audio/index.tsx';
import { useI18n } from '../i18n/index.tsx';
import { IconButton } from './Button.tsx';
import { OfflineBanner } from './States.tsx';
import { ToastProvider } from './Toast.tsx';
import { MuteToggle, useApplyScheme, type Scheme } from './Toggles.tsx';

/** The per-screen app bar (Stitch): back (when the screen has one) + the screen's title + sound. `Screen` portals its <h1> into `slot`; `Back` sets `setBack`. */
interface Bar { slot: HTMLElement | null; setBack: (to: string | null) => void }
const BarContext = createContext<Bar>({ slot: null, setBack: () => {} });
export const useBar = () => useContext(BarContext);

export function Shell({ telegramScheme }: { telegramScheme: Scheme | null }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const showBar = useLocation().pathname !== '/'; // the splash is full-bleed, no bar
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [back, setBack] = useState<string | null>(null);
  useApplyScheme(telegramScheme);
  return (
    <ToastProvider>
      {/* the first tap anywhere starts the music (browser autoplay rule) */}
      <div className="pt-safe pb-safe mx-auto flex min-h-full max-w-md flex-col" onPointerDownCapture={() => audio.unlock()}>
        <OfflineBanner />
        {showBar && (
          <header className="flex min-h-16 items-center gap-2 px-edge py-2">
            {back && <IconButton icon="back" label={t('uiBack')} onClick={() => navigate(back, { replace: true })} className="shrink-0" />}
            <div ref={setSlot} className="flex min-w-0 flex-1 items-center" />
            <MuteToggle />
          </header>
        )}
        <BarContext.Provider value={{ slot: showBar ? slot : null, setBack }}>
          <main className="flex flex-1 flex-col px-edge pb-6"><Outlet /></main>
        </BarContext.Provider>
      </div>
    </ToastProvider>
  );
}
