#!/usr/bin/env bash
# Regenerates the code made from other files, in Docker:
#   - Go from each feature's queries.sql, with sqlc (sqlc.yaml)
#   - TypeScript from each feature's api.go, with tygo (tygo.yaml)
#
#   scripts/gen.sh          regenerate
#   scripts/gen.sh check    regenerate, and fail if that changed anything
#                           (./verify.sh runs this, so CI catches stale code)
set -euo pipefail
cd "$(dirname "$0")/.."

SQLC_IMAGE=sqlc/sqlc:1.30.0
TYGO=github.com/gzuidhof/tygo@v0.2.21
GO_IMAGE=$(sed -n 's/^FROM \(golang:[^ ]*\).*/\1/p' Dockerfile)
: "${GO_IMAGE:?could not read the golang image from the Dockerfile}"
project=${PWD##*/}; project=${project,,}

user="$(id -u):$(id -g)"
docker run --rm -u "$user" -v "$PWD:/src" -w /src "$SQLC_IMAGE" generate
# As root, for the Go caches shared with verify.sh; then the output is handed
# back to whoever runs this.
docker run --rm -v "$PWD:/src" -w /src -e GOFLAGS=-buildvcs=false \
  -v "$project-gomod:/go/pkg/mod" -v "$project-gobuild:/root/.cache/go-build" \
  "$GO_IMAGE" sh -c "go run $TYGO generate && chown -R $user web/src/gen"

if [[ ${1:-} == check ]]; then
  # Files the run changed or added, compared with what git has (staged counts).
  changed=$( { git diff --name-only -- internal web/src/gen; git ls-files --others --exclude-standard -- internal web/src/gen; } |
    grep -E 'queries\.sql\.go|/sqlc_[a-z]+\.go|web/src/gen/' || true)
  if [[ -n $changed ]]; then
    echo "Generated code was out of date; scripts/gen.sh has updated it. Commit these:" >&2
    echo "$changed" >&2
    exit 1
  fi
fi
