#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
archive=artifacts/korea-tiles.zip
release=https://github.com/Jung2un/offline-shelter-map/releases/download/map-data-2026-11-02
mkdir -p artifacts
echo '1d24ea4925a24870c69f47266422b6fc6be129dccb6a0315cdedfaad27776fa2  korea-tiles.zip' > "$archive.sha256"
if [[ ! -f "$archive" ]]; then
  curl -fsSL --retry 3 --max-time 600 "$release/korea-tiles.zip" -o "$archive.tmp"
  mv "$archive.tmp" "$archive"
fi
python3 scripts/tile_bundle.py restore "$archive"
python3 scripts/check_assets.py
node --test tests/*.test.cjs
# Build a unique service worker for both Git imports and CLI deployments.
export GITHUB_SHA="${VERCEL_GIT_COMMIT_SHA:-${VERCEL_DEPLOYMENT_ID:-$(git rev-parse HEAD)}}"
python3 scripts/build_offline_manifest.py
