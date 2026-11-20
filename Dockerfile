FROM public.ecr.aws/docker/library/node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY package.json package-lock.json .npmrc ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund

COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Prisma needs a syntactically valid URL to build; nothing connects at build time.
RUN DATABASE_URL="postgresql://build:build@localhost:5432/build" \
    DATABASE_URL_UNPOOLED="postgresql://build:build@localhost:5432/build" \
    npm run build

ENV NODE_ENV=production PORT=3000
EXPOSE 3000
CMD ["sh", "scripts/start.sh"]
