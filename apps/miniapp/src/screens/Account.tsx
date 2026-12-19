import '../styles/lazy.css';
import * as Radio from '@radix-ui/react-radio-group';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { unwrap } from '../api/client.ts';
import { ApiFailure } from '../api/errors.ts';
import { API_BASE, BOT_USERNAME } from '../config.ts';
import { deletionQuery, exportsQuery, moderationQuery, useBalance, useMe } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { getToken } from '../api/session.ts';
import { useBoot } from '../boot.tsx';
import { legalUrl, openLegal } from '../flows/legal.ts';
import { useI18n } from '../i18n/index.tsx';
import { LANG_NAMES, LANGS, type Lang } from '../i18n/translate.ts';
import { LangFlag } from '../ui/LangFlag.tsx';
import { haptic } from '../telegram/index.ts';
import { Authed, Back, Q } from '../ui/Authed.tsx';
import { BaubleAvatar } from '../ui/art.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { Icon } from '../ui/icons.tsx';
import { ChoiceRow } from '../ui/Option.tsx';
import { Screen } from '../ui/Screen.tsx';
import { EmptyState } from '../ui/States.tsx';
import { useToast } from '../ui/Toast.tsx';
import { regionKey } from './Region.tsx';
import { ConfirmDialog, DangerButton, Group, NativeButtonRow, NavRow, ROW, ScreenModeRow, SoundRow, ThemeRow } from './profile/parts.tsx';

const botUrl = BOT_USERNAME ? `https://t.me/${BOT_USERNAME}` : undefined;

/** Stitch 53: one scrolling page for the profile and the settings. Every other screen is one row away. */
export function Profile() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const me = useMe(true);
  const balance = useBalance(true);
  return (
    <Authed>
      <Screen title={t('uiProfileHubTitle')}>
        <Q q={me}>{(m) => (
          <header className="flex items-center gap-3">
            <BaubleAvatar name={m.firstName} slot={m.id} size={56} />
            <div className="min-w-0 flex-1">
              <p className="m-0 truncate font-heading text-h4 font-bold">{m.firstName}</p>
              <p className="m-0 truncate text-sm text-muted">{[m.username && `@${m.username}`, m.region && regionKey(m.region) && t(regionKey(m.region)!)].filter(Boolean).join(' · ') || t('uiYourId', { id: m.id })}</p>
            </div>
            {/* Stitch 53 level chip ("Kumush daraja") is not shown: the API has no level field yet. */}
            <Q q={balance}>{(b) => <span className="shrink-0 rounded-full bg-surface px-3 py-2 font-heading font-bold tabular-nums">{t('uiAiCost', { n: b.balance })}</span>}</Q>
          </header>
        )}</Q>
        <Group>
          {/* SLOT language (P1): a language row fits here; today it is the Settings page */}
          <NavRow icon="globe" label={t('uiLanguage')} value={LANG_NAMES[lang]} onClick={() => navigate('/settings')} />
          <NavRow icon="globe" label={t('uiRegionTitle')} onClick={() => navigate('/region')} />
          <SoundRow />
          {/* SLOT theme (P1): a theme row fits here; the dark/light segment is below */}
          <ThemeRow />
        </Group>
        <Group>
          <NavRow icon="store" label={t('uiWalletTitle')} onClick={() => navigate('/wallet')} />
          <NavRow icon="sparkles" label={t('uiAiTitle')} onClick={() => navigate('/ai')} />
          <NavRow icon="trophy" label={t('uiAchTitle')} onClick={() => navigate('/achievements')} />
          <NavRow icon="copy" label={t('uiDataTitle')} onClick={() => navigate('/data')} />
          <NavRow icon="mail" label={t('uiHelpTitle')} onClick={() => navigate('/help')} />
          <NavRow icon="link" label={t('uiAboutTitle')} onClick={() => navigate('/about')} />
          <NavRow icon="lock" label={t('uiBlockedTitle')} onClick={() => navigate('/blocked')} />
        </Group>
        <Group>
          <NavRow icon="alert" danger label={t('uiDeleteAccount')} onClick={() => navigate('/data')} />
        </Group>
      </Screen>
    </Authed>
  );
}

/** Language (all seven, saved on this device and to the API via PUT /v1/me), sound and theme. */
export function Settings() {
  const { t, lang, setLang } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const sync = useMutation({ mutationFn: (languageCode: Lang) => unwrap(api.PUT('/v1/me', { body: { languageCode } })), onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }) });
  const pick = (l: Lang) => { setLang(l); haptic.select(); sync.mutate(l); };
  return (
    <Authed>
      <Back />
      <Screen title={t('uiSettingsTitle')}>
        <h2 className="text-h4">{t('uiLanguage')}</h2>
        <Radio.Root value={lang} onValueChange={(v) => pick(v as Lang)} aria-label={t('uiLanguage')} className="flex flex-col gap-2">
          {LANGS.map((l) => <ChoiceRow key={l} value={l} leading={<LangFlag lang={l} />}>{LANG_NAMES[l]}</ChoiceRow>)}
        </Radio.Root>
        <p className="m-0 text-sm text-muted">{t('uiLangNote')}</p>
        <Group>
          <NavRow icon="palette" label={t('uiWorkshopTitle')} onClick={() => navigate('/workshop')} />
          <SoundRow />
          <NativeButtonRow />
          <ScreenModeRow />
          <ThemeRow />
        </Group>
      </Screen>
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
  const daysLeft = pending ? Math.max(0, Math.ceil((new Date(pending.graceUntil).getTime() - Date.now()) / 86_400_000)) : 0;
  return (
    <Authed>
      <Back />
      <Screen title={t('uiDataTitle')}>
        <Q q={exp} rows={2}>{(d) => (
          <Card className="flex flex-col gap-3">
            <p className="m-0 text-sm text-muted">{t('uiExportHint')}</p>
            <Button variant="accent" icon="copy" disabled={start.isPending} onClick={() => start.mutate()}>{t('uiExportReq')}</Button>
            {d.exports.length === 0 ? <EmptyState text={t('uiEmptyGeneric')} /> : (
              <ul className="m-0 flex flex-col gap-2 p-0">{d.exports.map((e) => (
                <li key={e.id} className="flex list-none items-center justify-between gap-3 rounded-(--radius-base) bg-surface-2 p-3"><span className="min-w-0 truncate text-sm">{new Date(e.requestedAt).toLocaleString()} · {e.status === 'ready' ? t('uiExportReady') : t('uiExportPending')}</span>{e.status === 'ready' && <Button variant="ghost" className="!w-auto !min-h-12 !px-4 !text-sm" onClick={() => void download(e.id)}>{t('uiExportDownload')}</Button>}</li>
              ))}</ul>
            )}
          </Card>
        )}</Q>
        <Card className="flex flex-col gap-3">
          <p className="m-0 font-heading font-bold text-danger">{t('uiDeleteAccount')}</p>
          {pending ? (
            <>
              <p className="m-0">{t('uiDeletePending', { date: new Date(pending.graceUntil).toLocaleDateString() })}</p>
              <p className="m-0 font-semibold tabular-nums">{t('uiDaysLeft', { n: daysLeft })}</p>
              <Button variant="ghost" disabled={cancel.isPending} onClick={() => cancel.mutate()}>{t('uiCancel')}</Button>
            </>
          ) : (
            <>
              <p className="m-0 text-sm text-muted">{t('uiDeleteAccountAsk')}</p>
              <DangerButton onClick={() => setAsk(true)}>{t('uiDeleteAccount')}</DangerButton>
            </>
          )}
        </Card>
        <ConfirmDialog open={ask} onOpenChange={setAsk} title={t('uiDeleteAccount')} description={t('uiDeleteAccountAsk')} onConfirm={() => request.mutate()} busy={request.isPending} />
      </Screen>
    </Authed>
  );
}

/** A row that opens the support bot in Telegram. */
function BotRow({ label }: { label: string }) {
  return (
    <a href={botUrl} target="_blank" rel="noreferrer" className={ROW}>
      <Icon name="mail" className="text-accent-text" />
      <span className="min-w-0 flex-1">{label}</span>
      <Icon name="arrowRight" size={20} className="text-muted" />
    </a>
  );
}

/** Stitch 55: where to get help. Reporting a tree lives inside the tree (Report button). */
export function Help() {
  const { t } = useI18n();
  return (
    <Authed>
      <Back />
      <Screen title={t('uiHelpTitle')} hint={t('uiHelpBody')} footer={botUrl ? <a href={botUrl} target="_blank" rel="noreferrer" className="press inline-flex min-h-button w-full items-center justify-center rounded-(--radius-base) bg-accent px-5 font-heading text-base font-bold text-accent-ink">{t('uiHelpOpenBot')}</a> : undefined}>
        {botUrl && (
          <Group>
            <BotRow label={t('uiHelpPaySupport')} />
            <BotRow label={t('uiHelpTranslation')} />
          </Group>
        )}
      </Screen>
    </Authed>
  );
}

/** The published privacy policy and terms of use in the person's language: opened with Telegram's openLink (an absolute URL on the API origin). */
function LegalLinks() {
  const { t, lang } = useI18n();
  return (
    <>
      {([['privacy', 'uiLegalPrivacy'], ['terms', 'uiLegalTerms']] as const).map(([kind, k]) => (
        <a key={kind} href={legalUrl(kind, lang)} target="_blank" rel="noreferrer" onClick={(e) => { e.preventDefault(); openLegal(kind, lang); }} className={ROW}>
          <Icon name="link" className="text-accent-text" />
          <span className="min-w-0 flex-1">{t(k)}</span>
        </a>
      ))}
    </>
  );
}

/** Stitch 56: logo, version, legal links and contact. */
export function About() {
  const { t } = useI18n();
  return (
    <Authed>
      <Back />
      <Screen title={t('uiAboutTitle')} hint={t('uiAboutBody')}>
        <Card className="flex flex-col items-center gap-2 py-6 text-center">
          <span aria-hidden className="flex h-16 w-16 items-center justify-center rounded-full bg-accent text-accent-ink"><Icon name="tree" size={32} /></span>
          <p className="m-0 font-heading text-h4 font-bold">Archajon</p>
          <p className="m-0 text-sm text-muted">{t('uiVersion', { v: __APP_VERSION__ })}</p>
        </Card>
        <Group>
          <LegalLinks />
          {botUrl && <BotRow label={t('uiAboutContact')} />}
        </Group>
        <p className="m-0 text-center text-sm text-muted">© {new Date().getFullYear()} Archajon</p>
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
          if (d.actions.length === 0) return <EmptyState text={t('uiNoRestrictions')} />;
          const open = d.actions.find((a) => a.appealStatus === null);
          return (
            <>
              <div aria-hidden className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-surface-2 text-accent-text"><Icon name="lock" size={44} /></div>
              {d.actions.map((a) => (
                <Card key={a.id} className="flex flex-col gap-3">
                  <p className="m-0 font-heading font-bold">{a.kind}</p>
                  <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                    <dt className="text-muted">{t('uiFactReason')}</dt><dd className="m-0 text-end font-semibold">{a.reason}</dd>
                    <dt className="text-muted">{t('uiFactEnds')}</dt><dd className="m-0 text-end font-semibold">{a.expiresAt ? new Date(a.expiresAt).toLocaleDateString() : t('uiBlockPermanent')}</dd>
                    <dt className="text-muted">{t('uiFactAppealNo')}</dt><dd className="m-0 text-end font-semibold tabular-nums">#{a.id}</dd>
                    <dt className="text-muted">{t('uiFactStatus')}</dt><dd className="m-0 text-end font-semibold">{a.appealStatus ?? '—'}</dd>
                  </dl>
                </Card>
              ))}
              {open && (
                <div className="flex flex-col gap-2">
                  <label htmlFor="appeal" className="font-semibold">{t('uiAppealLabel')}</label>
                  <textarea id="appeal" value={text} rows={5} maxLength={1000} onChange={(e) => setText(e.target.value)} className="w-full resize-none rounded-(--radius-base) border border-primary bg-surface p-4 text-lg outline-none focus-visible:border-accent" />
                  <Button variant="accent" disabled={text.trim().length < 5 || appeal.isPending} onClick={() => appeal.mutate(open.id)}>{t('uiAppealSend')}</Button>
                </div>
              )}
              <Group><LegalLinks /></Group>
            </>
          );
        }}</Q>
      </Screen>
    </Authed>
  );
}
