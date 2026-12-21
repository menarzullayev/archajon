/** `startapp=tree_<uuid>` -> the tree id, or null for anything else (the id is checked by the API too). */
export function parseTreeParam(p: string | null | undefined): string | null {
  const m = /^tree_([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.exec(p ?? '');
  return m ? m[1]!.toLowerCase() : null;
}

/** POST /v1/trees/{id}/guess body. Hiding the name sends the localized "anonymous" label, never the real name. */
export function guessBody(answers: (number | null)[], name: string, hide: boolean, anonymous: string) {
  if ((answers.length !== 10 && answers.length !== 8) || answers.some((a) => a == null)) return null;   // 8 on a quick tree (idea 1)
  const displayName = hide ? anonymous : name.trim().slice(0, 32);
  return displayName ? { answers: answers as number[], displayName } : null;
}
