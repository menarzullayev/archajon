import { describe, expect, it } from 'vitest';
import { isNewTopic } from './draft.ts';

// Decision 101: the "Yangi" badge. Added 2026-12-19 (UTC); shown for 14 days, only to people who joined before the day it was added.
const ADDED = Date.parse('2026-12-19T00:00:00Z');
const DAY = 86_400_000;

describe('isNewTopic (decision 101)', () => {
  it('shows to an existing user during the 14 days after the topic was added', () => {
    expect(isNewTopic('students', ADDED - 30 * DAY, ADDED)).toBe(true);
    expect(isNewTopic('followers', ADDED - DAY, ADDED + 13 * DAY)).toBe(true);
  });

  it('never shows to a new user, even on the day it was added', () => {
    expect(isNewTopic('students', ADDED + 1000, ADDED + 1000)).toBe(false);
    expect(isNewTopic('neighbours', ADDED, ADDED)).toBe(false);
  });

  it('stops after 14 days', () => {
    expect(isNewTopic('students', ADDED - DAY, ADDED + 14 * DAY)).toBe(false);
    expect(isNewTopic('own', ADDED - DAY, ADDED + 30 * DAY)).toBe(false);
  });

  it('is not shown before the topic exists, and not for topics that were never new', () => {
    expect(isNewTopic('students', ADDED - DAY, ADDED - 1)).toBe(false);
    expect(isNewTopic('friends', ADDED - 30 * DAY, ADDED)).toBe(false);
  });

  it('is not shown while the join date is unknown', () => {
    expect(isNewTopic('students', undefined, ADDED + DAY)).toBe(false);
  });
});
