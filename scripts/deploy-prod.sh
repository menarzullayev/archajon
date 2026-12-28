#!/usr/bin/env bash
# Archajon prod deploy, run ON the server: ssh -i ~/.ssh/oracle_cpclub ubuntu@158.180.41.118 'bash -s -- <commit>' < deploy_prod.sh
# Pins the prod checkout to <commit> (fast-forward only), installs, migrates, builds Mini App/admin/legal, restarts all four
# services and runs the repo smoke check. Takes /home/ubuntu/deploy.lock so only one deploy runs. No rollback (decision 46).
set -euo pipefail
COMMIT="${1:?usage: deploy_prod.sh <commit-sha>}"
ROOT=/home/ubuntu/apps/archajon
export PATH="$ROOT/runtime/node/bin:$PATH"
export pnpm_config_strict_dep_builds=false pnpm_config_verify_deps_before_run=false

exec 9>/home/ubuntu/deploy.lock
echo "[deploy] waiting for lock"; flock 9; echo "[deploy] lock taken"

cd "$ROOT/app"
git fetch -q origin
git cat-file -e "$COMMIT^{commit}"
git merge-base --is-ancestor HEAD "$COMMIT" || { echo "[deploy] $COMMIT is not ahead of $(git rev-parse --short HEAD); refusing"; exit 1; }
git merge --ff-only -q "$COMMIT"
echo "[deploy] checkout at $(git rev-parse --short HEAD)"

echo "[deploy] 1/5 install"; pnpm install --frozen-lockfile --reporter=silent
echo "[deploy] 2/5 migrate"; (cd packages/db && DATABASE_URL_MIGRATE="$(cat "$ROOT/.secrets/migrate_url")" pnpm migrate)
echo "[deploy] 3/5 build"
# the Mini App build refuses an empty bot username (build-guard.ts); bot.env is its source
export VITE_BOT_USERNAME="$(grep -E '^BOT_USERNAME=' "$ROOT/env/bot.env" | cut -d= -f2- | tr -d '"@ ')"
[ -n "$VITE_BOT_USERNAME" ] || { echo "[deploy] BOT_USERNAME missing in bot.env"; exit 1; }
VITE_BASE=/app/ pnpm --filter @archajon/miniapp build
VITE_BASE=/admin/ pnpm --filter @archajon/admin build
pnpm --filter @archajon/api build:legal
echo "[deploy] 4/5 restart"
sudo systemctl restart archajon-ledger archajon-api archajon-bot archajon-worker
sleep 6
for s in ledger api bot worker; do echo "  archajon-$s $(systemctl is-active archajon-$s)"; done
echo "[deploy] 5/5 smoke"; bash scripts/post-deploy-smoke.sh
echo "[deploy] done $(git rev-parse --short HEAD)"
