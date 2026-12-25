# BimbelDesk application image: API (serves the built web app) and worker share one image.
# Most people never run this by hand: `docker compose up -d` in the repository root builds and starts everything.
#   docker build -f deploy/Dockerfile -t bimbeldesk:latest .
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run web:build

FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app /app
# Generated secrets of a self-hosted copy (deploy/entrypoint.sh); a named volume here inherits the owner.
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 3200
# The API listens on API_HOST:API_PORT (set API_HOST=0.0.0.0 inside the container).
ENTRYPOINT ["/app/deploy/entrypoint.sh"]
CMD ["node_modules/.bin/tsx", "apps/api/src/main.ts"]
