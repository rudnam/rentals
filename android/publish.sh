#!/usr/bin/env bash
# Publishes android/rentals.apk (from ./android/build.sh) to production. It
# uploads the APK to the deploy bucket and copies it onto the server, where
# the introduction page offers it right away (no restart or deploy needed).
# Later deploys copy it again, so it survives a rebuilt server.
#
#   ./android/build.sh && ./android/publish.sh
#
# Needs the AWS CLI signed in to the "rudnam ec2" project:
#   aws login --profile rudnam-ec2
# How downloads work on the server: rudnam/rudnam-infra, README "Downloads"; the
# app needs to be known there as rentals. For another site or bucket, set
# RENTALS_SITE and RENTALS_DEPLOY_BUCKET.
set -euo pipefail
cd "$(dirname "$0")"

# CI (android-release.yml) brings its own credentials; here, the CLI profile.
[[ -n ${AWS_ACCESS_KEY_ID:-} ]] || export AWS_PROFILE=${AWS_PROFILE:-rudnam-ec2}
export AWS_REGION=${AWS_REGION:-ap-southeast-2}
bucket=${RENTALS_DEPLOY_BUCKET:-rudnam-deploy-394567896817}   # rudnam-infra: terraform output deploy_bucket
site=${RENTALS_SITE:-https://rentals.rudnam.com}

[[ -f rentals.apk ]] || { echo "android/rentals.apk not found; run ./android/build.sh first" >&2; exit 1; }

aws s3 cp --only-show-errors --content-type application/vnd.android.package-archive \
  rentals.apk "s3://$bucket/downloads/rentals/rentals.apk"

# rudnam-downloads is a document that can only run that script for a known
# app (rudnam-infra), so CI may run it too.
id=$(aws ssm send-command \
  --document-name rudnam-downloads \
  --targets Key=tag:Role,Values=apps \
  --parameters App=rentals \
  --comment "publish rentals.apk" \
  --query Command.CommandId --output text)
for _ in $(seq 30); do
  status=$(aws ssm list-command-invocations --command-id "$id" \
    --query 'CommandInvocations[0].Status' --output text)
  case $status in Pending|InProgress|Delayed|None) sleep 3 ;; *) break ;; esac
done
[ "$status" = Success ] || { echo "copying onto the server: $status" >&2; exit 1; }

published=$(curl -fsS "$site/api/downloads")
echo "Published: $published"
# The server reads the version from the APK (once it runs the build that does).
published_version=$(jq -r '.android.version // empty' <<<"$published")
if [[ -n ${RENTALS_VERSION_CODE:-} && -n $published_version && $published_version != "$RENTALS_VERSION_CODE" ]]; then
  echo "the site offers version $published_version, not $RENTALS_VERSION_CODE" >&2
  exit 1
fi
echo "Download:  $site/download/rentals.apk"
