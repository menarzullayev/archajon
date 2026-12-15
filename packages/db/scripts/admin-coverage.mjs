// Usage: node packages/db/scripts/admin-coverage.mjs [--strict] [--json]
// Same method as ledger-coverage.mjs, for services/api (docs/admin/coverage.json). --strict is the "100%" gate.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { evaluate, render } from './ledger-coverage-lib.mjs';

const root = resolve(import.meta.dirname, '../../..');
const manifest = JSON.parse(readFileSync(join(root, 'docs/admin/coverage.json'), 'utf8'));
const result = evaluate(manifest, root);
if (process.argv.includes('--json')) console.log(JSON.stringify(result, null, 1)); else console.log(render(result));
const strict = process.argv.includes('--strict');
const failed = result.invalid.length > 0 || (strict && (result.gaps.length > 0 || result.moneyWithoutMutation.length > 0));
if (strict && !failed) console.log('ADMIN COVERAGE COMPLETE');
process.exit(failed ? 1 : 0);
