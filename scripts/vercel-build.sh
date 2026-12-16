#!/bin/sh
# Vercel build entry point (see vercel.json).
#
# Order matters:
# 1. Build first. If the app does not compile, the database stays untouched.
# 2. Then apply pending migrations, production only. If a migration fails,
#    the build fails and Vercel keeps serving the previous deployment.
#
# Preview deployments never migrate: there is only one database, and a
# branch that is not merged yet must not change the production schema.
# `prisma migrate deploy` uses DIRECT_URL (see prisma/schema.prisma), because
# schema changes do not work through the Neon pooler.
set -eu

npx prisma generate
npx next build

if [ "${VERCEL_ENV:-}" = "production" ]; then
  echo "VERCEL_ENV=production: applying pending migrations"
  npx prisma migrate deploy
else
  echo "VERCEL_ENV=${VERCEL_ENV:-unset}: skipping migrations"
fi
