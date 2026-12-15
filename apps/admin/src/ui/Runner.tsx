import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { callAction, type Risk } from '../api/admin.ts';
import { ApiFailure, codeOf } from '../api/errors.ts';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useI18n } from '../i18n/index.tsx';
import { Button, Modal, RiskBadge, Textarea } from './kit.tsx';

export interface Spec { name: string; input: Record<string, unknown>; title: string; body?: ReactNode; onDone?: (result: unknown) => void }
type Step =
  | { s: 'form' } | { s: 'busy' } | { s: 'error'; code: string } | { s: 'done' } | { s: 'expired' }
  | { s: 'pending'; token: string; expiresAt: number; preview: unknown };

const Ctx = createContext<(s: Spec) => void>(() => {});
export const useRunner = () => useContext(Ctx);

/**
 * The one dialog for every changing action (ARCHA.30): medium risk = a reason, then run; high risk = a reason, then the API prepares a
 * one-time token and the second step confirms it within 5 minutes (or cancels). The risk comes from the API's own catalogue.
 */
export function RunnerProvider({ children }: { children: ReactNode }) {
  const [spec, setSpec] = useState<Spec | null>(null);
  const open = useCallback((s: Spec) => setSpec(s), []);
  return <Ctx.Provider value={open}>{children}{spec && <ActionDialog key={spec.name + JSON.stringify(spec.input)} spec={spec} onClose={() => setSpec(null)} />}</Ctx.Provider>;
}

function ActionDialog({ spec, onClose }: { spec: Spec; onClose: () => void }) {
  const { t, err } = useI18n();
  const { entry } = useAuth();
  const qc = useQueryClient();
  const e = entry(spec.name);
  const risk: Risk = e?.risk ?? 'medium';
  const [reason, setReason] = useState('');
  const [step, setStep] = useState<Step>({ s: 'form' });
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (step.s !== 'pending') return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [step.s]);

  const fail = (x: unknown) => setStep(x instanceof ApiFailure && x.code === 'CONFIRM_INVALID' ? { s: 'expired' } : { s: 'error', code: codeOf(x) });
  const finish = (result: unknown) => { setStep({ s: 'done' }); void qc.invalidateQueries({ queryKey: ['admin'] }); spec.onDone?.(result); };
  const reasonOk = risk === 'low' || reason.trim().length >= 3;

  const submit = async () => {
    setStep({ s: 'busy' });
    try {
      const r = await callAction({ name: spec.name, input: spec.input, ...(risk === 'low' ? {} : { reason: reason.trim() }) });
      if (r.status === 'pending') { setNow(Date.now()); setStep({ s: 'pending', token: r.token, expiresAt: new Date(r.expiresAt).getTime(), preview: r.preview }); }
      else if (r.status === 'done') finish(r.result);
    } catch (x) { fail(x); }
  };
  const confirm = async (token: string) => {
    setStep({ s: 'busy' });
    try { const r = await callAction({ confirm: token }); if (r.status === 'done') finish(r.result); } catch (x) { fail(x); }
  };
  const cancel = async (token: string) => { await callAction({ cancel: token }).catch(() => {}); onClose(); };

  const left = step.s === 'pending' ? Math.max(0, Math.ceil((step.expiresAt - now) / 1000)) : 0;
  return (
    <Modal title={step.s === 'pending' ? t('dlgStep2') : step.s === 'expired' ? t('dlgExpired') : spec.title} onClose={onClose}>
      <div className="flex items-center gap-2"><RiskBadge risk={risk} />{e?.reveals && <span className="text-sm text-muted">{t('dlgReveal')}</span>}</div>
      {(step.s === 'form' || step.s === 'busy' || step.s === 'error') && (
        <>
          {spec.body}
          <p className="m-0 text-sm text-muted">{risk === 'high' ? t('dlgHigh') : risk === 'medium' ? t('dlgMedium') : ''}</p>
          {risk !== 'low' && (
            <div className="flex flex-col gap-1">
              <label htmlFor="reason" className="text-sm text-muted">{t('dlgReason')}</label>
              <Textarea id="reason" value={reason} maxLength={300} onChange={(ev) => setReason(ev.target.value)} />
              {reason.length > 0 && !reasonOk && <span role="alert" className="text-sm text-danger">{t('dlgReasonErr')}</span>}
            </div>
          )}
          {step.s === 'error' && <div role="alert" className="text-danger">{err(step.code)}</div>}
          <div className="flex gap-3">
            <Button variant="ghost" className="flex-1" onClick={onClose}>{t('cancel')}</Button>
            <Button variant={risk === 'high' ? 'danger' : 'primary'} className="flex-1" disabled={!reasonOk || step.s === 'busy'} onClick={() => void submit()}>{risk === 'high' ? t('dlgPrepare') : t('confirm')}</Button>
          </div>
        </>
      )}
      {step.s === 'pending' && (
        <>
          <p className="m-0">{t('dlgStep2Body', { s: left })}</p>
          <pre aria-label={t('dlgParams')} className="m-0 max-h-48 overflow-auto rounded-(--radius-base) bg-surface-2 p-3 text-sm">{JSON.stringify(step.preview, null, 2)}</pre>
          <div className="flex gap-3">
            <Button variant="ghost" className="flex-1" onClick={() => void cancel(step.token)}>{t('cancel')}</Button>
            <Button variant="danger" className="flex-1" disabled={left === 0} onClick={() => void confirm(step.token)}>{t('dlgExecute')}</Button>
          </div>
          {left === 0 && <div role="alert" className="text-danger">{t('dlgExpired')}</div>}
        </>
      )}
      {step.s === 'busy' && <span role="status" className="text-muted">{t('loading')}</span>}
      {step.s === 'expired' && (<><p className="m-0">{t('dlgExpiredBody')}</p><Button onClick={onClose}>{t('close')}</Button></>)}
      {step.s === 'done' && (<><p role="status" className="m-0 font-semibold">{t('dlgDone')}</p><Button onClick={onClose}>{t('close')}</Button></>)}
    </Modal>
  );
}
