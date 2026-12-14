import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './helpers.js';

/** Snapshots are committed under docs/shared. `SHARED_SNAPSHOT_UPDATE=1` rewrites them, and only after the rules in the tests were checked. */
export const UPDATE = process.env['SHARED_SNAPSHOT_UPDATE'] === '1';
export const snapshotPath = (name: string) => join(ROOT, 'docs/shared', name);
export const readSnapshot = <T>(name: string): T | null => { try { return JSON.parse(readFileSync(snapshotPath(name), 'utf8')) as T; } catch { return null; } };
export const writeSnapshot = (name: string, data: unknown): void => writeFileSync(snapshotPath(name), JSON.stringify(data, null, 2) + '\n');
