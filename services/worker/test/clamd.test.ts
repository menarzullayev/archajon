import { createServer, type Server, type Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { clamdEngine } from '../src/clamd.js';

let server: Server | undefined;
const socks = new Set<Socket>();
afterEach(() => new Promise<void>((r) => { for (const s of socks) s.destroy(); socks.clear(); if (server) server.close(() => r()); else r(); }));

/** A fake clamd: parses the INSTREAM framing exactly and answers per payload. */
function fakeClamd(answer: (payload: Buffer) => string | null, seen: { cmd?: string; chunks?: number; payload?: Buffer } = {}) {
  return new Promise<number>((resolve) => {
    server = createServer((sock) => {
      socks.add(sock);
      let buf = Buffer.alloc(0); let stage: 'cmd' | 'chunks' = 'cmd'; const parts: Buffer[] = []; let chunks = 0;
      sock.on('data', (d: Buffer) => {
        buf = Buffer.concat([buf, d]);
        if (stage === 'cmd') {
          const z = buf.indexOf(0);
          if (z < 0) return;
          seen.cmd = buf.subarray(0, z).toString(); buf = buf.subarray(z + 1); stage = 'chunks';
        }
        for (;;) {
          if (buf.length < 4) return;
          const len = buf.readUInt32BE(0);
          if (len === 0) {
            seen.chunks = chunks; seen.payload = Buffer.concat(parts);
            const a = answer(seen.payload);
            if (a !== null) sock.end(`${a}\0`); else sock.destroy();
            return;
          }
          if (buf.length < 4 + len) return;
          parts.push(buf.subarray(4, 4 + len)); chunks++; buf = buf.subarray(4 + len);
        }
      });
    }).listen(0, '127.0.0.1', () => resolve((server!.address() as { port: number }).port));
  });
}

describe('clamd INSTREAM client', () => {
  it('sends zINSTREAM, length-prefixed chunks and a zero terminator; OK means not infected', async () => {
    const seen: { cmd?: string; chunks?: number; payload?: Buffer } = {};
    const port = await fakeClamd(() => 'stream: OK', seen);
    const bytes = Buffer.alloc(150_000, 7);
    expect(await clamdEngine({ host: '127.0.0.1', port, chunkBytes: 64 * 1024 })(bytes)).toEqual({ infected: false });
    expect(seen.cmd).toBe('zINSTREAM');
    expect(seen.chunks).toBe(3);                      // 64k + 64k + the rest
    expect(seen.payload!.equals(bytes)).toBe(true);   // reassembled byte for byte
  });
  it('FOUND carries the signature name', async () => {
    const port = await fakeClamd((p) => (p.includes('EICAR') ? 'stream: Win.Test.EICAR_HDB-1 FOUND' : 'stream: OK'));
    const scan = clamdEngine({ host: '127.0.0.1', port });
    expect(await scan(Buffer.from('X5O!P%@AP EICAR-STANDARD'))).toEqual({ infected: true, name: 'Win.Test.EICAR_HDB-1' });
    expect(await scan(Buffer.from('plain picture'))).toEqual({ infected: false });
  });
  it('fails closed: an ERROR answer, an empty answer, a dropped connection and an unreachable host are errors, never "clean"', async () => {
    let port = await fakeClamd(() => 'INSTREAM size limit exceeded. ERROR');
    await expect(clamdEngine({ host: '127.0.0.1', port })(Buffer.from('x'))).rejects.toThrow(/clamd answered/);
    for (const s of socks) s.destroy(); await new Promise<void>((r) => server!.close(() => r()));
    port = await fakeClamd(() => null);
    await expect(clamdEngine({ host: '127.0.0.1', port })(Buffer.from('x'))).rejects.toThrow();
    for (const s of socks) s.destroy(); await new Promise<void>((r) => server!.close(() => r()));
    await expect(clamdEngine({ host: '127.0.0.1', port: 1 })(Buffer.from('x'))).rejects.toThrow(/unreachable/);
  });
  it('a clamd that never answers times out instead of hanging a job', async () => {
    server = createServer((sock) => { socks.add(sock); });
    const port = await new Promise<number>((r) => server!.listen(0, '127.0.0.1', () => r((server!.address() as { port: number }).port)));
    await expect(clamdEngine({ host: '127.0.0.1', port, timeoutMs: 200 })(Buffer.from('x'))).rejects.toThrow(/timeout/);
  });
});
