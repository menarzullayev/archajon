import { useI18n } from '../i18n/index.tsx';
import { closeApp } from '../telegram/index.ts';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';

export function Under13() {
  const { t } = useI18n();
  return (
    <Screen title={t('uiUnder13Title')} hint={t('uiUnder13Body')} footer={<Button variant="ghost" onClick={closeApp}>{t('uiClose')}</Button>} />
  );
}
