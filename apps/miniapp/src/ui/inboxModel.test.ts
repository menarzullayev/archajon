// Decision 105: the bell's read model and the relative time.
import { describe, expect, it } from 'vitest';
import { markAllRead, markItemRead, timeAgo, type InboxT } from './inboxModel.ts';

const d = {
  unread: 2,
  items: [
    { id: 'e2', read: false, actionStatus: 'none' },
    { id: 'e1', read: false, actionStatus: 'pending' },
    { id: 'n1', read: true, actionStatus: 'none' },
  ],
};

describe('markItemRead', () => {
  it('marks only that item and takes one off the badge', () => {
    const r = markItemRead(d, 'e2');
    expect(r.items.map((i) => i.read)).toEqual([true, false, true]);
    expect(r.unread).toBe(1);
    expect(r.items[1]).toEqual(d.items[1]);   // the other item is untouched
  });

  it('is idempotent: an already-read or unknown item changes nothing and the count never drops twice', () => {
    expect(markItemRead(d, 'n1')).toBe(d);
    expect(markItemRead(d, 'nope')).toBe(d);
    const once = markItemRead(d, 'e2');
    expect(markItemRead(once, 'e2')).toBe(once);
    expect(markItemRead(once, 'e2').unread).toBe(1);
  });

  it('never takes the badge below zero', () => {
    expect(markItemRead({ unread: 0, items: [{ id: 'e9', read: false, actionStatus: 'none' }] }, 'e9').unread).toBe(0);
  });

  it('a reward tapped becomes read but stays pending until claimed', () => {
    expect(markItemRead(d, 'e1').items[1]).toMatchObject({ read: true, actionStatus: 'pending' });
  });
});

describe('markAllRead', () => {
  it('reads every item and clears the badge; rewards stay pending', () => {
    const r = markAllRead(d);
    expect(r.unread).toBe(0);
    expect(r.items.every((i) => i.read)).toBe(true);
    expect(r.items[1]).toMatchObject({ actionStatus: 'pending' });
  });
});

describe('timeAgo', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  const at = (ms: number) => new Date(now - ms).toISOString();
  // a stand-in for the dictionary: the key and its number, so every branch is visible
  const t: InboxT = (k, v) => (v ? `${k}:${v.n}` : k);

  it('uses the same buckets in every language: now, minutes, hours, yesterday, days', () => {
    expect(timeAgo(at(5_000), now, t)).toBe('uiTimeNow');
    expect(timeAgo(at(40 * 60_000), now, t)).toBe('uiTimeMinAgo:40');
    expect(timeAgo(at(3 * 3600_000), now, t)).toBe('uiTimeHourAgo:3');
    expect(timeAgo(at(30 * 3600_000), now, t)).toBe('uiTimeYesterday');
    expect(timeAgo(at(2 * 86400_000), now, t)).toBe('uiTimeDaysAgo:2');
  });

  it('a time in the future (clock skew) reads as now, never a negative number', () => {
    expect(timeAgo(at(-60_000), now, t)).toBe('uiTimeNow');
  });
});
