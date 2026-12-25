#!/bin/sh
set -eu
: "${DATABASE_URL:?Set DATABASE_URL in the deployment environment}"
if [ -z "${AUTH_SECRET:-}${NEXTAUTH_SECRET:-}" ]; then
  echo "Set AUTH_SECRET or NEXTAUTH_SECRET in the deployment environment." >&2
  exit 1
fi
# Schema synchronization only; never seed or update user accounts.
# No forced reset or acceptance of destructive changes.
if [ "${RUN_SCHEMA_SYNC:-true}" = "true" ]; then
  node node_modules/prisma/build/index.js db push --skip-generate --schema=./prisma/deploy.prisma
fi
exec node server.js
