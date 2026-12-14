#!/usr/bin/env bash
# Applies migrations to a scratch DB on the dev PostgreSQL host (ssh alias `hsm`), runs tests/*.sql and
# two real concurrency tests, then drops the scratch DB. MUTATE_SED=<sed expr> applies a mutation to prove tests bite.
set -eu
cd "$(dirname "$0")/.."
cat migrations/*.sql tests/*.sql | { if [ -n "${MUTATE_SED:-}" ]; then sed "$MUTATE_SED"; else cat; fi; } | ssh -o BatchMode=yes hsm 'mkdir -p $HOME/apps/archajon/tmp && cat > $HOME/apps/archajon/tmp/aj_all.sql'
# upgrade path: schema 0001-0012 with data, then 0013 on top
cat migrations/00{01..12}_*.sql tests/upgrade/seed_pre13.sql | ssh -o BatchMode=yes hsm 'cat > $HOME/apps/archajon/tmp/aj_pre13.sql'
cat migrations/0013_*.sql tests/upgrade/check_post13.sql | { if [ -n "${MUTATE_SED:-}" ]; then sed "$MUTATE_SED"; else cat; fi; } | ssh -o BatchMode=yes hsm 'cat > $HOME/apps/archajon/tmp/aj_post13.sql'

cat migrations/00{01..15}_*.sql tests/upgrade/seed_pre16.sql | ssh -o BatchMode=yes hsm 'cat > $HOME/apps/archajon/tmp/aj_pre16.sql'
cat migrations/0016_*.sql tests/upgrade/check_post16.sql | { if [ -n "${MUTATE_SED:-}" ]; then sed "$MUTATE_SED"; else cat; fi; } | ssh -o BatchMode=yes hsm 'cat > $HOME/apps/archajon/tmp/aj_post16.sql'
ssh -o BatchMode=yes hsm 'bash -s' < scripts/remote-sql-tests.sh
