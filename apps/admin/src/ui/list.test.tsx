import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderAdmin } from '../test/harness.tsx';
import { List } from './List.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1 }));
const cols = [{ h: 'ID', c: (r: { id: number }) => `row-${r.id}` }];

describe('List pagination', () => {
  it('server mode: asks the API for limit 20, "Load more" raises it, the button goes away when the API returns fewer rows than asked', async () => {
    const { seen } = renderAdmin(<List<{ id: number }> name="content.reports_list" base={{ status: 'new' }} server pick={(r: { reports: { id: number }[] }) => r.reports} cols={cols} rowKey={(r) => r.id} />, 'moderator', [act('content.reports_list')],
      (c) => (c.body?.name === 'content.reports_list' ? { json: { status: 'done', action: 'x', result: { reports: rows(c.body.input.limit === 20 ? 20 : 27) } } } : undefined));
    expect(await screen.findByText('row-20')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Yana yuklash' }));
    expect(await screen.findByText('row-27')).toBeInTheDocument();
    expect(seen.filter((s) => s.body?.name).map((s) => s.body!.input)).toEqual([{ status: 'new', limit: 20 }, { status: 'new', limit: 40 }]);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Yana yuklash' })).toBeNull());
  });
  it('client mode (action without limit): shows 20 of 45, then 40, then all', async () => {
    renderAdmin(<List<{ id: number }> name="content.blocklist_list" pick={(r: { rules: { id: number }[] }) => r.rules} cols={cols} rowKey={(r) => r.id} />, 'owner', [act('content.blocklist_list')],
      (c) => (c.body?.name ? { json: { status: 'done', action: 'x', result: { rules: rows(45) } } } : undefined));
    await screen.findByText('row-20');
    expect(screen.queryByText('row-21')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Yana yuklash' }));
    await screen.findByText('row-40');
    fireEvent.click(screen.getByRole('button', { name: 'Yana yuklash' }));
    await screen.findByText('row-45');
    expect(screen.queryByRole('button', { name: 'Yana yuklash' })).toBeNull();
  });
  it('empty and error states', async () => {
    renderAdmin(<List<{ id: number }> name="content.blocklist_list" pick={(r: { rules: { id: number }[] }) => r.rules} cols={cols} rowKey={(r) => r.id} />, 'owner', [act('content.blocklist_list')],
      (c) => (c.body?.name ? { status: 403, json: { error: 'FORBIDDEN' } } : undefined));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
