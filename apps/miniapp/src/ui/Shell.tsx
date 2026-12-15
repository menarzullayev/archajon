import { Outlet } from 'react-router';
import { audio } from '../audio/index.tsx';
import { OfflineBanner } from './States.tsx';
import { ToastProvider } from './Toast.tsx';
import { LanguageSwitcher, MuteToggle, ThemeToggle, type Scheme } from './Toggles.tsx';

export function Shell({ telegramScheme }: { telegramScheme: Scheme | null }) {
  return (
    <ToastProvider>
      {/* the first tap anywhere starts the music (browser autoplay rule) */}
      <div className="pt-safe pb-safe mx-auto flex min-h-full max-w-md flex-col" onPointerDownCapture={() => audio.unlock()}>
        <OfflineBanner />
        <header className="flex items-center justify-between gap-2 px-edge py-2">
          <LanguageSwitcher />
          <div className="flex gap-2"><ThemeToggle telegramScheme={telegramScheme} /><MuteToggle /></div>
        </header>
        <main className="flex flex-1 flex-col px-edge pb-6"><Outlet /></main>
      </div>
    </ToastProvider>
  );
}
