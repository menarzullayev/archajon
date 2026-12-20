// decision 84: the current person's avatar: the Telegram photo unless hidden (decision 54), the initial otherwise; one initial function everywhere.
import { describe, expect, it } from 'vitest';
import { initialOf } from './art.tsx';
import { ownAvatar } from './ownAvatar.ts';

const initData = (user: object) => new URLSearchParams({ user: JSON.stringify(user), auth_date: '1' }).toString();
const PHOTO = 'https://t.me/i/userpic/320/abc.jpg';

describe('ownAvatar', () => {
  it('shows the Telegram photo from initData when the person has not hidden it', () => {
    expect(ownAvatar(initData({ first_name: 'Ali', photo_url: PHOTO }), { firstName: 'Ali', hidePhoto: false })).toEqual({ photo: PHOTO, name: 'Ali' });
  });
  it('a hidden photo (decision 54) gives no photo: the initial is shown', () => {
    expect(ownAvatar(initData({ first_name: 'Ali', photo_url: PHOTO }), { firstName: 'Ali', hidePhoto: true })).toEqual({ photo: null, name: 'Ali' });
  });
  it('no photo until the account is known, and none for a photo that is not a t.me address', () => {
    expect(ownAvatar(initData({ first_name: 'Ali', photo_url: PHOTO }), undefined).photo).toBeNull();
    expect(ownAvatar(initData({ first_name: 'Ali', photo_url: 'https://evil.example/x.jpg' }), { firstName: 'Ali', hidePhoto: false }).photo).toBeNull();
  });
  it('the name comes from the account, else from Telegram, else empty', () => {
    expect(ownAvatar(initData({ first_name: 'Telegram' }), { firstName: '  narzullayev.me ', hidePhoto: false }).name).toBe('narzullayev.me');
    expect(ownAvatar(initData({ first_name: 'Telegram' }), undefined).name).toBe('Telegram');
    expect(ownAvatar(null, undefined).name).toBe('');
  });
});

describe('initialOf (one function for every avatar)', () => {
  it('is the uppercase first character of the name', () => {
    expect(initialOf('narzullayev.me')).toBe('N');
    expect(initialOf('  ömer')).toBe('Ö');
    expect(initialOf('')).toBe('?');
  });
});
