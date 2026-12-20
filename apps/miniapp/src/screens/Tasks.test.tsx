// @vitest-environment jsdom
// decision 106: the Vazifalar page. The order of the sections, the state with no friend tree to answer, the claim that stays in place and is booked once.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../ui/Toast.tsx';

const h = vi.hoisted(() => ({ handler: null as unknown as (req: Request) => Response | Promise<Response> }));
vi.mock('../api/index.ts', async () => {
  const { createApi } = await import('../api/client.ts');
  return { api: createApi({ baseUrl: 'http://api.test', getToken: () => 't', fetch: ((r: Request) => Promise.resolve(h.handler(r))) as unknown as typeof fetch }) };
});
vi.mock('../boot.tsx', () => ({ useBoot: () => ({ boot: { status: 'ready' }, retry: () => {}, launch: { startParam: null } }) }));

const { I18nProvider } = await import('../i18n/index.tsx');
const { Tasks } = await import('./Tasks.tsx');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const calls: { method: string; path: string; body: unknown }[] = [];
let friends: unknown[];
let claimReply: () => Response;
let daily: { tasks: unknown[]; gift: Record<string, unknown> };

const task = (code: string, state: string, progress: number, target: number) => ({ code, state, progress, target, points: 1 });
const DAILY = () => ({
  enabled: true, day: '2026-12-21', timezone: 'Asia/Tashkent',
  gift: { claimed: false, claimable: true, needsTree: false, streak: 2, best: 2, points: 1, bonus: 0, milestones: [{ days: 3, bonus: 1 }] },
  tasks: [
    task('guess_1', 'open', 0, 1),
    task('friend_guessed', 'claimable', 1, 1),
    task('guess_3', 'open', 1, 3),
    task('wish_1', 'open', 0, 1),
    task('high_score', 'open', 0, 1),
    task('friends_guessed_3', 'claimed', 3, 3),
  ],
});

beforeEach(() => {
  localStorage.clear(); localStorage.setItem('archajon.lang', 'uz');
  calls.length = 0; friends = []; daily = DAILY() as typeof daily; claimReply = () => json({ code: 'friend_guessed', day: '2026-12-21', points: 1, paid: true, balance: 9 }, 201);
  h.handler = async (req: Request) => {
    const path = new URL(req.url).pathname;
    calls.push({ method: req.method, path, body: req.method === 'GET' ? null : await req.clone().json().catch(() => null) });
    if (req.method === 'GET' && path === '/v1/me/daily') return json(daily);
    if (req.method === 'POST' && path === '/v1/me/daily/tasks/claim') { const r = claimReply(); if (r.ok) daily = { ...daily, tasks: daily.tasks.map((x) => ((x as { code: string }).code === 'friend_guessed' ? { ...(x as object), state: 'claimed' } : x)) }; return r; }
    if (req.method === 'GET' && path === '/v1/leaderboard') return json({ scope: 'friends', computedAt: null, entries: friends });
    if (req.method === 'GET' && path === '/v1/me/referrals') return json({ opened: 0, joined: 0, guessed: 0, treeLevels: { plain: 0, silver: 0, gold: 0, diamond: 0 }, rewards: null });
    if (req.method === 'GET' && path === '/v1/me/consents') return json({ required: { terms: 'v', privacy: 'v', marketing: 'v' }, consents: { terms: 'v', privacy: 'v', marketing: 'v' } });
    if (req.method === 'GET' && path === '/v1/trees/me') return json({ error: 'NOT_FOUND' }, 404);
    return json({ error: 'NOT_FOUND' }, 404);
  };
});
afterEach(() => { cleanup(); });

function mount() {
  const router = createMemoryRouter([{ path: '/tasks', element: <Tasks /> }], { initialEntries: ['/tasks'] });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><I18nProvider><ToastProvider><RouterProvider router={router} /></ToastProvider></I18nProvider></QueryClientProvider>);
}
const el = (name: string) => document.querySelector(`[data-name="${name}"]`);
const claimPosts = () => calls.filter((c) => c.method === 'POST' && c.path === '/v1/me/daily/tasks/claim');

describe('Vazifalar page (decision 106)', () => {
  it('order: gift, then ready to claim, then today (easiest first), then done (collapsed), then invitations', async () => {
    friends = [{ treeId: 't1', ownerName: 'Ali', answered: false, isMe: false, rank: 1, title: 'a', level: 'plain', guessCount: 1 }];
    mount();
    await screen.findByText('Mukofot kutilmoqda');
    const order = ['tasks.gift-card', 'tasks.ready', 'tasks.open', 'tasks.done', 'tasks.referrals'].map((n) => el(n)!);
    for (let i = 1; i < order.length; i++) expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // easiest first: the 0/1 tasks before the 1/3 task
    const codes = [...document.querySelectorAll('[data-name="tasks.list"] > li')].map((li) => li.getAttribute('data-testid'));
    expect(codes).toEqual(['task-guess_1', 'task-wish_1', 'task-high_score', 'task-guess_3']);
    expect(el('tasks.done')!.tagName).toBe('DETAILS');
  });

  it('no friend tree to answer: the reason is said in words, no dead progress and no "open the board" for a tree that is not there', async () => {
    friends = [];
    mount();
    expect((await screen.findAllByText('Hozircha javob berishing mumkin bo\'lgan do\'st archasi yo\'q. Do\'stingdan archa havolasini so\'ra yoki uni Archajon\'ga taklif qil.')).length).toBeGreaterThan(0);
    expect(el('tasks.task-friends-button')).toBeNull();
    expect(el('tasks.no-friend-trees-invite')).not.toBeNull();
  });

  it('friend trees: the answerable ones are listed, answered ones are not', async () => {
    friends = [
      { treeId: 'a1', ownerName: 'Ali', answered: false, isMe: false, rank: 1, title: '', level: 'plain', guessCount: 0 },
      { treeId: 'b2', ownerName: 'Bobur', answered: true, isMe: false, rank: 2, title: '', level: 'plain', guessCount: 0 },
    ];
    mount();
    fireEvent.click((await screen.findAllByText('Do\'stlar archasini ko\'rish'))[0]!);
    expect(await screen.findByText('Ali')).toBeTruthy();
    expect(screen.queryByText('Bobur')).toBeNull();
  });

  it('claim: one request even on a double tap, the row stays in place as "✓ Olindi", the toast says the points were added', async () => {
    friends = [];
    mount();
    const btn = await waitFor(() => { const b = el('tasks.task-claim-button'); if (!b) throw new Error('no claim button'); return b; });
    fireEvent.click(btn); fireEvent.click(btn);
    await screen.findByText('✓ Olindi');
    expect(claimPosts()).toEqual([expect.objectContaining({ body: { code: 'friend_guessed' } })]);
    expect(await screen.findByText('+1 ball balansingga qo\'shildi!')).toBeTruthy();
    expect(el('tasks.task-claim-button')).toBeNull();
  });

  it('a claim the server already booked is not an error: no error toast, the page shows the truth', async () => {
    claimReply = () => json({ error: 'AJ_ALREADY_CLAIMED' }, 409);
    mount();
    fireEvent.click(await waitFor(() => { const b = el('tasks.task-claim-button'); if (!b) throw new Error('no claim button'); return b; }));
    await waitFor(() => expect(claimPosts()).toHaveLength(1));
    expect(screen.queryByText(/Xatolik|xato|Ошибка|Error/)).toBeNull();
  });

  it('a gift already claimed is compact with the "✓ Olingan" badge, not a "+N ball" badge', async () => {
    daily = { ...DAILY(), gift: { ...DAILY().gift, claimed: true, claimable: false } } as typeof daily;
    mount();
    await screen.findByText('✓ Olingan');
    expect(el('tasks.gift-chip')).toBeNull();
    expect(el('tasks.gift-claim-button')).toBeNull();
  });
});
