#!/usr/bin/env sh
# Derruba tudo que a subida iniciou (containers, rede e volumes).
cd "$(dirname "$0")/.."
docker compose down -v --remove-orphans
docker compose -f docker-compose.test.yml down -v --remove-orphans 2>/dev/null || true
