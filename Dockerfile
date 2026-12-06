# syntax=docker/dockerfile:1
# Teka Edu - Phase 3A local images. Pinned base image (tag + multi-arch index digest).
# Security image remediation (2026-11-19, owner directive 7196d5f5 §5E/§7): Node 24.22.3 security release (nodejs.org
# index.json `security: true`), official docker-node image; apt / libapt-pkg6.0 2.6.2. Was 24.22.1 @sha256:55fb5f5a...
ARG NODE_IMAGE=node:24.22.3-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54

FROM ${NODE_IMAGE} AS base
ENV NEXT_TELEMETRY_DISABLED=1 \
    BETTER_AUTH_TELEMETRY=0 \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false
WORKDIR /app

# Dependencies from the lockfile only (deterministic).
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --engine-strict

# Production build. No secret is needed or present at build time.
# Test-runner isolation (2026-11-18): `next build` type-checks the whole tsconfig project, tests included, whose
# `vitest` types now come from tools/test-runner. This BUILD stage therefore installs the pinned runner from its own
# lockfile (as the root devDependency did before); the runtime stage below still copies only the standalone trace.
FROM deps AS build
COPY tools/test-runner/package.json tools/test-runner/package-lock.json ./tools/test-runner/
RUN npm ci --prefix tools/test-runner --engine-strict
COPY . .
RUN npm run build

# Database tooling (bootstrap roles, reviewed migrations, Phase 3C.1 curriculum import).
# Secrets come from the environment at run time only. The importer reads ONLY the accepted
# pedagogy files named below (pinned SHA-256, verified at import) and the pinned baseline
# manifest; no other document, tool or design source enters this image or the runtime.
FROM deps AS migrator
COPY tsconfig.json drizzle.config.ts ./
COPY scripts ./scripts
COPY src ./src
COPY docs/pedagogy/competencies.json docs/pedagogy/calendar_2026_2027.csv docs/pedagogy/COVERAGE_MATRIX_2026_2027.csv \
     docs/pedagogy/ANNUAL_PROGRESSION_2026_2027.md docs/pedagogy/SOURCES.md ./docs/pedagogy/
COPY tools/pedagogy/fixtures/accepted_phase1_baseline.json ./tools/pedagogy/fixtures/
USER node
CMD ["sh", "-c", "npm run db:bootstrap && npm run db:migrate && npm run db:curriculum"]

# OVH production readiness: the PRODUCTION database operator image (owner-run one-shot, private egress network only).
# Separate from `migrator` above: no db:bootstrap, no bootstrap / role / operator scripts, no admin URL; it connects
# as teka_migrator through the pinned TLS-verified endpoint and checks the target identity before any operation
# (scripts/db/production/). Default command is the read-only audit; migrate / curriculum are explicit arguments.
# Security image remediation: its node_modules come ONLY from tools/production-migrator/package-lock.json (drizzle-orm,
# pg, tsx and their closure; every entry identical to the root lock, checked by tools/production-migrator/check-lock.mjs),
# NOT from the full root install: no drizzle-kit, @esbuild-kit or old esbuild / Go toolchain binaries. The root
# package.json is copied unchanged so module type resolution stays identical. The package managers (npm, npx,
# corepack, yarn) are removed from this final image: the entry point is node + tsx only.
FROM base AS migrator-deps
COPY tools/production-migrator/package.json tools/production-migrator/package-lock.json ./
RUN npm ci --engine-strict --omit=dev

FROM base AS production-migrator
ARG TEKA_RELEASE_SHA=unknown
ENV TEKA_ENV=production \
    NODE_ENV=production \
    TEKA_RELEASE_SHA=${TEKA_RELEASE_SHA}
LABEL org.opencontainers.image.revision=${TEKA_RELEASE_SHA} \
      org.opencontainers.image.title="teka-edu-production-migrator"
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY package.json ./
COPY --from=migrator-deps /app/node_modules ./node_modules
COPY tsconfig.json ./
COPY src ./src
COPY scripts/db/migrate-lib.ts ./scripts/db/migrate-lib.ts
COPY scripts/db/production ./scripts/db/production
COPY scripts/curriculum ./scripts/curriculum
# S3 (0023): the seal eligibility and the shared grant routine are LIBRARY modules imported by scripts/db/production/
# purpose-lib.ts; the local operator command entry points (provision-*.ts, seal-purpose.ts, authorize-*.ts,
# prepare-rehearsal-db.ts) are NOT copied.
COPY scripts/operator/provision-editorial-lib.ts scripts/operator/seal-purpose-lib.ts scripts/operator/safe-output.ts scripts/operator/tty.ts ./scripts/operator/
COPY docs/pedagogy/competencies.json docs/pedagogy/calendar_2026_2027.csv docs/pedagogy/COVERAGE_MATRIX_2026_2027.csv \
     docs/pedagogy/ANNUAL_PROGRESSION_2026_2027.md docs/pedagogy/SOURCES.md ./docs/pedagogy/
COPY tools/pedagogy/fixtures/accepted_phase1_baseline.json ./tools/pedagogy/fixtures/
# V2 signed release operator (compose.migrator-v2.yaml overrides the entrypoint): ONLY the operator entry point and its
# library; the rehearsal / selftest / content scripts are not copied. Its other imports live under src/ (copied above).
COPY scripts/operator/v2-release.ts ./scripts/operator/v2-release.ts
COPY scripts/v2/release-lib.ts ./scripts/v2/release-lib.ts
# readFoundationsPackage (src/server/v2/application/importer.ts, FOUNDATIONS_DIR) reads exactly this reviewed directory
# (release, grade registry, calendar + reference table, objectives, prerequisites); no other content/ or media is copied.
COPY content/v2/foundations ./content/v2/foundations
USER node
ENTRYPOINT ["node_modules/.bin/tsx", "scripts/db/production/run.ts"]
CMD ["verify"]

# Runtime: Next standalone server, non-root, no dev dependencies, no build tools.
# HOSTNAME=0.0.0.0 is the documented exception: inside the container the server must
# listen on the container interface to be reachable at all; compose publishes it on
# 127.0.0.1 only. Host-side `npm run dev` / `npm start` and the E2E server listen on
# "localhost" (loopback, and the same host name as APP_ORIGIN).
FROM base AS runtime
# OVH production readiness: the release commit (public fact) for /api/health and the image label; "unknown" locally.
ARG TEKA_RELEASE_SHA=unknown
ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    TEKA_RELEASE_SHA=${TEKA_RELEASE_SHA}
LABEL org.opencontainers.image.revision=${TEKA_RELEASE_SHA} \
      org.opencontainers.image.title="teka-edu-web"
# Security image remediation: the server and its healthcheck run `node` only; the bundled package managers (npm, npx,
# corepack, yarn) are removed from this final image. The node binary, headers and the app's native addons are kept.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=6 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/connexion').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.js"]

# Test tooling: Playwright's Chromium and its OS libraries (pinned Playwright version).
# Source and node_modules are mounted at run time (compose service "tools").
FROM base AS tooling
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN npx -y playwright@1.64.1 install --with-deps chromium \
 && chmod -R a+rX /ms-playwright
# Representative system fonts for screenshots (Debian packages; no web font in the app).
RUN apt-get update \
 && apt-get install -y --no-install-recommends fonts-roboto fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/*
COPY docker/tooling-fonts.conf /etc/fonts/local.conf
RUN fc-cache -f
WORKDIR /work
