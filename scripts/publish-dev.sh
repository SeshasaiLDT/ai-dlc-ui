#!/usr/bin/env bash
set -euo pipefail
: "${BUILD:?build SHA}" "${AIDLC_PLATFORM_MARKER_URI:?deployment marker}" "${AIDLC_CONSOLE_URL:?console URL}"
[[ "$BUILD" =~ ^[0-9a-f]{40}$ ]]
[ "$BUILD" = "$(git rev-parse HEAD)" ]
pin="$(tr -d '[:space:]' < .platform-revision)"
[[ "$pin" =~ ^[0-9a-f]{40}$ ]]
platform="$(mktemp -d)"
trap 'rm -rf "$platform"' EXIT
git init -q "$platform"
git -C "$platform" remote add origin https://github.com/SeshasaiLDT/ai-dlc-platform.git
ready=0
for attempt in $(seq 1 90); do
  git fetch --quiet origin develop
  [ "$BUILD" = "$(git rev-parse origin/develop)" ]
  if marker="$(aws s3 cp "$AIDLC_PLATFORM_MARKER_URI" - --only-show-errors 2>/dev/null)" && \
    deployed="$(jq -er 'select(.status == "ready") | .build_id' <<< "$marker")" && \
    [[ "$deployed" =~ ^[0-9a-f]{40}$ ]]; then
    git -C "$platform" fetch --quiet origin develop
    if git -C "$platform" merge-base --is-ancestor "$deployed" FETCH_HEAD && \
      git -C "$platform" merge-base --is-ancestor "$pin" "$deployed"; then
      ready=1
      break
    fi
  fi
  echo "Waiting for compatible platform release ($attempt/90)"
  sleep 20
done
[ "$ready" = 1 ] || { echo 'No compatible, smoke-tested platform deployment.' >&2; exit 1; }
git fetch --quiet origin develop
[ "$BUILD" = "$(git rev-parse origin/develop)" ]
AIDLC_WAIT_INVALIDATION=1 scripts/publish-console.sh
actual="$(curl --fail --silent --show-error --max-time 30 "$AIDLC_CONSOLE_URL/build.json" | jq -er .build_id)"
[ "$actual" = "$BUILD" ]
echo "Dev console published and verified for $BUILD against platform $deployed."
