import { IconContext, type IconWeight } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { LOOKS, LOOK_CATEGORIES, LOOK_DEFAULTS, type LookSelection } from '@archajon/shared/looks';
import { meQuery } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { useBoot } from '../boot.tsx';

// shortcut: icon sets are Phosphor weights; real Material/Fluent sets need new packages (licence: owner checks)
export const ICON_WEIGHTS: Record<string, IconWeight> = {
  duotone: 'duotone',
  line: 'regular',
  material: 'fill',
  fluent: 'bold',
  phosphor: 'light',
};
export const iconWeightOf = (icons: string): IconWeight => ICON_WEIGHTS[icons] ?? 'duotone';

export type LookTheme = (typeof LOOKS.theme)[number]['id'];
export const normalizeTheme = (theme: string | undefined): LookTheme =>
  (LOOKS.theme.some((i) => i.id === theme) ? (theme as LookTheme) : 'night');

/** Any /v1/me or /v1/looks answer -> a full selection with the defaults for anything missing or unknown. */
export function normalizeLook(raw: unknown): LookSelection {
  const s = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out: LookSelection = { ...LOOK_DEFAULTS };
  for (const category of LOOK_CATEGORIES) {
    const id = s[category];
    if (typeof id === 'string' && LOOKS[category].some((i) => i.id === id)) out[category] = id;
  }
  return out;
}

interface LookCtx {
  look: LookSelection;
  applyLook: (look: LookSelection) => void;
  iconWeight: IconWeight;
}
const Ctx = createContext<LookCtx>({ look: LOOK_DEFAULTS, applyLook: () => {}, iconWeight: 'duotone' });

export function useLook(): LookCtx {
  return useContext(Ctx);
}

/** Applies the person's saved look (theme, icon weight, and the sky/star read by the tree scenes) from /v1/me on boot.
 *  Until /v1/me answers the defaults (night, duotone, aurora sky, particle star) are used, so no other theme flashes. */
export function LookProvider({ children }: { children: ReactNode }) {
  const { boot } = useBoot();
  const qc = useQueryClient();
  const me = useQuery({ ...meQuery(api), enabled: boot.status === 'ready' });
  const [look, setLook] = useState<LookSelection>(LOOK_DEFAULTS);
  const serverLook = me.data?.look;
  const serverKey = serverLook ? JSON.stringify(serverLook) : '';
  useLayoutEffect(() => {
    if (serverLook) setLook(normalizeLook(serverLook));
    // `serverKey` is the stable identity of the server look object
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverKey]);
  useLayoutEffect(() => {
    document.documentElement.dataset.lookTheme = normalizeTheme(look.theme);
  }, [look.theme]);
  const applyLook = useCallback((next: LookSelection) => {
    const n = normalizeLook(next);
    setLook(n);
    qc.setQueryData(['me'], (old: unknown) => (old && typeof old === 'object' ? { ...(old as object), look: n } : old));
  }, [qc]);
  const iconWeight = iconWeightOf(look.icons);
  const value = useMemo<LookCtx>(() => ({ look, applyLook, iconWeight }), [look, applyLook, iconWeight]);
  const iconValue = useMemo(() => ({ weight: iconWeight }), [iconWeight]);
  return (
    <Ctx.Provider value={value}>
      <IconContext.Provider value={iconValue}>{children}</IconContext.Provider>
    </Ctx.Provider>
  );
}
