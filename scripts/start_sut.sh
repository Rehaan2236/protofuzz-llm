#!/usr/bin/env bash
# Start the isolated vsftpd SUT on 127.0.0.1:2121
set -euo pipefail
sudo chown root:root config/vsftpd.conf 2>/dev/null || true
sudo vsftpd "$(pwd)/config/vsftpd.conf"
sleep 0.4
if ss -tlnp 2>/dev/null | grep -q ":2121"; then
  echo "[start] vsftpd LISTEN on 127.0.0.1:2121"
else
  echo "[start] WARNING: port 2121 not listening -- check config / run stop_sut.sh then retry"
  exit 1
fi
