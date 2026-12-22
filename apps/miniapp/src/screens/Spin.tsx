import '../styles/lazy.css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { unwrap } from '../api/client.ts';
import { api } from '../api/index.ts';
import { useI18n } from '../i18n/index.tsx';
import { Authed, Back } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';

// Idea 19: the daily spin. One free spin a day, bonus spins for invited friends who played; the collection shows what was won.
// The key of a spin is made once per tap and sent again on a retry, so a retried request never spins twice.
const spinState = { queryKey: ['spin'] as const, queryFn: () => unwrap(api.GET('/v1/spin')), staleTime: 0 };

export function Spin() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const state = useQuery(spinState);
  const [key, setKey] = useState<string>(() => crypto.randomUUID());
  const [last, setLast] = useState<{ glyph: string; rarity: string } | null>(null);
  const spin = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/spin', { body: { key } })),
    onSuccess: async (r) => {
      setLast({ glyph: r.prize.glyph, rarity: r.prize.rarity });
      setKey(crypto.randomUUID());   // the next tap is a new spin
      await qc.invalidateQueries({ queryKey: ['spin'] });
    },
  });
  const s = state.data;
  const can = !!s && (s.freeAvailable || s.bonusAvailable > 0);
  return (
    <Authed>
      <Back to="/profile" />
      <Screen name="spin" title={t('uiSpinTitle')} hint={t('uiSpinHint')}>
        <div data-name="spin.panel" className="glass-panel flex flex-col items-center gap-3 p-4">
          <p data-name="spin.result" aria-live="polite" className="m-0 text-5xl">{last?.glyph ?? '🎡'}</p>
          <p data-name="spin.status" className="m-0 text-sm text-muted">
            {s ? (s.freeAvailable ? t('uiSpinFree') : t('uiSpinNoFree')) : ''}
            {s && s.bonusAvailable > 0 ? ` · ${t('uiSpinBonus', { n: s.bonusAvailable })}` : ''}
          </p>
          <Button name="spin.button" variant="accent" busy={spin.isPending} disabled={!can || spin.isPending} onClick={() => spin.mutate()}>{t('uiSpinButton')}</Button>
          {spin.error ? <p role="alert" data-name="spin.error" className="m-0 text-sm">{t('uiSpinNone')}</p> : null}
          {s ? <p data-name="spin.pity" className="m-0 text-xs text-muted">{t('uiSpinPity', { n: s.pity.since, need: s.pity.guaranteeAt - 1 })}</p> : null}
        </div>
        <section data-name="spin.collection" className="glass-panel flex flex-col gap-2 p-4">
          <h2 className="m-0 font-heading text-base font-bold">{t('uiSpinCollection')}</h2>
          <ul data-name="spin.collection-list" className="m-0 grid list-none grid-cols-4 gap-2 p-0">
            {(s?.collection ?? []).map((c) => (
              <li key={c.id} data-name={`spin.prize-${c.id}`} className={`flex flex-col items-center rounded-(--radius-base) p-2 ${c.count > 0 ? '' : 'opacity-30'}`}>
                <span aria-hidden className="text-2xl">{c.glyph}</span>
                <span className="text-xs">{c.count > 0 ? `×${c.count}` : '—'}</span>
              </li>
            ))}
          </ul>
        </section>
      </Screen>
    </Authed>
  );
}
