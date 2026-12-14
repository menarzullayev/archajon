import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptField, encryptField, parseKeyRing, TAG_BYTES, NONCE_BYTES } from '../src/index.js';

const b64 = () => randomBytes(32).toString('base64');
const ring = (extra: Record<string, string> = {}, current = 1) => parseKeyRing(JSON.stringify({ current, keys: { 1: b64(), ...extra } }));

describe('field encryption', () => {
  it('round-trips unicode text and stores key id, nonce and tag around the ciphertext', () => {
    const r = ring();
    const text = "Yangi yil bilan, o'g'lim! 🎄 Привет";
    const { enc, keyId } = encryptField(r, text, 'anon_secret:1');
    expect(keyId).toBe(1);
    expect(enc.length).toBe(NONCE_BYTES + Buffer.byteLength(text) + TAG_BYTES);
    expect(decryptField(r, enc, keyId, 'anon_secret:1')).toBe(text);
  });

  it('uses a fresh nonce: the same text never encrypts to the same bytes', () => {
    const r = ring();
    expect(encryptField(r, 'same', 'x').enc.equals(encryptField(r, 'same', 'x').enc)).toBe(false);
  });

  it('fails on a flipped byte, a wrong aad (value moved to another row) and a wrong key', () => {
    const r = ring();
    const { enc } = encryptField(r, 'secret text', 'row:1');
    const tampered = Buffer.from(enc); tampered[NONCE_BYTES] = (tampered[NONCE_BYTES] ?? 0) ^ 1;
    expect(() => decryptField(r, tampered, 1, 'row:1')).toThrow();
    expect(() => decryptField(r, enc, 1, 'row:2')).toThrow();
    expect(() => decryptField(ring(), enc, 1, 'row:1')).toThrow();
  });

  it('rotation: new values use the new key, old values still decrypt, unknown ids are refused', () => {
    const k1 = b64(); const k2 = b64();
    const old = parseKeyRing(JSON.stringify({ current: 1, keys: { 1: k1 } }));
    const stored = encryptField(old, 'written before rotation', 'row:9');
    const rotated = parseKeyRing(JSON.stringify({ current: 2, keys: { 1: k1, 2: k2 } }));
    expect(encryptField(rotated, 'after', 'row:9').keyId).toBe(2);
    expect(decryptField(rotated, stored.enc, stored.keyId, 'row:9')).toBe('written before rotation');
    expect(() => decryptField(old, encryptField(rotated, 'x', 'a').enc, 2, 'a')).toThrow(/unknown key id 2/);
  });

  it('the stored size fits the SQL check constraints (28 bytes overhead; 300 / 2000 chars of 4-byte text)', () => {
    const r = ring();
    expect(encryptField(r, 'a', 'x').enc.length).toBe(29);                      // body_enc >= 29
    expect(encryptField(r, '🎄'.repeat(300), 'x').enc.length).toBeLessThanOrEqual(1300);   // anon_secrets
    expect(encryptField(r, '🎄'.repeat(2000), 'x').enc.length).toBeLessThanOrEqual(8100);  // support_messages
  });

  it('rejects bad rings without leaking key material', () => {
    const short = Buffer.alloc(16, 7).toString('base64');
    expect(() => parseKeyRing('nope')).toThrow('not valid JSON');
    expect(() => parseKeyRing(JSON.stringify({ current: 1, keys: { 1: short } }))).toThrow('must be 32 bytes');
    expect(() => parseKeyRing(JSON.stringify({ current: 3, keys: { 1: b64() } }))).toThrow('"current"');
    expect(() => parseKeyRing(JSON.stringify({ current: 1, keys: { 0: b64() } }))).toThrow('integer in 1..32767');
    expect(() => parseKeyRing(JSON.stringify({ current: 1, keys: {} }))).toThrow('empty');
    try { parseKeyRing(JSON.stringify({ current: 1, keys: { 1: short } })); } catch (e) { expect(String(e)).not.toContain(short); }
    expect(() => encryptField(ring(), '', 'x')).toThrow('empty');
  });
});
