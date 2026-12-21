/** `startapp=p_<token>` -> the guest token (59 characters, base64url), or null for anything else. The API checks it again. */
export function parseGuestParam(p: string | null | undefined): string | null {
  const m = /^p_([A-Za-z0-9_-]{59})$/.exec(p ?? '');
  return m ? m[1]! : null;
}

/** The text key for a refused claim. ALREADY_GUESSED (the person answered this tree before) keeps the token: the API rolled it back. */
export function claimErrorKey(code: string): 'guestUsed' | 'guestInvalid' | 'guestClosed' | 'guestOwn' | 'guestAlready' | 'guestError' {
  switch (code) {
    case 'GUEST_TOKEN_USED': return 'guestUsed';
    case 'GUEST_TOKEN_INVALID': return 'guestInvalid';
    case 'TREE_CLOSED': return 'guestClosed';
    case 'OWN_TREE': return 'guestOwn';
    case 'ALREADY_GUESSED': return 'guestAlready';
    default: return 'guestError';
  }
}
