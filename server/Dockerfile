# ---------- build stage ----------
FROM node:20-bookworm-slim AS build

WORKDIR /app

# Prisma requires openssl; ca-certificates is used for HTTPS calls to ES/APIs
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ENV DATABASE_URL="file:./dev.db"

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npx prisma generate \
    && npm run build

# ---------- runtime stage ----------
FROM node:20-bookworm-slim AS runner

ENV NODE_ENV=production
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /data /app/public/uploads \
    && chown -R node:node /data /app/public

# Keep the full node_modules: prisma CLI and ts-node (first-boot seed) need devDependencies
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/prisma ./prisma
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/tsconfig.json ./tsconfig.json
COPY --chown=node:node docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x ./docker-entrypoint.sh

USER node

EXPOSE 3000

ENTRYPOINT ["./docker-entrypoint.sh"]
