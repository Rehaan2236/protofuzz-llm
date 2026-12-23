#!/usr/bin/env bash
# One-shot environment setup INSIDE WSL2 Ubuntu 22.04.
# Run from the project root:  bash scripts/setup_wsl.sh
set -euo pipefail

echo "[1/5] apt packages..."
sudo apt update
sudo apt install -y python3 python3-venv python3-pip vsftpd gdb tshark build-essential net-tools

echo "[2/5] stop any auto-started vsftpd (we manage our own)..."
sudo systemctl disable --now vsftpd 2>/dev/null || true
sudo pkill vsftpd 2>/dev/null || true

echo "[3/5] create isolated SUT content at /srv/ftp ..."
sudo mkdir -p /srv/ftp/pub
echo "hello from vsftpd SUT" | sudo tee /srv/ftp/pub/readme.txt >/dev/null
sudo chown -R root:root /srv/ftp
sudo chmod -R 755 /srv/ftp

echo "[4/5] python venv + requirements..."
python3 -m venv .venv
# shellcheck disable=SC1091
source .venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt

echo "[5/5] fix vsftpd.conf ownership (must be root-owned)..."
sudo chown root:root config/vsftpd.conf
sudo chmod 644 config/vsftpd.conf

echo "DONE. Next: bash scripts/start_sut.sh   then   python scripts/connectivity_test.py"
