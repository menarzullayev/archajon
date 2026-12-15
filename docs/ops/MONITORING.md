# Monitoring (archajon-monitor)

A small Node program (`ops/monitor/`, no dependencies) that probes Archajon from outside the app path every 60 s and alerts the owner in Telegram through the bot (`OWNER_CHAT_ID`). The bot token is read from `~/apps/archajon/env/worker.env` on every round and is never logged (all output goes through `scrub`). It runs on hsm as supervisor program `archajon-monitor`.

## What is watched

| Check id | Probe | Fails when |
|---|---|---|
| `public-health` | `GET https://archajon.bugvector.uz/health` | not 200, body `ok != true`, timeout |
| `public-app` | `GET /app/` | not 200 or not HTML |
| `port-api` `port-ledger` `port-bot` `port-worker` | `GET http://127.0.0.1:8030/8031/8032/8033/health` | status not in `expect` (ledger: 200 or 401) |
| `webhook` | Telegram `getWebhookInfo` | empty URL, `pending_update_count` > 50, or `last_error` within the last 30 min |
| `supervisor` | `supervisorctl status` | any listed `archajon-*` program not RUNNING or missing |
| `disk` | `df` of the app volume | free space < 20 GB (absolute: the volume is ~95 % used by design) |
| `backup` | newest `backups/archajon-YYYYMMDD-HHMM.dump` | older than 30 h or none (`pre-*` / `manual` dumps ignored) |
| `db` | `psql` with `DATABASE_URL_JOBS` | cannot connect |
| `schedules` | `jobs.schedules` (enabled rows) | any `last_status='failed'`, or `next_run_at` overdue by > 10 min (worker not running jobs) |

## Alerting rules

- **Dedupe / debounce**: a check alerts after `failAfter` (2) consecutive failed rounds, once; a repeat reminder only every `remindEveryMin` (360).
- **Recovery**: after `recoverAfter` (2) good rounds a 🟢 message states the downtime.
- **Flapping**: if a check alerts `flapMax` (3) times within `flapWindowMin` (30), one ⚠️ "flapping" notice is sent and that check goes silent until it has been OK for `flapQuietMin` (30), then a 🟢 message follows.
- **Daily heartbeat**: one 💚 summary per UTC day after `heartbeatHourUtc` (05:00 UTC = 10:00 Tashkent). **No heartbeat in the morning = the monitor or the host itself is down.**
- Failed Telegram delivery is retried each round for up to 1 h (state `outbox`).

## Config

Defaults: `ops/monitor/config.default.json`. Override by writing only the keys to change into `~/apps/archajon/monitor/config.json` on hsm (deep-merged; arrays replace). Restart: `supervisorctl -c ~/.config/supervisor/supervisord.conf restart archajon-monitor`.

- **Remove a check**: `"disabled": ["backup"]` (ids from the table).
- **Add a port / program**: append to `ports` (`{id,url,expect}`) or `programs`.
- **Tune**: e.g. `{"minFreeGb": 50, "alert": {"failAfter": 3}}`.

## Mute

```sh
node ~/apps/archajon/monitor/monitor.mjs mute 120     # drop all messages for 120 min (checks keep running)
node ~/apps/archajon/monitor/monitor.mjs unmute
```

Messages produced while muted are discarded, not queued. For planned maintenance, mute first.

## Commands

```sh
node monitor.mjs --once --dry-run            # all probes, print what would be sent, no state written
node monitor.mjs --once --demo-fail --state /tmp/mon-demo.json   # alert-path test: a check aimed at closed port 1 (sends ONE real alert)
```

Local tests: `pnpm monitor:test` (vitest, fake clock, fake HTTP/exec).

## Install / update on hsm

Copy `ops/monitor/` to hsm and run `bash install-hsm.sh` there. It is idempotent: copies code to `~/apps/archajon/monitor/`, writes `conf.d.enabled/archajon-monitor.conf` only if changed, then `supervisorctl reread`, `update archajon-monitor`, `restart archajon-monitor`. It never touches supervisord or other programs.

Logs: `~/logs/archajon/monitor.out.log` / `.err.log` (rotated). State: `~/apps/archajon/monitor/state.json`.

## Limits

- Same host: if hsm or its network dies, nothing alerts; the missing daily heartbeat is the signal. A second vantage point (a dead-man's-switch service) is out of scope.
- Telegram unreachable = no alert possible; messages are retried for 1 h.
