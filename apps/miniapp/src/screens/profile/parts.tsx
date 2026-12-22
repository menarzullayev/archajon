import * as Dialog from '@radix-ui/react-dialog';
import { Radio } from '../../ui/Radio.tsx';
import * as Switch from '@radix-ui/react-switch';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CaretRight, CheckCircle, EnvelopeSimple, Timer, EyeSlash, MusicNotes, ShareNetwork, SpeakerHigh, type Icon as PhosphorIcon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { unwrap } from '../../api/client.ts';
import { useMe } from '../../api/hooks.ts';
import { api } from '../../api/index.ts';
import { audio, sfx, useMuted, useSfxMuted } from '../../audio/index.tsx';
import { MusicPanel } from '../../ui/AudioControls.tsx';
import { store } from '../../state/storage.ts';
import { pickScheme, THEME_KEY } from '../../ui/scheme.ts';
import { readTextSize, setTextSize, type TextSize } from '../../ui/textSize.ts';
import { useI18n } from '../../i18n/index.tsx';
import { nativeButtonAvailable, nativeButtonChosen, setNativeButtonChosen } from '../../telegram/bottomButton.ts';
import { applyFullscreen, fullscreenAvailable, haptic, screenMode, setScreenMode, wantsFullscreen, type ScreenMode } from '../../telegram/index.ts';
import { Icon, type IconName } from '../../ui/icons.tsx';
import { useToast } from '../../ui/Toast.tsx';

/** One row of the grouped sections before the owner's decision 36 (Stitch 53/54/55/56): min 56 px, divider above all but the first. Kept for the Blocked page. */
export const ROW = 'press flex min-h-row w-full items-center gap-3 px-4 py-3 text-start font-semibold';
/** One row of a glass section (Tungi sehr, owner decision 36): 56 px min, the label leads, the value and the chevron trail. */
export const GLASS_ROW = 'press flex min-h-row w-full items-center gap-3 px-4 py-3 text-start font-semibold';
/** A pick of a single-choice glass section: the picked one shows a gold check and a faint gold wash. */
const CHOICE = 'press flex min-h-row w-full items-center gap-3 px-4 py-3 text-start data-[state=checked]:bg-accent/10';

/** Rounded card whose rows are separated by dividers (the pre-decision-36 section, still used by the Blocked page). */
export function Group({ label, children, name }: { label?: string; children: ReactNode; name: string }) {
  return (
    <section aria-label={label} data-name={name} className="flex flex-col divide-y divide-line overflow-hidden rounded-(--radius-base) bg-surface shadow-card">
      {children}
    </section>
  );
}

/** A grouped glass section: one frosted panel, rows divided by thin lines; it fades in gently (reduced motion: at once). */
export function GlassGroup({ label, children, name }: { label?: string; children: ReactNode; name: string }) {
  return (
    <section aria-label={label} data-name={name} className="glass-panel page-in flex flex-col divide-y divide-line overflow-hidden">
      {children}
    </section>
  );
}

/** The head of a glass row: a round gold disc with a Phosphor duotone icon (a coral disc for a destructive row). */
export function RowIcon({ icon: Glyph, danger = false }: { icon: PhosphorIcon; danger?: boolean }) {
  return (
    <span aria-hidden className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${danger ? 'bg-danger/15 text-danger' : 'gold-disc text-accent-text'}`}>
      <Glyph size={24} weight="duotone" />
    </span>
  );
}

/** A row that navigates to another screen; `value` is the current setting shown at the end. `highlight` gives the row a gold wash;
 *  `danger` is the destructive row: a red outline on the glass, never gold. */
export function NavRow({ name, icon, label, value, onClick, danger = false, highlight = false }: { name: string; icon: PhosphorIcon; label: string; value?: string; onClick: () => void; danger?: boolean; highlight?: boolean }) {
  return (
    <button type="button" data-name={name} onClick={onClick} className={danger ? `${GLASS_ROW} glass-danger rounded-(--radius-base) text-danger` : `${GLASS_ROW} ${highlight ? 'bg-accent/10' : ''}`}>
      <RowIcon icon={icon} danger={danger} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {value && <span className="shrink-0 text-sm text-muted">{value}</span>}
      <CaretRight aria-hidden size={20} className="shrink-0 text-muted rtl:-scale-x-100" />
    </button>
  );
}

/** Sound and music on/off, a real switch with its label (sound lives on this device). */
const SWITCH = 'press relative h-8 w-14 shrink-0 rounded-full bg-primary data-[state=checked]:bg-accent';
const THUMB = 'block h-6 w-6 translate-x-1 rtl:-translate-x-1 rounded-full bg-ink transition-transform data-[state=checked]:translate-x-7 rtl:data-[state=checked]:-translate-x-7 data-[state=checked]:bg-accent-ink';
/** The music and the sound effects, two switches (owner decision 19). */
export function SoundRow() {
  const { t } = useI18n();
  const muted = useMuted();
  const fxMuted = useSfxMuted();
  return (
    <>
      <div className={GLASS_ROW}>
        <RowIcon icon={MusicNotes} />
        <label htmlFor="music" data-name="sound.music-label" className="min-w-0 flex-1 truncate">{t('uiMusicLabel')}</label>
        <Switch.Root id="music" data-name="sound.music-switch" checked={!muted} onCheckedChange={() => { audio.toggle(); haptic.select(); }} className={SWITCH}><Switch.Thumb className={THUMB} /></Switch.Root>
      </div>
      <div className={GLASS_ROW}>
        <RowIcon icon={SpeakerHigh} />
        <label htmlFor="sound" data-name="sound.sfx-label" className="min-w-0 flex-1 truncate">{t('uiSfxLabel')}</label>
        <Switch.Root id="sound" data-name="sound.sfx-switch" checked={!fxMuted} onCheckedChange={() => { sfx.toggle(); haptic.select(); }} className={SWITCH}><Switch.Thumb className={THUMB} /></Switch.Root>
      </div>
      <MusicPanel prefix="sound" />
    </>
  );
}

type MeData = NonNullable<ReturnType<typeof useMe>['data']>;
/** Owner decision 54: "my photo is not shown on other people's trees". On = every ball of mine shows the name letter. Saved on the account (PUT /v1/me);
 *  the switch flips at once and goes back (with a toast) when the save fails. */
export function HidePhotoRow() {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const me = useMe(true);
  const set = useMutation({
    mutationFn: (hidePhoto: boolean) => unwrap(api.PUT('/v1/me', { body: { hidePhoto } })),
    onMutate: async (hidePhoto) => {
      await qc.cancelQueries({ queryKey: ['me'], exact: true });
      const prev = qc.getQueryData<MeData>(['me']);
      qc.setQueryData<MeData>(['me'], (m) => (m ? { ...m, hidePhoto } : m));
      return { prev };
    },
    onError: (_e, _v, ctx) => { qc.setQueryData(['me'], ctx?.prev); toast(t('uiErrorTitle'), 'error'); },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['trees'] }),   // the trees on screen ask again: the ball may have lost (or got back) its photo
    onSettled: () => qc.invalidateQueries({ queryKey: ['me'], exact: true }),
  });
  return (
    <div data-name="settings.hide-photo-row" className={GLASS_ROW}>
      <RowIcon icon={EyeSlash} />
      <div className="min-w-0 flex-1">
        <label htmlFor="hide-photo" data-name="settings.hide-photo-label" className="block">{t('uiHidePhotoTitle')}</label>
        <p data-name="settings.hide-photo-hint" className="m-0 text-sm font-normal text-muted">{t('uiHidePhotoHint')}</p>
      </div>
      <Switch.Root id="hide-photo" data-name="settings.hide-photo-switch" disabled={!me.data} checked={me.data?.hidePhoto ?? false} onCheckedChange={(v) => { haptic.select(); set.mutate(v); }} className={SWITCH}><Switch.Thumb className={THUMB} /></Switch.Root>
    </div>
  );
}

type FriendMode = 'each' | 'digest' | 'off';
type Prefs = { friendAnswers: boolean; friendMode: FriendMode; letters: boolean; reminders: boolean };
const FRIEND_MODE_LABEL = { each: 'uiFriendModeEach', digest: 'uiFriendModeDigest', off: 'uiScreenModeOff' } as const;   // the same "O'chiq" as the full-screen setting (the first bundle is at its size budget)
/** Decision 98: "Bot xabarlari" — the two push switches (friend answers, new letters). Stored on the server (notify_guess, notify_letters); the bot checks them before it sends. The in-app inbox is not affected. */
export function BotMessagesRows() {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const prefs = useQuery({ queryKey: ['me', 'notification-prefs'] as const, queryFn: () => unwrap(api.GET('/v1/me/notification-prefs')), retry: false });
  const set = useMutation({
    mutationFn: (body: { friendMode: FriendMode } | { letters: boolean } | { reminders: boolean }) => unwrap(api.PUT('/v1/me/notification-prefs', { body })),
    onMutate: async (body) => {
      await qc.cancelQueries({ queryKey: ['me', 'notification-prefs'], exact: true });
      const prev = qc.getQueryData<Prefs>(['me', 'notification-prefs']);
      qc.setQueryData<Prefs>(['me', 'notification-prefs'], (p) => (p ? { ...p, ...body, ...('friendMode' in body ? { friendAnswers: body.friendMode !== 'off' } : {}) } : p));
      return { prev };
    },
    onError: (_e, _v, ctx) => { qc.setQueryData(['me', 'notification-prefs'], ctx?.prev); toast(t('uiErrorTitle'), 'error'); },
    onSettled: () => qc.invalidateQueries({ queryKey: ['me', 'notification-prefs'], exact: true }),
  });
  const data = prefs.data;
  return (
    <>
      <div data-name="settings.push-friend-row" className={`${GLASS_ROW} flex-wrap`}>
        <RowIcon icon={Bell} />
        <div className="min-w-0 flex-1">
          <p id="push-friend" data-name="settings.push-friend-label" className="m-0 block">{t('uiPushFriendTitle')}</p>
          <p data-name="settings.push-friend-hint" className="m-0 text-sm font-normal text-muted">{data?.friendMode === 'digest' ? t('uiFriendModeDigestHint') : t('uiPushFriendHint')}</p>
        </div>
        {/* idea 47: every time (default) / one digest at most every 3 hours / off */}
        <Radio.Root value={data?.friendMode ?? 'each'} disabled={!data} onValueChange={(v) => { haptic.select(); set.mutate({ friendMode: v as FriendMode }); }} aria-labelledby="push-friend" data-name="settings.push-friend-mode" className="glass-chip grid w-full grid-cols-3 gap-1 rounded-full p-1">
          {(['each', 'digest', 'off'] as const).map((m) => (
            <Radio.Item key={m} value={m} data-name={`settings.push-friend-${m}`} className="press min-h-11 rounded-full px-1 text-sm font-semibold text-muted data-[state=checked]:bg-primary data-[state=checked]:text-primary-ink">{t(FRIEND_MODE_LABEL[m])}</Radio.Item>
          ))}
        </Radio.Root>
      </div>
      <div data-name="settings.push-letters-row" className={GLASS_ROW}>
        <RowIcon icon={EnvelopeSimple} />
        <div className="min-w-0 flex-1">
          <label htmlFor="push-letters" data-name="settings.push-letters-label" className="block">{t('uiPushLettersTitle')}</label>
          <p data-name="settings.push-letters-hint" className="m-0 text-sm font-normal text-muted">{t('uiPushLettersHint')}</p>
        </div>
        <Switch.Root id="push-letters" data-name="settings.push-letters-switch" disabled={!data} checked={data?.letters ?? true} onCheckedChange={(v) => { haptic.select(); set.mutate({ letters: v }); }} className={SWITCH}><Switch.Thumb className={THUMB} /></Switch.Root>
      </div>
      <div data-name="settings.push-reminders-row" className={GLASS_ROW}>
        <RowIcon icon={Timer} />
        <div className="min-w-0 flex-1">
          <label htmlFor="push-reminders" data-name="settings.push-reminders-label" className="block">{t('uiPushRemindTitle')}</label>
          <p data-name="settings.push-reminders-hint" className="m-0 text-sm font-normal text-muted">{t('uiPushRemindHint')}</p>
        </div>
        <Switch.Root id="push-reminders" data-name="settings.push-reminders-switch" disabled={!data} checked={data?.reminders ?? true} onCheckedChange={(v) => { haptic.select(); set.mutate({ reminders: v }); }} className={SWITCH}><Switch.Thumb className={THUMB} /></Switch.Root>
      </div>
    </>
  );
}

/** Moves the primary action of a flow (next, create, send) into Telegram's own bottom button. Shown only where the client has that button; off by default. */
export function NativeButtonRow() {
  const { t } = useI18n();
  const [on, setOn] = useState(nativeButtonChosen);
  if (!nativeButtonAvailable()) return null;
  return (
    <div className={GLASS_ROW}>
      <RowIcon icon={ShareNetwork} />
      <label htmlFor="native-button" data-name="settings.native-button-label" className="min-w-0 flex-1 truncate">{t('uiNativeButton')}</label>
      <Switch.Root id="native-button" data-name="settings.native-button-switch" checked={on} onCheckedChange={(v) => { setNativeButtonChosen(v); setOn(v); haptic.select(); }} className={SWITCH}><Switch.Thumb className={THUMB} /></Switch.Root>
    </div>
  );
}

/** Avto / dark / light segment, stored on this device and applied at once. Avto (idea 46, the default: nothing stored) clears the choice,
 *  so the tree scenes are day or night by the person's time zone again; a chosen dark or light always wins. */
type ThemeChoice = 'auto' | 'dark' | 'light';
export const themeChoice = (stored: string | null): ThemeChoice => (stored === 'dark' || stored === 'light' ? stored : 'auto');
export function ThemeRow() {
  const { t } = useI18n();
  const [mode, setMode] = useState<ThemeChoice>(() => themeChoice(store.get(THEME_KEY)));
  const pick = (m: ThemeChoice) => {
    setMode(m); haptic.select();
    if (m === 'auto') store.del(THEME_KEY); else store.set(THEME_KEY, m);
    document.documentElement.dataset.theme = pickScheme(m === 'auto' ? null : m);   // Settings is a page: with no choice pages are dark
  };
  const LABEL = { auto: 'uiThemeAuto', dark: 'uiThemeDark', light: 'uiThemeLight' } as const;
  return (
    <div className="flex flex-col gap-2 px-4 py-3">
      <h2 data-name="settings.theme-title" className="m-0 text-h4">{t('uiThemeSection')}</h2>
      <Radio.Root value={mode} onValueChange={(v) => pick(v as ThemeChoice)} aria-label={t('uiThemeToggle')} data-name="settings.theme-toggle" className="glass-chip grid grid-cols-3 gap-1 rounded-full p-1">
        {(['auto', 'dark', 'light'] as const).map((m) => (
          <Radio.Item key={m} value={m} data-name={`settings.theme-${m}`} className="press min-h-12 rounded-full px-1 font-semibold text-muted data-[state=checked]:bg-primary data-[state=checked]:text-primary-ink">{t(LABEL[m])}</Radio.Item>
        ))}
      </Radio.Root>
      {mode === 'auto' && <p data-name="settings.theme-auto-hint" className="m-0 text-sm text-muted">{t('uiThemeAutoHint')}</p>}
    </div>
  );
}

/** Idea 53: text size, normal or large, stored on this device and applied at once to the whole app. */
export function TextSizeRow() {
  const { t } = useI18n();
  const [size, setSize] = useState<TextSize>(() => readTextSize());
  const pick = (v: TextSize) => { setSize(v); haptic.select(); setTextSize(v); };
  return (
    <div className="flex flex-col gap-2 px-4 py-3">
      <h2 data-name="settings.text-size-title" className="m-0 text-h4">{t('uiTextSizeSection')}</h2>
      <Radio.Root value={size} onValueChange={(v) => pick(v as TextSize)} aria-label={t('uiTextSizeSection')} data-name="settings.text-size-toggle" className="glass-chip grid grid-cols-2 gap-1 rounded-full p-1">
        {(['normal', 'large'] as const).map((v) => (
          <Radio.Item key={v} value={v} data-name={`settings.text-size-${v}`} className={`press min-h-12 rounded-full px-1 font-semibold text-muted data-[state=checked]:bg-primary data-[state=checked]:text-primary-ink ${v === 'large' ? 'text-lg' : ''}`}>{t(v === 'large' ? 'uiTextSizeLarge' : 'uiTextSizeNormal')}</Radio.Item>
        ))}
      </Radio.Root>
    </div>
  );
}

/** Full screen on the Archa tab only (default), everywhere, or never. Shown only where the client can go full screen (Bot API 8.0); applied at once. */
export function ScreenModeRow() {
  const { t } = useI18n();
  const [mode, setMode] = useState<ScreenMode>(screenMode);
  if (!fullscreenAvailable()) return null;
  const pick = (m: ScreenMode) => { setMode(m); setScreenMode(m); haptic.select(); applyFullscreen(wantsFullscreen(m, '/settings')); }; // this row lives in Settings, never on the Archa tab
  const LABEL = { tree: 'uiScreenModeTree', all: 'uiScreenModeAll', off: 'uiScreenModeOff' } as const;
  return (
    <div className="flex flex-col gap-2 px-4 py-3">
      <div>
        <h2 id="screen-mode" data-name="settings.screen-mode-label" className="m-0 text-h4">{t('uiScreenMode')}</h2>
        <p data-name="settings.screen-mode-hint" className="m-0 text-sm text-muted">{t('uiScreenModeHint')}</p>
      </div>
      <Radio.Root value={mode} onValueChange={(v) => pick(v as ScreenMode)} aria-labelledby="screen-mode" data-name="settings.screen-mode-toggle" className="glass-chip grid grid-cols-3 gap-1 rounded-full p-1">
        {(['tree', 'all', 'off'] as const).map((m) => (
          <Radio.Item key={m} value={m} data-name={`settings.screen-mode-${m}`} className="press min-h-12 rounded-full px-1 text-sm font-semibold text-muted data-[state=checked]:bg-primary data-[state=checked]:text-primary-ink">{t(LABEL[m])}</Radio.Item>
        ))}
      </Radio.Root>
    </div>
  );
}

/** A single-choice glass section (Radix radio group): each pick is one row, the picked one has a gold check. Use with GlassChoice rows. */
export function GlassChoiceGroup({ name, label, value, onValueChange, children }: { name: string; label: string; value: string; onValueChange: (v: string) => void; children: ReactNode }) {
  return (
    <Radio.Root value={value} onValueChange={onValueChange} aria-label={label} data-name={name} className="glass-panel page-in flex flex-col divide-y divide-line overflow-hidden">
      {children}
    </Radio.Root>
  );
}

/** One pick of a GlassChoiceGroup. `leading` is an optional flag or icon at the start of the row. */
export function GlassChoice({ name, value, leading, children }: { name: string; value: string; leading?: ReactNode; children: ReactNode }) {
  return (
    <Radio.Item value={value} data-name={name} className={CHOICE}>
      {leading}
      <span className="min-w-0 flex-1">{children}</span>
      <Radio.Indicator aria-hidden className="shrink-0 text-accent-text"><CheckCircle size={24} weight="duotone" /></Radio.Indicator>
    </Radio.Item>
  );
}

/** Destructive action (delete the account or the tree): a red outline on the glass, never the gold. */
export function DangerButton({ name, onClick, disabled, children }: { name: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" data-name={name} disabled={disabled} onClick={() => { haptic.impact('light'); onClick(); }} className="glass-danger press inline-flex min-h-button w-full items-center justify-center gap-2 rounded-(--radius-base) px-5 font-heading text-base font-bold disabled:cursor-not-allowed disabled:opacity-60">
      <Icon name="alert" size={20} />
      <span className="min-w-0 text-center">{children}</span>
    </button>
  );
}

/** The confirm button of the dialog keeps its solid coral look: the sheet's own snapshots (sheet-delete-confirm) are outside this redesign. */
function SolidDangerButton({ name, onClick, disabled, children }: { name: string | undefined; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" data-name={name} disabled={disabled} onClick={() => { haptic.impact('light'); onClick(); }} className="press inline-flex min-h-button w-full items-center justify-center gap-2 rounded-(--radius-base) bg-danger px-5 font-heading text-base font-bold text-danger-ink disabled:cursor-not-allowed disabled:opacity-60">
      <Icon name="alert" size={20} />
      <span className="min-w-0 text-center">{children}</span>
    </button>
  );
}

/** Centered confirm dialog for destructive actions: "Cancel" and a coral confirm. `warn` is announced as an alert. */
export function ConfirmDialog({ name, open, onOpenChange, title, description, warn, confirmLabel, onConfirm, busy = false }: { name: string; open: boolean; onOpenChange: (o: boolean) => void; title: string; description: string; warn?: string; confirmLabel?: string; onConfirm: () => void; busy?: boolean }) {
  const { t } = useI18n();
  // decision 51: `name` is the dialog (`account-delete.dialog`); the parts are `<name>-title`, `-description`, `-warning`, `-cancel-button`, `-confirm-button`
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-scrim" />
        <Dialog.Content data-name={name} className="fixed inset-x-4 top-1/2 z-50 mx-auto flex max-w-sm -translate-y-1/2 flex-col gap-4 rounded-(--radius-sheet) bg-surface-2 p-6 shadow-sheet">
          <Dialog.Title data-name={`${name}-title`} className="m-0 font-heading text-h4 font-bold">{title}</Dialog.Title>
          <Dialog.Description data-name={`${name}-description`} className="m-0 text-muted">{description}</Dialog.Description>
          {warn && <p role="alert" data-name={`${name}-warning`} className="m-0 rounded-(--radius-base) border border-danger p-3 font-semibold text-danger">{warn}</p>}
          <div className="flex flex-col gap-2">
            <Dialog.Close data-name={`${name}-cancel-button`} className="press min-h-button rounded-(--radius-base) border border-primary font-heading text-base font-bold text-ink">{t('uiCancel')}</Dialog.Close>
            <SolidDangerButton name={`${name}-confirm-button`} disabled={busy} onClick={onConfirm}>{confirmLabel ?? t('uiConfirmDeleteYes')}</SolidDangerButton>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
