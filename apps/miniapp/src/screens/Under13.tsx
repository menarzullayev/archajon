import { useI18n } from '../i18n/index.tsx';
import { closeApp } from '../telegram/index.ts';
import { ScenePine } from '../ui/art.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { Icon } from '../ui/icons.tsx';
import { Screen } from '../ui/Screen.tsx';

export function Under13() {
  const { t } = useI18n();
  return (
    <Screen align="center" art={<ScenePine mood="sleep" className="mt-6 w-60" />} title={t('uiUnder13Title')} footer={<Button variant="accent" onClick={closeApp}>{t('uiClose')}</Button>}>
      <Card className="flex w-full items-start gap-3 text-start"><Icon name="shield" className="mt-0.5 shrink-0 text-accent-text" /><p className="m-0 text-muted">{t('uiUnder13Body')}</p></Card>
    </Screen>
  );
}
