import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useBoot } from '../../boot.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { store } from '../../state/storage.ts';
import { telegramFirstName } from '../../telegram/index.ts';
import { canRunGlow, Tree } from '../../tree/Tree.tsx';
import { Button } from '../../ui/Button.tsx';
import { MuteToggle } from '../../ui/Toggles.tsx';

const TZ_OFFSET = 5 * 3600e3; // the New Year is counted in Tashkent time (UTC+5, no daylight saving)
/** The next New Year midnight in Tashkent, as epoch ms, and that year. */
export function newYear(now: number): { at: number; year: number } {
  const year = new Date(now + TZ_OFFSET).getUTCFullYear() + 1;
  return { at: Date.UTC(year, 0, 1) - TZ_OFFSET, year };
}
/** Whole days, hours, minutes, seconds left (never negative). */
export function splitLeft(ms: number): [number, number, number, number] {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 86400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60];
}

const INTRO_KEY = 'archajon.introSeen';
/** First visit: the full build-up; later visits: a short one (2026-12-19 decision 9). */
const FULL_INTRO = 2.2;
const SHORT_INTRO = 0.6;

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(id); }, []);
  return now;
}

function Countdown({ now }: { now: number }) {
  const { t } = useI18n();
  const parts = splitLeft(newYear(now).at - now);
  const units = ['uiUnitDays', 'uiUnitHours', 'uiUnitMinutes', 'uiUnitSeconds'] as const;
  return (
    <div role="timer" aria-label={`${t('uiToNewYear')}: ${parts.map((n, i) => `${n} ${t(units[i]!)}`).join(' ')}`} className="flex w-full flex-col items-center gap-1.5">
      <p className="m-0 text-xs font-extrabold tracking-wider text-muted uppercase">{t('uiToNewYear')}</p>
      <div aria-hidden dir="ltr" className="flex gap-2">
        {parts.map((n, i) => (
          <div key={units[i]} className="flex min-w-15 flex-col items-center rounded-2xl border border-white/15 bg-white/8 px-2 py-1.5">
            <span key={n} className="tick font-heading text-2xl leading-none font-black tabular-nums">{String(n).padStart(2, '0')}</span>
            <span className="text-[11px] font-bold text-muted">{t(units[i]!)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const emoji = (name: string) => `${import.meta.env.BASE_URL}emoji/${name}.webp`;

/** The first screen of a person without a tree (2026-12-19 decisions): a full-screen night scene with the glowing tree,
 *  the question on top, and one frosted panel with the live countdown (while the server says the New Year window is on), the gold button and the three promises.
 *  The tree builds itself up (long on the first visit), then greets the person by name and hangs their own bauble. */
export function NightHome({ players, days, onCreate }: { players: number | null | undefined; days: number | null | undefined; onCreate: () => void }) {
  const { t } = useI18n();
  const { launch } = useBoot();
  const now = useNow();
  const name = telegramFirstName(launch.initData);
  const [intro] = useState(() => (store.get(INTRO_KEY) ? SHORT_INTRO : FULL_INTRO));
  const [skip, setSkip] = useState(false);
  const [glow] = useState(canRunGlow);
  const [shown, setShown] = useState(false); // the greeting waits for the tree (the 3D chunk can take a moment on a phone)
  const wrap = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [lift, setLift] = useState(0);
  useEffect(() => { store.set(INTRO_KEY, '1'); }, []);
  // the glowing scene is drawn from the top of the screen down to the tab bar, so the edges of its glow are never seen; the tree fits `area`
  useLayoutEffect(() => { const r = wrap.current?.getBoundingClientRect(); if (r) setLift(Math.max(0, r.top + window.scrollY)); }, []);
  const tree = <Tree ornaments={[]} placeholders fill intro={intro} skip={skip} labels={name ? [name] : []} frame={glow ? area : undefined} onReady={() => setShown(true)} />;
  return (
    <div ref={wrap} data-testid="night-home" onPointerDown={() => setSkip(true)} className="relative -mx-edge flex flex-1 flex-col text-ink" style={{ '--intro': `${skip ? 0 : intro}s` } as CSSProperties}>
      <div aria-hidden className="night-sky" />
      {glow && <div className="absolute inset-x-0" style={{ top: -lift, bottom: -16 }}>{tree}</div>}
      <div className="relative z-10 flex items-center justify-between gap-2 px-edge pt-2">
        <span className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3 text-sm font-extrabold backdrop-blur-md">✨ {t('uiHomeBadge', { year: newYear(now).year })}</span>
        <MuteToggle />
      </div>
      <h1 className="scene-in pointer-events-none relative z-10 m-0 mt-3 px-edge text-center font-heading text-[28px] leading-tight font-black text-balance">{t('uiHomeHook')}</h1>
      <div ref={area} className="pointer-events-none relative z-10 min-h-40 flex-1">
        {!glow && tree}
        {name && shown && <p aria-live="polite" className="greet absolute inset-x-0 bottom-3 m-0 text-center font-heading text-2xl font-black text-accent-text">{t('uiHomeHello', { name })}</p>}
      </div>
      <section className="scene-in relative z-10 mx-edge mb-2 flex flex-col items-center gap-3 rounded-[28px] border border-white/15 bg-bg/60 p-4 shadow-sheet backdrop-blur-xl">
        {days != null && <Countdown now={now} />}
        <Button variant="accent" trailing="arrowRight" onClick={onCreate} className="cta-shine">{t('uiHomeCreate')}</Button>
        <ul className="m-0 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 p-0 text-[13px] font-extrabold">
          {([['time', 'uiPromiseTime'], ['free', 'uiPromiseFree'], ['anon', 'uiPromiseAnon']] as const).map(([img, k]) => (
            <li key={k} className="inline-flex list-none items-center gap-1 whitespace-nowrap">
              <img src={emoji(img)} alt="" width={18} height={18} />{t(k)}
            </li>
          ))}
        </ul>
        {players != null && <p className="m-0 text-sm font-bold text-muted">{t('uiStatPlayers', { n: players.toLocaleString('en-US').replace(/,/g, '\u00a0') })}</p>}
      </section>
    </div>
  );
}
