import * as Radio from '@radix-ui/react-radio-group';
import * as Switch from '@radix-ui/react-switch';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { audio, useMuted } from '../audio/index.tsx';
import { unwrap } from '../api/client.ts';
import { ApiFailure } from '../api/errors.ts';
import { API_BASE, BOT_USERNAME } from '../config.ts';
import { deletionQuery, exportsQuery, moderationQuery, useMe } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { getToken } from '../api/session.ts';
import { useBoot } from '../boot.tsx';
import { legalUrl, openLegal } from '../flows/legal.ts';
import { useI18n } from '../i18n/index.tsx';
import { LANG_NAMES, LANGS, type Key, type Lang } from '../i18n/translate.ts';
import { haptic } from '../telegram/index.ts';
import { Authed, Back, Q } from '../ui/Authed.tsx';
import { BaubleAvatar } from '../ui/art.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { Icon, type IconName } from '../ui/icons.tsx';
import { Nav } from '../ui/Nav.tsx';
import { ChoiceRow } from '../ui/Option.tsx';
import { Screen } from '../ui/Screen.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { EmptyState } from '../ui/States.tsx';
import { useToast } from '../ui/Toast.tsx';
import { regionKey } from './Region.tsx';

const ROWS: [string, IconName, Key][] = [
  ['/wallet', 'store', 'uiWalletTitle'], ['/ai', 'sparkles', 'uiAiTitle'], ['/achievements', 'trophy', 'uiAchTitle'], ['/region', 'globe', 'uiRegionTitle'],
  ['/settings', 'user', 'uiSettingsTitle'], ['/data', 'shield', 'uiDataTitle'], ['/help', 'alert', 'uiHelpTitle'], ['/about', 'link', 'uiAboutTitle'], ['/blocked', 'lock', 'uiBlockedTitle'],
];

/** Profile tab: who I am and the way to every other screen. */
export function Profile() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const me = useMe(true);
  return (
    <Authed>
      <Screen title={t('uiProfileHubTitle')}>
        <Q q={me}>{(m) => (
          <Card tone="raised" className="flex items-center gap-3">
            <BaubleAvatar name={m.firstName} slot={m.id} size={56} />
            <div className="min-w-0 flex-1"><p className="m-0 truncate font-heading text-h4 font-bold">{m.firstName}</p><p className="m-0 truncate text-sm text-muted">{[m.username && `@${m.username}`, m.region && regionKey(m.region) && t(regionKey(m.region)!)].filter(Boolean).join(' · ') || t('uiYourId', { id: m.id })}</p></div>
          </Card>
        )}</Q>
        <ul className="m-0 flex flex-col gap-2 p-0">
          {ROWS.map(([to, icon, k]) => (
            <li key={to} className="list-none"><button type="button" onClick={() => navigate(to)} className="press flex min-h-row w-full items-center gap-3 rounded-(--radius-base) bg-surface px-4 text-start"><Icon name={icon} className="text-accent-text" /><span className="min-w-0 flex-1 truncate font-semibold">{t(k)}</span><Icon name="arrowRight" size={20} className="text-muted" /></button></li>
          ))}
        </ul>
      </Screen>
      <Nav />
    </Authed>
  );
}

/** Stitch 53: language (all seven), sound, theme. Language lives on this device and is saved to the API (PUT /v1/me, all seven). */
export function Settings() {
  const { t, lang, setLang } = useI18n();
  const muted = useMuted();
  const qc = useQueryClient();
  const sync = useMutation({ mutationFn: (languageCode: Lang) => unwrap(api.PUT('/v1/me', { body: { languageCode } })), onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }) });
  const pick = (l: Lang) => { setLang(l); haptic.select(); sync.mutate(l); };
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme !== 'light');
  return (
    <Authed>
      <Back />
      <Screen title={t('uiSettingsTitle')}>
        <h2 className="text-h4">{t('uiLanguage')}</h2>
        <Radio.Root value={lang} onValueChange={(v) => pick(v as Lang)} aria-label={t('uiLanguage')} className="flex flex-col gap-2">
          {LANGS.map((l) => <ChoiceRow key={l} value={l} leading={<span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold uppercase text-primary-ink">{l}</span>}>{LANG_NAMES[l]}</ChoiceRow>)}
        </Radio.Root>
        <p className="m-0 text-sm text-muted">{t('uiLangNote')}</p>
        <Card className="flex items-center justify-between gap-3">
          <label htmlFor="sound" className="min-w-0 font-semibold">{t('uiSoundLabel')}</label>
          <Switch.Root id="sound" checked={!muted} onCheckedChange={() => { audio.unlock(); audio.toggle(); haptic.select(); }} className="press relative h-8 w-14 shrink-0 rounded-full bg-primary data-[state=checked]:bg-accent"><Switch.Thumb className="block h-6 w-6 translate-x-1 rtl:-translate-x-1 rounded-full bg-ink transition-transform data-[state=checked]:translate-x-7 rtl:data-[state=checked]:-translate-x-7 data-[state=checked]:bg-accent-ink" /></Switch.Root>
        </Card>
        <Card className="flex items-center justify-between gap-3">
          <label htmlFor="theme" className="min-w-0 font-semibold">{t('uiThemeLabel')}</label>
          <Switch.Root id="theme" checked={!dark} onCheckedChange={(c) => { const n = c ? 'light' : 'dark'; document.documentElement.dataset.theme = n; try { localStorage.setItem('archajon.theme', n); } catch { /* ignore */ } setDark(!c); haptic.select(); }} className="press relative h-8 w-14 shrink-0 rounded-full bg-primary data-[state=checked]:bg-accent"><Switch.Thumb className="block h-6 w-6 translate-x-1 rtl:-translate-x-1 rounded-full bg-ink transition-transform data-[state=checked]:translate-x-7 rtl:data-[state=checked]:-translate-x-7 data-[state=checked]:bg-accent-ink" /></Switch.Root>
        </Card>
        <LegalLinks />
      </Screen>
      <Nav />
    </Authed>
  );
}

/** Stitch 54: export my data (POST/GET /v1/me/export) and delete my account with a grace period (POST/GET/DELETE /v1/me/deletion). */
export function DataScreen() {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [ask, setAsk] = useState(false);
  const exp = useQuery({ ...exportsQuery(api), refetchInterval: (q) => (q.state.data?.exports.some((e) => e.status !== 'ready' && e.status !== 'failed' && e.status !== 'expired') ? 4000 : false) });
  const del = useQuery({ ...deletionQuery(api) });
  const start = useMutation({ mutationFn: () => unwrap(api.POST('/v1/me/export')), onSuccess: () => qc.invalidateQueries({ queryKey: ['me', 'export'] }), onError: () => toast(t('uiErrorTitle'), 'error') });
  const request = useMutation({ mutationFn: () => unwrap(api.POST('/v1/me/deletion')), onSuccess: async () => { setAsk(false); await qc.invalidateQueries({ queryKey: ['me', 'deletion'] }); }, onError: () => toast(t('uiErrorTitle'), 'error') });
  const cancel = useMutation({ mutationFn: () => unwrap(api.DELETE('/v1/me/deletion')), onSuccess: async () => { toast(t('uiDeleteCancelled'), 'success'); await qc.invalidateQueries({ queryKey: ['me', 'deletion'] }); }, onError: () => toast(t('uiErrorTitle'), 'error') });
  const download = async (id: string) => {
    try {
      const r = await fetch(`${API_BASE || window.location.origin}/v1/me/export/${id}/download`, { headers: { authorization: `Bearer ${getToken() ?? ''}` } });
      if (!r.ok) throw new Error('download');
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a'); a.href = url; a.download = 'archajon-data.json'; a.click(); URL.revokeObjectURL(url);
    } catch { toast(t('uiExportFailed'), 'error'); }
  };
  const pending = del.data?.graceUntil ? { graceUntil: del.data.graceUntil } : null;
  return (
    <Authed>
      <Back />
      <Screen title={t('uiDataTitle')}>
        <Q q={exp} rows={2}>{(d) => (
          <section className="flex flex-col gap-2">
            <Button variant="primary" icon="copy" disabled={start.isPending} onClick={() => start.mutate()}>{t('uiExportReq')}</Button>
            {d.exports.length === 0 ? <EmptyState text={t('uiEmptyGeneric')} /> : (
              <ul className="m-0 flex flex-col gap-2 p-0">{d.exports.map((e) => (
                <li key={e.id} className="list-none"><Card className="flex items-center justify-between gap-3"><span className="min-w-0 truncate text-sm">{new Date(e.requestedAt).toLocaleString()} · {e.status === 'ready' ? t('uiExportReady') : t('uiExportPending')}</span>{e.status === 'ready' && <Button variant="ghost" className="!w-auto !min-h-12 !px-4 !text-sm" onClick={() => void download(e.id)}>{t('uiExportDownload')}</Button>}</Card></li>
              ))}</ul>
            )}
          </section>
        )}</Q>
        <h2 className="mt-3 text-h4">{t('uiDeleteAccount')}</h2>
        {pending
          ? <Card tone="outline" className="flex flex-col gap-3"><p className="m-0">{t('uiDeletePending', { date: new Date(pending.graceUntil).toLocaleDateString() })}</p><Button variant="ghost" disabled={cancel.isPending} onClick={() => cancel.mutate()}>{t('uiCancel')}</Button></Card>
          : <Button variant="ghost" icon="alert" onClick={() => setAsk(true)}>{t('uiDeleteAccount')}</Button>}
        <Sheet open={ask} onOpenChange={setAsk} title={t('uiDeleteAccount')} description={t('uiDeleteAccountAsk')}>
          <Button variant="accent" disabled={request.isPending} onClick={() => request.mutate()}>{t('uiConfirm')}</Button>
        </Sheet>
      </Screen>
    </Authed>
  );
}

/** Stitch 55: where to get help. Reporting a tree lives inside the tree (Report button). */
export function Help() {
  const { t } = useI18n();
  return (
    <Authed>
      <Back />
      <Screen title={t('uiHelpTitle')} hint={t('uiHelpBody')} footer={BOT_USERNAME ? <a href={`https://t.me/${BOT_USERNAME}`} target="_blank" rel="noreferrer" className="press inline-flex min-h-button w-full items-center justify-center rounded-(--radius-base) bg-accent px-5 font-heading text-base font-bold text-accent-ink">{t('uiHelpOpenBot')}</a> : undefined} />
    </Authed>
  );
}

/** The published privacy policy and terms of use in the person's language: opened with Telegram's openLink (an absolute URL on the API origin). */
function LegalLinks() {
  const { t, lang } = useI18n();
  return (
    <ul className="m-0 flex flex-col gap-2 p-0">
      {([['privacy', 'uiLegalPrivacy'], ['terms', 'uiLegalTerms']] as const).map(([kind, k]) => <li key={kind} className="list-none"><a href={legalUrl(kind, lang)} target="_blank" rel="noreferrer" onClick={(e) => { e.preventDefault(); openLegal(kind, lang); }} className="press flex min-h-row items-center gap-3 rounded-(--radius-base) bg-surface px-4 font-semibold"><Icon name="link" className="text-accent-text" />{t(k)}</a></li>)}
    </ul>
  );
}

/** Stitch 56. */
export function About() {
  const { t } = useI18n();
  return (
    <Authed>
      <Back />
      <Screen title={t('uiAboutTitle')} hint={t('uiAboutBody')}>
        <LegalLinks />
        <p className="m-0 text-sm text-muted">{t('uiVersion', { v: __APP_VERSION__ })}</p>
      </Screen>
    </Authed>
  );
}

/** Stitch 08: restrictions on my account and an appeal (GET /v1/me/moderation, POST /v1/moderation/{id}/appeal). */
export function Blocked() {
  const { t } = useI18n();
  const { boot } = useBoot();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ ...moderationQuery(api), enabled: boot.status === 'ready' });
  const [text, setText] = useState('');
  const appeal = useMutation({
    mutationFn: (id: number) => unwrap(api.POST('/v1/moderation/{id}/appeal', { params: { path: { id } }, body: { body: text.trim() } })),
    onSuccess: async () => { haptic.notify('success'); toast(t('uiAppealSent'), 'success'); setText(''); await qc.invalidateQueries({ queryKey: ['me', 'moderation'] }); },
    onError: (e) => toast(t(e instanceof ApiFailure && e.status === 409 ? 'uiAppealSent' : 'uiErrorTitle'), 'error'),
  });
  return (
    <Authed>
      <Screen title={t('uiBlockedTitle')} hint={t('uiBlockedBody')}>
        <Q q={q}>{(d) => {
          const open = d.actions.find((a) => a.appealStatus === null);
          if (d.actions.length === 0) return <EmptyState text={t('uiNoRestrictions')} />;
          return (
            <>
              <ul className="m-0 flex flex-col gap-2 p-0">{d.actions.map((a) => <li key={a.id} className="list-none"><Card className="flex flex-col gap-1"><p className="m-0 font-semibold">{a.kind}: {a.reason}</p>{a.appealStatus && <p className="m-0 text-sm text-muted">{t('uiAppealStatus', { s: a.appealStatus })}</p>}</Card></li>)}</ul>
              {open && (
                <div className="flex flex-col gap-2">
                  <label htmlFor="appeal" className="font-semibold">{t('uiAppealLabel')}</label>
                  <textarea id="appeal" value={text} rows={5} maxLength={1000} onChange={(e) => setText(e.target.value)} className="w-full resize-none rounded-(--radius-base) border border-primary bg-surface p-4 text-lg outline-none focus-visible:border-accent" />
                  <Button variant="accent" disabled={text.trim().length < 5 || appeal.isPending} onClick={() => appeal.mutate(open.id)}>{t('uiAppealSend')}</Button>
                </div>
              )}
            </>
          );
        }}</Q>
      </Screen>
    </Authed>
  );
}
