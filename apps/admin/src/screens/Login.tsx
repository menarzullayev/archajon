import { useState } from 'react';
import { OIDC_CLIENT_ID } from '../config.ts';
import { startLogin } from '../auth/oidc.ts';
import { useI18n } from '../i18n/index.tsx';
import { Button, Card } from '../ui/kit.tsx';

/** Browser sign-in: Telegram OIDC (code + PKCE). Without VITE_TG_OIDC_CLIENT_ID the button is disabled and says why. */
export function Login({ error, clientId = OIDC_CLIENT_ID }: { error: string | null; clientId?: string }) {
  const { t, err } = useI18n();
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto flex min-h-full max-w-md flex-col justify-center gap-4 p-4">
      <h1 className="text-2xl">{t('loginTitle')}</h1>
      <Card>
        <p className="m-0">{t('loginHint')}</p>
        {error && <div role="alert" className="text-danger">{t('loginFailed')} {err(error)}</div>}
        <Button disabled={!clientId || busy} onClick={() => { setBusy(true); void startLogin(clientId); }}>{t('loginTelegram')}</Button>
        {!clientId && <p role="note" className="m-0 text-sm text-muted">{t('loginUnset')}</p>}
      </Card>
    </div>
  );
}
