import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useFeed } from '../../api/hooks.ts';
import { useBoot } from '../../boot.tsx';
import { useOwnAvatar } from '../../ui/ownAvatar.ts';
import { useI18n } from '../../i18n/index.tsx';
import { store } from '../../state/storage.ts';
import { telegramFirstName } from '../../telegram/index.ts';
import { HomeHud } from '../../ui/HudLazy.tsx';
import { BaubleAvatar } from '../../ui/art.tsx';
import { canRunGlow, Tree } from '../../tree/Tree.tsx';
import type { Ornament } from '../../tree/layout.ts';
import { MAX_PLACES, placesFor } from '../../tree/tiers.ts';
import { Button } from '../../ui/Button.tsx';
import { Named } from '../../ui/Named.tsx';
import { Icon } from '../../ui/icons.tsx';
import { countdownParts } from './countdown.ts';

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
const reducedMotion = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let id: number | undefined;
    const tick = () => setNow(Date.now());
    const stop = () => { if (id !== undefined) { window.clearInterval(id); id = undefined; } };
    const start = () => { if (id === undefined && !document.hidden) id = window.setInterval(tick, 1000); };
    const onVisibility = () => { if (document.hidden) stop(); else { tick(); start(); } };
    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => { stop(); document.removeEventListener('visibilitychange', onVisibility); };
  }, []);
  return now;
}

interface FeedEvent { kind: 'tree_created' | 'friends_milestone'; name: string | null; region: string | null; count?: number; at: string }

type RegionKeyFn = (typeof import('../../regions.ts'))['regionKey'];

/** The live feed ("Jonli lenta") of the first screen: one line, rotating every ~4 s with a soft fade; hidden when empty or failed. */
function FeedTicker() {
  const { t } = useI18n();
  const feed = useFeed(true);
  const events: FeedEvent[] = feed.data?.events ?? [];
  const [index, setIndex] = useState(0);
  // the region names live in their own chunk (the Region screen's): the ticker shows the event without the region until they arrive
  const [regionKey, setRegionKey] = useState<RegionKeyFn | null>(null);
  const hasEvents = events.length > 0;
  useEffect(() => {
    if (!hasEvents || regionKey) return undefined;
    let alive = true;
    import('../../regions.ts').then((m) => { if (alive) setRegionKey(() => m.regionKey); }, () => {});
    return () => { alive = false; };
  }, [hasEvents, regionKey]);
  useEffect(() => {
    if (events.length < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % events.length), 4000);
    return () => window.clearInterval(id);
  }, [events.length]);
  if (events.length === 0) return null;
  const i = index % events.length;
  const e = events[i]!;
  const who = e.name ?? t('uiFeedSomeone');
  const rk = e.region && regionKey ? regionKey(e.region) : null;
  const region = rk ? t(rk) : null;
  const text = e.kind === 'friends_milestone'
    ? (region ? t('uiFeedMilestoneFrom', { who, n: e.count ?? 0, region }) : t('uiFeedMilestone', { who, n: e.count ?? 0 }))
    : (region ? t('uiFeedTreeFrom', { who, region }) : t('uiFeedTree', { who }));
  return <p key={i} data-testid="feed-ticker" data-name="night-home.feed-ticker" className="feed-in m-0 min-h-5 w-full truncate text-center text-[0.8125rem] leading-tight font-extrabold text-ink/90">{text}</p>;
}

/** The friend who invited the person through a tree link (owner decision 35): name only when the inviter is public by name. */
function InvitedBanner({ invited, onOpen }: { invited: { name: string | null; treeId: string | null } | null | undefined; onOpen?: ((treeId: string) => void) | undefined }) {
  const { t } = useI18n();
  if (!invited) return null;
  const name = invited.name;
  const treeId = invited.treeId;
  return (
    <div data-testid="invited-banner" data-name="night-home.invited-banner" className="relative z-10 mx-edge mb-2 flex items-center gap-2.5 rounded-[22px] border border-accent/35 bg-bg/60 px-3 py-2 shadow-sheet backdrop-blur-xl">
      <BaubleAvatar regName="night-home.invited-avatar" name={name ?? '?'} size={30} />
      <div className="min-w-0 flex-1">
        <p data-name="night-home.invited-text" className="m-0 text-[0.8125rem] leading-tight font-extrabold">{name ? <Named text={t('uiInvitedBy', { name })} names={[name]} /> : t('uiInvitedByAnon')}</p>
        {treeId && onOpen && (
          <button type="button" data-testid="invited-open" data-name="night-home.invited-open-button" onClick={() => onOpen(treeId)} className="press mt-1 inline-flex min-h-8 items-center rounded-full border border-accent/60 px-3 text-xs font-extrabold text-accent-text">
            {name ? t('uiInvitedOpen', { name }) : t('uiInvitedOpenAnon')}
          </button>
        )}
      </div>
    </div>
  );
}

const SAMPLE_COUNT = 15;
/** The fixed localized sample friends for "How does it look?": 15 names, scores descending. */
function sampleFriends(t: ReturnType<typeof useI18n>['t']): Ornament[] {
  return t('uiSampleFriends').split(/[,،]/u).map((x) => x.trim()).filter(Boolean).slice(0, SAMPLE_COUNT)
    .map((displayName, slot) => ({ displayName, score: 10 - Math.floor(slot / 2), slot }));
}

function Countdown({ now, zone }: { now: number; zone: string | null | undefined }) {
  const { t } = useI18n();
  const p = countdownParts(new Date(now), zone);
  if (p.phase === 'congrats') {
    return <p data-testid="ny-congrats" data-name="night-home.countdown-congrats" role="status" className="m-0 py-1 text-center font-heading text-xl leading-tight font-black text-accent-text [text-shadow:0_0_12px_rgb(253_187_65/0.35)]">{t('uiNyCongrats')}</p>;
  }
  const final = p.phase === 'final';
  const units = final ? (['uiUnitMinutes', 'uiUnitSeconds'] as const) : (['uiUnitDays', 'uiUnitHours', 'uiUnitMinutes', 'uiUnitSeconds'] as const);
  const parts = final ? [p.minutes, p.seconds] : [p.days, p.hours, p.minutes, p.seconds];
  return (
    <div role="timer" data-name="night-home.countdown-timer" aria-label={`${t('uiToNewYear')}: ${parts.map((n, i) => `${n} ${t(units[i]!)}`).join(' ')}`} className="flex w-full flex-col items-center gap-1.5">
      <div aria-hidden className="flex gap-2">
        {parts.map((n, i) => (
          <div key={units[i]} className={`flex flex-col items-center rounded-2xl border px-2 py-1.5 ${final ? 'min-w-20 border-accent/60 bg-accent/10' : 'min-w-15 border-white/15 bg-white/8'}`}>
            <span key={n} className={`tick font-heading leading-none font-black tabular-nums ${final ? 'text-3xl text-accent-text [text-shadow:0_0_12px_rgb(253_187_65/0.35)]' : 'text-xl'}`}>{String(n).padStart(2, '0')}</span>
            <span className={`text-[0.6875rem] font-bold ${final ? 'text-accent-text' : 'text-muted'}`}>{t(units[i]!)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** An <h1> that always stays on one line: the font shrinks from 26 px (never below 15 px) until the text fits the width. */
function OneLine({ className, children, name }: { className: string; children: string; name: string }) {
  const el = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const h = el.current;
    if (!h) return undefined;
    const fit = () => { let px = 26; h.style.fontSize = `${px}px`; while (px > 15 && h.scrollWidth > h.clientWidth) h.style.fontSize = `${--px}px`; };
    fit();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null; // absent only in test DOMs
    ro?.observe(h);
    void document.fonts?.ready.then(fit);   // Nunito may arrive after the first measure
    return () => ro?.disconnect();
  }, [children]);
  return <h1 ref={el} data-name={name} className={`${className} overflow-hidden whitespace-nowrap`}>{children}</h1>;
}

/** "n / 15 friends" over the tree (decision 14): the places grow 15 -> 25 -> 40; past 40 it says the tree is fully dressed. */
export function PlacesCount({ n, at = 'bottom-[8.5rem]', className = '', name }: { n: number; at?: string; className?: string; name: string }) {
  const { t } = useI18n();
  const cap = placesFor(n);
  return <p data-testid="places-count" data-tree-clear data-name={name} className={`pointer-events-none absolute inset-x-0 ${at} z-20 m-0 flex justify-center ${className}`}><span dir="auto" className="rounded-full border border-accent/40 bg-bg/70 px-3 py-1 text-[0.8125rem] font-extrabold backdrop-blur-md">{n >= MAX_PLACES ? t('uiPlacesFull', { n }) : t('uiPlacesCount', { n, cap })}</span></p>;
}

const emoji = (name: string) => `${import.meta.env.BASE_URL}emoji/${name}.webp`;

type TreeProps = Omit<Parameters<typeof Tree>[0], 'fill' | 'frame'>;

/** The night scene of the Archa tab (2026-12-19): the glowing tree drawn from the top of the screen, `top` (texts) over it,
 *  the tree fitted into a band below them (`band` = what floats in it), and `children` (frosted panels) under it.
 *  `fill`: the page is one screen (the band takes the free height and runs 120 px under the panel, so the tree's base sits behind
 *  the frosted glass and the tree gets the most room, variant v3); otherwise the band
 *  has a set height, the page scrolls and the scene ends under the first panel. The sky itself is the Shell's. */
export function NightScene({ name, top, band, tree, fill = false, bandClass = 'h-[clamp(16rem,44vh,26rem)]', testId, onPointerDown, onLongPress, style, children }: { name: string; top: ReactNode; band?: ReactNode; tree: TreeProps; fill?: boolean; bandClass?: string; testId?: string; onPointerDown?: () => void; onLongPress?: (() => void) | undefined; style?: CSSProperties; children: ReactNode }) {
  const [glow] = useState(canRunGlow);
  const wrap = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [lift, setLift] = useState(0);
  // the canvas starts at the top of the screen, so the edges of the glow are never seen; the tree itself fits `area`
  useLayoutEffect(() => { const r = wrap.current?.getBoundingClientRect(); if (r) setLift(Math.max(0, r.top + window.scrollY)); }, []);
  // a long press (600 ms) on the tree opens the workshop; taps on balls/places and drags of the tree are untouched
  const press = useRef<{ x: number; y: number; t: number } | null>(null);
  const cancelPress = () => { if (press.current) { window.clearTimeout(press.current.t); press.current = null; } };
  useEffect(() => () => { if (press.current) window.clearTimeout(press.current.t); }, []);
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    onPointerDown?.();
    if (!onLongPress || e.button !== 0) return;
    const target = e.target as Element | null;
    if (target?.closest('button, a, input, textarea, select, [role="button"], .orn-place, .orn-label')) return;
    cancelPress();
    const x = e.clientX; const y = e.clientY;
    const t = window.setTimeout(() => { press.current = null; onLongPress(); }, 600);
    press.current = { x, y, t };
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (p && (Math.abs(e.clientX - p.x) > 12 || Math.abs(e.clientY - p.y) > 12)) cancelPress();
  };
  const el = <Tree {...tree} fill frame={glow ? area : undefined} />;
  const canvas = glow && <div className="absolute" style={{ top: -lift, bottom: fill ? -16 : -48, left: 'calc(50% - 50vw)', right: 'calc(50% - 50vw)' }}>{el}</div>;
  return (
    <div ref={wrap} data-testid={testId} data-name={name} onPointerDown={down} onPointerMove={move} onPointerUp={cancelPress} onPointerCancel={cancelPress} onPointerLeave={cancelPress} style={style} className={`relative -mx-edge flex flex-col text-ink ${fill ? 'flex-1' : ''}`}>
      {fill && canvas}
      <div className={`relative flex flex-col ${fill ? 'flex-1' : ''}`}>
        {!fill && canvas}
        {top}
        {/* idea 53: on a full-screen scene the band keeps room for the HUD's icon column (about 13.5rem tall) above the panel's 7.5rem overlap,
            so large text makes the page scroll instead of the panel running into the HUD */}
        <div ref={area} className={`pointer-events-none relative z-10 ${fill ? 'min-h-[calc(13.5rem+7.5rem)] flex-1 -mb-30' : bandClass}`}>
          {!glow && el}
          {band}
        </div>
      </div>
      {children}
    </div>
  );
}

/** The first screen of a person without a tree (2026-12-19 decisions): the night scene, the question on top, and one frosted panel
 *  with the live countdown (while the server says the New Year window is on), the gold button and the three promises.
 *  The tree builds itself up (long on the first visit), then greets the person by name; their name is on the gold ribbon under the star
 *  and 15 glass "?" places wait for friends (decisions 11-17): a tap on one explains it and flashes the main button once. */
export function NightHome({ players, days, zone, onCreate, ready = false, invitedBy = null, onOpenInviter, onLongPress, draftAnswered = null }: {  zone?: string | null | undefined; players: number | null | undefined; days: number | null | undefined; onCreate: () => void; ready?: boolean; invitedBy?: { name: string | null; treeId: string | null } | null | undefined; onOpenInviter?: ((treeId: string) => void) | undefined; onLongPress?: () => void; draftAnswered?: number | null | undefined }) {
  const { t } = useI18n();
  const { launch } = useBoot();
  const now = useNow();
  const name = telegramFirstName(launch.initData);
  const own = useOwnAvatar();
  const [intro] = useState(() => (reducedMotion() ? 0 : store.get(INTRO_KEY) ? SHORT_INTRO : FULL_INTRO));
  const [skip, setSkip] = useState(false);
  const [shown, setShown] = useState(false); // the greeting waits for the tree (the 3D chunk can take a moment on a phone)
  const [introDone, setIntroDone] = useState(intro <= 0);
  // if the 3D chunk is slow or never settles, the first screen still finishes its intro (the chip and greeting must not hang)
  useEffect(() => {
    if (shown) return undefined;
    const id = window.setTimeout(() => setShown(true), 1500);
    return () => window.clearTimeout(id);
  }, [shown]);
  const [sample, setSample] = useState(false);
  const [hint, setHint] = useState(0); // a tap on an empty place: the explanation shows and the button flashes (its key restarts both)
  const [hintOn, setHintOn] = useState(false);
  useEffect(() => { if (!hint) return undefined; setHintOn(true); const id = window.setTimeout(() => setHintOn(false), 5000); return () => window.clearTimeout(id); }, [hint]);
  useEffect(() => { store.set(INTRO_KEY, '1'); }, []);
  useEffect(() => {
    if (introDone) return undefined;
    if (skip) { setIntroDone(true); return undefined; }
    if (!shown) return undefined;
    const id = window.setTimeout(() => setIntroDone(true), intro * 1000);
    return () => window.clearTimeout(id);
  }, [shown, skip, intro, introDone]);
  useEffect(() => {
    if (!sample) return undefined;
    const id = window.setTimeout(() => setSample(false), 3000);
    return () => window.clearTimeout(id);
  }, [sample]);
  const sampleOrnaments = sample ? sampleFriends(t) : [];
  const startSample = () => { if (!introDone || sample) return; setSample(true); };
  return (
    <NightScene name="night-home.screen" fill testId="night-home" onPointerDown={() => setSkip(true)} onLongPress={onLongPress} style={{ '--intro': `${skip ? 0 : intro}s` } as CSSProperties}
      tree={{ ornaments: sampleOrnaments, placeholders: !sample, intro, skip, owner: name, onPlace: () => setHint((n) => n + 1), onReady: () => setShown(true) }}
      top={<>
        {/* in full screen the badge sits in Telegram's own top bar, between Close and the menu (owner 2026-12-19); elsewhere it is the first row */}
        <div className="relative z-10 flex items-center justify-center px-24" style={{ marginTop: 'calc(-1 * var(--tg-viewport-content-safe-area-inset-top, 0px))', minHeight: 'max(var(--tg-viewport-content-safe-area-inset-top, 0px), 2.75rem)' }}>
          <span data-name="night-home.badge" className="inline-flex min-h-8 items-center gap-1 rounded-full border border-white/15 bg-white/8 px-2.5 text-[0.8125rem] font-extrabold whitespace-nowrap text-snow backdrop-blur-md">✨ {t('uiHomeBadge', { year: newYear(now).year })}</span>
        </div>
        <OneLine name="night-home.title" className="scene-in pointer-events-none relative z-10 m-0 mt-1 px-edge text-center font-heading leading-tight font-black text-snow">{t('uiHomeHook')}</OneLine>
      </>}
      band={<>
        <HomeHud ready={ready} name={name ?? ''} photo={own.photo} onCreate={onCreate} hasTree={false} />
        {name && shown && hint === 0 && <p aria-live="polite" dir="auto" data-name="night-home.greeting" className="greet absolute inset-x-0 bottom-[10.75rem] m-0 flex justify-center px-16 font-heading text-2xl font-black text-accent-text"><span className="min-w-0 truncate rounded-full bg-bg/70 px-4 py-1 backdrop-blur-md">{t('uiHomeHello', { name })}</span></p>}
        {shown && !hintOn && <PlacesCount name="night-home.places-count" n={sample ? sampleOrnaments.length : 0} className={hint === 0 ? 'places-in' : ''} />}
        {hintOn && <p key={hint} role="status" data-name="night-home.place-hint" className="absolute inset-x-edge bottom-[7.5rem] z-20 m-0 [animation:pop-in_0.3s_ease-out] rounded-2xl border border-accent/50 bg-bg/90 px-3 py-2 text-center text-sm font-bold shadow-sheet backdrop-blur-md">{t('uiPlaceHint')}</p>}
      </>}>
      <InvitedBanner invited={invitedBy} onOpen={onOpenInviter} />
      <section data-name="night-home.panel" className="scene-in glass-panel relative z-10 mx-edge mb-1 flex flex-col items-center gap-2.5 p-3">
        <FeedTicker />
        {days != null && <Countdown now={now} zone={zone} />}
        <button type="button" data-testid="sample-tree" data-name="night-home.sample-button" disabled={!introDone || sample} onPointerDown={(e) => e.stopPropagation()} onClick={startSample}
          className="press inline-flex min-h-9 items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3 text-xs font-extrabold text-ink backdrop-blur-md disabled:cursor-default">
          <Icon name="sparkles" size={15} className="text-accent-text" />{t('uiSampleCta')}
        </button>
        <Button key={hint} name="night-home.create-button" variant="accent" trailing="arrowRight" onClick={onCreate} className={`cta-shine ${hint > 0 ? 'cta-flash' : ''}`}>{draftAnswered == null ? t('uiHomeCreate') : t('uiHomeContinue', { n: draftAnswered, total: 10 })}</Button>
        <ul data-name="night-home.promises" className="m-0 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 p-0 text-[0.8125rem] font-extrabold">
          {([['time', 'uiPromiseTime'], ['anon', 'uiPromiseAnon']] as const).map(([img, k]) => (
            <li key={k} data-name="night-home.promise" className="inline-flex list-none items-center gap-1 whitespace-nowrap">
              <img data-name="night-home.promise-icon" src={emoji(img)} alt="" width={18} height={18} />{t(k)}
            </li>
          ))}
        </ul>
        {players != null && <p data-name="night-home.players" className="m-0 text-sm font-bold text-muted">{t('uiStatPlayers', { n: players.toLocaleString('en-US').replace(/,/g, '\u00a0') })}</p>}
      </section>
    </NightScene>
  );
}
