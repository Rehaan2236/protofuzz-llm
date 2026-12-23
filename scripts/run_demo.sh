#!/usr/bin/env bash
# Convenience wrapper: ensure SUT is up, then run the end-to-end demo.
set -euo pipefail
if ! ss -tlnp 2>/dev/null | grep -q ":2121"; then
  echo "[demo] SUT not running -- starting it"
  bash scripts/start_sut.sh
fi
# shellcheck disable=SC1091
source .venv/bin/activate 2>/dev/null || true
python -m src.main --demo
