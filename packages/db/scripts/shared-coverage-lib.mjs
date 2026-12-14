// Shared-package coverage: the same capability x layer matrix as ledger/api/bot (one engine, no copy of the rules).
// Evidence kinds, statuses and the mutation rule are documented in ledger-coverage-lib.mjs; the manifest sets "docs": "docs/shared",
// so a mutation:<id> proof is looked up in docs/shared/mutations.json + mutation-report.json.
export { checkEvidence, evaluate, render } from './ledger-coverage-lib.mjs';
export const LAYERS = ['schema', 'producer', 'consumer', 'test', 'negative', 'mutation', 'docs'];
export const LAYER_NAMES = { schema: 'Sxema', producer: 'Ishlab chiq.', consumer: 'Iste\'molchi', test: 'Test', negative: 'Salbiy test', mutation: 'Mutatsiya', docs: 'Hujjat' };
