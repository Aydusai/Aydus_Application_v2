#!/bin/sh
set -e

# On AWS the DB connection comes in as parts (password from Secrets Manager).
if [ -z "$DATABASE_URL" ] && [ -n "$DB_HOST" ]; then
  export DATABASE_URL="postgresql://${DB_USER}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT:-5432}/${DB_NAME}?sslmode=require"
fi
export DATABASE_URL_UNPOOLED="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}"

# Schema sync + idempotent seed, run before serving (previously part of the Vercel build).
# No --accept-data-loss: a destructive schema change fails the deploy instead of dropping data.
npm run release

exec npx next start -p "${PORT:-3000}"
