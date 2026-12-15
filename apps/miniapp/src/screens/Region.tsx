import * as Radio from '@radix-ui/react-radio-group';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { unwrap } from '../api/client.ts';
import { useMe } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { haptic } from '../telegram/index.ts';
import { Authed, Back, Q } from '../ui/Authed.tsx';
import { ChoiceRow } from '../ui/Option.tsx';
import { Screen } from '../ui/Screen.tsx';
import { ErrorState } from '../ui/States.tsx';
import { useToast } from '../ui/Toast.tsx';

export const REGIONS = ['toshkent_sh', 'toshkent_v', 'samarqand', 'buxoro', 'xorazm', 'navoiy', 'qashqadaryo', 'surxondaryo', 'jizzax', 'sirdaryo', 'fargona', 'andijon', 'namangan', 'qoraqalpogiston'] as const;
export type Region = (typeof REGIONS)[number];
export const regionKey = (r: string): Key | null => ((REGIONS as readonly string[]).includes(r) ? (`uiRegion_${r}` as Key) : null);

/** Stitch 06 + 33: pick the region (PUT /v1/me); the regional ranking needs it. */
export function RegionPick() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const me = useMe(true);
  const save = useMutation({
    mutationFn: (region: Region) => unwrap(api.PUT('/v1/me', { body: { region } })),
    onSuccess: async () => { haptic.notify('success'); toast(t('uiRegionSaved'), 'success'); await qc.invalidateQueries({ queryKey: ['me'] }); await qc.invalidateQueries({ queryKey: ['leaderboard'] }); navigate('/board', { replace: true }); },
  });
  if (save.error) return <ErrorState error={save.error} onRetry={() => save.reset()} />;
  return (
    <Authed>
      <Back to="/profile" />
      <Screen title={t('uiRegionTitle')} hint={t('uiRegionHint')}>
        <Q q={me}>{(m) => (
          <Radio.Root value={m.region ?? ''} onValueChange={(v) => save.mutate(v as Region)} aria-label={t('uiRegionTitle')} className="flex flex-col gap-2">
            {REGIONS.map((r) => <ChoiceRow key={r} value={r}>{t(`uiRegion_${r}` as Key)}</ChoiceRow>)}
          </Radio.Root>
        )}</Q>
      </Screen>
    </Authed>
  );
}
