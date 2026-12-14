import { describe, expect, it } from 'vitest';
import { scanLetterMedia, telegramFiles } from '../src/media-scan.js';
import type { MaintenancePort } from '../src/scheduler.js';

const OGG = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(200, 1)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42'), Buffer.alloc(200, 2)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50)]);

function setup(rows: { id: number; tg_file_id: string; kind: string }[], files: Record<string, Uint8Array | null | Error>) {
  const records: unknown[][] = []; const logs: string[] = [];
  const port: MaintenancePort = { tx: (schema, fn) => fn((sql, params) => port.query(schema, sql, params)), async query(_s, sql, params = []) { if (sql.includes('claim_pending_media')) return rows; if (sql.includes('record_media_scan')) records.push(params); return []; } };
  const files_ = { async download(id: string) { const f = files[id]; if (f instanceof Error) throw f; return f ?? null; } };
  return { port, files: files_, records, log: (m: string) => logs.push(m), logs };
}

describe('letter media scanner', () => {
  it('a voice that really is Ogg and a video that really is MP4 are clean, with mime and sha256 recorded', async () => {
    const s = setup([{ id: 1, tg_file_id: 'v', kind: 'voice' }, { id: 2, tg_file_id: 'm', kind: 'video' }], { v: OGG, m: MP4 });
    expect(await scanLetterMedia(s)).toBe(2);
    expect(s.records[0]).toEqual([1, 'clean', 'audio/ogg', expect.stringMatching(/^[0-9a-f]{64}$/), expect.any(String)]);
    expect(s.records[1]).toEqual([2, 'clean', 'video/mp4', expect.stringMatching(/^[0-9a-f]{64}$/), expect.any(String)]);
  });
  it('the real type must match the declared kind: a picture sent as a voice is blocked', async () => {
    const s = setup([{ id: 3, tg_file_id: 'p', kind: 'voice' }, { id: 4, tg_file_id: 'o', kind: 'video' }], { p: PNG, o: OGG });
    await scanLetterMedia(s);
    expect(s.records.map((r) => r[1])).toEqual(['blocked', 'blocked']);
  });
  it('a file Telegram no longer serves is blocked; a Telegram outage leaves the file pending for a later tick', async () => {
    const s = setup([{ id: 5, tg_file_id: 'gone', kind: 'voice' }, { id: 6, tg_file_id: 'down', kind: 'voice' }], { gone: null, down: new Error('telegram getFile failed (HTTP 502)') });
    expect(await scanLetterMedia(s)).toBe(1);
    expect(s.records).toEqual([[5, 'blocked', null, null, 'file is not available from Telegram']]);
    expect(s.logs[0]).toContain('postponed');
  });
  it('the antivirus engine decides; if it is down the file stays pending (fail closed)', async () => {
    const s = setup([{ id: 7, tg_file_id: 'a', kind: 'voice' }, { id: 8, tg_file_id: 'b', kind: 'voice' }], { a: OGG, b: OGG });
    let n = 0;
    await scanLetterMedia({ ...s, engine: async () => { if (++n === 2) throw new Error('clamd unreachable'); return { infected: true, name: 'Eicar' }; } });
    expect(s.records).toEqual([[7, 'blocked', 'audio/ogg', expect.any(String), 'engine: Eicar']]);
    expect(s.logs[0]).toContain('clamd unreachable');
  });
});

describe('telegramFiles', () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  it('downloads through getFile then the file URL, without ever putting the token in an error', async () => {
    const urls: string[] = [];
    const f = telegramFiles('123:SECRET', (async (u: string) => { urls.push(u); return u.includes('getFile') ? json({ ok: true, result: { file_path: 'voice/a.oga', file_size: 5 } }) : new Response(Buffer.from('OggS!')); }) as never);
    expect(Buffer.from((await f.download('AgAD1'))!).toString()).toBe('OggS!');
    expect(urls[0]).toContain('/getFile?file_id=AgAD1');
    expect(urls[1]).toContain('/file/bot123:SECRET/voice/a.oga');
  });
  it('4xx and too-big files are "not available"; 5xx throws so the caller retries', async () => {
    expect(await telegramFiles('t', (async () => json({ ok: false }, 400)) as never).download('x')).toBeNull();
    expect(await telegramFiles('t', (async () => json({ ok: true, result: { file_path: 'a', file_size: 30_000_000 } })) as never).download('x')).toBeNull();
    await expect(telegramFiles('123:SECRET', (async () => json({}, 502)) as never).download('x')).rejects.toThrow(/HTTP 502/);
    await expect(telegramFiles('123:SECRET', (async () => json({}, 502)) as never).download('x')).rejects.not.toThrow(/SECRET/);
  });
});
