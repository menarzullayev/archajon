// Usage: node packages/db/scripts/worker-coverage.mjs [--strict] [--json]
//   default  : prints the matrix; exit 1 only if some claimed evidence does not exist (a stale or false claim)
//   --strict : also exit 1 if any applicable cell is not "ok", or a money-critical row lacks a mutation proof (the "100%" gate)
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { evaluate, render } from './worker-coverage-lib.mjs';

const root = resolve(import.meta.dirname, '../../..');
const manifest = JSON.parse(readFileSync(join(root, 'docs/worker/coverage.json'), 'utf8'));
const result = evaluate(manifest, root);
if (process.argv.includes('--json')) console.log(JSON.stringify(result, null, 1)); else console.log(render(result));
const strict = process.argv.includes('--strict');
const failed = result.invalid.length > 0 || (strict && (result.gaps.length > 0 || result.moneyWithoutMutation.length > 0));
if (strict && !failed) console.log('WORKER COVERAGE COMPLETE');
process.exit(failed ? 1 : 0);
