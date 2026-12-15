type Json = { [k: string]: unknown };
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Differences between an OLD and a NEW JSON schema (zod `z.toJSONSchema`) that would make a payload that was valid before
 * invalid now (or change what it means). Returns human-readable reasons; [] = backward compatible (e.g. a new OPTIONAL field).
 * Conservative on anyOf/allOf/items: any change there counts as breaking.
 */
export function breakingChanges(oldS: unknown, newS: unknown, path = '$'): string[] {
  const o = obj(oldS); const n = obj(newS); const out: string[] = [];
  if (!same(o['type'], n['type'])) out.push(`${path}: type ${JSON.stringify(o['type'])} -> ${JSON.stringify(n['type'])}`);
  if (o['format'] !== n['format']) out.push(`${path}: format ${String(o['format'])} -> ${String(n['format'])}`);
  if (o['pattern'] !== n['pattern']) out.push(`${path}: pattern changed`);
  for (const k of ['anyOf', 'allOf', 'oneOf', 'items', 'const']) if (!same(o[k], n[k])) out.push(`${path}: ${k} changed`);
  if (Array.isArray(o['enum'])) {
    const now = n['enum'];
    const lost = (o['enum'] as unknown[]).filter((v) => !Array.isArray(now) || !now.includes(v));
    if (lost.length) out.push(`${path}: enum lost ${JSON.stringify(lost)}`);
  } else if (Array.isArray(n['enum'])) out.push(`${path}: enum added`);
  for (const k of ['minimum', 'exclusiveMinimum', 'minLength', 'minItems']) {
    if (typeof n[k] === 'number' && (typeof o[k] !== 'number' || (n[k] as number) > (o[k] as number))) out.push(`${path}: ${k} raised to ${String(n[k])}`);
  }
  for (const k of ['maximum', 'exclusiveMaximum', 'maxLength', 'maxItems']) {
    if (typeof n[k] === 'number' && (typeof o[k] !== 'number' || (n[k] as number) < (o[k] as number))) out.push(`${path}: ${k} lowered to ${String(n[k])}`);
  }
  const op = obj(o['properties']); const np = obj(n['properties']);
  const oreq = (o['required'] as string[] | undefined) ?? []; const nreq = (n['required'] as string[] | undefined) ?? [];
  for (const key of Object.keys(op)) {
    if (!(key in np)) out.push(`${path}.${key}: property removed`);
    else out.push(...breakingChanges(op[key], np[key], `${path}.${key}`));
  }
  for (const key of nreq) if (!oreq.includes(key)) out.push(`${path}.${key}: became required`);
  for (const key of oreq) if (!nreq.includes(key)) out.push(`${path}.${key}: no longer required`);
  return out;
}
