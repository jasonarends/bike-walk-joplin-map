#!/usr/bin/env bash
#
# Refreshes data/CITY/*.geojson for every city, then commits and pushes the files that changed.
# Arguments pass through to scripts/refresh.py, for example --since 2018-01-01.
#
# Cron:
#   15 4 * * 1,4  cd ~/repos/bike-walk-joplin-map && scripts/update_crashes.sh >> ~/bwj-update.log 2>&1
#
# Exits non-zero if git fails or any source couldn't be refreshed. A failed source keeps its old file.

set -euo pipefail

# ── Setup ─────────────────────────────────────────────────────────────────
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

log() { printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }

log "=== bwj update starting in $REPO_ROOT ==="

# ── 1. Sync ───────────────────────────────────────────────────────────────
log "git pull --ff-only"
git pull --ff-only

# ── 2. Fetch ──────────────────────────────────────────────────────────────
log "running refresh.py $*"
refresh_status=0
python3 scripts/refresh.py "$@" || refresh_status=$?

# ── 3. Commit + push if any data changed ──────────────────────────────────
git add -- data/*/*.geojson
mapfile -t changed < <(git diff --cached --name-only -- data)
if [[ ${#changed[@]} -eq 0 ]]; then
  log "no data changes"
else
  log "changed: ${changed[*]}"
  git commit -m "data: refresh ${changed[*]#data/} ($(date -u +%Y-%m-%d))" -- data/*/*.geojson
  git push
  log "pushed"
fi

log "=== done ==="
exit "$refresh_status"
