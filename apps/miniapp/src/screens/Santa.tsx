import '../styles/lazy.css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { unwrap } from '../api/client.ts';
import { ApiFailure, errorKey } from '../api/errors.ts';
import { api } from '../api/index.ts';
import { useI18n } from '../i18n/index.tsx';
import { Authed, Back } from '../ui/Authed.tsx';
import { Button } from '../ui/Button.tsx';
import { Screen } from '../ui/Screen.tsx';
import { ErrorState } from '../ui/States.tsx';
import { useToast } from '../ui/Toast.tsx';

// Qorbobo (Secret Santa, decision 104+): a room by link or from a group; members write a wish; the organiser sets exclusions and draws;
// each member sees only whom they gift (and that person's wish) until the reveal on New Year. Every name is wrapped in <bdi> (any script, any direction).
const ROOM = ['santa', 'rooms'] as const;
const ROOM_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Room = {
  id: string; title: string; inviteCode: string; budgetNote: string | null; state: 'open' | 'drawn' | 'closed'; isOrganizer: boolean;
  revealAt: string; revealed: boolean; rounds: number; members: { userId: number; name: string; hasWish: boolean }[];
  myWish: string | null; myTarget: { name: string; wish: string | null } | null;
  pairs: { giver: string; target: string; wish: string | null }[] | null; exclusions: [number, number][] | null;
};

type T = ReturnType<typeof useI18n>['t'];

/** The error codes of the Qorbobo API that have their own text; the rest use the app's generic error text. */
const SANTA_ERRORS: Record<string, 'uiSantaNotFound' | 'uiSantaNeedWishes' | 'uiSantaNeedMembers' | 'uiSantaImpossible'> = {
  NOT_FOUND: 'uiSantaNotFound', WISHES_MISSING: 'uiSantaNeedWishes', NOT_ENOUGH_MEMBERS: 'uiSantaNeedMembers', DRAW_IMPOSSIBLE: 'uiSantaImpossible',
};

export function SantaList() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const [code, setCode] = useState(params.get('join') ?? '');
  const [title, setTitle] = useState('');
  const [budget, setBudget] = useState('');
  const q = useQuery({ queryKey: ROOM, queryFn: () => unwrap(api.GET('/v1/santa/rooms')) });
  const create = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/santa/rooms', { body: { ...(title.trim() ? { title: title.trim() } : {}), ...(budget.trim() ? { budgetNote: budget.trim() } : {}) } })),
    onSuccess: (room) => { void qc.invalidateQueries({ queryKey: ROOM }); navigate(`/qorbobo/${room.id}`); },
    onError: (e) => toast(errorText(t, e)),
  });
  const join = useMutation({
    mutationFn: (c: string) => unwrap(api.POST('/v1/santa/rooms/join', { body: { code: c } })),
    onSuccess: (room) => { void qc.invalidateQueries({ queryKey: ROOM }); navigate(`/qorbobo/${room.id}`); },
    onError: (e) => toast(errorText(t, e)),
  });
  // a link `?startapp=santa_<code>` arrives as ?join=<code>: the person joins at once
  const auto = useRef(false);
  useEffect(() => {
    const c = params.get('join');
    if (c && /^[A-Za-z0-9]{10}$/.test(c) && !auto.current) { auto.current = true; join.mutate(c); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const rooms = q.data?.rooms ?? [];
  return (
    <Authed>
      <Back to="/home" />
      <Screen name="santa.list" title={t('uiSantaTitle')} hint={t('uiSantaHint')}>
        {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
        {!q.isError && rooms.length === 0 && <p data-name="santa.empty" className="m-0 text-center text-muted">{t('uiSantaEmpty')}</p>}
        <ul data-name="santa.rooms" className="m-0 flex list-none flex-col gap-2 p-0">
          {rooms.map((r) => (
            <li key={r.id}>
              <Button name="santa.room-open" variant="ghost" className="glass-panel flex w-full flex-col items-start gap-1 p-3 text-start" onClick={() => navigate(`/qorbobo/${r.id}`)}>
                <span className="font-heading font-bold"><bdi dir="auto">{r.title}</bdi></span>
                <span className="text-sm text-muted">{t(stateKey(r.state))} · {t('uiSantaMembers', { n: r.members })}</span>
              </Button>
            </li>
          ))}
        </ul>
        <section data-name="santa.new" className="glass-panel flex flex-col gap-2 p-3">
          <label className="flex flex-col gap-1 text-sm font-bold">{t('uiSantaRoomName')}
            <input data-name="santa.title" name="santa.title" className="rounded-xl p-2" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-bold">{t('uiSantaBudget')}
            <input data-name="santa.budget" name="santa.budget" className="rounded-xl p-2" maxLength={120} value={budget} onChange={(e) => setBudget(e.target.value)} />
          </label>
          <Button name="santa.create" variant="accent" busy={create.isPending} onClick={() => create.mutate()}>{t('uiSantaCreate')}</Button>
        </section>
        <section data-name="santa.join" className="glass-panel flex flex-col gap-2 p-3">
          <label className="flex flex-col gap-1 text-sm font-bold">{t('uiSantaCodeLabel')}
            <input data-name="santa.code" name="santa.code" className="rounded-xl p-2 font-mono uppercase" maxLength={10} value={code} onChange={(e) => setCode(e.target.value.trim())} />
          </label>
          <Button name="santa.join-button" variant="ghost" className="glass-chip" busy={join.isPending} disabled={!/^[A-Za-z0-9]{10}$/.test(code)} onClick={() => join.mutate(code)}>{t('uiSantaJoin')}</Button>
        </section>
      </Screen>
    </Authed>
  );
}

export function SantaRoom() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const { id = '' } = useParams();
  const valid = ROOM_ID_RE.test(id);
  const q = useQuery({
    queryKey: [...ROOM, id], enabled: valid,
    queryFn: () => unwrap(api.GET('/v1/santa/rooms/{id}', { params: { path: { id } } })),
  });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ROOM }); };
  const fail = (e: unknown) => toast(errorText(t, e));
  const wish = useMutation({
    mutationFn: (text: string) => unwrap(api.PUT('/v1/santa/rooms/{id}/wish', { params: { path: { id } }, body: { wish: text } })),
    onSuccess: () => { refresh(); toast(t('uiSantaSaved')); }, onError: fail,
  });
  const draw = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/santa/rooms/{id}/draw', { params: { path: { id } } })),
    onSuccess: () => { refresh(); toast(t('uiSantaDrawnToast')); }, onError: fail,
  });
  const leave = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/santa/rooms/{id}/leave', { params: { path: { id } } })),
    onSuccess: () => { refresh(); navigate('/qorbobo', { replace: true }); }, onError: fail,
  });
  const exclusions = useMutation({
    mutationFn: (pairs: [number, number][]) => unwrap(api.PUT('/v1/santa/rooms/{id}/exclusions', { params: { path: { id } }, body: { pairs } })),
    onSuccess: () => { refresh(); toast(t('uiSantaSaved')); }, onError: fail,
  });

  if (!valid) return <Authed><Back to="/qorbobo" /><Screen name="santa.room" title={t('uiSantaTitle')}><ErrorState error={new ApiFailure(404, 'NOT_FOUND')} /></Screen></Authed>;
  const room = q.data as Room | undefined;
  return (
    <Authed>
      <Back to="/qorbobo" />
      <Screen name="santa.room" title={room ? room.title : t('uiSantaTitle')} {...(room ? { hint: t('uiSantaRevealAt', { date: new Date(room.revealAt).toLocaleDateString(lang) }) } : {})}>
        {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
        {room && <RoomBody room={room} t={t} onWish={(text) => wish.mutate(text)} wishBusy={wish.isPending}
          onDraw={() => draw.mutate()} drawBusy={draw.isPending} onLeave={() => leave.mutate()} leaveBusy={leave.isPending}
          onExclusions={(p) => exclusions.mutate(p)} exclBusy={exclusions.isPending} />}
      </Screen>
    </Authed>
  );
}

function RoomBody({ room, t, onWish, wishBusy, onDraw, drawBusy, onLeave, leaveBusy, onExclusions, exclBusy }: {
  room: Room; t: T; onWish: (text: string) => void; wishBusy: boolean; onDraw: () => void; drawBusy: boolean; onLeave: () => void; leaveBusy: boolean;
  onExclusions: (pairs: [number, number][]) => void; exclBusy: boolean;
}) {
  const [text, setText] = useState(room.myWish ?? '');
  const [a, setA] = useState<number | null>(null);
  const [b, setB] = useState<number | null>(null);
  const names = new Map(room.members.map((m) => [m.userId, m.name]));
  const canEdit = room.state === 'open';
  const canDraw = room.isOrganizer && room.state !== 'closed' && !room.revealed && room.members.length >= 3;
  const excl = room.exclusions ?? [];
  return (
    <div data-name="santa.body" className="flex flex-col gap-3">
      <p data-name="santa.state" className="m-0 text-sm font-bold text-muted">{t(stateKey(room.state))}{room.isOrganizer ? ` · ${t('uiSantaInviteCode', { code: room.inviteCode })}` : ''}</p>
      <section data-name="santa.members" className="glass-panel flex flex-col gap-1 p-3">
        <h2 className="m-0 font-heading text-base font-black">{t('uiSantaMembers', { n: room.members.length })}</h2>
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {room.members.map((m) => (
            <li key={m.userId} className="flex items-center justify-between gap-2 text-sm">
              <span><bdi dir="auto">{m.name}</bdi></span>
              <span className="text-muted">{t(m.hasWish ? 'uiSantaWishDone' : 'uiSantaWishWait')}</span>
            </li>
          ))}
        </ul>
      </section>
      <section data-name="santa.wish" className="glass-panel flex flex-col gap-2 p-3">
        <label className="flex flex-col gap-1 text-sm font-bold">{t('uiSantaMyWish')}
          <textarea data-name="santa.wish-text" name="santa.wish-text" className="rounded-xl p-2" rows={3} maxLength={300} value={text} disabled={!canEdit} placeholder={t('uiSantaWishPh')} onChange={(e) => setText(e.target.value)} />
        </label>
        {canEdit && <Button name="santa.wish-save" variant="ghost" className="glass-chip" busy={wishBusy} disabled={!text.trim() || text.trim() === room.myWish} onClick={() => onWish(text.trim())}>{t('uiSantaSave')}</Button>}
      </section>
      {room.isOrganizer && canEdit && (
        <section data-name="santa.exclusions" className="glass-panel flex flex-col gap-2 p-3">
          <h2 className="m-0 font-heading text-base font-black">{t('uiSantaExclusions')}</h2>
          <p className="m-0 text-sm text-muted">{t('uiSantaExclHint')}</p>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {excl.map(([x, y]) => (
              <li key={`${x}-${y}`} className="text-sm"><bdi dir="auto">{names.get(x) ?? '?'}</bdi> ↔ <bdi dir="auto">{names.get(y) ?? '?'}</bdi></li>
            ))}
          </ul>
          <div className="grid grid-cols-2 gap-2">
            <PersonSelect label={t('uiSantaPickA')} value={a} members={room.members} onChange={setA} name="santa.excl-a" />
            <PersonSelect label={t('uiSantaPickB')} value={b} members={room.members} onChange={setB} name="santa.excl-b" />
          </div>
          <Button name="santa.excl-add" variant="ghost" className="glass-chip" busy={exclBusy} disabled={a === null || b === null || a === b}
            onClick={() => { if (a !== null && b !== null) onExclusions([...excl, [a, b]]); setA(null); setB(null); }}>{t('uiSantaAddExcl')}</Button>
        </section>
      )}
      {room.myTarget && (
        <section data-name="santa.target" className="glass-panel flex flex-col gap-1 p-3">
          <h2 className="m-0 font-heading text-base font-black">{t('uiSantaTargetTitle')}</h2>
          <p className="m-0 font-heading text-lg font-black"><bdi dir="auto">{room.myTarget.name}</bdi></p>
          {room.myTarget.wish && <p className="m-0 text-sm"><bdi dir="auto">{t('uiSantaTargetWish', { wish: room.myTarget.wish })}</bdi></p>}
        </section>
      )}
      {!room.myTarget && !room.revealed && room.state !== 'open' && <p data-name="santa.wait" className="m-0 text-center text-muted">{t('uiSantaWait')}</p>}
      {room.revealed && room.pairs && (
        <section data-name="santa.pairs" className="glass-panel flex flex-col gap-1 p-3">
          <h2 className="m-0 font-heading text-base font-black">{t('uiSantaRevealedTitle')}</h2>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {room.pairs.map((p, i) => (
              <li key={i} className="text-sm"><bdi dir="auto">{p.giver}</bdi> → <bdi dir="auto">{p.target}</bdi>{p.wish ? <> — <bdi dir="auto">{p.wish}</bdi></> : null}</li>
            ))}
          </ul>
        </section>
      )}
      {canDraw && (
        <Button name="santa.draw" variant="accent" busy={drawBusy} onClick={onDraw}>
          {room.rounds > 0 ? t('uiSantaRedraw', { n: room.rounds + 1 }) : t('uiSantaDraw')}
        </Button>
      )}
      {!room.isOrganizer && canEdit && <Button name="santa.leave" variant="ghost" className="glass-chip" busy={leaveBusy} onClick={onLeave}>{t('uiSantaLeave')}</Button>}
    </div>
  );
}

function PersonSelect({ label, value, members, onChange, name }: { label: string; value: number | null; members: Room['members']; onChange: (v: number | null) => void; name: string }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-bold">{label}
      <select data-name={name} name={name} className="rounded-xl p-2" value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
        <option value="">—</option>
        {members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
      </select>
    </label>
  );
}

function stateKey(s: Room['state']): 'uiSantaStateOpen' | 'uiSantaStateDrawn' | 'uiSantaStateClosed' {
  return s === 'open' ? 'uiSantaStateOpen' : s === 'drawn' ? 'uiSantaStateDrawn' : 'uiSantaStateClosed';
}

/** The text for a failed call: the Qorbobo text for its own codes, else the app's generic text for the code. */
function errorText(t: T, e: unknown): string {
  const code = e instanceof ApiFailure ? e.code : 'INTERNAL';
  const own = SANTA_ERRORS[code];
  return own ? t(own) : t(errorKey(code));
}
