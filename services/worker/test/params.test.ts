import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PermanentError, parseParams, resolveInside } from '../src/params.js';

const good = { name: "Aziza-Oyxon O'ktam", recipientKind: 'friend', language: 'uz' };

describe('parseParams', () => {
  it('accepts valid params for every kind', () => {
    expect(parseParams('greeting_video', good).name).toBe("Aziza-Oyxon O'ktam");
    expect(parseParams('greeting_video', { ...good, name: 'Рустам' }).name).toBe('Рустам');
    expect(parseParams('poem', { prompt: 'qor', language: 'en' }).language).toBe('en');
    expect(parseParams('ai_image', { prompt: 'x', inputPath: 'a.jpg' }).inputPath).toBe('a.jpg');
    expect(parseParams('ai_video', { prompt: 'x' }).prompt).toBe('x');
  });

  it.each([
    ['empty name', { ...good, name: '' }],
    ['blank name', { ...good, name: '   ' }],
    ['33-char name', { ...good, name: 'a'.repeat(33) }],
    ['slash', { ...good, name: 'a/b' }],
    ['backslash', { ...good, name: 'a\\b' }],
    ['dotdot', { ...good, name: '../etc' }],
    ['dot', { ...good, name: 'a.mp4' }],
    ['leading dash', { ...good, name: '-rf' }],
    ['control char', { ...good, name: 'a\nb' }],
    ['NUL', { ...good, name: 'a\0b' }],
    ['markup', { ...good, name: '<b>x</b>' }],
    ['bad kind', { ...good, recipientKind: 'enemy' }],
    ['bad language', { ...good, language: 'de' }],
    ['unknown key', { ...good, outPath: '/tmp/x' }],
    ['not an object', 'Aziza'],
  ])('greeting_video rejects %s', (_n, p) => {
    expect(() => parseParams('greeting_video', p)).toThrow(PermanentError);
  });

  it.each([
    ['poem', { prompt: '', language: 'uz' }],
    ['poem', { prompt: 'x', language: 'xx' }],
    ['poem', { prompt: 'x'.repeat(501), language: 'uz' }],
    ['poem', { language: 'uz' }],
    ['ai_image', { prompt: 'x', inputPath: '' }],
    ['ai_image', { prompt: 'x', inputPath: 'a\0b' }],
    ['ai_image', { prompt: 'x', extra: 1 }],
    ['ai_video', { inputPath: 'a.jpg' }],
    ['ai_video', null],
  ] as const)('%s rejects %j', (kind, p) => {
    expect(() => parseParams(kind, p)).toThrow(PermanentError);
  });

  it('error message names fields, never values', () => {
    try {
      parseParams('greeting_video', { ...good, name: 'secret/../value' });
    } catch (e) {
      expect(String(e)).toContain('name');
      expect(String(e)).not.toContain('secret');
    }
  });
});

describe('resolveInside', () => {
  const base = mkdtempSync(join(tmpdir(), 'archajon-ri-'));
  it('accepts relative and absolute paths inside', () => {
    expect(resolveInside(base, 'a.jpg')).toBe(join(base, 'a.jpg'));
    expect(resolveInside(base, join(base, 'sub', 'a.jpg'))).toBe(join(base, 'sub', 'a.jpg'));
    expect(resolveInside(base, 'sub/../a.jpg')).toBe(join(base, 'a.jpg'));
  });
  it.each(['../x', '..', '../../etc/passwd', 'a/../../x', '', '.', process.platform === 'win32' ? 'C:\\Windows\\win.ini' : '/etc/passwd'])(
    'rejects %j',
    (p) => {
      expect(() => resolveInside(base, p)).toThrow(PermanentError);
    },
  );
  it('rejects a sibling directory sharing the prefix', () => {
    expect(() => resolveInside(base, `${base}-evil/x`)).toThrow(PermanentError);
  });
});
