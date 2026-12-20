import { describe, expect, it } from 'vitest';
import { LOAD_TEST_MAX_CHAT_ID, LOAD_TEST_MIN_USER_ID, SEED_CHARGE_PREFIX, isLoadTestChat, isLoadTestId, isLoadTestUser } from '../src/index.js';

describe('isLoadTestUser', () => {
  it('matches the synthetic id range as a number and as digits', () => {
    expect(isLoadTestUser(LOAD_TEST_MIN_USER_ID)).toBe(true);
    expect(isLoadTestUser(LOAD_TEST_MIN_USER_ID + 123)).toBe(true);
    expect(isLoadTestUser(String(LOAD_TEST_MIN_USER_ID + 5))).toBe(true);
  });
  it('never matches real Telegram ids, chats or junk', () => {
    expect(isLoadTestUser(1808327630)).toBe(false);
    expect(isLoadTestUser(LOAD_TEST_MIN_USER_ID - 1)).toBe(false);
    expect(isLoadTestUser(-1001311523164)).toBe(false);   // a channel id
    expect(isLoadTestUser('-1001311523164')).toBe(false);
    expect(isLoadTestUser('@archajon_news')).toBe(false);
    expect(isLoadTestUser('9000000000000abc')).toBe(false);
    expect(isLoadTestUser(Number.NaN)).toBe(false);
    expect(isLoadTestUser(undefined)).toBe(false);
    expect(isLoadTestUser(null)).toBe(false);
  });
});

describe('SEED_CHARGE_PREFIX', () => {
  it('is a prefix no Telegram charge id starts with', () => { expect(SEED_CHARGE_PREFIX).toBe('seed_'); });
});

describe('isLoadTestChat / isLoadTestId', () => {
  it('matches synthetic group chats only', () => {
    expect(isLoadTestChat(LOAD_TEST_MAX_CHAT_ID)).toBe(true);
    expect(isLoadTestChat(LOAD_TEST_MAX_CHAT_ID - 5)).toBe(true);
    expect(isLoadTestChat(String(LOAD_TEST_MAX_CHAT_ID - 1))).toBe(true);
    expect(isLoadTestChat(-1001311523164)).toBe(false);   // a real supergroup
    expect(isLoadTestChat('-1001311523164')).toBe(false);
    expect(isLoadTestChat(1808327630)).toBe(false);
    expect(isLoadTestChat('@group')).toBe(false);
  });
  it('isLoadTestId covers both ranges', () => {
    expect(isLoadTestId(LOAD_TEST_MIN_USER_ID)).toBe(true);
    expect(isLoadTestId(LOAD_TEST_MAX_CHAT_ID)).toBe(true);
    expect(isLoadTestId(-1001311523164)).toBe(false);
    expect(isLoadTestId(1808327630)).toBe(false);
  });
});
