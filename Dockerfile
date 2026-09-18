FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
RUN mkdir -p /app/data
ENV NODE_ENV=production DB_PATH=/app/data/relay.db
CMD ["node", "src/index.js"]
