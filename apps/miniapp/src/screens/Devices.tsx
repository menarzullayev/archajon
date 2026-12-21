import '../styles/lazy.css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { unwrap } from '../api/client.ts';
import { ApiFailure, errorKey } from '../api/errors.ts';
import { api } from '../api/index.ts';
import { formatDateTime } from '../i18n/format.ts';
import { useI18n } from '../i18n/index.tsx';
import { Authed, Back } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';
import { ErrorState } from '../ui/States.tsx';
import { useToast } from '../ui/Toast.tsx';

// Qurilmalar: where this person is signed in, and "boshqa qurilmalardan chiqish" (every other sign-in ends at once).
const KEY = ['me', 'sessions'] as const;
type Platform = 'ios' | 'android' | 'tdesktop' | 'macos' | 'web' | 'other';
const PLATFORM_KEY: Record<Platform, 'uiPlatformIos' | 'uiPlatformAndroid' | 'uiPlatformTdesktop' | 'uiPlatformMacos' | 'uiPlatformWeb' | 'uiPlatformOther'> = {
  ios: 'uiPlatformIos', android: 'uiPlatformAndroid', tdesktop: 'uiPlatformTdesktop', macos: 'uiPlatformMacos', web: 'uiPlatformWeb', other: 'uiPlatformOther',
};

export function Devices() {
  const { t, lang } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: () => unwrap(api.GET('/v1/me/sessions')) });
  const revoke = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/me/sessions/revoke-others')),
    onSuccess: (r) => { void qc.invalidateQueries({ queryKey: KEY }); toast(t('uiDevicesRevoked', { n: r.revoked })); },
    onError: (e) => toast(t(errorKey(e instanceof ApiFailure ? e.code : 'INTERNAL'))),
  });
  const sessions = q.data?.sessions ?? [];
  const others = sessions.filter((s) => !s.current).length;
  return (
    <Authed>
      <Back to="/settings" />
      <Screen name="devices" title={t('uiDevicesTitle')} hint={t('uiDevicesHint')}>
        {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
        {!q.isError && sessions.length === 0 && <p data-name="devices.empty" className="m-0 text-center text-muted">{t('uiDevicesEmpty')}</p>}
        <ul data-name="devices.list" className="m-0 flex list-none flex-col gap-2 p-0">
          {sessions.map((s) => (
            <li key={s.id} data-name="devices.item" className="glass-panel flex flex-col gap-1 p-3">
              <span className="flex items-center justify-between gap-2 font-heading font-bold">
                <span>{t(PLATFORM_KEY[(s.platform ?? 'other') as Platform])}</span>
                {s.current && <span data-name="devices.current" className="text-sm text-accent-text">{t('uiDevicesCurrent')}</span>}
              </span>
              <span className="text-sm text-muted">{formatDateTime(s.issuedAt, lang)}</span>
            </li>
          ))}
        </ul>
        {others > 0 && (
          <Button name="devices.revoke-others" variant="accent" busy={revoke.isPending} onClick={() => revoke.mutate()}>{t('uiDevicesRevokeOthers')}</Button>
        )}
      </Screen>
    </Authed>
  );
}
