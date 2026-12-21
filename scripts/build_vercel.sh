#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
archive=artifacts/korea-tiles.zip
release=https://github.com/Jung2un/offline-shelter-map/releases/download/map-data-2026-12-21
mkdir -p artifacts
echo '6273004083895226ee3909a369f13f538973280ae94e5eeb575b213767befde9  korea-tiles.zip' > "$archive.sha256"
if ! (cd artifacts && sha256sum --check --status korea-tiles.zip.sha256 2>/dev/null); then
  curl -fsSL --retry 3 --max-time 600 "$release/korea-tiles.zip" -o "$archive.tmp"
  mv "$archive.tmp" "$archive"
fi
python3 scripts/tile_bundle.py restore "$archive"
python3 scripts/check_snapshot.py www/data c26c84a4cacd4bc3e7d72a7af4c67ac34a951a5f13435a83db873d442538a6e8
python3 scripts/check_assets.py
npm run test:unit
# Build a unique service worker for both Git imports and CLI deployments.
export GITHUB_SHA="${VERCEL_GIT_COMMIT_SHA:-${VERCEL_DEPLOYMENT_ID:-$(git rev-parse HEAD)}}"
python3 scripts/build_offline_manifest.py
