#!/usr/bin/env sh
# Sobe tudo (postgres + app + seed automática no boot). Idempotente.
set -e
cd "$(dirname "$0")/.."
docker compose up -d --build --wait
echo "Catraca no ar: http://localhost:${APP_PORT:-3000}"
