/** `startapp=g_<chatId>` -> the group's chat id as a string, or null for anything else (the API checks membership). */
export function parseGroupParam(p: string | null | undefined): string | null {
  const m = /^g_(-?\d{1,20})$/.exec(p ?? '');
  return m ? m[1]! : null;
}
