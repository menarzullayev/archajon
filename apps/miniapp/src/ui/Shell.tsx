import { Outlet } from 'react-router';
import { audio } from '../audio/index.tsx';
import { OfflineBanner } from './States.tsx';
import { LanguageSwitcher, MuteToggle, ThemeToggle, type Scheme } from './Toggles.tsx';

export function Shell({ telegramScheme }: { telegramScheme: Scheme | null }) {
  return (
    // the first tap anywhere starts the music (browser autoplay rule)
    <div className="pt-safe pb-safe mx-auto flex min-h-full max-w-md flex-col" onPointerDownCapture={() => audio.unlock()}>
      <OfflineBanner />
      <header className="flex items-center justify-between gap-2 px-3 py-2">
        <LanguageSwitcher />
        <div className="flex gap-1"><ThemeToggle telegramScheme={telegramScheme} /><MuteToggle /></div>
      </header>
      <main className="flex flex-1 flex-col px-5 pb-6"><Outlet /></main>
    </div>
  );
}
