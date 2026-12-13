# Single image: builds the web app and serves it from the PharmacoRAG server.
FROM node:22-bookworm-slim AS web
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM node:22-bookworm-slim
ENV NODE_ENV=production
# python3 lets the reproducibility auditor re-calculate figures locally when no Sandcovery key is set.
RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev
COPY server/ ./
COPY --from=web /web/dist /app/web/dist
RUN mkdir -p /app/server/data && chown -R node:node /app
USER node
EXPOSE 4000
CMD ["node", "src/server.js"]
