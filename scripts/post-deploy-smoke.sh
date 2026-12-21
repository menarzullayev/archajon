#!/usr/bin/env bash
# TEST1 (owner decision 107): smoke check run ON the server right after a deploy restarts the services.
# Checks: health of API, bot and worker; the Mini App entry, its main chunk and every asset it references;
# the bot's getMe; one API route that answers without a session. Every check runs; any failure makes the script exit 1.
# It never rolls anything back: a failure is loud and the owner decides.
set -uo pipefail
API="${SMOKE_API:-http://127.0.0.1:8030}"
BOT="${SMOKE_BOT:-http://127.0.0.1:8032}"
WORKER="${SMOKE_WORKER:-http://127.0.0.1:8033}"
ENV_DIR="${SMOKE_ENV_DIR:-$HOME/apps/archajon/env}"
fails=0
ok()   { echo "PASS $1"; }
fail() { echo "FAIL $1"; fails=$((fails + 1)); }

code() { curl -s -o /dev/null -w '%{http_code}' -m 8 "$1"; }
body() { curl -s -m 8 "$1"; }

# 1. health of the three services (each answers {"ok":true,...})
for pair in "api:$API/health" "bot:$BOT/health" "worker:$WORKER/health"; do
  name="${pair%%:*}"
  url="${pair#*:}"
  if body "$url" | grep -q '"ok":true'; then ok "health $name"; else fail "health $name ($url)"; fi
done

# 2. the Mini App entry and its main chunk
entry="$(body "$API/app/")"
if [ -z "$entry" ]; then fail "mini app entry /app/ is empty"; else ok "mini app entry /app/"; fi
if ! printf '%s' "$entry" | grep -q 'assets/[^"]*\.js'; then fail "mini app: no main chunk referenced in /app/"; fi

# 3. every asset the entry references answers 200 (main chunk, css, audio, images)
for a in $(printf '%s' "$entry" | grep -o 'assets/[^"]*' | sort -u | head -60); do
  c="$(code "$API/app/$a")"
  if [ "$c" = "200" ]; then ok "asset $a"; else fail "asset $a -> $c"; fi
done

# 3b. audio referenced from the main chunk (loaded at runtime, so not in the entry)
chunk_url="$(printf '%s' "$entry" | grep -o 'assets/[^"]*\.js' | head -1)"
if [ -n "$chunk_url" ]; then
  for a in $(body "$API/app/$chunk_url" | grep -o 'assets/[^" ]*\.\(mp3\|ogg\|wav\|m4a\)' | sort -u | head -20); do
    c="$(code "$API/app/$a")"
    if [ "$c" = "200" ]; then ok "audio $a"; else fail "audio $a -> $c"; fi
  done
fi

# 4. the bot's getMe (the token is read from the env file and never printed)
token="$(grep -h '^BOT_TOKEN=' "$ENV_DIR/bot.env" 2>/dev/null | cut -d= -f2- | tr -d '"')"
if [ -z "$token" ]; then
  fail "bot getMe: BOT_TOKEN not found in $ENV_DIR/bot.env"
elif body "https://api.telegram.org/bot$token/getMe" | grep -q '"ok":true'; then
  ok "bot getMe"
else
  fail "bot getMe (Telegram did not answer ok)"
fi

# 5. one API flow without a session: the route exists and the session gate answers 401
c="$(code "$API/v1/me")"
if [ "$c" = "401" ]; then ok "api /v1/me without session -> 401"; else fail "api /v1/me without session -> $c (expected 401)"; fi

if [ "$fails" -gt 0 ]; then
  echo "SMOKE FAILED: $fails check(s). Nothing was rolled back; decide on the failed checks."
  exit 1
fi
echo "SMOKE OK"
