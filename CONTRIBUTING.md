# Contributing

- Branch from `main`, open a pull request, keep changes focused.
- Commit messages follow Conventional Commits (`feat(ledger): ...`, `fix(api): ...`).
- Every new rule or validation needs a **negative test** that fails without the fix.
- Money and points code (`services/ledger`, `packages/db`) needs a concurrency or race test where relevant.
- Run `pnpm check` and the SQL tests before opening a PR. Hosted CI is currently off, so the PR description must state what you ran.
- Never commit secrets. `.env` is ignored; use `.env.example` for new settings.
- Comments in English, only where the code is not obvious.
