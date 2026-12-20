import '../styles/lazy.css';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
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
              <div className="mt-3"><DangerButton name="tree-settings.delete-button" onClick={() => setAsk(true)}>{t('uiDeleteTree')}</DangerButton></div>
              <ConfirmDialog name="tree-settings.delete-dialog" open={ask} onOpenChange={setAsk} title={t('uiDeleteTree')} description={t('uiDeleteTreeAsk')} warn={t('uiDeleteTreeWarn', { n: d.guessCount })} onConfirm={() => remove.mutate()} busy={remove.isPending} />
            </>
          );
        }}</Q>
      </Screen>
    </Authed>
  );
}
