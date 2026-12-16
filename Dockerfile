FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json tsconfig.base.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY client/package.json ./client/

RUN npm install

COPY shared/ ./shared/
COPY server/ ./server/
COPY client/ ./client/

RUN npm run build --workspace=shared \
  && npm run build --workspace=server \
  && npm run build --workspace=client

FROM node:22-alpine AS runtime
WORKDIR /app

COPY package.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY client/package.json ./client/

COPY --from=builder /app/shared/dist ./shared/dist
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/client/dist ./client/dist

RUN npm install --omit=dev --workspace=server --workspace=shared --ignore-scripts \
  && npm cache clean --force \
  && mkdir -p /data/covers

ENV NODE_ENV=production
ENV PORT=3080
ENV DATA_DIR=/data
ENV CLIENT_DIST_DIR=/app/client/dist

VOLUME ["/data"]
EXPOSE 3080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3080) + '/api/health').then((r) => { if (!r.ok) process.exit(1); }).catch(() => process.exit(1));"

CMD ["node", "server/dist/index.js"]
