import '../styles/lazy.css';
import { Radio } from '../ui/Radio.tsx';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { unwrap } from '../api/client.ts';
import { useMe } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { deviceTimezone } from '../api/timezone.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { haptic } from '../telegram/index.ts';
import { Authed, Back, Q } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/icons.tsx';
import { ChoiceRow } from '../ui/Option.tsx';
import { Screen } from '../ui/Screen.tsx';
import { ErrorState } from '../ui/States.tsx';
import { useToast } from '../ui/Toast.tsx';

import { REGIONS, regionKey, type Region } from '../regions.ts';
export { REGIONS, regionKey, type Region };

/** Stitch 06: country (names from the browser's Intl data, search), the time zone (device zone, changeable from the Intl list) and,
 *  for Uzbekistan, the region that the regional ranking needs. The API has no country field: the country only decides whether the region list shows. */
const COUNTRIES = ['UZ', 'KZ', 'TJ', 'KG', 'TM', 'RU', 'TR'] as const;
// Chromium ships no Uzbek region names (Intl answers with the bare code or English), so Uzbek uses its own names
const UZ_NAMES: Record<string, string> = { UZ: "O'zbekiston", KZ: "Qozog'iston", TJ: 'Tojikiston', KG: "Qirg'iziston", TM: 'Turkmaniston', RU: 'Rossiya', TR: 'Turkiya' };
const ZONE_LIST_MAX = 60;
const allZones = (): string[] => {
  const zones = (Intl as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  return zones.length ? zones : [deviceTimezone() ?? 'UTC'];
};

/** Stitch 06 + 33: country, time zone and region in one save (PUT /v1/me). */
export function RegionPick() {
  const me = useMe(true);
  return (
    <Authed>
      <Back to="/profile" />
      <Q q={me} rows={6}>{(m) => <RegionForm saved={{ region: m.region as Region | null, timezone: m.timezone }} />}</Q>
    </Authed>
  );
}

function RegionForm({ saved }: { saved: { region: Region | null; timezone: string } }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [country, setCountry] = useState<string>('UZ');
  const [query, setQuery] = useState('');
  const [region, setRegion] = useState<Region | 'other' | null>(null);
  const [zone, setZone] = useState<string | null>(null);
  const [zoneOpen, setZoneOpen] = useState(false);
  const [zoneQuery, setZoneQuery] = useState('');
  const names = useMemo(() => new Intl.DisplayNames([lang], { type: 'region' }), [lang]);
  const name = (code: string) => (code === 'other' ? t('uiCountryOther') : (lang === 'uz' ? UZ_NAMES[code] : undefined) ?? names.of(code) ?? code);
  const q = query.trim().toLocaleLowerCase(lang);
  const shown = [...COUNTRIES, 'other'].filter((c) => name(c).toLocaleLowerCase(lang).includes(q));
  const zoneNow = zone ?? saved.timezone;
  const zoneMatches = useMemo(() => allZones().filter((z) => z.toLocaleLowerCase('en').includes(zoneQuery.trim().toLocaleLowerCase('en'))).slice(0, ZONE_LIST_MAX), [zoneQuery]);
  const regionNow = region ?? saved.region;
  // Uzbekistan needs a region (or "Boshqa") before saving; other countries save the time zone alone (owner decision 86)
  const canSave = country !== 'UZ' || regionNow !== null;
  const device = deviceTimezone() ?? '';
  const detectedUz = device === 'Asia/Tashkent' || device === 'Asia/Samarkand';

  const save = useMutation({
    mutationFn: async () => {
      const body: { region?: Region | null; timezone?: string } = {};
      // "Boshqa" (ARCHA.57 G7) leaves the regional ranking: the region is cleared
      if (country === 'UZ' && region === 'other' && saved.region) body.region = null;
      else if (country === 'UZ' && region && region !== 'other' && region !== saved.region) body.region = region;
      if (zone && zone !== saved.timezone) body.timezone = zone;
      if (Object.keys(body).length) await unwrap(api.PUT('/v1/me', { body }));
    },
    onSuccess: async () => { haptic.notify('success'); toast(t('uiRegionSaved'), 'success'); await qc.invalidateQueries({ queryKey: ['me'] }); await qc.invalidateQueries({ queryKey: ['leaderboard'] }); navigate('/profile', { replace: true }); },
  });
  if (save.error) return <ErrorState error={save.error} onRetry={() => save.reset()} />;

  return (
    <Screen name="region" title={t('uiWhereFrom')} hint={t('uiWhereFromHint')} footer={<>{!canSave && <p data-name="region.pick-first-hint" className="m-0 text-center text-sm text-muted">{t('uiRegionPickFirst')}</p>}<Button name="region.done-button" variant="accent" disabled={!canSave} busy={save.isPending} onClick={() => save.mutate()}>{t('uiDone')}</Button></>}>
      <input type="search" data-name="region.search-input" value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t('uiSearch')} placeholder={t('uiRegionSearch')}
        className="glass-chip min-h-(--size-input) w-full rounded-full px-5 text-lg outline-none focus-visible:border-accent" />
      <Radio.Root value={country} onValueChange={setCountry} aria-label={t('uiWhereFrom')} className="flex flex-col gap-2">
        {shown.map((c) => (
          <ChoiceRow key={c} name={`region.country-${c.toLowerCase()}`} value={c} glass
            leading={<span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-ink">{c === 'other' ? <Icon name="globe" size={20} /> : c}</span>}
            badge={c === 'UZ' && detectedUz ? <span data-name="region.auto-detected-badge" className="rounded-full border border-accent px-2 py-0.5 text-xs font-semibold text-accent-text">{t('uiAutoDetected')}</span> : undefined}>
            {name(c)}
          </ChoiceRow>
        ))}
      </Radio.Root>

      {country === 'UZ' ? (
        <>
          <p data-name="region.region-title" className="m-0 font-heading font-bold">{t('uiRegionTitle')}</p>
          <Radio.Root value={regionNow ?? ''} onValueChange={(v) => setRegion(v as Region | 'other')} aria-label={t('uiRegionTitle')} className="flex flex-col gap-2">
            {REGIONS.map((r) => <ChoiceRow key={r} name={`region.region-${r}`} value={r} glass>{t(`uiRegion_${r}` as Key)}</ChoiceRow>)}
            <ChoiceRow name="region.region-other" value="other" glass>{t('uiRegionOther')}</ChoiceRow>
          </Radio.Root>
        </>
      ) : (
        <p data-name="region.only-uz-note" className="m-0 text-sm text-muted">{t('uiRegionOnlyUz')}</p>
      )}

      {/* the time zone is a secondary row at the bottom: it follows the country and region (owner decision 86) */}
      <div data-name="region.zone-panel" className="flex items-center justify-between gap-3 px-1 py-2">
        <p data-name="region.zone-line" className="m-0 text-sm text-muted">{t('uiTimezoneLine', { zone: zoneNow.replaceAll('_', ' ') })}</p>
        <button type="button" data-name="region.zone-change-button" onClick={() => setZoneOpen((o) => !o)} aria-expanded={zoneOpen} className="press min-h-12 px-2 font-semibold text-accent-text">{t('uiChange')}</button>
      </div>
      {zoneOpen && (
        <div className="flex flex-col gap-2">
          <input type="search" data-name="region.zone-search-input" value={zoneQuery} onChange={(e) => setZoneQuery(e.target.value)} aria-label={t('uiSearch')} placeholder={t('uiSearch')}
            className="glass-chip min-h-(--size-input) w-full rounded-full px-5 text-lg outline-none focus-visible:border-accent" />
          <ul data-name="region.zone-list" className="m-0 flex max-h-64 list-none flex-col gap-1 overflow-y-auto p-0">
            {zoneMatches.map((z) => (
              <li key={z}><button type="button" data-name="region.zone-button" aria-pressed={z === zoneNow} onClick={() => setZone(z)} className="press glass-chip min-h-10 w-full rounded-(--radius-base) px-3 text-start text-sm">{z.replaceAll('_', ' ')}</button></li>
            ))}
          </ul>
        </div>
      )}
      {/* room for the pinned "Tayyor" footer: the last row stays above it, safe area included */}
      <div aria-hidden className="h-[calc(7rem+env(safe-area-inset-bottom,0px))] shrink-0" />
    </Screen>
  );
}
