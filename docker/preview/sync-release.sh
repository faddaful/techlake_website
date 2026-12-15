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

prev="$(readlink "$base/current" 2>/dev/null || true)"
ln -s "$rel" "$base/.current.tmp"
mv -T "$base/.current.tmp" "$base/current"

for d in "$base"/releases/*; do
  [ "$d" = "$rel" ] || [ "$d" = "$prev" ] || rm -rf "$d"
done
