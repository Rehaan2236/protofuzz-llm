#!/usr/bin/env bash
# Stop the SUT.
sudo pkill vsftpd 2>/dev/null && echo "[stop] vsftpd killed" || echo "[stop] no vsftpd running"
