#!/usr/bin/env bash
# Start the PROTOFUZZ-LLM dashboard (API + built UI) on http://127.0.0.1:8000
# Run from the project root INSIDE WSL2, in the same environment as vsftpd:
#   bash scripts/start_dashboard.sh            # build UI if needed, serve on :8000
#   bash scripts/start_dashboard.sh --dev      # API only; run `npm run dev` in frontend/ for hot reload
set -euo pipefail
# shellcheck disable=SC1091
source .venv/bin/activate 2>/dev/null || true

python -c "import fastapi, uvicorn" 2>/dev/null || {
  echo "[dashboard] installing API deps (api/requirements.txt)"
  pip install -r api/requirements.txt
}

if [[ "${1:-}" != "--dev" && ! -f frontend/dist/index.html ]]; then
  if command -v npm >/dev/null; then
    echo "[dashboard] building frontend (first run)"
    (cd frontend && npm install --no-audit --no-fund && npm run build)
  else
    echo "[dashboard] WARNING: npm not found and frontend/dist missing - only the API will be served."
    echo "            Install Node.js 18+ or build the UI once from Windows (cd frontend && npm install && npm run build)."
  fi
fi

echo "[dashboard] http://127.0.0.1:8000   (target locked to vsftpd 127.0.0.1:2121)"
exec python -m uvicorn api.server:app --host 127.0.0.1 --port 8000
