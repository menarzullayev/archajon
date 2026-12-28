import '../styles/lazy.css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CaretDown, CaretRight, Coins, Database, EnvelopeSimple, FileText, Gear, Megaphone, GlobeHemisphereWest, Info, LockKey, MapPin, Palette, Question, ShieldCheck, Sparkle, Storefront, Trophy, Users, MagnifyingGlass } from '@phosphor-icons/react';
import { useEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useBackButton } from '../telegram/useBackButton.ts';
import { unwrap } from '../api/client.ts';
import { ApiFailure } from '../api/errors.ts';
import { BOT_USERNAME } from '../config.ts';
import { DELETION_GRACE_DAYS } from '@archajon/shared';
import { deletionQuery, exportsQuery, moderationQuery, useBalance, useMe } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { useBoot } from '../boot.tsx';
import { legalUrl, openLegal } from '../flows/legal.ts';
import { openTelegramUrl } from '../flows/bot.ts';
import { openNewsChannel } from '../flows/news.ts';
import { formatDate, formatDateTime } from '../i18n/format.ts';
import { useI18n } from '../i18n/index.tsx';
import { LANG_NAMES, LANGS, type Key, type Lang } from '../i18n/translate.ts';
import { LangFlag } from '../ui/LangFlag.tsx';
import { haptic } from '../telegram/index.ts';
import { Authed, Back, Q } from '../ui/Authed.tsx';
import { BaubleAvatar } from '../ui/art.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { Icon } from '../ui/icons.tsx';
import { Screen } from '../ui/Screen.tsx';
import { SplashIcon } from '../ui/SplashIcon.tsx';
import { EmptyState } from '../ui/States.tsx';
import { useToast } from '../ui/Toast.tsx';
import { regionKey } from './Region.tsx';
import { useOwnAvatar } from '../ui/ownAvatar.ts';
import { ConfirmDialog, DangerButton, GLASS_ROW, Group, GlassChoice, GlassChoiceGroup, GlassGroup, BotMessagesRows, HidePhotoRow, NativeButtonRow, NavRow, ROW, RowIcon, ScreenModeRow, SoundRow, ThemeRow, TextSizeRow } from './profile/parts.tsx';

const botUrl = BOT_USERNAME ? `https://t.me/${BOT_USERNAME}` : undefined;

/** Stitch 53: one scrolling page for the profile and the settings. Every other screen is one row away. */
export function Profile() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const me = useMe(true);
  const balance = useBalance(true);
  const own = useOwnAvatar();
  return (
    <Authed>
      <Screen name="profile" title={t('uiProfileHubTitle')}>
        {/* the hero (owner decision 36): the person's initial avatar, the name, and the points as a big gold number in a gold-lit chip */}
        <Q q={me}>{(m) => (
          <section data-name="profile.hero" className="glass-panel page-in flex flex-col gap-4 p-4">
            <header className="flex items-center gap-3">
              <BaubleAvatar regName="profile.avatar" name={m.firstName} slot={m.id} size={56} photo={own.photo} />
              <div className="min-w-0 flex-1">
                <p data-name="profile.name" className="m-0 truncate font-heading text-h4 font-bold">{m.firstName}</p>
                <p data-name="profile.subtitle" className="m-0 truncate text-sm text-muted">{[m.username && `@${m.username}`, m.region && regionKey(m.region) && t(regionKey(m.region)!)].filter(Boolean).join(' · ') || t('uiYourId', { id: m.id })}</p>
              </div>
            </header>
            {/* Stitch 53 level chip ("Kumush daraja") is not shown: the API has no level field yet. */}
            <Q q={balance}>{(b) => (
              <div data-name="profile.balance" className="glass-chip flex items-center gap-3 rounded-(--radius-base) px-4 py-3">
                <span aria-hidden data-name="profile.balance-icon" className="gold-disc flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-accent-text"><Coins size={28} weight="duotone" /></span>
                <p data-name="profile.balance-amount" className="m-0 min-w-0 font-heading text-3xl leading-none font-black text-accent-text tabular-nums">{t('uiAiCost', { n: b.balance })}</p>
              </div>
            )}</Q>
          </section>
        )}</Q>
        <GlassGroup name="profile.preferences-group">
          {/* the sound, music and theme rows live only in Settings (decision 85) */}
          <NavRow name="profile.language-row" icon={GlobeHemisphereWest} label={t('uiLanguage')} value={LANG_NAMES[lang]} onClick={() => navigate('/settings', { state: { section: 'language' } })} />
          <NavRow name="profile.region-row" icon={MapPin} label={t('uiRegionTitle')} value={me.data?.region && regionKey(me.data.region) ? t(regionKey(me.data.region)!) : t('uiRegionPick')} onClick={() => navigate('/region')} />
          {/* the sound, music and theme rows live only in Settings (decision 85) */}
          <NavRow name="profile.settings-row" icon={Gear} label={t('uiSettingsTitle')} onClick={() => navigate('/settings')} />
        </GlassGroup>
        <GlassGroup name="profile.menu-group">
          <NavRow name="profile.wallet-row" icon={Storefront} label={t('uiWalletTitle')} onClick={() => navigate('/wallet')} />
          <NavRow name="profile.ai-row" icon={Sparkle} label={t('uiAiTitle')} onClick={() => navigate('/ai')} />
          <NavRow name="profile.achievements-row" icon={Trophy} label={t('uiAchTitle')} onClick={() => navigate('/achievements')} />
          <NavRow name="profile.friends-row" icon={Users} label={t('uiFriendsTitle')} onClick={() => navigate('/friends')} />
          <NavRow name="profile.find-row" icon={MagnifyingGlass} label={t('uiFindTitle')} onClick={() => navigate('/find')} />
          <NavRow name="profile.spin-row" icon={Sparkle} label={t('uiSpinTitle')} onClick={() => navigate('/spin')} />
          <NavRow name="profile.rounds-row" icon={Trophy} label={t('uiRoundsTitle')} onClick={() => navigate('/tree/rounds')} />
          <NavRow name="profile.data-row" icon={Database} label={t('uiDataTitle')} onClick={() => navigate('/data')} />
          <NavRow name="profile.help-row" icon={Question} label={t('uiHelpTitle')} onClick={() => navigate('/help')} />
          <NavRow name="profile.about-row" icon={Info} label={t('uiAboutTitle')} onClick={() => navigate('/about')} />
          <NavRow name="profile.blocked-row" icon={LockKey} label={t('uiBlockedTitle')} onClick={() => navigate('/blocked')} />
        </GlassGroup>
      </Screen>
    </Authed>
  );
}

/** Language (all seven, saved on this device and to the API via PUT /v1/me), sound and theme. */
export function Settings() {
  const { t, lang, setLang } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  // Profil's Til row lands here already at the language list (owner decision 93)
  useEffect(() => {
    if ((location.state as { section?: string } | null)?.section !== 'language') return;
    requestAnimationFrame(() => document.getElementById('settings-language')?.scrollIntoView({ block: 'start' }));
  }, [location.state]);
  const qc = useQueryClient();
  const sync = useMutation({ mutationFn: (languageCode: Lang) => unwrap(api.PUT('/v1/me', { body: { languageCode } })), onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }) });
  const pick = (l: Lang) => { setLang(l); haptic.select(); sync.mutate(l); };
  return (
    <Authed>
      <Back />
      <Screen name="settings" title={t('uiSettingsTitle')}>
        {/* the appearance first, the workshop row (the Archa's look) highlighted; then the language; then the sound (owner decision 36) */}
        <GlassGroup name="settings.look-group">
          <NavRow name="settings.workshop-row" icon={Palette} highlight label={t('uiWorkshopTitle')} onClick={() => navigate('/workshop')} />
          <NavRow name="settings.devices-row" icon={LockKey} label={t('uiDevicesOpen')} onClick={() => navigate('/devices')} />
          <NativeButtonRow />
          <ScreenModeRow />
          <ThemeRow />
          <TextSizeRow />
        </GlassGroup>
        <h2 id="settings-language" data-name="settings.language-title" className="text-h4">{t('uiLanguage')}</h2>
        <GlassChoiceGroup name="settings.language-list" label={t('uiLanguage')} value={lang} onValueChange={(v) => pick(v as Lang)}>
          {LANGS.map((l) => <GlassChoice key={l} name={`settings.language-${l}`} value={l} leading={<LangFlag lang={l} />}>{LANG_NAMES[l]}</GlassChoice>)}
        </GlassChoiceGroup>
        <p data-name="settings.language-note" className="m-0 text-sm text-muted">{t('uiLangNote')}</p>
        <GlassGroup name="settings.sound-group">
          <SoundRow />
        </GlassGroup>
        {/* privacy (owner decision 54) */}
        <GlassGroup name="settings.privacy-group">
          <HidePhotoRow />
        </GlassGroup>
        {/* decision 98: which bot messages reach the person (the in-app bell is not affected) */}
        <h2 data-name="settings.bot-messages-title" className="mt-2 text-h4">{t('uiBotMessagesTitle')}</h2>
        <GlassGroup name="settings.bot-messages-group">
          <BotMessagesRows />
        </GlassGroup>
      </Screen>
    </Authed>
  );
}

/** Stitch 54: export my data (POST/GET /v1/me/export) and delete my account with a grace period (POST/GET/DELETE /v1/me/deletion). */
export function DataScreen() {
  const { t, lang } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [ask, setAsk] = useState(false);
  const exp = useQuery({ ...exportsQuery(api), refetchInterval: (q) => (q.state.data?.exports.some((e) => e.status !== 'ready' && e.status !== 'failed' && e.status !== 'expired') ? 4000 : false) });
  const del = useQuery({ ...deletionQuery(api) });
  const start = useMutation({ mutationFn: () => unwrap(api.POST('/v1/me/export')), onSuccess: () => qc.invalidateQueries({ queryKey: ['me', 'export'] }), onError: () => toast(t('uiErrorTitle'), 'error') });
  const request = useMutation({ mutationFn: () => unwrap(api.POST('/v1/me/deletion')), onSuccess: async () => { setAsk(false); await qc.invalidateQueries({ queryKey: ['me', 'deletion'] }); }, onError: () => toast(t('uiErrorTitle'), 'error') });
  const cancel = useMutation({ mutationFn: () => unwrap(api.DELETE('/v1/me/deletion')), onSuccess: async () => { toast(t('uiDeleteCancelled'), 'success'); await qc.invalidateQueries({ queryKey: ['me', 'deletion'] }); }, onError: () => toast(t('uiErrorTitle'), 'error') });
  // decision 90: the file goes to the person's bot chat (the API sends it); the Mini App only asks for it
  const send = useMutation({
    mutationFn: (id: string) => unwrap(api.POST('/v1/me/export/{id}/send', { params: { path: { id } } })),
    onSuccess: () => { haptic.notify('success'); toast(t('uiExportSent'), 'success'); },
    onError: (e) => toast(t(e instanceof ApiFailure && e.status === 409 ? 'uiExportSendBlocked' : 'uiErrorTitle'), 'error'),
  });
  const pending = del.data?.graceUntil ? { graceUntil: del.data.graceUntil } : null;
  const daysLeft = pending ? Math.max(0, Math.ceil((new Date(pending.graceUntil).getTime() - Date.now()) / 86_400_000)) : 0;
  return (
    <Authed>
      <Back />
      <Screen name="data" title={t('uiDataTitle')}>
        <Q q={exp} rows={2}>{(d) => (
          <section data-name="data.export-card" className="glass-panel page-in flex flex-col gap-3 p-4">
            <p data-name="data.export-hint" className="m-0 text-sm text-muted">{t('uiExportHint')}</p>
            <Button name="data.export-button" variant="accent" icon="copy" disabled={start.isPending} onClick={() => start.mutate()}>{t('uiExportReq')}</Button>
            {d.exports.length === 0 ? <p data-name="data.export-empty" className="m-0 text-sm text-muted">{t('uiEmptyExport')}</p> : (
              <ul data-name="data.export-list" className="m-0 flex flex-col gap-2 p-0">{d.exports.map((e) => (
                <li key={e.id} data-name="data.export-item" className="glass-chip flex list-none flex-col gap-2 rounded-(--radius-base) p-3">
                  <span data-name="data.export-item-text" className="min-w-0 text-sm">{formatDateTime(e.requestedAt, lang)} · archajon-data.json · {e.status === 'ready' ? t('uiExportReady') : t('uiExportPending')}</span>
                  {e.status === 'ready' && <Button name="data.export-send-button" variant="ghost" className="glass-chip !min-h-12 !text-sm" disabled={send.isPending} onClick={() => send.mutate(e.id)}>{t('uiExportSendButton')}</Button>}
                </li>
              ))}</ul>
            )}
          </section>
        )}</Q>
        <section data-name="data.delete-card" className="glass-panel page-in flex flex-col gap-3 p-4">
          <p data-name="data.delete-title" className="m-0 font-heading font-bold text-danger">{t('uiDeleteAccount')}</p>
          {pending ? (
            <>
              <p data-name="data.delete-pending" className="m-0">{t('uiDeletePending', { date: formatDate(pending.graceUntil, lang) })}</p>
              <p data-name="data.delete-days" className="m-0 font-semibold tabular-nums">{t('uiDaysLeft', { n: daysLeft })}</p>
              <Button name="data.delete-cancel-button" variant="ghost" disabled={cancel.isPending} onClick={() => cancel.mutate()}>{t('uiCancel')}</Button>
            </>
          ) : (
            <>
              <p data-name="data.delete-ask" className="m-0 text-sm text-muted">{t('uiDeleteAskGrace', { days: DELETION_GRACE_DAYS })}</p>
              <DangerButton name="data.delete-button" onClick={() => setAsk(true)}>{t('uiDeleteAccount')}</DangerButton>
            </>
          )}
        </section>
        <ConfirmDialog name="data.delete-dialog" open={ask} onOpenChange={setAsk} title={t('uiDeleteAccount')} description={t('uiDeleteAskGrace', { days: DELETION_GRACE_DAYS })} confirmLabel={t('uiDeleteSendButton')} onConfirm={() => request.mutate()} busy={request.isPending} />
      </Screen>
    </Authed>
  );
}

/** A row that opens the support bot in Telegram. */
function BotRow({ label, name }: { label: string; name: string }) {
  return (
    <a href={botUrl} target="_blank" rel="noreferrer" data-name={name} className={GLASS_ROW} onClick={(e) => { e.preventDefault(); if (botUrl) openTelegramUrl(botUrl); }}>
      <RowIcon icon={EnvelopeSimple} />
      <span className="min-w-0 flex-1">{label}</span>
      <CaretRight aria-hidden size={20} className="shrink-0 text-muted rtl:-scale-x-100" />
    </a>
  );
}

/** The six questions of the Help page; the answer keys are checked against the code (PR notes). `link` adds one button under the answer. */
const FAQ: readonly { q: Key; a: Key; link?: 'privacy' | 'data' }[] = [
  { q: 'uiHelpQ1', a: 'uiHelpA1' }, { q: 'uiHelpQ2', a: 'uiHelpA2' }, { q: 'uiHelpQ3', a: 'uiHelpA3' },
  { q: 'uiHelpQ4', a: 'uiHelpA4' }, { q: 'uiHelpQ5', a: 'uiHelpA5', link: 'privacy' }, { q: 'uiHelpQ6', a: 'uiHelpA6', link: 'data' },
];

/** One question that opens and closes its answer (decision 89): a button with aria-expanded, the answer is the region it controls. */
function FaqItem({ n, question, children }: { n: number; question: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = `help-faq-${n}`;
  return (
    <div data-name={`help.faq-${n}`} className="glass-chip flex flex-col gap-1 rounded-(--radius-base) p-3">
      <button type="button" aria-expanded={open} aria-controls={id} data-name={`help.faq-${n}-question`} onClick={() => setOpen((v) => !v)}
        className="press flex w-full items-center gap-3 text-left font-bold">
        <span className="min-w-0 flex-1">{question}</span>
        <CaretDown aria-hidden size={18} className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      <div id={id} hidden={!open} data-name={`help.faq-${n}-answer`} className="flex flex-col gap-2 pt-1 text-sm leading-relaxed text-muted">
        {children}
      </div>
    </div>
  );
}

/** Decision 89: the Help page. Two buttons open the bot's support intakes (/start feedback, /start paysupport), six questions with answers
 *  that state only what the product does, a short note on reporting, and the bot link for translation mistakes. */
export function Help() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const openBot = (payload: 'feedback' | 'paysupport') => { if (botUrl) openTelegramUrl(`${botUrl}?start=${payload}`); };
  const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? String(v[k]) : m));
  return (
    <Authed>
      <Back />
      <Screen name="help" title={t('uiHelpTitle')} hint={t('uiHelpBody')}>
        {botUrl && (
          <div data-name="help.actions" className="flex flex-col gap-2">
            <Button name="help.bot-help-button" variant="primary" onClick={() => openBot('feedback')}>{t('uiHelpOpenBot')}</Button>
            <Button name="help.pay-help-button" variant="ghost" onClick={() => openBot('paysupport')}>{t('uiHelpPaySupport')}</Button>
          </div>
        )}
        <section data-name="help.faq" className="flex flex-col gap-2">
          <h2 data-name="help.faq-title" className="m-0 font-heading text-base font-bold">{t('uiHelpFaqTitle')}</h2>
          {FAQ.map((item, i) => (
            <FaqItem key={item.q} n={i + 1} question={t(item.q)}>
              <p className="m-0">{t(item.a).replace('{days}', String(DELETION_GRACE_DAYS)).replace('{data}', t('uiDataTitle')).replace('{delete}', t('uiDeleteAccount'))}</p>
              {item.link === 'privacy' && <Button name="help.faq-5-privacy-button" variant="ghost" onClick={() => openLegal('privacy', lang)}>{t('uiHelpLinkPrivacy')}</Button>}
              {item.link === 'data' && <Button name="help.faq-6-data-button" variant="ghost" onClick={() => navigate('/data')}>{t('uiHelpLinkData')}</Button>}
            </FaqItem>
          ))}
        </section>
        <section data-name="help.report" className="glass-chip flex flex-col gap-1 rounded-(--radius-base) p-3">
          <h2 data-name="help.report-title" className="m-0 font-heading text-base font-bold">{t('uiHelpReportTitle')}</h2>
          <p data-name="help.report-body" className="m-0 text-sm leading-relaxed text-muted">{fill(t('uiHelpReportBody'), { report: t('uiReport') })}</p>
        </section>
        {botUrl && (
          <GlassGroup name="help.group">
            <BotRow name="help.translation-link" label={t('uiHelpTranslation')} />
          </GlassGroup>
        )}
      </Screen>
    </Authed>
  );
}

/** The published privacy policy and terms of use in the person's language: opened with Telegram's openLink (an absolute URL on the API origin).
 *  `glass`: the About page's glass rows; the Blocked page keeps its plain rows. */
function LegalLinks({ glass = false }: { glass?: boolean }) {
  const { t, lang } = useI18n();
  return (
    <>
      {([['privacy', 'uiLegalPrivacy', ShieldCheck], ['terms', 'uiLegalTerms', FileText]] as const).map(([kind, k, Glyph]) => (
        <a key={kind} href={legalUrl(kind, lang)} data-name={`legal.${kind}-link`} target="_blank" rel="noreferrer" onClick={(e) => { e.preventDefault(); openLegal(kind, lang); }} className={glass ? GLASS_ROW : ROW}>
          {glass ? <RowIcon icon={Glyph} /> : <Icon name="link" className="text-accent-text" />}
          <span className="min-w-0 flex-1">{t(k)}</span>
          {glass && <CaretRight aria-hidden size={20} className="shrink-0 text-muted rtl:-scale-x-100" />}
        </a>
      ))}
    </>
  );
}

/** Stitch 56: logo, version, legal links and contact. */
/** Ilova haqida (decision 88): the app's own logo, the brand line, the build's version, help, the legal pages and the news channel. */
export function About() {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <Authed>
      <Back />
      <Screen name="about" title={t('uiAboutTitle')} hint={t('uiAboutBody', { tagline: t('uiTagline') })}>
        <section data-name="about.card" className="glass-panel page-in flex flex-col items-center gap-2 py-6 text-center">
          <span aria-hidden data-name="about.logo" className="flex h-24 w-24 items-center justify-center"><SplashIcon className="h-full w-full" /></span>
          <p data-name="about.app-name" className="m-0 font-heading text-h4 font-bold">Archajon</p>
          <p data-name="about.version" className="m-0 text-sm text-muted">{t('uiVersion', { v: __APP_VERSION__ })}</p>
        </section>
        <GlassGroup name="about.links-group">
          <NavRow name="about.help-row" icon={Question} label={t('uiHelpTitle')} onClick={() => navigate('/help')} />
          <LegalLinks glass />
          <NavRow name="about.news-row" icon={Megaphone} label={t('uiNewsChannel')} onClick={openNewsChannel} />
          {botUrl && <BotRow name="about.contact-link" label={t('uiAboutContact')} />}
        </GlassGroup>
        <p data-name="about.copyright" className="m-0 text-center text-sm text-muted">© {new Date().getFullYear()} Archajon</p>
      </Screen>
    </Authed>
  );
}

/** Stitch 08 + decision 87: the account status from GET /v1/me/moderation and the restriction flag of the session. Three states: appeal pending, restricted (with the appeal form), active. */
type Restriction = { id: number; kind: string; reason: string; expiresAt: string | null; createdAt: string; appealStatus: string | null };

function RestrictionFacts({ a }: { a: Restriction }) {
  const { t, lang } = useI18n();
  return (
    <dl data-name="blocked.action-facts" className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
      <dt className="text-muted">{t('uiFactReason')}</dt><dd className="m-0 text-end font-semibold">{a.reason}</dd>
      <dt className="text-muted">{t('uiFactStart')}</dt><dd className="m-0 text-end font-semibold">{formatDate(a.createdAt, lang)}</dd>
      <dt className="text-muted">{t('uiFactEnds')}</dt><dd className="m-0 text-end font-semibold">{a.expiresAt ? formatDate(a.expiresAt, lang) : t('uiBlockPermanent')}</dd>
      <dt className="text-muted">{t('uiFactAppealNo')}</dt><dd className="m-0 text-end font-semibold tabular-nums">#{a.id}</dd>
      <dt className="text-muted">{t('uiFactStatus')}</dt><dd className="m-0 text-end font-semibold">{a.appealStatus ?? '—'}</dd>
    </dl>
  );
}

export function Blocked() {
  const { t, lang } = useI18n();
  const { boot } = useBoot();
  const toast = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  useBackButton(() => navigate('/profile', { replace: true }));
  const q = useQuery({ ...moderationQuery(api), enabled: boot.status === 'ready' });
  const [text, setText] = useState('');
  const appeal = useMutation({
    mutationFn: (id: number) => unwrap(api.POST('/v1/moderation/{id}/appeal', { params: { path: { id } }, body: { body: text.trim() } })),
    onSuccess: async () => { haptic.notify('success'); toast(t('uiAppealSent'), 'success'); setText(''); await qc.invalidateQueries({ queryKey: ['me', 'moderation'] }); },
    onError: (e) => toast(t(e instanceof ApiFailure && e.status === 409 ? 'uiAppealSent' : 'uiErrorTitle'), 'error'),
  });
  const restricted = boot.status === 'ready' && boot.restricted === true;
  return (
    <Authed>
      <Screen name="blocked" title={t('uiBlockedTitle')}>
        <Q q={q}>{(d) => {
          const pending = d.actions.find((a) => a.appealStatus === 'open');
          const ban = d.actions.find((a) => a.kind === 'ban') ?? d.actions[0];
          const appealable = ban && ban.appealStatus === null ? ban : undefined;
          if (pending) {
            return (
              <Card name="blocked.pending" className="flex flex-col gap-3">
                <p data-name="blocked.pending-text" className="m-0 font-heading text-h4 font-bold">{t('uiHisobPending')}</p>
                <RestrictionFacts a={pending} />
              </Card>
            );
          }
          if (restricted) {
            return (
              <>
                <div aria-hidden data-name="blocked.lock-icon" className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-surface-2 text-accent-text"><Icon name="lock" size={44} /></div>
                <Card name="blocked.restricted" className="flex flex-col gap-3">
                  <p data-name="blocked.restricted-text" className="m-0 font-heading text-h4 font-bold">{t('uiHisobRestricted')}</p>
                  <p className="m-0 text-sm text-muted">{t('uiBlockedBody')}</p>
                  {ban && <RestrictionFacts a={ban} />}
                  <p data-name="blocked.limits" className="m-0 text-sm">{t('uiHisobLimits')}</p>
                </Card>
                {appealable && (
                  <div data-name="blocked.appeal" className="flex flex-col gap-2">
                    <label htmlFor="appeal" data-name="blocked.appeal-label" className="font-semibold">{t('uiAppealLabel')}</label>
                    <textarea id="appeal" data-name="blocked.appeal-input" value={text} rows={5} maxLength={1000} onChange={(e) => setText(e.target.value)} className="w-full resize-none rounded-(--radius-base) border border-primary bg-surface p-4 text-lg outline-none focus-visible:border-accent" />
                    <Button name="blocked.appeal-send-button" variant="accent" disabled={text.trim().length < 5 || appeal.isPending} onClick={() => appeal.mutate(appealable.id)}>{t('uiAppealSend')}</Button>
                  </div>
                )}
                <Group name="blocked.legal-group"><LegalLinks /></Group>
              </>
            );
          }
          return (
            <>
              <div aria-hidden data-name="blocked.lock-icon" className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-surface-2 text-accent-text"><ShieldCheck size={44} /></div>
              <p data-name="blocked.active-text" className="m-0 text-center font-heading text-h4 font-bold">{t('uiHisobActive')}</p>
            </>
          );
        }}</Q>
      </Screen>
    </Authed>
  );
}
