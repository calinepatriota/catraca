#!/usr/bin/env sh
# Gates: lint + testes automatizados (em containers, banco próprio descartável).
cd "$(dirname "$0")/.."
docker compose -f docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from test test
code=$?
docker compose -f docker-compose.test.yml down -v --remove-orphans >/dev/null 2>&1
exit $code
