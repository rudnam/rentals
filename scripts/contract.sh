#!/usr/bin/env bash
# Checks what rudnam-infra relies on, the only thing every app must keep the
# same; everything else in the app is its own to change:
#   - the database is the SQLite file /data/app.db, on the app's "data"
#     volume (Litestream on the host replicates it from there)
#   - production runs no database container
#   - Docker checks the app with `/server healthcheck`
# ./verify.sh runs this.
set -euo pipefail
cd "$(dirname "$0")/.."

fail=0
need() { grep -Eq "$2" "$1" || { echo "contract: $1 must match /$2/ ($3)" >&2; fail=1; }; }
never() { ! grep -Eq "$2" "$1" || { echo "contract: $1 must not match /$2/ ($3)" >&2; fail=1; }; }

need  internal/config/config.go '"DATABASE_PATH", "/data/app.db"' 'the database is /data/app.db by default'
need  docker-compose.yml        '^ *- data:/data$'               'the app mounts the data volume at /data'
need  docker-compose.yml        '^  data:$'                      'the data volume is named "data"'
never docker-compose.yml        'DATABASE_PATH'                  'production keeps the default path'
never deploy/aws.yml            '^  db:'                         'no database container'
need  deploy/aws.yml            '^    mem_limit:'                'a fixed memory limit'
need  Dockerfile                'HEALTHCHECK .*"/server", "healthcheck"' 'the health check command'
exit $fail
