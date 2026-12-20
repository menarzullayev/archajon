import '../styles/lazy.css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { compatItem, compatScale, compatShareText, compatUi, type CompatAnswer, type Lang } from '@archajon/shared';
import { useNavigate, useParams } from 'react-router';
import { unwrap } from '../api/client.ts';
import { ApiFailure } from '../api/errors.ts';
import { api } from '../api/index.ts';
import { openTelegramUrl } from '../flows/bot.ts';
import { compatInviteUrl, nextPosition } from '../flows/compat.ts';
import { useI18n } from '../i18n/index.tsx';
import { haptic } from '../telegram/index.ts';
import { Authed, Back } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';
import { useToast } from '../ui/Toast.tsx';

type Detail = {
  id: string; state: 'invited' | 'answering' | 'done' | 'expired'; isInviter: boolean; partnerName: string | null;
  myAnswers: { position: number; answer: number }[]; partnerAnsweredCount: number; score: number | null; labels: ('same' | 'close' | 'apart')[] | null;
};
type ListRow = { id: string; state: string; score: number | null; isInviter: boolean; createdAt: string };

const shareLink = (text: string, link: string) => `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;

/** Moslik testi (B2): the list of my tests and the button that opens a new invite. */
export function CompatList() {
  const { lang } = useI18n();
  const ui = compatUi(lang as Lang);
  const toast = useToast();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['compat'], queryFn: () => unwrap(api.GET('/v1/compat')) });
  const create = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/compat')),
    onSuccess: (r) => { haptic.notify('success'); navigate(`/compat/${r.id}`); },
    onError: () => toast(ui.expired),
  });
  const rows = (q.data?.tests ?? []) as ListRow[];
  return (
    <Authed>
      <Back />
      <Screen name="compat.list" title={ui.title} hint={ui.intro}>
        <Button name="compat.create-button" variant="accent"  onClick={() => create.mutate()} disabled={create.isPending}>{ui.create}</Button>
        <ul className="mt-4 flex flex-col gap-2" data-name="compat.list">
          {rows.map((r) => (
            <li key={r.id}>
              <button type="button" data-name="compat.row" className="press flex w-full items-center justify-between rounded-(--radius-base) bg-surface-2 p-3" onClick={() => navigate(`/compat/${r.id}`)}>
                <span>{ui.title}</span>
                <span>{r.state === 'done' && r.score !== null ? `${r.score}%` : ui.waiting}</span>
              </button>
            </li>
          ))}
        </ul>
      </Screen>
    </Authed>
  );
}

/** One test: the invite (inviter), the join (partner), my ten answers, the result with the share button. */
export function CompatTest() {
  const { id = '' } = useParams();
  const { lang } = useI18n();
  const ui = compatUi(lang as Lang);
  const [scaleA, scaleB] = compatScale(lang as Lang);
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['compat', id],
    queryFn: () => unwrap(api.GET('/v1/compat/{id}', { params: { path: { id } } })) as Promise<Detail>,
    retry: false,
  });
  const notParticipant = q.error instanceof ApiFailure && q.error.status === 404;
  const join = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/compat/{id}/join', { params: { path: { id } } })),
    onSuccess: () => { haptic.notify('success'); void qc.invalidateQueries({ queryKey: ['compat', id] }); },
    onError: () => toast(ui.expired),
  });
  const answer = useMutation({
    mutationFn: (v: { position: number; answer: CompatAnswer }) => unwrap(api.POST('/v1/compat/{id}/answers', { params: { path: { id } }, body: v })),
    onSuccess: () => { haptic.impact('light'); void qc.invalidateQueries({ queryKey: ['compat', id] }); },
    onError: () => toast(ui.expired),
  });
  const d = q.data;
  const next = d && d.state === 'answering' ? nextPosition(d.myAnswers) : null;
  const item = next !== null ? compatItem(lang as Lang, next) : null;
  const choices: { value: CompatAnswer; label: string; side: string }[] = [
    { value: 0, label: scaleA, side: item?.a ?? '' }, { value: 1, label: scaleB, side: item?.a ?? '' },
    { value: 2, label: scaleB, side: item?.b ?? '' }, { value: 3, label: scaleA, side: item?.b ?? '' },
  ];
  return (
    <Authed>
      <Back to="/compat" />
      <Screen name="compat.test" title={ui.title}>
        {notParticipant && (
          <Button name="compat.join-button" variant="accent" onClick={() => join.mutate()} disabled={join.isPending}>{ui.join}</Button>
        )}
        {d?.state === 'invited' && d.isInviter && (
          <div className="flex flex-col gap-3">
            <p>{ui.inviteHint}</p>
            <Button name="compat.share-invite" variant="accent" icon="share" onClick={() => openTelegramUrl(shareLink(ui.title, compatInviteUrl(id)))}>{ui.share}</Button>
          </div>
        )}
        {d?.state === 'answering' && item && (
          <div className="flex flex-col gap-3" data-name="compat.question">
            <p className="text-sm">{d.partnerName ?? ''} · {ui.progress.replace('{n}', String(d.partnerAnsweredCount))}</p>
            <h2 className="text-lg font-semibold">{item.title}</h2>
            <div className="grid grid-cols-2 gap-2">
              {choices.map((c) => (
                <Button key={c.value} name={`compat.answer-${c.value}`} variant="ghost" className="glass-chip" disabled={answer.isPending}
                  onClick={() => answer.mutate({ position: next!, answer: c.value })}>
                  {`${c.label}: ${c.side}`}
                </Button>
              ))}
            </div>
          </div>
        )}
        {d?.state === 'answering' && !item && <p>{ui.waiting}</p>}
        {d?.state === 'done' && d.score !== null && (
          <div className="flex flex-col gap-3" data-name="compat.result">
            <p className="text-4xl font-bold">{d.score}%</p>
            <p>{compatShareText(lang as Lang, d.score, (d.labels ?? []).filter((l) => l === 'same').length)}</p>
            <Button name="compat.share-result" variant="accent" icon="share" onClick={() => openTelegramUrl(shareLink(compatShareText(lang as Lang, d.score!, (d.labels ?? []).filter((l) => l === 'same').length), compatInviteUrl(id)))}>{ui.share}</Button>
          </div>
        )}
        {d?.state === 'expired' && <p>{ui.expired}</p>}
      </Screen>
    </Authed>
  );
}
