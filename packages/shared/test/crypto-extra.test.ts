import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptField, encryptField, MAX_KEY_ID, NONCE_BYTES, parseKeyRing, TAG_BYTES } from '../src/index.js';

const b64 = () => randomBytes(32).toString('base64');
const ring = () => parseKeyRing(JSON.stringify({ current: 1, keys: { 1: b64() } }));

describe('key ring and field encryption: edge cases', () => {
  it('the authentication tag is checked: flipping the last byte or cutting the value fails', () => {
    const r = ring();
    const { enc } = encryptField(r, 'tag matters', 'row:1');
    const badTag = Buffer.from(enc); badTag[badTag.length - 1] = (badTag[badTag.length - 1] ?? 0) ^ 1;
    expect(() => decryptField(r, badTag, 1, 'row:1')).toThrow();
    expect(() => decryptField(r, enc.subarray(0, enc.length - 1), 1, 'row:1')).toThrow();
    const badNonce = Buffer.from(enc); badNonce[0] = (badNonce[0] ?? 0) ^ 1;
    expect(() => decryptField(r, badNonce, 1, 'row:1')).toThrow();
  });
  it('a ciphertext shorter than nonce + tag + 1 byte is refused before any crypto', () => {
    const r = ring();
    expect(() => decryptField(r, Buffer.alloc(NONCE_BYTES + TAG_BYTES), 1, 'x')).toThrow('ciphertext too short');
    expect(() => decryptField(r, Buffer.alloc(0), 1, 'x')).toThrow('ciphertext too short');
  });
  it('the layout is nonce | ciphertext | tag, and the AAD is bound (same text, other aad = other row)', () => {
    const r = ring();
    const a = encryptField(r, 'x', 'anon_secret:1').enc;
    expect(a.length).toBe(NONCE_BYTES + 1 + TAG_BYTES);
    expect(() => decryptField(r, a, 1, 'anon_secret:2')).toThrow();
    expect(decryptField(r, a, 1, 'anon_secret:1')).toBe('x');
  });
  it('key ids: the largest smallint is accepted, one more and non-integers are refused', () => {
    expect(parseKeyRing(JSON.stringify({ current: MAX_KEY_ID, keys: { [MAX_KEY_ID]: b64() } })).current).toBe(MAX_KEY_ID);
    expect(() => parseKeyRing(JSON.stringify({ current: 1, keys: { [MAX_KEY_ID + 1]: b64() } }))).toThrow('integer in 1..32767');
    expect(() => parseKeyRing(JSON.stringify({ current: 1, keys: { '1.5': b64() } }))).toThrow('integer in 1..32767');
    expect(() => parseKeyRing(JSON.stringify({ current: 1, keys: { '-1': b64() } }))).toThrow('integer in 1..32767');
  });
  it('shape errors: not an object, keys missing or an array, key not a string, current not a number', () => {
    expect(() => parseKeyRing('null')).toThrow('must be an object');
    expect(() => parseKeyRing('3')).toThrow('must be an object');
    expect(() => parseKeyRing(JSON.stringify({ current: 1 }))).toThrow('needs a "keys" object');
    expect(() => parseKeyRing(JSON.stringify({ current: 1, keys: [b64()] }))).toThrow();
    expect(() => parseKeyRing(JSON.stringify({ current: 1, keys: { 1: 12345 } }))).toThrow('must be 32 bytes');
    expect(() => parseKeyRing(JSON.stringify({ current: '1', keys: { 1: b64() } }))).toThrow('"current"');
  });
  it('a 33-byte key is refused too (exactly 32)', () => {
    expect(() => parseKeyRing(JSON.stringify({ current: 1, keys: { 1: randomBytes(33).toString('base64') } }))).toThrow('must be 32 bytes');
  });
});
