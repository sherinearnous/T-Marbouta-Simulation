#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
if [ ! -x .venv/bin/python ]; then
    python3 -m venv .venv
fi
.venv/bin/python -m pip install -r requirements.txt
if [ ! -f ui/dist/index.html ]; then
    (cd ui && npm install && npm run build)
fi
echo 'Open http://127.0.0.1:8000 in a WebGL-enabled browser.'
exec .venv/bin/python -m uvicorn api:app --host 127.0.0.1 --port 8000

