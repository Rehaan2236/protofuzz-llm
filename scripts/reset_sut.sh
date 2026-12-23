#!/usr/bin/env bash
# Kill + relaunch a clean SUT (used before crash replay).
set -euo pipefail
sudo pkill vsftpd 2>/dev/null || true
sleep 0.5
sudo vsftpd "$(pwd)/config/vsftpd.conf"
echo "[reset] vsftpd relaunched on 127.0.0.1:2121"
