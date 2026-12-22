import { createContext, useContext, useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { meQuery, useGate } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { audio } from '../audio/index.tsx';
import { useBoot } from '../boot.tsx';
import { useI18n } from '../i18n/index.tsx';
import { applyFullscreen, bindBackButton, isTreeScene, nativeBackAvailable, screenMode, wantsFullscreen } from '../telegram/index.ts';
import { screenOwnsBack } from '../telegram/useBackButton.ts';
import { backTarget } from '../routes.ts';
import { IconButton } from './Button.tsx';
import { Nav, TAB_ROUTES } from './Nav.tsx';
import { GateWall, OfflineBanner } from './States.tsx';
import { ToastProvider } from './Toast.tsx';
import { MusicChip } from './AudioControls.tsx';
import { useApplyScheme } from './scheme.ts';
import { newBuildWaiting } from '../freshBuild.ts';
import { reloadForChunk } from '../lazyChunk.ts';

/** The per-screen app bar (Stitch): the screen's title (+ a back arrow only where Telegram draws none). `Screen` portals its <h1> into `slot`; `Back` sets `setBack`.
 *  `tab`: the screen is one of the five tabs (the tab bar is shown, so a screen's action sits in its content, not pinned). */
interface Bar { slot: HTMLElement | null; setBack: (to: string | null) => void; tab: boolean }
const BarContext = createContext<Bar>({ slot: null, setBack: () => {}, tab: false });
export const useBar = () => useContext(BarContext);

/** One shell for the whole app: the app bar and the tab bar are here once, screens only swap the middle. */
export function Shell() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { boot } = useBoot();
  const treeScene = isTreeScene(pathname);
  const showBar = pathname !== '/' && !treeScene; // the splash, the Archa tab and the making of the tree are full-bleed scenes with their own top row
  const tab = TAB_ROUTES.includes(pathname);
  useEffect(() => { if (boot.status === 'ready') applyFullscreen(wantsFullscreen(screenMode(), pathname)); }, [pathname, boot.status]);
  // a Mini App left open in the background keeps its build: when it comes back to the front and the server has a newer one, it reloads on a tab screen
  const [newBuild, setNewBuild] = useState(false);
  useEffect(() => {
    const check = () => { if (document.visibilityState === 'visible') void newBuildWaiting().then((w) => { if (w) setNewBuild(true); }); };
    document.addEventListener('visibilitychange', check);
    const id = window.setInterval(check, 15 * 60_000);
    return () => { document.removeEventListener('visibilitychange', check); window.clearInterval(id); };
  }, []);
  useEffect(() => { if (newBuild && TAB_ROUTES.includes(pathname)) reloadForChunk(); }, [newBuild, pathname]);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [back, setBack] = useState<string | null>(null);
  const backTo = back ?? backTarget(pathname);
  // decision 88: every inner screen has a Telegram BackButton that goes to its parent; a screen that binds its own back (Back, Create, ...) keeps it.
  // Effects of the children run before the Shell's, so the screen's claim is already in place when this one looks.
  useEffect(() => {
    if (boot.status !== 'ready' || screenOwnsBack()) return undefined;
    const target = backTarget(pathname);
    return bindBackButton(target ? () => navigate(target, { replace: true }) : null);
  }, [pathname, navigate, boot.status]);
  // a person who has not given the terms and an age yet sees one clean screen on the tabs that need them (Home has its own first screen)
  const gated = tab && pathname !== '/home' && boot.status === 'ready';
  const gate = useGate(gated);
  const walled = gated && gate.open === false;   // a disabled query still returns what other screens cached: only look when this route needs the gate
  // idea 46: day or night on the tree scenes, by the person's time zone (/v1/me) unless they chose a look themselves
  const me = useQuery({ ...meQuery(api), enabled: boot.status === 'ready' });
  useApplyScheme(treeScene, me.data?.timezone);
  // look themes style tree scenes (dark hero) and ordinary pages (light palette) differently; the attribute is CSS-only
  useEffect(() => { document.documentElement.dataset.lookScene = treeScene ? 'tree' : 'page'; }, [treeScene]);
  return (
    <ToastProvider>
      {/* the first tap anywhere starts the music, once, if the browser refused it on open (owner decision 103) */}
      <div aria-hidden className="night-sky" />
      <div className="pt-safe pb-safe mx-auto flex min-h-full max-w-md flex-col" onPointerDownCapture={() => audio.gesture()}>
        <OfflineBanner />
        {showBar && (
          <header data-name="shell.app-bar" className="flex min-h-14 items-center gap-2 px-edge py-2">
            {backTo && !nativeBackAvailable() && <IconButton name="shell.back-button" icon="back" label={t('uiBack')} onClick={() => navigate(backTo, { replace: true })} className="shrink-0" />}
            <div ref={setSlot} className="flex min-w-0 flex-1 items-center" />
          </header>
        )}
        <BarContext.Provider value={{ slot: showBar ? slot : null, setBack, tab }}>
          <main className={`flex flex-1 flex-col px-edge ${tab && pathname !== '/home' ? 'pb-[calc(var(--size-tabbar)+1rem)]' : tab ? 'pb-4' : 'pb-6'}`}>{walled ? <GateWall /> : <Outlet />}</main>
        </BarContext.Provider>
        {tab && <Nav />}
      </div>
      <MusicChip />
    </ToastProvider>
  );
}
