import '../styles/lazy.css';
import { useNavigate } from 'react-router';
import { useI18n } from '../i18n/index.tsx';
import { closeApp } from '../telegram/index.ts';
import { ScenePine } from '../ui/art.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { Icon } from '../ui/icons.tsx';
import { Screen } from '../ui/Screen.tsx';

export function Under13() {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <Screen name="under-13" align="center" art={<ScenePine name="under-13.art" mood="sleep" className="mt-6 w-60" />} title={t('uiUnder13Title')}
      footer={<><Button name="under-13.close-button" variant="accent" onClick={closeApp}>{t('uiClose')}</Button><Button name="under-13.reselect-button" variant="ghost" onClick={() => navigate('/age', { replace: true })}>{t('uiU13Reselect')}</Button></>}>
      <Card name="under-13.card" className="flex w-full flex-col gap-3 text-start">
        <div className="flex items-start gap-3"><Icon data-name="under-13.shield-icon" name="shield" className="mt-0.5 shrink-0 text-accent-text" /><p data-name="under-13.body" className="m-0 text-muted">{t('uiUnder13Body')}</p></div>
        <p data-name="under-13.erased" className="m-0 text-muted">{t('uiU13Erased')}</p>
      </Card>
    </Screen>
  );
}
