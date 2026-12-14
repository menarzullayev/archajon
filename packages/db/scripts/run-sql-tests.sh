#!/usr/bin/env bash
# Applies migrations to a scratch DB on the dev PostgreSQL host (ssh alias `hsm`), runs tests/*.sql and
# two real concurrency tests, then drops the scratch DB. MUTATE_SED=<sed expr> applies a mutation to prove tests bite.
set -eu
cd "$(dirname "$0")/.."
cat migrations/*.sql tests/*.sql | { if [ -n "${MUTATE_SED:-}" ]; then sed "$MUTATE_SED"; else cat; fi; } | ssh -o BatchMode=yes hsm 'mkdir -p $HOME/apps/archajon/tmp && cat > $HOME/apps/archajon/tmp/aj_all.sql'
ssh -o BatchMode=yes hsm 'bash -s' < scripts/remote-sql-tests.sh
