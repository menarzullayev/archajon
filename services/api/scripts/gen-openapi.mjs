// Regenerates docs/api/openapi.json: runs the drift test in "update" mode (the code is TypeScript that imports workspace .js specifiers, so vitest loads it).
import { spawnSync } from 'node:child_process';
const r = spawnSync('npx', ['vitest', 'run', 'test/openapi.test.ts'], { stdio: 'inherit', shell: true, env: { ...process.env, UPDATE_OPENAPI: '1' } });
process.exit(r.status ?? 1);
