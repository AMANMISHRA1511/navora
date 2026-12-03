FROM node:24-bookworm-slim AS workspace
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV PNPM_HOME=/opt/pnpm
ENV PATH=/opt/pnpm:$PATH
RUN --mount=type=secret,id=registry_ca if [ -f /run/secrets/registry_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/registry_ca; fi; npm install --global pnpm@11.25.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY frontend/package.json frontend/package.json
COPY backend/package.json backend/package.json
COPY backend/api/package.json backend/api/package.json
COPY backend/worker/package.json backend/worker/package.json
COPY shared/package.json shared/package.json

FROM workspace AS backend
RUN --mount=type=secret,id=registry_ca --mount=type=cache,target=/opt/pnpm/store if [ -f /run/secrets/registry_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/registry_ca; fi; pnpm --filter '@aurevia/backend...' --filter '@aurevia/api...' --filter '@aurevia/worker...' install --frozen-lockfile
COPY --chown=node:node backend backend
COPY --chown=node:node shared shared
RUN --mount=type=secret,id=registry_ca if [ -f /run/secrets/registry_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/registry_ca; fi; pnpm build:backend
USER node
EXPOSE 4000
CMD ["pnpm", "--filter", "@aurevia/api", "start"]

FROM workspace AS frontend
RUN --mount=type=secret,id=registry_ca --mount=type=cache,target=/opt/pnpm/store if [ -f /run/secrets/registry_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/registry_ca; fi; pnpm --filter '@aurevia/web...' install --frozen-lockfile
COPY --chown=node:node frontend frontend
COPY --chown=node:node shared shared
ARG API_INTERNAL_URL=http://api:4000
ENV API_INTERNAL_URL=$API_INTERNAL_URL NEXT_TELEMETRY_DISABLED=1
RUN pnpm build:frontend && chown -R node:node /app/frontend/.next
USER node
EXPOSE 3000
CMD ["pnpm", "--filter", "@aurevia/web", "start"]
