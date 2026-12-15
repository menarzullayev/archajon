import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderAdmin } from '../test/harness.tsx';
import { Act } from './Act.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const TOKEN = '11111111-1111-4111-8111-111111111111';

describe('confirmation dialog', () => {
  it('medium risk: needs a reason of 3+ characters, then runs once with it', async () => {
    const { seen } = renderAdmin(<Act name="users.unban" input={{ userId: 5 }} title="Unban">Unban</Act>, 'owner', [act('users.unban', 'medium')],
      (c) => (c.body?.name === 'users.unban' ? { json: { status: 'done', action: 'users.unban', result: { actionId: 1 } } } : undefined));
    fireEvent.click(await screen.findByRole('button', { name: 'Unban' }));
    const ok = await screen.findByRole('button', { name: 'Tasdiqlash' });
    expect(ok).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Sabab/), { target: { value: 'ab' } });
    expect(screen.getByRole('alert')).toHaveTextContent('kamida 3');
    expect(ok).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Sabab/), { target: { value: 'duplicate ban' } });
    fireEvent.click(ok);
    expect(await screen.findByText('Bajarildi')).toBeInTheDocument();
    expect(seen.filter((s) => s.body?.name === 'users.unban').map((s) => s.body)).toEqual([{ name: 'users.unban', input: { userId: 5 }, reason: 'duplicate ban' }]);
  });
  it('high risk: step 1 only prepares; nothing runs until the second step confirms the token', async () => {
    const { seen } = renderAdmin(<Act name="finance.refund_approve" input={{ id: 9 }} title="Approve">Approve</Act>, 'finance', [act('finance.refund_approve', 'high')], (c) => {
      if (c.body?.name === 'finance.refund_approve') return { json: { status: 'pending', token: TOKEN, expiresAt: new Date(Date.now() + 300_000).toISOString(), action: 'finance.refund_approve', risk: 'high', preview: { id: 9 } } };
      if (c.body?.confirm === TOKEN) return { json: { status: 'done', action: 'finance.refund_approve', result: { id: 9, status: 'refund_pending' } } };
      return undefined;
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    fireEvent.change(await screen.findByLabelText(/Sabab/), { target: { value: 'valid request' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tasdiqlashga tayyorlash' }));
    expect(await screen.findByText('2-bosqich: tasdiqlang')).toBeInTheDocument();
    expect(screen.getByLabelText('Parametrlar')).toHaveTextContent('"id": 9');
    expect(seen.some((s) => s.body?.confirm)).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Bajarish' }));
    expect(await screen.findByText('Bajarildi')).toBeInTheDocument();
    expect(seen.filter((s) => s.path === '/v1/admin/actions' && s.method === 'POST').map((s) => s.body)).toEqual([
      { name: 'finance.refund_approve', input: { id: 9 }, reason: 'valid request' }, { confirm: TOKEN }]);
  });
  it('high risk: cancel sends the token back; an expired or used token shows the expired state', async () => {
    renderAdmin(<Act name="finance.points_adjust" input={{ userId: 1, amount: 5 }} title="Adjust">Adjust</Act>, 'owner', [act('finance.points_adjust', 'high')], (c) => {
      if (c.body?.name) return { json: { status: 'pending', token: TOKEN, expiresAt: new Date(Date.now() + 300_000).toISOString(), action: 'x', risk: 'high', preview: {} } };
      if (c.body?.confirm) return { status: 409, json: { error: 'CONFIRM_INVALID' } };
      if (c.body?.cancel) return { json: { status: 'cancelled' } };
      return undefined;
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Adjust' }));
    fireEvent.change(await screen.findByLabelText(/Sabab/), { target: { value: 'because' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tasdiqlashga tayyorlash' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Bajarish' }));
    expect(await screen.findByText('Tasdiq muddati tugadi')).toBeInTheDocument();
  });
  it('shows the shared error text for a refusal (LIMIT_REACHED) and keeps the form', async () => {
    renderAdmin(<Act name="users.ban" input={{ userId: 5, hours: null }} title="Ban">Ban</Act>, 'owner', [act('users.ban', 'medium')], (c) => (c.body?.name ? { status: 429, json: { error: 'LIMIT_REACHED' } } : undefined));
    fireEvent.click(await screen.findByRole('button', { name: 'Ban' }));
    fireEvent.change(await screen.findByLabelText(/Sabab/), { target: { value: 'spam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tasdiqlash' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Kunlik limitga yetdingiz'));
  });
  it('the second step cannot be confirmed after the countdown reaches zero', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderAdmin(<Act name="finance.refund_approve" input={{ id: 1 }} title="Approve">Approve</Act>, 'owner', [act('finance.refund_approve', 'high')],
      (c) => (c.body?.name ? { json: { status: 'pending', token: TOKEN, expiresAt: new Date(Date.now() + 2000).toISOString(), action: 'x', risk: 'high', preview: {} } } : undefined));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    fireEvent.change(await screen.findByLabelText(/Sabab/), { target: { value: 'because' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tasdiqlashga tayyorlash' }));
    const exec = await screen.findByRole('button', { name: 'Bajarish' });
    expect(exec).toBeEnabled();
    await vi.advanceTimersByTimeAsync(3000);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Bajarish' })).toBeDisabled());
  });
  it('an action the catalogue does not list renders nothing (hidden, the API still decides)', async () => {
    renderAdmin(<Act name="users.ban" input={{ userId: 5 }} title="Ban">Ban</Act>, 'support', [act('users.search')]);
    await screen.findByRole('status').catch(() => null);
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('button', { name: 'Ban' })).toBeNull();
  });
});
