import '../styles/lazy.css';
import { Radio } from './Radio.tsx';
import * as Switch from '@radix-ui/react-switch';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Bell, EnvelopeSimple, GearSix, Gift, GlobeHemisphereWest, Lightning, ListChecks, Megaphone, MusicNotes, MusicNotesMinus, SpeakerHigh, SpeakerSlash, Star, TreeEvergreen, Trophy, type Icon as Glyph } from '@phosphor-icons/react';
import { LANG_NAMES, LANGS, loadLang, type Key, type Lang } from '@archajon/shared/i18n/lazy';
import { api } from '../api/index.ts';
import { unwrap } from '../api/client.ts';
import { inboxQuery, useBalance, useDaily, useInbox } from '../api/hooks.ts';
import { audio, sfx, useMuted, useSfxMuted } from '../audio/index.tsx';
import { useI18n } from '../i18n/index.tsx';
import { translate } from '../i18n/translate.ts';
import { haptic } from '../telegram/index.ts';
import { BaubleAvatar } from './art.tsx';
import { Button } from './Button.tsx';
import { LangFlag } from './LangFlag.tsx';
import { useToast } from './Toast.tsx';
import { ChoiceRow } from './Option.tsx';
import { Sheet } from './Sheet.tsx';
import { MusicPanel } from './AudioControls.tsx';
import { markAllRead, markItemRead, timeAgo } from './inboxModel.ts';

// The buttons of the home screen (owner decisions 18-23, 2026-12-19): two columns over the top of the tree.
// Left: sound effects, music (a tune picker), language (a quick sheet). Right: profile photo + points (profile / wallet), notifications,
// tasks, settings. They are always there; before the person has a tree (no terms yet) the sheets lead to "make my tree".

type Inbox = Awaited<ReturnType<ReturnType<typeof inboxQuery>['queryFn']>>;
type Item = Inbox['items'][number];

// idea 53: the HUD's round icon buttons and their gaps stay in px: large text grows the text, not the icon column beside the tree
function Round({ name, label, onClick, badge, dot, children, testId }: { name: string; label: string; onClick: () => void; badge?: number | undefined; dot?: boolean; children: ReactNode; testId?: string }) {
  return (
    // the name is real (screen-reader-only) text, not aria-label: axe's label-content-name-mismatch flagged the visible badge digit against an aria-label
    <button type="button" title={label} data-testid={testId} data-name={name} onClick={() => { sfx.tap(); haptic.select(); onClick(); }}
      className="press glass-chip relative grid h-[44px] w-[44px] place-items-center rounded-full text-ink">
      {children}
      <span className="sr-only">{badge ? `${label} (${badge})` : label}</span>
      {dot ? <span data-name="hud.inbox-reward-dot" aria-hidden className="absolute -bottom-0.5 -end-0.5 h-3 w-3 rounded-full bg-accent ring-2 ring-bg" /> : null}
      {badge ? <span aria-hidden className="absolute -top-1 -end-1 grid h-[18px] min-w-[18px] place-items-center rounded-full border-2 border-bg bg-danger px-1 text-[10.5px] leading-none font-black text-white">{badge >= 9 ? '9+' : badge}</span> : null}
    </button>
  );
}
const G = ({ icon: I }: { icon: Glyph }) => <I size={24} aria-hidden />;

/** Counts from the last shown value to the new one (the points change after a reward). */
function useCountUp(value: number): [number, boolean] {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    const a = from.current; from.current = value;
    if (a === value) return undefined;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setShown(value); return undefined; }
    setFlash(true);
    const t0 = performance.now(); let raf = 0;
    const step = (now: number) => { const k = Math.min((now - t0) / 700, 1); setShown(Math.round(a + (value - a) * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(step); else setFlash(false); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return [shown, flash];
}

const KIND: Record<Item['kind'], { icon: Glyph; to: string }> = {
  gift_ready: { icon: Gift, to: '/tasks' }, task_ready: { icon: ListChecks, to: '/tasks' }, friend_guessed: { icon: Star, to: '/home' },
  new_letter: { icon: EnvelopeSimple, to: '/letters' }, tier_up: { icon: TreeEvergreen, to: '/home' }, rank_up: { icon: Trophy, to: '/board' }, news: { icon: Megaphone, to: '/home' },
};
function itemText(i: Item, t: (k: Key, v?: Record<string, string | number>) => string): string {
  switch (i.kind) {
    case 'friend_guessed': return t('uiInboxFriend', { name: i.name ?? '', score: i.score ?? 0, total: i.total ?? 10 });
    case 'new_letter': return t('uiInboxLetter');
    case 'tier_up': return t('uiInboxTier', { n: i.value ?? 0 });
    case 'rank_up': return t('uiInboxRank', { n: i.value ?? 0 });
    case 'gift_ready': return t('uiInboxGift', { n: i.value ?? 0 });
    case 'task_ready': return t('uiInboxTasks', { n: i.value ?? 0 });
    default: return i.title ?? '';
  }
}

type Open = null | 'inbox' | 'music' | 'lang' | 'needTree' | 'firstTask';

/** `ready`: the person passed the gate (their data can be read). `onCreate`: start making the tree (the new person's way forward). */
/** `hasTree` (decision 98): a person past the gate without a tree is told what the bell will show once they have one, with the button to make it. */
export function HomeHud({ ready, name, photo, onCreate, hasTree = true }: { ready: boolean; name: string; photo: string | null; onCreate: () => void; hasTree?: boolean }) {
  const { t, lang, setLang } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const sfxMuted = useSfxMuted();
  const musicMuted = useMuted();
  const balance = useBalance(ready);
  const daily = useDaily(ready);
  const inbox = useInbox(ready);
  const [open, setOpen] = useState<Open>(null);
  const [points, flash] = useCountUp(balance.data?.balance ?? 0);
  const [photoOk, setPhotoOk] = useState(!!photo);
  // Decision 105: a tap marks that item at once (the server confirms); the sheet's "mark all" marks everything; closing the sheet marks nothing.
  const inboxKey = ['inbox'] as const;
  const settle = { onSettled: () => qc.invalidateQueries({ queryKey: inboxKey }) };
  const markOne = useMutation({
    mutationFn: (id: string) => unwrap(api.POST('/v1/me/notifications/{id}/read', { params: { path: { id } } })),
    onMutate: async (id: string) => { await qc.cancelQueries({ queryKey: inboxKey }); const prev = qc.getQueryData<Inbox>(inboxKey); if (prev) qc.setQueryData<Inbox>(inboxKey, markItemRead(prev, id)); return { prev }; },
    onError: (_e, _id, ctx) => { if (ctx?.prev) qc.setQueryData(inboxKey, ctx.prev); },
    ...settle,
  });
  const markAll = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/me/notifications/read')),
    onMutate: async () => { await qc.cancelQueries({ queryKey: inboxKey }); const prev = qc.getQueryData<Inbox>(inboxKey); if (prev) qc.setQueryData<Inbox>(inboxKey, markAllRead(prev)); return { prev }; },
    onError: (_e, _v, ctx) => { if (ctx?.prev) qc.setQueryData(inboxKey, ctx.prev); },
    ...settle,
  });
  const syncLang = useMutation({ mutationFn: (languageCode: Lang) => unwrap(api.PUT('/v1/me', { body: { languageCode } })), onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }) });
  const tasksReady = ready ? (daily.data?.tasks.filter((x) => x.state === 'claimable').length ?? 0) + (daily.data?.gift.claimable ? 1 : 0) : 1;
  const unread = ready ? inbox.data?.unread ?? 0 : 0;
  const go = (to: string) => { setOpen(null); navigate(to); };
  const items = inbox.data?.items ?? [];
  const rewardWaiting = items.some((i) => i.actionStatus === 'pending');

  return (
    <>
      <div data-testid="hud-left" data-tree-clear className="pointer-events-auto absolute top-2 start-edge z-20 flex flex-col gap-[8px]">
        <Round name="hud.sfx-button" label={t('uiSfxLabel')} testId="hud-sfx" onClick={() => { sfx.toggle(); toast(t(sfx.isMuted() ? 'uiSfxOff' : 'uiSfxOn')); }}><G icon={sfxMuted ? SpeakerSlash : SpeakerHigh} /></Round>
        <Round name="hud.music-button" label={t('uiMusicLabel')} testId="hud-music" onClick={() => setOpen('music')}><G icon={musicMuted ? MusicNotesMinus : MusicNotes} /></Round>
        <Round name="hud.lang-button" label={`${lang.toUpperCase()} · ${t('uiLanguage')}`} testId="hud-lang" onClick={() => setOpen('lang')}><span aria-hidden className="font-heading text-[0.8125rem] font-black">{lang.toUpperCase()}</span></Round>
      </div>
      <div data-testid="hud-right" data-tree-clear className="pointer-events-auto absolute top-2 end-edge z-20 flex flex-col items-end gap-[8px]">
        <div className="glass-chip flex h-11 items-center rounded-full p-1">
          <button type="button" aria-label={t('uiProfileHubTitle')} data-testid="hud-profile" data-name="hud.profile-button" onClick={() => { sfx.tap(); ready ? go('/profile') : setOpen('needTree'); }} className="press rounded-full">
            {photo && photoOk ? <img data-name="hud.profile-photo" src={photo} alt="" width={34} height={34} onError={() => setPhotoOk(false)} className="h-[34px] w-[34px] rounded-full object-cover" /> : <BaubleAvatar regName="hud.profile-avatar" name={name} size={34} />}
          </button>
          <button type="button" aria-label={`${t('uiWalletTitle')}: ${points}`} data-testid="hud-wallet" data-name="hud.wallet-button" onClick={() => { sfx.tap(); ready ? go('/wallet') : setOpen('needTree'); }}
            className={`press flex h-9 items-center gap-1 rounded-full px-2 font-heading text-[0.9375rem] font-black tabular-nums ${flash ? 'text-accent-text' : ''}`}>
            <Lightning size={18} aria-hidden className="text-accent-text" />{points}
          </button>
        </div>
        <Round name="hud.inbox-button" label={t('uiInboxTitle')} testId="hud-inbox" badge={unread} dot={rewardWaiting} onClick={() => setOpen('inbox')}><G icon={Bell} /></Round>
        <Round name="hud.tasks-button" label={t('uiTasksTitle')} testId="hud-tasks" badge={tasksReady} onClick={() => (ready ? navigate('/tasks') : setOpen('firstTask'))}><G icon={ListChecks} /></Round>
        <Round name="hud.settings-button" label={t('uiSettingsTitle')} testId="hud-settings" onClick={() => navigate('/settings')}><G icon={GearSix} /></Round>
      </div>

      <Sheet name="hud.inbox-sheet" open={open === 'inbox'} onOpenChange={(o) => { if (!o) setOpen(null); }} title={t('uiInboxTitle')}>
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <Bell size={44} aria-hidden className="text-accent-text" />
            <p data-name="hud.inbox-empty" className="m-0 text-muted">{t(!ready ? 'uiInboxEmptyNew' : hasTree ? 'uiInboxEmpty' : 'uiInboxNoTree')}</p>
            {(!ready || !hasTree) && <Button name="hud.inbox-create-button" variant="accent" trailing="arrowRight" onClick={() => { setOpen(null); onCreate(); }}>{t('uiHomeCreate')}</Button>}
          </div>
        ) : (
          <>
            {unread > 0 && (
              <button type="button" data-name="hud.inbox-mark-all" onClick={() => markAll.mutate()} className="press self-end font-semibold text-accent-text">{t('uiInboxMarkAll')}</button>
            )}
            <ul data-testid="inbox-list" data-name="hud.inbox-list" className="m-0 flex flex-col gap-2 p-0">
              {items.map((i) => { const k = KIND[i.kind]; return (
                <li key={i.id} className="list-none">
                  <button type="button" data-name="hud.inbox-item" onClick={() => { if (!i.read) markOne.mutate(i.id); go(i.kind === 'news' && i.link ? i.link : k.to); }}
                    className="press flex min-h-14 w-full items-center gap-3 rounded-(--radius-base) bg-surface px-3 py-2 text-start">
                    <k.icon size={26} aria-hidden className="shrink-0 text-accent-text" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{itemText(i, t)}</span>
                      {i.actionStatus === 'pending' && <span data-name="hud.inbox-reward-action" className="mt-0.5 block text-sm font-bold text-accent-text">{t('uiInboxClaim', { n: i.value ?? 0 })}</span>}
                      {i.actionStatus === 'completed' && <span className="mt-0.5 block text-sm text-muted">{t('uiInboxClaimed')}</span>}
                      {i.actionStatus === 'expired' && <span className="mt-0.5 block text-sm text-muted">{t('uiInboxExpired')}</span>}
                    </span>
                    <span className="shrink-0 text-xs text-muted">{timeAgo(i.at, Date.now(), t)}</span>
                    {!i.read && <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full bg-danger" />}
                  </button>
                </li>
              ); })}
            </ul>
          </>
        )}
      </Sheet>

      <Sheet name="hud.music-sheet" open={open === 'music'} onOpenChange={(o) => { if (!o) setOpen(null); }} title={t('uiMusicLabel')}>
        <div className="flex min-h-14 items-center gap-3 rounded-(--radius-base) bg-surface px-4">
          <MusicNotes size={24} aria-hidden className="text-accent-text" />
          <label htmlFor="hud-music-on" data-name="hud.music-label" className="min-w-0 flex-1 font-semibold">{t('uiMusicLabel')}</label>
          <Switch.Root id="hud-music-on" data-name="hud.music-switch" checked={!musicMuted} onCheckedChange={() => { audio.toggle(); haptic.select(); }} className="press relative h-8 w-14 shrink-0 rounded-full bg-primary data-[state=checked]:bg-accent"><Switch.Thumb className="block h-6 w-6 translate-x-1 rtl:-translate-x-1 rounded-full bg-ink transition-transform data-[state=checked]:translate-x-7 rtl:data-[state=checked]:-translate-x-7 data-[state=checked]:bg-accent-ink" /></Switch.Root>
        </div>
        <MusicPanel prefix="hud" />
      </Sheet>

      <Sheet name="hud.lang-sheet" open={open === 'lang'} onOpenChange={(o) => { if (!o) setOpen(null); }} title={t('uiLanguage')}>
        <Radio.Root value={lang} onValueChange={(v) => { setLang(v as Lang); haptic.select(); void loadLang(v as Lang).then(() => toast(translate(v as Lang, 'uiLangChanged', { lang: LANG_NAMES[v as Lang] }))).catch(() => undefined); /* the new dictionary may still be loading */ if (ready) syncLang.mutate(v as Lang); setOpen(null); }} aria-label={t('uiLanguage')} className="grid grid-cols-2 gap-2">
          {LANGS.map((l) => <ChoiceRow key={l} name={`hud.lang-${l}`} value={l} compact leading={<LangFlag lang={l} />} className={l === LANGS[LANGS.length - 1] && LANGS.length % 2 === 1 ? 'col-span-2' : undefined}>{LANG_NAMES[l]}</ChoiceRow>)}
        </Radio.Root>
      </Sheet>

      <Sheet name="hud.need-tree-sheet" open={open === 'needTree' || open === 'firstTask'} onOpenChange={(o) => { if (!o) setOpen(null); }} title={t(open === 'firstTask' ? 'uiTasksTitle' : 'uiProfileHubTitle')}>
        <div className="flex flex-col items-center gap-3 py-2 text-center">
          <TreeEvergreen size={44} aria-hidden className="text-accent-text" />
          <p data-name="hud.need-tree-text" className="m-0 font-semibold">{t(open === 'firstTask' ? 'uiFirstTaskTitle' : 'uiNeedTreeFirst')}</p>
          <Button name="hud.need-tree-create-button" variant="accent" trailing="arrowRight" onClick={() => { setOpen(null); onCreate(); }}>{t('uiHomeCreate')}</Button>
        </div>
      </Sheet>
    </>
  );
}
