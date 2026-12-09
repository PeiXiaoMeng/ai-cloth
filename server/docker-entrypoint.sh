#!/bin/sh
set -e

echo "[entrypoint] Applying database migrations ..."
npx prisma migrate deploy

# eed sample data on first boot only; skip when data exists so seed.ts never wipes real data
echo "[entrypoint] Checking seed data ..."
COUNT="$(node -e "
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
prisma.clothingItem.count()
  .then((n) => console.log(n))
  .catch(() => console.log('0'))
  .finally(() => prisma.\$disconnect());
")"

if [ "$COUNT" = "0" ]; then
  echo "[entrypoint] Empty database, seeding sample items ..."
  npx ts-node prisma/seed.ts
else
  echo "[entrypoint] Found $COUNT items, skip seeding."
fi

echo "[entrypoint] Starting server ..."
exec node dist/main.js
