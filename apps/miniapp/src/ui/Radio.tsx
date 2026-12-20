import * as RadixRadio from '@radix-ui/react-radio-group';
import type { ComponentProps } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { dirOf } from '../i18n/translate.ts';

/** Radix radio groups take their layout and arrow-key direction from their own `dir` (default ltr), not from the page:
 *  every group gets the app's direction, so Arabic mirrors segmented controls and choice lists (owner decision 85). */
function Root(props: ComponentProps<typeof RadixRadio.Root>) {
  const { lang } = useI18n();
  return <RadixRadio.Root dir={dirOf(lang)} {...props} />;
}

export const Radio = { Root, Item: RadixRadio.Item, Indicator: RadixRadio.Indicator };
