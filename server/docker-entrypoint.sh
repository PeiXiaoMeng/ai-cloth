#!/bin/sh
set -e

echo "[entrypoint] Applying database migrations ..."
npx prisma migrate deploy

# 首次启动时灌入示例数据；已有数据则跳过，避免 seed.ts 清空业务数据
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
