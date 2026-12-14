import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Field encryption for the few columns that hold private text (core.anon_secrets.body_enc, bot.support_messages.body_enc).
 * AES-256-GCM, a fresh 12-byte nonce per value, layout `nonce | ciphertext | 16-byte tag`, `key_id` names the key in the ring.
 * The database never sees a key. Rotation: add a new key id to the ring and make it current; old ids keep decrypting.
 * `aad` binds a ciphertext to its row (e.g. `anon_secret:<uuid>`), so a value copied to another row fails to decrypt.
 */
export const NONCE_BYTES = 12;
export const TAG_BYTES = 16;
export const MAX_KEY_ID = 32767; // smallint column

export interface KeyRing { readonly keys: ReadonlyMap<number, Buffer>; readonly current: number }

/** Accepts `{"current":2,"keys":{"1":"<base64 32 bytes>","2":"<base64 32 bytes>"}}`. Error messages never contain key material. */
export function parseKeyRing(json: string): KeyRing {
  let raw: unknown;
  try { raw = JSON.parse(json); } catch { throw new Error('key ring is not valid JSON'); }
  if (typeof raw !== 'object' || raw === null) throw new Error('key ring must be an object');
  const { current, keys } = raw as { current?: unknown; keys?: unknown };
  if (typeof keys !== 'object' || keys === null || Array.isArray(keys)) throw new Error('key ring needs a "keys" object');
  const map = new Map<number, Buffer>();
  for (const [id, b64] of Object.entries(keys)) {
    const n = Number(id);
    if (!Number.isInteger(n) || n < 1 || n > MAX_KEY_ID) throw new Error(`key id ${id} must be an integer in 1..${MAX_KEY_ID}`);
    const key = typeof b64 === 'string' ? Buffer.from(b64, 'base64') : Buffer.alloc(0);
    if (key.length !== 32) throw new Error(`key ${id} must be 32 bytes (base64)`);
    map.set(n, key);
  }
  if (map.size === 0) throw new Error('key ring is empty');
  if (typeof current !== 'number' || !map.has(current)) throw new Error('"current" must name a key in the ring');
  return { keys: map, current };
}

export function encryptField(ring: KeyRing, plaintext: string, aad: string): { enc: Buffer; keyId: number } {
  if (plaintext.length === 0) throw new Error('empty plaintext');
  const key = ring.keys.get(ring.current)!;
  const nonce = randomBytes(NONCE_BYTES);
  const c = createCipheriv('aes-256-gcm', key, nonce);
  c.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([c.update(plaintext, 'utf8'), c.final()]);
  return { enc: Buffer.concat([nonce, ct, c.getAuthTag()]), keyId: ring.current };
}

export function decryptField(ring: KeyRing, enc: Buffer, keyId: number, aad: string): string {
  const key = ring.keys.get(keyId);
  if (!key) throw new Error(`unknown key id ${keyId}`);
  if (enc.length < NONCE_BYTES + TAG_BYTES + 1) throw new Error('ciphertext too short');
  const d = createDecipheriv('aes-256-gcm', key, enc.subarray(0, NONCE_BYTES));
  d.setAAD(Buffer.from(aad, 'utf8'));
  d.setAuthTag(enc.subarray(enc.length - TAG_BYTES));
  return Buffer.concat([d.update(enc.subarray(NONCE_BYTES, enc.length - TAG_BYTES)), d.final()]).toString('utf8');
}
