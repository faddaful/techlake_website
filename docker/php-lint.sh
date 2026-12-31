#!/bin/sh
# php -l on every PHP file we own. PHP isn't installed locally, so this runs in Docker.
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

docker image inspect php:8.3-cli >/dev/null 2>&1 || docker pull -q php:8.3-cli >/dev/null

docker run --rm -v "$ROOT:/app:ro" -w /app php:8.3-cli sh -c '
  status=0
  files=$(find . -name "*.php" \
    -not -path "./node_modules/*" -not -path "./dist/*" \
    -not -path "./.git/*" | sort)
  [ -n "$files" ] || { echo "no PHP files found"; exit 1; }
  for f in $files; do
    php -l "$f" || status=1
  done
  exit $status
'
