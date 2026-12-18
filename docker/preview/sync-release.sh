#!/bin/sh
# Reads a tar of dist/ on stdin, unpacks it into a fresh release folder, then
# flips the /srv/site/current symlink with a rename so Apache only ever sees a
# complete tree. Keeps the previous release in case a request is mid-read.
set -eu

base=/srv/site
rel="$base/releases/$(date +%s%N)"
mkdir -p "$rel"
tar -xf - -C "$rel" --no-same-owner
[ -f "$rel/index.html" ] || { echo "sync-release: no index.html in upload" >&2; rm -rf "$rel"; exit 1; }

# js/config.php has no fallbacks, so without a .env it prints empty strings.
# These values are fake on purpose: a real send from the preview is refused by
# Web3Forms instead of emailing anyone. Written only inside the container, so
# it can't reach dist/ or git. Overwrites any .env that came in the upload.
cat > "$rel/.env" <<'ENV'
# local preview only, not real keys
TECHLAKE_FORM_KEY=local-preview-not-a-real-key
CRIBFIN_FORM_KEY=local-preview-not-a-real-key
CONTACT_EMAIL=info@techlake.co
CRIBFIN_EMAIL=cribfin@example.invalid
CRIBFIN_WHATSAPP=0
ENV
chown root:www-data "$rel/.env"
chmod 640 "$rel/.env"

prev="$(readlink "$base/current" 2>/dev/null || true)"
ln -s "$rel" "$base/.current.tmp"
mv -T "$base/.current.tmp" "$base/current"

for d in "$base"/releases/*; do
  [ "$d" = "$rel" ] || [ "$d" = "$prev" ] || rm -rf "$d"
done
