# CI fast path for Mini App UI changes (owner decision 2026-12-19)

**Why.** A UI/UX change is judged by looking at it on a phone, so the slow checks bought little: a pull request cycle took ~10 minutes, 60 % of it waiting.

**Rule.** A pull request whose changed files are all under `apps/miniapp/`, `packages/shared/src/i18n/` or `docs/` runs one job, `fast (miniapp ui)`: install, then `pnpm ci:ui` = Mini App typecheck, Mini App unit tests, Mini App build (bundle budget), shared tests and the shared coverage gate. About 1 minute.
Everything else (API, bot, worker, ledger, admin, db, tokens, workflows, root files) and **every push to `main`** runs the full set: typecheck, tests, build, six coverage gates, Mini App and admin e2e (~4 minutes). A UI change therefore still gets the full set once it is on `main`.

**Locally** run `pnpm ci:ui` (~15 s) before pushing a UI-only change. The e2e and the visual baselines (Windows only, not compared in CI) are not run for UI-only changes; run `pnpm --filter @archajon/miniapp exec playwright test` yourself when a flow (not just a look) changed.

**Where it lives.** `.github/workflows/ci.yml` (`changes` job decides; `fast` runs the fast path) and the `ci:ui` script in the root `package.json`.

**Measured (2026-12-19).** Before: pull request CI median 233 s (27 runs), local full CI ~5 min. Fast path: local `pnpm ci:ui` ~14 s; on GitHub `fast (miniapp ui)` ~45 s of work, one run ~50-65 s wall clock.
