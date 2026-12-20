#!/usr/bin/env bash
# Build the console from the checked-out develop commit and publish it to an environment's
# private bucket behind CloudFront. See docs/staging-delivery.md.
#
#   scripts/publish-console.sh            build, upload, invalidate
#   scripts/publish-console.sh --dry-run  build and show what would change; uploads nothing
#
# Required environment:
#   VITE_OIDC_AUTHORITY, VITE_OIDC_CLIENT_ID   the environment's identity provider and public client
#   AIDLC_CONSOLE_BUCKET, AIDLC_DISTRIBUTION_ID from the platform stack's outputs
# Optional: VITE_OIDC_SCOPE, VITE_PLATFORM_URL (default /invocations, same origin).
#
# None of these is a secret: the client is public (authorization code with PKCE). This script
# changes the bucket and the distribution's cache, so it runs only when invoked by name.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
die() { echo "error: $*" >&2; exit 1; }
DRY_RUN=""; [ "${1:-}" = "--dry-run" ] && DRY_RUN="--dryrun"

for name in VITE_OIDC_AUTHORITY VITE_OIDC_CLIENT_ID AIDLC_CONSOLE_BUCKET AIDLC_DISTRIBUTION_ID; do
  [ -n "${!name:-}" ] || die "$name is not set"
done
case "$VITE_OIDC_AUTHORITY" in https://*) ;; *) die "VITE_OIDC_AUTHORITY must be https" ;; esac
export VITE_PLATFORM_URL="${VITE_PLATFORM_URL:-/invocations}"
# A published build is never the demo and never offers the development sign-in. The latter is
# also compiled out of any production build (it requires Vite's DEV flag).
unset VITE_APP_MODE VITE_AUTH_MODE

git fetch --quiet origin develop
[ -z "$(git status --porcelain)" ] || die "working tree is not clean; builds come from a commit"
SHA="$(git rev-parse HEAD)"
git merge-base --is-ancestor "$SHA" origin/develop || die "$SHA is not on origin/develop"
PLATFORM="$(tr -d '[:space:]' < .platform-revision)"

npm ci
npm run build
printf '{"build_id":"%s","platform_revision":"%s"}\n' "$SHA" "$PLATFORM" > dist/build.json

# Keep previously published hashed assets for clients using a cached or open console.
# The entry points must always be revalidated.
aws s3 sync dist "s3://$AIDLC_CONSOLE_BUCKET" $DRY_RUN \
  --exclude index.html --exclude build.json \
  --cache-control "public, max-age=31536000, immutable"
aws s3 cp dist/index.html "s3://$AIDLC_CONSOLE_BUCKET/index.html" $DRY_RUN \
  --cache-control "no-cache" --content-type "text/html; charset=utf-8"
aws s3 cp dist/build.json "s3://$AIDLC_CONSOLE_BUCKET/build.json" $DRY_RUN \
  --cache-control "no-cache" --content-type "application/json"

if [ -z "$DRY_RUN" ]; then
  invalidation="$(aws cloudfront create-invalidation --distribution-id "$AIDLC_DISTRIBUTION_ID" \
    --paths /index.html /build.json --query 'Invalidation.Id' --output text)"
  echo "$invalidation"
  if [ "${AIDLC_WAIT_INVALIDATION:-0}" = 1 ]; then
    aws cloudfront wait invalidation-completed --distribution-id "$AIDLC_DISTRIBUTION_ID" \
      --id "$invalidation"
  fi
  echo "Published console build $SHA (tested against platform $PLATFORM)."
else
  echo "Dry run: nothing was uploaded."
fi
