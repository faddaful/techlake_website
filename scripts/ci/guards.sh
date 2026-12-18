#!/usr/bin/env bash
# Repo guards. CI runs each one as its own step; run them locally with
#   bash scripts/ci/guards.sh all
# or a single one, e.g. `bash scripts/ci/guards.sh uuid-keys`.
#
# "Source" is every file git would track: tracked files plus untracked files
# that aren't ignored. That skips node_modules/, dist/ and test output for free,
# and still catches a file you've created but not added yet.
# dist/ is scanned as well when it exists. Set REQUIRE_DIST=1 (CI does) to fail
# when it's missing instead of skipping it.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
DIST="$ROOT/dist"

fail=0
err() { echo "FAIL: $*"; fail=1; }
ok() { echo "OK: $*"; }

have_dist() {
  if [ -d "$DIST" ] && [ -f "$DIST/index.html" ]; then return 0; fi
  if [ "${REQUIRE_DIST:-0}" = "1" ]; then
    err "dist/ is missing. Run npm run build first."
    return 1
  fi
  echo "note: dist/ not built, scanning the source only"
  return 1
}

# NUL-separated list of source files, so paths with spaces survive
source_files() { git ls-files -z --cached --others --exclude-standard; }

# Web3Forms keys are UUIDs. PHP is in now that js/config.php reads only .env,
# and .env.example because it ships to the web root. Images are left out, their
# bytes can match by chance.
SCAN_EXT='(\.(html|js|mjs|cjs|css|ts|astro|php)|(^|/)\.env\.example)$'

grep_source() {
  # $1 = extended regex. Prints file:line:match for source files with a scanned extension.
  source_files | grep -zE "$SCAN_EXT" | xargs -0 -r grep -nEiH -- "$1" 2>/dev/null || true
}

grep_dist() {
  find "$DIST" -type f \( -name '*.html' -o -name '*.js' -o -name '*.mjs' -o -name '*.cjs' -o -name '*.css' \
    -o -name '*.php' -o -name .env.example \) \
    -print0 | xargs -0 -r grep -nEiH -- "$1" 2>/dev/null || true
}

guard_required_files() {
  echo "==> Required source files"
  local f
  for f in \
    public/.htaccess public/.env.example public/env-loader.php \
    public/js/config.php public/cribfin/index.html public/cribfin/style.css \
    src/pages/index.astro src/pages/privacy-policy.astro \
    src/pages/terms-and-conditions.astro src/pages/thank-you.astro \
    src/styles/global.css astro.config.mjs .nvmrc package-lock.json; do
    if [ -f "$f" ]; then ok "$f"; else err "missing $f"; fi
  done
}

guard_dist_contents() {
  echo "==> Build output"
  have_dist || return 0
  local f
  # every live URL plus the files that make the server safe to run
  for f in \
    .htaccess env-loader.php js/config.php \
    index.html privacy-policy.html terms-and-conditions.html thank-you.html \
    cribfin/index.html cribfin/style.css; do
    if [ -f "$DIST/$f" ]; then ok "dist/$f"; else err "dist/$f missing"; fi
  done
  # these live only on the server. The server resets to whatever dist/ holds,
  # so shipping any of them would overwrite the live copy.
  for f in .env deploy.php deploy.log .rate-limit tawk-tickets.log .login_attempts.json js/config.js; do
    if [ -e "$DIST/$f" ]; then err "dist/$f must never be shipped"; fi
  done
}

# Removed on purpose. Each one took input from the web or exposed internals,
# so bringing one back by accident (a restore, a merge from main) must fail.
RETIRED='form-handler.php'

guard_retired_files() {
  echo "==> Retired files stay gone"
  local name hits
  for name in $RETIRED; do
    hits="$( { find . -path ./node_modules -prune -o -path ./.git -prune -o -path ./dist -prune \
                -o -type f -name "$name" -print; \
              git ls-files | grep -E "(^|/)${name//./\\.}$" || true; } | sort -u)"
    if [ -n "$hits" ]; then err "$name is back in the source:"; echo "$hits"; else ok "$name not in the source"; fi
    if have_dist; then
      hits="$(find "$DIST" -name "$name" -print)"
      if [ -n "$hits" ]; then err "$name found in dist/:"; echo "$hits"; else ok "$name not in dist/"; fi
    fi
  done
}

guard_untracked_secrets() {
  echo "==> .env and js/config.js not tracked"
  local hits
  hits="$(git ls-files | grep -E '(^|/)\.env$|(^|/)js/config\.js$' || true)"
  if [ -n "$hits" ]; then
    err "tracked by git:"; echo "$hits"
    echo "Fix: git rm --cached <file>. Keys belong in .env on the server, served by js/config.php."
  else
    ok ".env and js/config.js are not tracked"
  fi
  if have_dist; then
    hits="$(find "$DIST" \( -name .env -o -path '*/js/config.js' \) -print)"
    if [ -n "$hits" ]; then err "found in dist/:"; echo "$hits"; else ok "none in dist/"; fi
  fi
}

guard_markdown() {
  echo "==> No Markdown except the root README.md"
  local hits
  hits="$(git ls-files | grep -iE '\.(md|markdown)$' | grep -vx 'README.md' || true)"
  if [ -n "$hits" ]; then err "tracked Markdown files:"; echo "$hits"; else ok "only README.md tracked"; fi
  if have_dist; then
    hits="$(find "$DIST" -type f \( -iname '*.md' -o -iname '*.markdown' \) -print)"
    if [ -n "$hits" ]; then err "Markdown in dist/:"; echo "$hits"; else ok "no Markdown in dist/"; fi
  fi
}

guard_no_ibraheem() {
  echo "==> ibraheem/ is gone"
  local hits
  # the folder on disk (tracked or not) and anything git still tracks under that name
  hits="$( { find . -path ./node_modules -prune -o -path ./.git -prune -o -path ./dist -prune \
              -o -type d -iname ibraheem -print; \
            git ls-files | grep -iE '(^|/)ibraheem/' || true; } | sort -u)"
  if [ -n "$hits" ]; then err "ibraheem found in the source:"; echo "$hits"; else ok "not in the source"; fi
  if have_dist; then
    hits="$(find "$DIST" -iname ibraheem -print)"
    if [ -n "$hits" ]; then err "ibraheem found in dist/:"; echo "$hits"; else ok "not in dist/"; fi
  fi
}

guard_uuid_keys() {
  echo "==> No hardcoded UUID keys in HTML, JS, TS, Astro, CSS, PHP or .env.example"
  local re='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
  local hits
  hits="$(grep_source "$re")"
  if [ -n "$hits" ]; then err "UUID in source:"; echo "$hits"; else ok "none in the source"; fi
  if have_dist; then
    hits="$(grep_dist "$re")"
    if [ -n "$hits" ]; then err "UUID in dist/:"; echo "$hits"; else ok "none in dist/"; fi
  fi
  [ "$fail" -eq 0 ] || echo "Keys belong in .env on the server, served by js/config.php."
}

guard_placeholder_phone() {
  echo "==> No placeholder phone number"
  local re='447000000000'
  local hits
  hits="$(grep_source "$re")"
  if [ -n "$hits" ]; then err "placeholder number in source:"; echo "$hits"; else ok "none in the source"; fi
  if have_dist; then
    hits="$(grep_dist "$re")"
    if [ -n "$hits" ]; then err "placeholder number in dist/:"; echo "$hits"; else ok "none in dist/"; fi
  fi
}

guard_php_syntax() {
  echo "==> PHP syntax"
  local files=()
  local f
  while IFS= read -r -d '' f; do files+=("$f"); done \
    < <(source_files | grep -zE '\.php$')
  if have_dist; then
    while IFS= read -r -d '' f; do files+=("${f#"$ROOT"/}"); done \
      < <(find "$DIST" -type f -name '*.php' -print0)
  fi
  if [ "${#files[@]}" -eq 0 ]; then err "no PHP files found"; return 0; fi

  # CI runners ship PHP; locally fall back to the same image npm run lint:php uses
  if command -v php >/dev/null 2>&1; then
    for f in "${files[@]}"; do
      if php -l "$f" >/dev/null 2>&1; then ok "$f"; else err "$f"; php -l "$f" || true; fi
    done
  else
    docker run --rm -v "$ROOT:/app:ro" -w /app php:8.3-cli sh -c '
      s=0; for f in "$@"; do php -l "$f" >/dev/null 2>&1 && echo "OK: $f" || { echo "FAIL: $f"; php -l "$f"; s=1; }; done; exit $s
    ' sh "${files[@]}" || fail=1
  fi
}

ALL="required-files dist-contents retired-files untracked-secrets markdown no-ibraheem uuid-keys placeholder-phone php-syntax"

run() {
  case "$1" in
    required-files) guard_required_files ;;
    dist-contents) guard_dist_contents ;;
    retired-files) guard_retired_files ;;
    untracked-secrets) guard_untracked_secrets ;;
    markdown) guard_markdown ;;
    no-ibraheem) guard_no_ibraheem ;;
    uuid-keys) guard_uuid_keys ;;
    placeholder-phone) guard_placeholder_phone ;;
    php-syntax) guard_php_syntax ;;
    *) echo "unknown guard: $1 (one of: all $ALL)" >&2; exit 2 ;;
  esac
}

[ $# -ge 1 ] || { echo "usage: $0 all | $ALL" >&2; exit 2; }
if [ "$1" = all ]; then
  for g in $ALL; do run "$g"; echo; done
else
  for g in "$@"; do run "$g"; done
fi

if [ "$fail" -ne 0 ]; then echo "Guard failed."; exit 1; fi
