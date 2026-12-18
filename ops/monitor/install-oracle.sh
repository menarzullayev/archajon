#!/usr/bin/env bash
# Idempotent install of archajon-monitor on Oracle (cpclub-server, systemd). Run ON the server from a
# directory holding a copy of ops/monitor/:  bash install-oracle.sh
# Touches only: ~/apps/archajon/monitor/, /etc/systemd/system/archajon-monitor.service (sudo),
# and `systemctl daemon-reload` + `enable --now archajon-monitor`. No other service is touched.
# config.oracle.json disables the backup check (no automated daily dump on Oracle yet); re-enable it
# once a backup job writes ~/apps/archajon/backups/archajon-YYYYMMDD-HHMM.dump.
set -euo pipefail
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
A=$HOME/apps/archajon
NODE=$A/runtime/node/bin/node
UNIT=/etc/systemd/system/archajon-monitor.service

mkdir -p "$A/monitor"
for f in monitor.mjs checks.mjs decide.mjs config.default.json; do install -m 644 "$SRC/$f" "$A/monitor/$f"; done
install -m 644 "$SRC/config.oracle.json" "$A/monitor/config.json"

tmp="$(mktemp)"
cat > "$tmp" <<EOF
[Unit]
Description=Archajon external monitor
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$USER
WorkingDirectory=$A/monitor
ExecStart=$NODE $A/monitor/monitor.mjs --loop
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
if [ -f "$UNIT" ] && sudo cmp -s "$tmp" "$UNIT"; then rm -f "$tmp"; echo "unit unchanged"; else sudo install -m 644 "$tmp" "$UNIT"; rm -f "$tmp"; echo "unit written"; fi

sudo systemctl daemon-reload
sudo systemctl enable --now archajon-monitor
sudo systemctl restart archajon-monitor   # pick up new code on re-install
sleep 3
systemctl is-active archajon-monitor
