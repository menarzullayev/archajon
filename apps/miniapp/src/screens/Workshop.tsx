import '../styles/lazy.css';
import {
  Bell, Coins, Crown, Diamond, Gift, Lightning, LockSimple, Moon, Palette, Shapes, Snowflake, Sparkle, Star, MoonStars,
  IconContext, type IconWeight,
} from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LOOKS, LOOK_ALL_ITEM, LOOK_CATEGORIES, isPaidLookTier, type LookCategory, type LookSelection, type LookTier } from '@archajon/shared/looks';
import { LOOK_PRICES } from '@archajon/shared/prices';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { unwrap } from '../api/client.ts';
import { ApiFailure, errorView } from '../api/errors.ts';
import { looksQuery, useMyTree } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import type { paths } from '../api/schema.ts';
import { payInvoice, type PayResult } from '../flows/share.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { ICON_WEIGHTS, iconWeightOf, normalizeLook, normalizeTheme, useLook } from '../look/look.tsx';
import { haptic } from '../telegram/index.ts';
import { sfx } from '../audio/sfx.ts';
import { useBackButton } from '../telegram/useBackButton.ts';
import { Tree } from '../tree/Tree.tsx';
import { Button } from '../ui/Button.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { ShareSheet } from '../ui/ShareSheetLazy.tsx';
import { ErrorState, Skeleton } from '../ui/States.tsx';
import { useToast } from '../ui/Toast.tsx';

type LookPutBody = paths['/v1/me/look']['put']['requestBody']['content']['application/json'];
/** `friends` (idea 50): the friends that open an earned look; null for the others */
type LookItem = { category: LookCategory; id: string; itemId: string; tier: LookTier; stars: number; points: number; owned: boolean; friends?: number | null };

const PAY_MSG: Record<PayResult, Key> = { paid: 'uiPaid', cancelled: 'uiPayCancelled', failed: 'uiPayFailed', pending: 'uiPayPending' };

const TABS: { category: LookCategory; key: Key; icon: typeof Palette }[] = [
  { category: 'theme', key: 'uiWorkshopTabTheme', icon: Palette },
  { category: 'sky', key: 'uiWorkshopTabSky', icon: MoonStars },
  { category: 'star', key: 'uiWorkshopTabStar', icon: Star },
  { category: 'icons', key: 'uiWorkshopTabIcons', icon: Shapes },
];

const LOOK_NAME: Record<LookCategory, Record<string, Key>> = {
  theme: {
    night: 'uiLookThemeNight', glass: 'uiLookThemeGlass', aurora: 'uiLookThemeAurora',
    bento: 'uiLookThemeBento', clay: 'uiLookThemeClay', light: 'uiLookThemeLight',
  },
  sky: {
    aurora: 'uiLookSkyAurora', moon: 'uiLookSkyMoon', realistic: 'uiLookSkyRealistic',
    thin: 'uiLookSkyThin', backlight: 'uiLookSkyBacklight', none: 'uiLookSkyNone',
    silver: 'uiLookSkySilver', gold: 'uiLookSkyGold', diamond: 'uiLookSkyDiamond',
  },
  star: {
    particles: 'uiLookStarParticles', classic: 'uiLookStarClassic', crystal: 'uiLookStarCrystal', beacon: 'uiLookStarBeacon',
    neon: 'uiLookStarNeon', snowflake: 'uiLookStarSnowflake', crescent: 'uiLookStarCrescent',
  },
  icons: {
    duotone: 'uiLookIconsDuotone', line: 'uiLookIconsLine', material: 'uiLookIconsMaterial',
    fluent: 'uiLookIconsFluent', phosphor: 'uiLookIconsPhosphor',
  },
};

const nameOf = (category: LookCategory, id: string): Key => LOOK_NAME[category][id] ?? 'uiLookThemeNight';

const THEME_STYLE: Record<string, CSSProperties> = {
  night: { background: 'linear-gradient(160deg, #0f4a4a, #011414)' },
  glass: { background: 'linear-gradient(135deg, rgba(255,255,255,0.42), rgba(255,255,255,0.08))', borderColor: 'rgba(255,255,255,0.55)' },
  aurora: { background: 'linear-gradient(135deg, #2ee6a8, #7a6cff 55%, #fdbb41)' },
  bento: { background: 'linear-gradient(#234a4a 1px, transparent 1px), linear-gradient(90deg, #234a4a 1px, transparent 1px), #0b1e1e', backgroundSize: '11px 11px, 11px 11px, auto' },
  clay: { background: 'linear-gradient(145deg, #6b4a36, #39261b)', boxShadow: 'inset 3px 3px 6px rgba(255,220,180,0.28), inset -3px -3px 6px rgba(0,0,0,0.45)', borderRadius: '16px' },
  light: { background: 'linear-gradient(135deg, #ffffff, #d3ecec)', borderColor: 'rgba(1,39,39,0.18)' },
};

const SKY_STYLE: Record<string, CSSProperties> = {
  aurora: { background: 'linear-gradient(120deg, #062b2b 0%, #1de9b6 35%, #7a6cff 65%, #fdbb41 100%)' },
  moon: { background: 'radial-gradient(circle at 62% 38%, #f7c14d 0 22%, transparent 23%), linear-gradient(160deg, #0b3040, #03141c)' },
  realistic: { background: 'radial-gradient(circle at 64% 36%, #ddd5c5 0 20%, #8d877d 21%, transparent 22%), linear-gradient(160deg, #162b36, #071218)' },
  thin: { background: 'radial-gradient(circle at 58% 40%, transparent 0 16%, #dfe8ee 17% 20%, transparent 21%), linear-gradient(160deg, #0b2530, #04121a)' },
  silver: { background: 'linear-gradient(120deg, #0a2236 0%, #cfe6ff 38%, #8fb4ff 66%, #a9a3ff 100%)' },
  gold: { background: 'linear-gradient(120deg, #2a1806 0%, #ffd36b 38%, #ff8a3d 68%, #ff6f61 100%)' },
  diamond: { background: 'radial-gradient(circle at 22% 28%, #fff 0 1.5px, transparent 2px), radial-gradient(circle at 74% 20%, #fff 0 1.5px, transparent 2px), linear-gradient(120deg, #071a2e 0%, #8ff6ff 38%, #7a8cff 66%, #ff9be8 100%)' },
  backlight: { background: 'radial-gradient(circle at 50% 42%, #fff2d6 0%, rgba(255,226,160,0.55) 26%, rgba(90,170,170,0.25) 55%, #03141c 85%)' },
  none: { background: 'radial-gradient(circle at 25% 30%, #fff 0 1.5px, transparent 2px), radial-gradient(circle at 68% 22%, #dfeeff 0 1.5px, transparent 2px), radial-gradient(circle at 78% 62%, #fff 0 1.2px, transparent 2px), radial-gradient(circle at 38% 74%, #ffe9c4 0 1.3px, transparent 2px), linear-gradient(160deg, #071c26, #020b10)' },
};

function StarGlyph({ id }: { id: string }) {
  if (id === 'classic') return <Star size={26} aria-hidden />;
  if (id === 'crystal') return <Diamond size={26} aria-hidden />;
  if (id === 'beacon') return <Lightning size={26} aria-hidden />;
  if (id === 'neon') return <Sparkle size={26} aria-hidden />;
  if (id === 'snowflake') return <Snowflake size={26} aria-hidden />;
  if (id === 'crescent') return <Moon size={26} aria-hidden />;
  return <Sparkle size={26} aria-hidden />;
}

/** A small tree silhouette over the theme's own background: the card shows what the tree looks like in that theme. */
function MiniTree() {
  return (
    <svg viewBox="0 0 40 40" aria-hidden className="absolute bottom-1 left-1/2 h-[62%] -translate-x-1/2">
      <polygon points="20,4 30,18 10,18" fill="#1f8a72" />
      <polygon points="20,12 33,28 7,28" fill="#17705e" />
      <rect x="18" y="28" width="4" height="6" fill="#5b3b24" />
      <circle cx="20" cy="2.5" r="1.8" fill="#fdbb41" />
    </svg>
  );
}

/** One preview per card: a theme or sky mini picture, the star glyph, four real icons drawn in the icon set's weight, or the other categories' star. */
function Swatch({ category, id }: { category: LookCategory; id: string }) {
  if (category === 'theme') {
    return <span aria-hidden className="relative block h-[72px] w-full overflow-hidden rounded-2xl border border-white/20" style={THEME_STYLE[id]}>{id !== 'light' && id !== 'glass' ? <MiniTree /> : null}</span>;
  }
  if (category === 'sky') {
    return <span aria-hidden className="block h-[72px] w-full overflow-hidden rounded-2xl border border-white/15" style={SKY_STYLE[id]} />;
  }
  if (category === 'star') {
    return <span aria-hidden className={`grid h-12 w-12 shrink-0 place-items-center rounded-full border border-white/10 bg-[#04201f] ${id === 'neon' ? 'text-[#7cf7ff] drop-shadow-[0_0_6px_#7cf7ff]' : id === 'crystal' ? 'text-[#bff0ff]' : 'text-accent-text'}`}><StarGlyph id={id} /></span>;
  }
  // icon sets: four real icons, each drawn in this set's Phosphor weight (the same mapping the tree uses, look.tsx)
  const weight: IconWeight = ICON_WEIGHTS[id] ? (ICON_WEIGHTS[id] as IconWeight) : 'duotone';
  return (
    <span aria-hidden className="flex h-12 w-full items-center justify-around rounded-2xl border border-white/10 bg-surface-2 text-accent-text">
      <Star size={22} weight={weight} aria-hidden />
      <Snowflake size={22} weight={weight} aria-hidden />
      <Gift size={22} weight={weight} aria-hidden />
      <Bell size={22} weight={weight} aria-hidden />
    </span>
  );
}

/** Archa ustaxonasi (owner decisions 30, 31): the live 3D tree preview on top, the look catalogue and purchase actions below. */
export function Workshop() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { look: applied, applyLook } = useLook();
  const q = useQuery({ ...looksQuery(api) });
  const tree = useMyTree(true);
  // a person without a tree sees the sample tree: it is labelled so nobody mistakes it for their own (owner decision 95)
  const noTree = tree.error instanceof ApiFailure && tree.error.code === 'NOT_FOUND';
  const [tab, setTab] = useState<LookCategory>('theme');
  const [preview, setPreview] = useState<LookSelection | null>(null);
  const [needPoints, setNeedPoints] = useState(false);
  const [sharing, setSharing] = useState(false);

  const data = q.data;
  const serverLook = useMemo(() => (data ? normalizeLook(data.look) : applied), [data, applied]);
  const selection: LookSelection = preview ?? serverLook;
  const selectionRef = useRef(selection); selectionRef.current = selection;
  const appliedRef = useRef(applied); appliedRef.current = applied;

  useBackButton(() => navigate(-1));

  // try-on changes the theme on the live screen at once; leaving the screen restores the saved look
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.lookTheme = normalizeTheme(selection.theme);
    return () => { root.dataset.lookTheme = normalizeTheme(appliedRef.current.theme); };
  }, [selection.theme]);

  const itemOf = (category: LookCategory, id: string): LookItem => {
    const found = data?.items.find((i) => i.category === category && i.id === id);
    if (found) return found;
    const def = LOOKS[category].find((i) => i.id === id);
    const tier: LookTier = def?.tier ?? 'free';
    const price = isPaidLookTier(tier) ? LOOK_PRICES[tier] : { stars: 0, points: 0 };
    return { category, id, itemId: `look_${category}_${id}`, tier, stars: price.stars, points: price.points, owned: tier === 'free', friends: def?.friends ?? null };
  };

  const putLook = async (sel: LookSelection, items: readonly LookItem[]) => {
    const body: LookSelection = { ...appliedRef.current };
    for (const c of LOOK_CATEGORIES) {
      const id = sel[c];
      const it = items.find((i) => i.category === c && i.id === id);
      if (it?.owned) body[c] = id;
    }
    const r = await unwrap(api.PUT('/v1/me/look', { body: body as LookPutBody }));
    const next = normalizeLook(r.look);
    applyLook(next);
    setPreview(next);
    return next;
  };

  const applyMut = useMutation({
    mutationFn: () => putLook(selectionRef.current, data!.items),
    onSuccess: () => { haptic.notify('success'); toast(t('uiLookApplied'), 'success'); },
    onError: (e) => toast(t(errorView(e).body), 'error'),
  });

  const buyPoints = useMutation({
    mutationFn: (itemId: string) => unwrap(api.POST('/v1/looks/buy-with-points', { body: { item: itemId } })),
    onSuccess: async () => {
      haptic.notify('success');
      void qc.invalidateQueries({ queryKey: ['me', 'balance'] });
      const fresh = await q.refetch();
      if (!fresh.data) return;
      try {
        await putLook(selectionRef.current ?? normalizeLook(fresh.data.look), fresh.data.items);
        toast(t('uiLookApplied'), 'success');
      } catch (e) { toast(t(errorView(e).body), 'error'); }
    },
    onError: async (e) => {
      if (e instanceof ApiFailure && e.code === 'INSUFFICIENT_POINTS') { haptic.notify('error'); setNeedPoints(true); return; }
      if (e instanceof ApiFailure && e.code === 'ALREADY_OWNED') {
        const fresh = await q.refetch();
        if (fresh.data) {
          try { await putLook(selectionRef.current ?? normalizeLook(fresh.data.look), fresh.data.items); toast(t('uiLookApplied'), 'success'); return; } catch { /* fall through to the error text */ }
        }
      }
      haptic.notify('error');
      toast(t(errorView(e).body), 'error');
    },
  });

  const buyStars = useMutation({
    mutationFn: async (itemId: string) => {
      const inv = await unwrap(api.POST('/v1/looks/invoice', { body: { item: itemId } }));
      return payInvoice(inv.link);
    },
    onSuccess: async (r) => {
      toast(t(PAY_MSG[r]), r === 'paid' ? 'success' : 'error');
      haptic.notify(r === 'paid' ? 'success' : 'warning');
      if (r === 'paid') sfx.purchase();
      if (r !== 'paid' && r !== 'pending') return;
      const fresh = await q.refetch();
      if (r !== 'paid' || !fresh.data) return;
      try {
        await putLook(selectionRef.current ?? normalizeLook(fresh.data.look), fresh.data.items);
        toast(t('uiLookApplied'), 'success');
      } catch (e) { toast(t(errorView(e).body), 'error'); }
    },
    onError: (e) => { haptic.notify('error'); toast(t(errorView(e).body), 'error'); },
  });

  const mine = tree.data;
  const samples = useMemo(() => t('uiSampleFriends').split(/[,،]/u).map((x) => x.trim()).filter(Boolean).slice(0, 4)
    .map((displayName, slot) => ({ displayName, score: 10 - slot, slot })), [t]);

  if (q.isPending) return <div className="relative -mx-edge -mb-6 flex h-dvh flex-col gap-4 px-edge pt-safe"><Skeleton rows={4} /></div>;
  if (q.error) return <div className="relative -mx-edge -mb-6 flex h-dvh flex-col gap-4 px-edge pt-safe"><ErrorState error={q.error} onRetry={() => void q.refetch()} /></div>;

  const items = data!.items;
  const pro = data!.pro;
  const allOwned = items.length > 0 && items.every((i) => i.owned);
  const friendsNow = data!.friends ?? mine?.guessCount ?? 0;
  const friendsLeft = (it: LookItem): number => Math.max(1, (it.friends ?? 0) - friendsNow);
  const selected = itemOf(tab, selection[tab]);
  const tabLabel = t(TABS.find((x) => x.category === tab)!.key);
  const busy = applyMut.isPending || buyPoints.isPending || buyStars.isPending;

  return (
    <IconContext.Provider value={{ weight: iconWeightOf(selection.icons) }}>
      <div data-name="workshop.screen" className="relative -mx-edge -mb-6 flex h-dvh max-h-dvh flex-col overflow-hidden text-ink">
        <section data-name="workshop.stage" className="workshop-stage relative h-[55%] w-full shrink-0 overflow-hidden">
          <div data-testid="workshop-preview" data-name="workshop.preview" data-preview-theme={selection.theme} data-preview-sky={selection.sky} data-preview-star={selection.star} data-preview-icons={selection.icons} className="absolute inset-0">
            {/* idea 14: a look is tried on the person's own tree, with their own friends in their places; the sample only stands in for a tree that does not exist yet */}
            <Tree ornaments={mine ? mine.ornaments : noTree ? samples : []} growth={mine?.guessCount} owner={mine?.ownerName} fill places={false} intro={0} sky={{ star: selection.star, sky: selection.sky }} />
          </div>
          <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center gap-2 px-edge pt-safe pb-2">
            <h1 data-name="workshop.title" className="m-0 min-w-0 flex-1 truncate font-heading text-h4 leading-tight font-black text-snow [text-shadow:0_2px_10px_rgb(0_0_0/0.35)]">{t('uiWorkshopTitle')}</h1>
          </div>
          {noTree ? (
            <div data-testid="workshop-sample" data-name="workshop.sample-label" className="glass-chip pointer-events-none absolute inset-x-3 bottom-2 z-20 rounded-(--radius-base) px-3 py-2 text-center">
              <p data-name="workshop.sample-title" className="m-0 text-[0.75rem] font-black text-accent-text">{t('uiLookSampleLabel')}</p>
              <p data-name="workshop.sample-hint" className="m-0 text-[0.75rem] leading-tight font-semibold text-ink">{t('uiLookSampleHint')}</p>
            </div>
          ) : mine && mine.ornaments.length > 0 ? (
            <p data-testid="workshop-own" data-name="workshop.own-note" className="glass-chip pointer-events-none absolute inset-x-3 bottom-2 z-20 m-0 rounded-(--radius-base) px-3 py-2 text-center text-[0.75rem] leading-tight font-bold text-ink" data-tree-clear>{t('uiLookFriendsStay')}</p>
          ) : null}
        </section>

        <section data-name="workshop.panel" className="workshop-panel relative z-10 flex min-h-0 flex-1 flex-col justify-start gap-2 px-edge pt-2 pb-safe">
          {pro ? (
            <div data-testid="look-pro-banner" data-name="workshop.pro-banner" className="glass-chip flex shrink-0 items-center justify-center gap-2 rounded-(--radius-base) px-3 py-2 text-[0.8125rem] font-bold text-accent-text">
              <Crown size={18} aria-hidden />{t('uiLookProAll')}
            </div>
          ) : !allOwned ? (
            <div data-testid="look-bundle" data-name="workshop.bundle" className="glass-chip flex shrink-0 items-center gap-2 rounded-(--radius-base) px-2.5 py-1.5">
              <span data-name="workshop.bundle-text" className="min-w-0 flex-1 truncate text-[0.75rem] font-bold">{t('uiLookBundle', { stars: LOOK_PRICES.all.stars, points: LOOK_PRICES.all.points })}</span>
              <button type="button" data-testid="look-bundle-stars" data-name="workshop.bundle-stars-button" disabled={busy} onClick={() => buyStars.mutate(LOOK_ALL_ITEM)}
                aria-label={`${t('uiLookAll')}: ${t('uiLookBuyStars', { stars: LOOK_PRICES.all.stars })}`}
                className="press shrink-0 rounded-full bg-accent px-2.5 py-1 text-[0.75rem] leading-none font-black text-accent-ink disabled:opacity-50">⭐{LOOK_PRICES.all.stars}</button>
              <button type="button" data-testid="look-bundle-points" data-name="workshop.bundle-points-button" disabled={busy} onClick={() => buyPoints.mutate(LOOK_ALL_ITEM)}
                aria-label={`${t('uiLookAll')}: ${t('uiLookBuyPoints', { points: LOOK_PRICES.all.points })}`}
                className="press shrink-0 rounded-full bg-surface-2 px-2.5 py-1 text-[0.75rem] leading-none font-black text-ink disabled:opacity-50">🪙{LOOK_PRICES.all.points}</button>
            </div>
          ) : null}

          <div role="tablist" data-name="workshop.tabs" aria-label={t('uiWorkshopTitle')} className="flex shrink-0 gap-1 rounded-full bg-surface-2 p-1">
            {TABS.map(({ category, key, icon: TabIcon }) => (
              <button key={category} type="button" role="tab" aria-selected={tab === category} data-testid={`workshop-tab-${category}`} data-name={`workshop.${category}-tab`}
                onClick={() => { haptic.select(); setTab(category); }}
                className={`press inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-full px-1 text-[0.75rem] font-bold ${tab === category ? 'bg-accent text-accent-ink' : 'text-muted'}`}>
                <TabIcon size={15} aria-hidden /><span className="min-w-0 truncate">{t(key)}</span>
              </button>
            ))}
          </div>

          <div role="group" aria-label={tabLabel} data-testid={`look-cards-${tab}`} data-name="workshop.cards" className="flex shrink-0 gap-2 overflow-x-auto overflow-y-hidden pb-1">
            {LOOKS[tab].map((def) => {
              const item = itemOf(tab, def.id);
              const chosen = selection[tab] === def.id;
              const badge = item.tier === 'free' ? t('uiLookFree')
                : item.owned ? t('uiLookOwned')
                  : item.tier === 'friends' ? t('uiLookFriendsLeft', { n: friendsLeft(item) })
                  : item.tier === 'rare' ? t('uiLookRarePrice', { stars: item.stars, points: item.points })
                    : t('uiLookPrice', { stars: item.stars, points: item.points });
              return (
                <button key={def.id} type="button" aria-pressed={chosen} data-testid={`look-${tab}-${def.id}`} data-name={`workshop.${tab}-${def.id}-card`}
                  onClick={() => { haptic.select(); setPreview({ ...selection, [tab]: def.id }); }}
                  className={`press relative flex w-[38%] min-w-[104px] max-w-[150px] shrink-0 flex-col items-center gap-1 rounded-(--radius-base) border p-2 text-center ${chosen ? 'border-accent bg-accent/10' : 'border-line bg-surface/80'}`}>
                  <Swatch category={tab} id={def.id} />
                  <span data-name={`workshop.${tab}-${def.id}-name`} className="line-clamp-2 min-h-8 w-full text-[0.75rem] leading-tight font-bold">{t(nameOf(tab, def.id))}</span>
                  <span data-testid={`look-badge-${tab}-${def.id}`} data-name={`workshop.${tab}-${def.id}-badge`} className={`flex items-center justify-center gap-1 text-[10.5px] leading-tight font-bold ${item.tier === 'free' ? 'text-success' : item.owned ? 'text-accent-text' : 'text-ink'}`}>
                    <span className="min-w-0 truncate">{badge}</span>
                    {!item.owned && <span data-testid="look-lock" data-name="workshop.lock-icon" aria-hidden className="inline-flex shrink-0"><LockSimple size={12} aria-hidden /></span>}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex shrink-0 flex-col gap-2">
            {!selected.owned && selected.tier === 'friends' ? (
              <div data-name="workshop.friends-unlock" className="flex flex-col gap-2">
                <p data-testid="look-friends-hint" data-name="workshop.friends-hint" className="m-0 text-center text-sm font-semibold">{t('uiLookFriendsOpen', { n: friendsLeft(selected) })}</p>
                {mine && <Button name="workshop.invite-button" variant="accent" icon="share" data-testid="look-invite" onClick={() => setSharing(true)}>{t('uiShare')}</Button>}
              </div>
            ) : selected.owned ? (
              <Button name="workshop.apply-button" variant="accent" icon="check" data-testid="look-apply" busy={applyMut.isPending} onClick={() => { if (!busy) applyMut.mutate(); }}>{t('uiLookApply')}</Button>
            ) : (
              <div className="flex gap-2">
                <div className="min-w-0 flex-1">
                  <Button name="workshop.buy-stars-button" variant="accent" data-testid="look-buy-stars" busy={buyStars.isPending} className="!min-h-12 !px-2 !text-[12.5px] leading-tight" onClick={() => { if (!busy) buyStars.mutate(selected.itemId); }}>{t('uiLookBuyStars', { stars: selected.stars })}</Button>
                </div>
                <div className="min-w-0 flex-1">
                  <Button name="workshop.buy-points-button" variant="primary" data-testid="look-buy-points" busy={buyPoints.isPending} className="!min-h-12 !px-2 !text-[12.5px] leading-tight" onClick={() => { if (!busy) buyPoints.mutate(selected.itemId); }}>{t('uiLookBuyPoints', { points: selected.points })}</Button>
                </div>
              </div>
            )}
          </div>
        </section>

        {mine && <Sheet name="workshop.share-sheet" open={sharing} onOpenChange={setSharing} title={t('uiShare')}><ShareSheet treeId={mine.id} ownerName={mine.ownerName} title={mine.title} /></Sheet>}
        <Sheet name="workshop.need-points-sheet" open={needPoints} onOpenChange={setNeedPoints} title={t('errInsufficientPoints')} description={t('uiLookNeedPointsHint')}
          footer={<Button name="workshop.wallet-button" variant="accent" icon="star" onClick={() => { setNeedPoints(false); navigate('/wallet'); }}>{t('uiWalletTitle')}</Button>}>
          <div className="flex flex-col items-center gap-2 py-2 text-center">
            <Coins data-name="workshop.need-points-icon" size={44} aria-hidden className="text-accent-text" />
            <p data-name="workshop.need-points-text" className="m-0 font-semibold">{t('errInsufficientPoints')}</p>
          </div>
        </Sheet>
      </div>
    </IconContext.Provider>
  );
}
