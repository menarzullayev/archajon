import { useEffect } from 'react';
import { bindBackButton } from './index.ts';

export function useBackButton(onBack: (() => void) | null) {
  useEffect(() => bindBackButton(onBack), [onBack]);
}
