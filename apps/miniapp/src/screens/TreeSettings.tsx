import '../styles/lazy.css';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import * as Switch from '@radix-ui/react-switch';
import { useNavigate } from 'react-router';
import { unwrap } from '../api/client.ts';
import { ApiFailure } from '../api/errors.ts';
import { useMyTree } from '../api/hooks.ts';
import { api } from '../api/index.ts';
import { setVisibility, VISIBILITIES, type Visibility } from '../api/visibility.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Key } from '../i18n/translate.ts';
import { haptic } from '../telegram/index.ts';
import { Authed, Back, Q } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Field } from '../ui/Option.tsx';
import { Screen } from '../ui/Screen.tsx';
import { useToast } from '../ui/Toast.tsx';
import { titleOk } from '../flows/draft.ts';
import { ConfirmDialog, DangerButton, GlassChoice, GlassChoiceGroup } from './profile/parts.tsx';

const VIS_KEYS: Record<Visibility, Key> = { link: 'uiVisLink', unlisted: 'uiVisUnlisted', closed: 'uiVisClosed' };

/** Stitch 13 + 23: rename (PATCH), who can guess (visibility adapter), delete with confirmation (DELETE).
 *  Owner decision 36: the rename sits on a glass panel, Save is the one gold button, the picks are glass rows, delete is a red outline. */
export function TreeSettings() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const tree = useMyTree(true);
  const [title, setTitle] = useState<string | null>(null);
  const [vis, setVis] = useState<Visibility | null>(null);
  const [ask, setAsk] = useState(false);
  const id = tree.data?.id ?? '';
  const rename = useMutation({
    mutationFn: (s: string) => unwrap(api.PATCH('/v1/trees/{id}', { params: { path: { id } }, body: { title: s.trim() } })),
    onSuccess: async () => { haptic.notify('success'); toast(t('uiSaved'), 'success'); await qc.invalidateQueries({ queryKey: ['trees'] }); },
    onError: () => toast(t('uiErrorTitle'), 'error'),
  });
  const visibility = useMutation({
    mutationFn: (v: Visibility) => setVisibility(id, v),
    onSuccess: (v) => { setVis(v); toast(t('uiSaved'), 'success'); },
    onError: (e) => toast(t(e instanceof ApiFailure && (e.status === 404 || e.status === 405) ? 'uiVisUnavailable' : 'uiErrorTitle'), 'error'),
  });
  const [findOn, setFindOn] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);
  const find = useMutation({
    mutationFn: (on: boolean) => unwrap(api.PUT('/v1/trees/{id}/find-number', { params: { path: { id } }, body: { on } })),
    onSuccess: async (r) => { setFindOn(r.findNumber !== null); haptic.notify('success'); toast(t('uiSaved'), 'success'); await qc.invalidateQueries({ queryKey: ['trees'] }); },
    onError: () => toast(t('uiErrorTitle'), 'error'),
  });
  const remove = useMutation({
    mutationFn: () => unwrap(api.DELETE('/v1/trees/{id}', { params: { path: { id } } })),
    onSuccess: async () => { toast(t('uiTreeDeleted'), 'success'); qc.removeQueries({ queryKey: ['trees'] }); navigate('/home', { replace: true }); },
    onError: () => toast(t('uiErrorTitle'), 'error'),
  });
  return (
    <Authed>
      <Back to="/home" />
      <Screen name="tree-settings" title={t('uiTreeSettings')}>
        <Q q={tree}>{(d) => {
          const shown = title ?? d.title;
          return (
            <>
              <section data-name="tree-settings.rename-panel" className="glass-panel page-in flex flex-col p-4">
                <Field name="tree-settings.title-input" id="tree-title" label={t('uiRenameTree')} hint={t('uiTitleHint')} counter={`${[...shown].length}/32`} value={shown} maxLength={32} onChange={(e) => setTitle(e.target.value)} />
              </section>
              <Button name="tree-settings.save-button" variant="accent" disabled={!titleOk(shown) || shown.trim() === d.title || rename.isPending} onClick={() => rename.mutate(shown)}>{t('uiSave')}</Button>
              <h2 data-name="tree-settings.visibility-title" className="mt-3 text-h4">{t('uiVisibility')}</h2>
              <GlassChoiceGroup name="tree-settings.visibility-list" label={t('uiVisibility')} value={vis ?? ''} onValueChange={(v) => visibility.mutate(v as Visibility)}>
                {VISIBILITIES.map((v) => <GlassChoice key={v} name={`tree-settings.visibility-${v}`} value={v}>{t(VIS_KEYS[v])}</GlassChoice>)}
              </GlassChoiceGroup>
              <section data-name="tree-settings.find-panel" className="glass-panel mt-3 flex flex-col gap-2 p-4">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="find-number" className="font-semibold">{t('uiFindNumber')}</label>
                  <Switch.Root id="find-number" data-name="tree-settings.find-switch" checked={findOn ?? d.findNumber !== null} disabled={find.isPending} onCheckedChange={(on) => find.mutate(on)} className="relative h-7 w-12 rounded-full bg-surface-2 data-[state=checked]:bg-primary">
                    <Switch.Thumb className="block h-6 w-6 translate-x-0.5 rounded-full bg-surface shadow transition-transform data-[state=checked]:translate-x-[22px]" />
                  </Switch.Root>
                </div>
                <p className="m-0 text-sm text-muted">{t('uiFindNumberHint')}</p>
                {(findOn ?? d.findNumber !== null) && d.findNumber ? (
                  <div className="flex items-center justify-between gap-3">
                    <span data-name="tree-settings.find-number" className="font-mono text-2xl font-bold tracking-widest">{d.findNumber}</span>
                    <Button name="tree-settings.find-copy" variant="ghost" onClick={() => { void navigator.clipboard.writeText(d.findNumber!).then(() => { setCopied(true); toast(t('uiFindNumberCopied'), 'success'); }).catch(() => toast(t('uiErrorTitle'), 'error')); }}>{copied ? t('uiFindNumberCopied') : t('uiFindNumberCopy')}</Button>
                  </div>
                ) : null}
              </section>
              <div className="mt-3"><DangerButton name="tree-settings.delete-button" onClick={() => setAsk(true)}>{t('uiDeleteTree')}</DangerButton></div>
              <ConfirmDialog name="tree-settings.delete-dialog" open={ask} onOpenChange={setAsk} title={t('uiDeleteTree')} description={t('uiDeleteTreeAsk')} warn={t('uiDeleteTreeWarn', { n: d.guessCount })} onConfirm={() => remove.mutate()} busy={remove.isPending} />
            </>
          );
        }}</Q>
      </Screen>
    </Authed>
  );
}
