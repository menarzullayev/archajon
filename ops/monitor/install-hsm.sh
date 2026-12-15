#!/usr/bin/env bash
# Idempotent install of archajon-monitor on hsm. Run ON hsm from a directory holding a copy of ops/monitor/:
#   bash install-hsm.sh
# Touches only: ~/apps/archajon/monitor/, ~/logs/archajon/monitor.*.log, conf.d.enabled/archajon-monitor.conf,
# and `supervisorctl reread` + `update archajon-monitor`. Never restarts supervisord or any other program.
set -euo pipefail
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
A=$HOME/apps/archajon
SC="supervisorctl -c $HOME/.config/supervisor/supervisord.conf"
CONF=$HOME/.config/supervisor/conf.d.enabled/archajon-monitor.conf

mkdir -p "$A/monitor" "$HOME/logs/archajon"
for f in monitor.mjs checks.mjs decide.mjs config.default.json; do install -m 644 "$SRC/$f" "$A/monitor/$f"; done

tmp="$(mktemp)"
cat > "$tmp" <<EOF
[program:archajon-monitor]
command=$A/runtime/node/bin/node $A/monitor/monitor.mjs --loop
directory=$A/monitor
user=hsm
autostart=true
autorestart=true
priority=500
startsecs=5
startretries=5
stopsignal=TERM
stopwaitsecs=10
environment=HOME="$HOME",PATH="$A/runtime/node/bin:$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin"
stdout_logfile=$HOME/logs/archajon/monitor.out.log
stderr_logfile=$HOME/logs/archajon/monitor.err.log
stdout_logfile_maxbytes=10MB
stdout_logfile_backups=3
stderr_logfile_maxbytes=10MB
stderr_logfile_backups=3
EOF
if [ -f "$CONF" ] && cmp -s "$tmp" "$CONF"; then rm -f "$tmp"; echo "conf unchanged"; else install -m 644 "$tmp" "$CONF"; rm -f "$tmp"; echo "conf written"; fi

$SC reread
$SC update archajon-monitor   # starts it if new, restarts only it if its conf/code changed
$SC restart archajon-monitor >/dev/null   # pick up new code on re-install
sleep 3
$SC status archajon-monitor
