import * as Dialog from '@radix-ui/react-dialog';
import * as Radio from '@radix-ui/react-radio-group';
import * as Switch from '@radix-ui/react-switch';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { audio, sfx, useMuted, useSfxMuted } from '../../audio/index.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { nativeButtonAvailable, nativeButtonChosen, setNativeButtonChosen } from '../../telegram/bottomButton.ts';
import { applyFullscreen, fullscreenAvailable, haptic, screenMode, setScreenMode, wantsFullscreen, type ScreenMode } from '../../telegram/index.ts';
import { Icon, type IconName } from '../../ui/icons.tsx';

/** One row of a grouped card (Stitch 53/54/55/56): min 56 px, divider above all but the first. */
export const ROW = 'press flex min-h-row w-full items-center gap-3 px-4 py-3 text-start font-semibold';

/** Rounded card whose rows are separated by dividers. */
export function Group({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="flex flex-col divide-y divide-line overflow-hidden rounded-(--radius-base) bg-surface shadow-card">
      {children}
    </section>
  );
}

/** A row that navigates to another screen; `value` is the current setting shown at the end. */
export function NavRow({ icon, label, value, onClick, danger = false }: { icon: IconName; label: string; value?: string; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={`${ROW} ${danger ? 'text-danger' : ''}`}>
      <Icon name={icon} className={danger ? 'text-danger' : 'text-accent-text'} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {value && <span className="shrink-0 text-sm text-muted">{value}</span>}
      <Icon name="arrowRight" size={20} className="text-muted" />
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
      <div className={ROW}>
        <Icon name="volume" className="text-accent-text" />
        <label htmlFor="music" className="min-w-0 flex-1 truncate">{t('uiMusicLabel')}</label>
        <Switch.Root id="music" checked={!muted} onCheckedChange={() => { audio.unlock(); audio.toggle(); haptic.select(); }} className={SWITCH}><Switch.Thumb className={THUMB} /></Switch.Root>
      </div>
      <div className={ROW}>
        <Icon name="volume" className="text-accent-text" />
        <label htmlFor="sound" className="min-w-0 flex-1 truncate">{t('uiSfxLabel')}</label>
        <Switch.Root id="sound" checked={!fxMuted} onCheckedChange={() => { sfx.toggle(); haptic.select(); }} className={SWITCH}><Switch.Thumb className={THUMB} /></Switch.Root>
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
    <div className={ROW}>
      <Icon name="share" className="text-accent-text" />
      <label htmlFor="native-button" className="min-w-0 flex-1 truncate">{t('uiNativeButton')}</label>
      <Switch.Root id="native-button" checked={on} onCheckedChange={(v) => { setNativeButtonChosen(v); setOn(v); haptic.select(); }} className="press relative h-8 w-14 shrink-0 rounded-full bg-primary data-[state=checked]:bg-accent"><Switch.Thumb className="block h-6 w-6 translate-x-1 rtl:-translate-x-1 rounded-full bg-ink transition-transform data-[state=checked]:translate-x-7 rtl:data-[state=checked]:-translate-x-7 data-[state=checked]:bg-accent-ink" /></Switch.Root>
    </div>
  );
}

/** Dark / light segment. The choice is stored on this device and applied at once. */
export function ThemeRow() {
  const { t } = useI18n();
  const [mode, setMode] = useState<'dark' | 'light'>(() => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'));
  const pick = (m: 'dark' | 'light') => {
    setMode(m); haptic.select();
    document.documentElement.dataset.theme = m;
    try { localStorage.setItem('archajon.theme', m); } catch { /* ignore: the theme still applies for this session */ }
  };
  return (
    <div className="px-4 py-3">
      <Radio.Root value={mode} onValueChange={(v) => pick(v as 'dark' | 'light')} aria-label={t('uiThemeToggle')} className="grid grid-cols-2 gap-1 rounded-full bg-surface-2 p-1">
        {(['dark', 'light'] as const).map((m) => (
          <Radio.Item key={m} value={m} className="press min-h-12 rounded-full font-semibold text-muted data-[state=checked]:bg-primary data-[state=checked]:text-primary-ink">{t(m === 'dark' ? 'uiThemeDark' : 'uiThemeLight')}</Radio.Item>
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
      <span id="screen-mode" className="font-semibold">{t('uiScreenMode')}</span>
      <Radio.Root value={mode} onValueChange={(v) => pick(v as ScreenMode)} aria-labelledby="screen-mode" className="grid grid-cols-3 gap-1 rounded-full bg-surface-2 p-1">
        {(['tree', 'all', 'off'] as const).map((m) => (
          <Radio.Item key={m} value={m} className="press min-h-12 rounded-full px-1 text-sm font-semibold text-muted data-[state=checked]:bg-primary data-[state=checked]:text-primary-ink">{t(LABEL[m])}</Radio.Item>
        ))}
      </Radio.Root>
    </div>
  );
}

/** Coral, destructive action (the one red button on a screen). Not the gold accent. */
export function DangerButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" disabled={disabled} onClick={() => { haptic.impact('light'); onClick(); }} className="press inline-flex min-h-button w-full items-center justify-center gap-2 rounded-(--radius-base) bg-danger px-5 font-heading text-base font-bold text-danger-ink disabled:cursor-not-allowed disabled:opacity-60">
      <Icon name="alert" size={20} />
      <span className="min-w-0 text-center">{children}</span>
    </button>
  );
}

/** Centered confirm dialog for destructive actions: "Cancel" and a coral confirm. `warn` is announced as an alert. */
export function ConfirmDialog({ open, onOpenChange, title, description, warn, onConfirm, busy = false }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description: string; warn?: string; onConfirm: () => void; busy?: boolean }) {
  const { t } = useI18n();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-scrim" />
        <Dialog.Content className="fixed inset-x-4 top-1/2 z-50 mx-auto flex max-w-sm -translate-y-1/2 flex-col gap-4 rounded-(--radius-sheet) bg-surface-2 p-6 shadow-sheet">
          <Dialog.Title className="m-0 font-heading text-h4 font-bold">{title}</Dialog.Title>
          <Dialog.Description className="m-0 text-muted">{description}</Dialog.Description>
          {warn && <p role="alert" className="m-0 rounded-(--radius-base) border border-danger p-3 font-semibold text-danger">{warn}</p>}
          <div className="flex flex-col gap-2">
            <Dialog.Close className="press min-h-button rounded-(--radius-base) border border-primary font-heading text-base font-bold text-ink">{t('uiCancel')}</Dialog.Close>
            <DangerButton disabled={busy} onClick={onConfirm}>{t('uiConfirmDeleteYes')}</DangerButton>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
