#!/usr/bin/env bash
# SEC-019 follow-up: the production client bundle must contain only the
# VITE_* values the code reads by name.
#
# Builds the client with two marker values:
#   - VITE_ZZ_AUDIT_CANARY, which no code reads. It must NOT appear in
#     client/dist; if it does, something inlines import.meta.env whole.
#   - VITE_WALLETCONNECT_PROJECT_ID, a public value the client reads by
#     name. It MUST appear: this proves the build saw the environment, so
#     a missing canary means something.
#
# Usage: scripts/security/build-canary.sh   (from the repo root, after npm ci)
set -euo pipefail

rand() { od -An -N16 -tx1 /dev/urandom | tr -d ' \n'; }
canary="zz-audit-canary-$(rand)"
control="zz-audit-control-$(rand)"

VITE_ZZ_AUDIT_CANARY="$canary" \
VITE_WALLETCONNECT_PROJECT_ID="$control" \
  npm run build --workspace=@mantua/client >/dev/null

dist="client/dist"
if ! grep -rqF -- "$control" "$dist"; then
  echo "::error::build canary: the control value is missing from $dist, so the check proves nothing (did the build read the environment?)"
  exit 1
fi
if grep -rlF -- "$canary" "$dist"; then
  echo "::error::build canary: an unread VITE_* value was inlined into the files above; read import.meta.env keys by name (see client/src/lib/vite-env-reads.test.ts)"
  exit 1
fi
echo "build canary: control present, canary absent in $dist"
