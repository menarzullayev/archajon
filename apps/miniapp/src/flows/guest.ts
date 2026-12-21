/** `startapp=p_<token>` -> the guest token (59 characters, base64url), or null for anything else. The API checks it again. */
export function parseGuestParam(p: string | null | undefined): string | null {
  const m = /^p_([A-Za-z0-9_-]{59})$/.exec(p ?? '');
  return m ? m[1]! : null;
}
