#!/bin/sh
# Serves dist/ through Apache + PHP on :8080, reachable from phones on the same Wi-Fi.
# dist/ is copied into the container (not bind-mounted, see preview.conf) and
# re-copied whenever a rebuild settles. Stays in the foreground; Ctrl+C or SIGTERM
# stops the container.
set -eu

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DIST="$ROOT/dist"
# PREVIEW_NAME + PREVIEW_PORT let several previews run side by side; each run
# replaces only the container with its own name
NAME="${PREVIEW_NAME:-techlake-preview}"
PORT="${PREVIEW_PORT:-8080}"
IMAGE=techlake-preview

if [ ! -f "$DIST/index.html" ]; then
  echo "dist/ is missing or empty. Run: npm run build" >&2
  exit 1
fi

docker build -q -t "$IMAGE" "$ROOT/docker/preview" >/dev/null

# a crashed or SIGKILLed earlier run can leave the name taken
docker rm -f "$NAME" >/dev/null 2>&1 || true

LOGS_PID=
cleanup() {
  status=$1
  trap - INT TERM EXIT
  [ -n "$LOGS_PID" ] && kill "$LOGS_PID" 2>/dev/null || true
  docker stop -t 2 "$NAME" >/dev/null 2>&1 || true
  exit "$status"
}
trap 'cleanup 0' INT TERM
trap 'cleanup $?' EXIT

# the php image stops on SIGWINCH (graceful), which waits out keep-alives and
# gets killed after 10s; TERM shuts Apache down straight away
docker run -d --rm --name "$NAME" --stop-signal TERM \
  -p "0.0.0.0:$PORT:80" \
  "$IMAGE" >/dev/null

# inode + mtime + size of every file: astro build recreates every file, so any
# rebuild changes this even when the content is byte-identical
if stat -c '%i' "$DIST" >/dev/null 2>&1; then
  sig() { find "$DIST" -type f -exec stat -c '%i %Y %s %n' {} + 2>/dev/null | cksum; }
else
  sig() { find "$DIST" -type f -exec stat -f '%i %m %z %N' {} + 2>/dev/null | cksum; }
fi

sync_dist() {
  # COPYFILE_DISABLE and --no-xattrs keep macOS metadata out of the tarball
  COPYFILE_DISABLE=1 tar --no-xattrs -C "$DIST" -cf - . \
    | docker exec -i "$NAME" sync-release
}

synced="$(sig)"
sync_dist

LAN_IP="$(ipconfig getifaddr en0 2>/dev/null || hostname -I 2>/dev/null | cut -d' ' -f1 || true)"
echo "Preview: http://localhost:$PORT/"
[ -n "$LAN_IP" ] && echo "On your phone (same Wi-Fi): http://$LAN_IP:$PORT/"
echo "Watching dist/ for rebuilds. Ctrl+C to stop."

docker logs -f "$NAME" 2>&1 &
LOGS_PID=$!

# sync only once dist/ has stopped changing for ~1.5s, so a build that's
# halfway through never gets copied; the old release keeps serving meanwhile
last="$synced"
stable=0
while sleep 0.5; do
  docker inspect -f '{{.State.Running}}' "$NAME" 2>/dev/null | grep -q true \
    || { echo "preview container exited" >&2; exit 1; }
  cur="$(sig)"
  if [ "$cur" = "$last" ]; then stable=$((stable + 1)); else stable=0; fi
  last="$cur"
  if [ "$stable" -ge 3 ] && [ "$cur" != "$synced" ] && [ -f "$DIST/index.html" ]; then
    if sync_dist; then
      synced="$cur"
      echo "[preview] $(date +%H:%M:%S) dist/ changed, synced"
    fi
  fi
done
