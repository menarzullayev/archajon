import { connect } from 'node:net';
import type { ScanOptions } from './scan.js';

/**
 * Minimal clamd client: the INSTREAM command over TCP. The file is sent in length-prefixed chunks, clamd answers
 * "stream: OK", "stream: <Name> FOUND" or "... ERROR". Anything else, a timeout or a closed socket is an ERROR, never "clean":
 * the caller then keeps the file pending and retries later (fail closed).
 */
export function clamdEngine(o: { host: string; port: number; timeoutMs?: number; chunkBytes?: number }): NonNullable<ScanOptions['engine']> {
  const timeoutMs = o.timeoutMs ?? 60_000;
  const chunk = o.chunkBytes ?? 64 * 1024;
  return (bytes) => new Promise((resolve, reject) => {
    const sock = connect({ host: o.host, port: o.port });
    let reply = '';
    const fail = (e: Error) => { sock.destroy(); reject(e); };
    sock.setTimeout(timeoutMs, () => fail(new Error('clamd timeout')));
    sock.on('error', (e) => fail(new Error(`clamd unreachable: ${e.message}`)));
    sock.on('data', (d) => { reply += d.toString('latin1'); });
    sock.on('end', () => {
      const r = reply.replace(/\0/g, '').trim();
      if (/^stream: OK$/.test(r)) return resolve({ infected: false });
      const found = /^stream: (.+) FOUND$/.exec(r);
      if (found) return resolve({ infected: true, name: found[1]! });
      reject(new Error(`clamd answered: ${r.slice(0, 120) || 'nothing'}`));
    });
    sock.on('connect', () => {
      sock.write('zINSTREAM\0');
      for (let i = 0; i < bytes.byteLength; i += chunk) {
        const part = bytes.subarray(i, Math.min(i + chunk, bytes.byteLength));
        const len = Buffer.alloc(4); len.writeUInt32BE(part.byteLength);
        sock.write(len); sock.write(part);
      }
      sock.write(Buffer.alloc(4));   // zero-length chunk ends the stream
    });
  });
}
