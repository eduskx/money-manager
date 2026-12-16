#!/bin/sh
# Vercel build entry point (see vercel.json).
#
# Order matters:
# 1. Build first. If the app does not compile, the database stays untouched.
# 2. Then apply pending migrations. If a migration fails, the build fails and
#    Vercel keeps serving the previous deployment.
#
# Production and Preview each have their own database (Vercel env vars are
# scoped per environment), so both migrate:
# - production: the live database, on every merge to main.
# - preview: a separate throwaway database (Supabase project
#   "monatsblick-preview"). Branches share it, so a branch with a new
#   migration changes it for every other preview too. That is acceptable for
#   a test database; reset it if two branches ever conflict.
# Local builds (VERCEL_ENV unset) never migrate.
#
# `prisma migrate deploy` uses DIRECT_URL (see prisma/schema.prisma), because
# schema changes do not work through a transaction pooler.
set -eu

npx prisma generate
npx next build

case "${VERCEL_ENV:-}" in
  production | preview)
    echo "VERCEL_ENV=$VERCEL_ENV: applying pending migrations"
    npx prisma migrate deploy
    ;;
  *)
    echo "VERCEL_ENV=${VERCEL_ENV:-unset}: skipping migrations"
    ;;
esac
