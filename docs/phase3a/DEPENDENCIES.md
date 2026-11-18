# Phase 3A dependencies, compatibility and audit

> Verified 2026-10-26 (Africa/Lubumbashi). Candidate set from Codex's read-only registry and primary-source research (copied with attribution in [`evidence/dependencies/`](evidence/dependencies/)); re-checked by Claude against the npm registry and Docker Hub immediately before installation (`evidence/dependencies/claude-dependency-recheck.json`). Sources used: npm registry, GitHub, Docker Hub official images and the vendors' own documentation. No prerelease is installed.

## 1. Runtime and images

| Component | Pinned | Notes |
|---|---|---|
| Node.js | **24.22.1** (`node:24.22.1-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205`) | Node 24 LTS. Every build, test and the app run on it (Docker). The host's Node 22 is only used for the old static prototypes and the optional `setup-env.mjs` |
| npm | 11.19.1 (bundled with Node 24.22.1) | `npm ci --engine-strict` from the committed lockfile |
| PostgreSQL | **17.11** (`postgres:17.11-bookworm@sha256:858bb5e98eed02eb8cafbcdc007f9a65d1b613972028944a8ec2133ccaf80d27`) | Same patch as the PostgreSQL observed on the DB VPS in Phase 0 (dated fact) |
| Mailpit | **v1.32.0** (`axllent/mailpit:v1.32.0@sha256:0790692be935ea4420d085694f7985b1f692ca6a8771ab0e0bd8ba75ac180498`) | Current security release; local inbox only |
| Playwright Chromium | 1.64.1 (tooling image only) | Plus Debian `fonts-roboto`/`fonts-dejavu-core` and a fontconfig alias so headless screenshots render system-ui with real semibold faces (the app loads no web font) |

## 2. Direct npm dependencies (exact versions, `package.json` + `package-lock.json`)

| Package | Version | Kind |
|---|---|---|
| next | 16.4.3 | prod |
| react, react-dom | 19.3.1 | prod |
| better-auth, @better-auth/drizzle-adapter | 1.7.13 | prod |
| drizzle-orm | 0.45.4 | prod |
| pg | 8.23.1 | prod |
| zod | 4.6.7 | prod |
| nodemailer | 10.2.1 | prod |
| typescript | **6.0.2** | dev |
| tailwindcss, @tailwindcss/postcss | 4.3.3 | dev (build) |
| drizzle-kit | 0.31.11 | dev (SQL generation only) |
| vitest | 5.0.5 (resolves vite 8.3.5) | dev; *since 2026-11-18 installed only from `tools/test-runner/package-lock.json` (vite pinned 8.3.5), no longer in the root lockfile ([`../DECISIONS.md`](../DECISIONS.md) 2026-11-18)* |
| @playwright/test | 1.64.1 | dev |
| axe-core, @axe-core/playwright | 4.14.0 | dev |
| eslint | **10.13.0** | dev |
| @eslint/js | 10.0.1 | dev |
| typescript-eslint | 8.72.0 | dev |
| @next/eslint-plugin-next | 16.4.3 | dev |
| eslint-plugin-react-hooks | 7.1.1 | dev |
| tsx | 4.23.15 | dev (scripts) |
| @types/node | 24.19.2 (Node 24 line, not 26) | dev |
| @types/react, @types/react-dom | 19.3.0 | dev |
| @types/pg | 8.23.1 | dev |
| @types/nodemailer | 8.0.2 | dev |

Not installed: `@radix-ui/react-dialog` (native `<dialog>` covers the only dialog), any Better Auth plugin (Admin, Organization, two-factor, passkey, magic link, OAuth/social), shadcn/ui, `sharp` as a direct dependency.

Resolved transitive versions that matter: `sharp` **0.35.5** (Next optional dependency; floor required by GHSA-2464-fhr4-w9xw), `postcss` 8.5.23 (inside Next) and 8.5.31.

## 3. Declared compatibility vs actual results

| Question | Declared (registry metadata) | Actual (this repository) |
|---|---|---|
| TypeScript 7 vs toolchain | typescript-eslint 8.72.0 declares `typescript >=4.8.4 <6.1.0` | **TypeScript 6.0.2** chosen; `tsc --noEmit`, Next's build-time type check and typed linting all pass. TS 7 not forced; no `--force` / `--legacy-peer-deps` |
| ESLint 10 vs `eslint-config-next` 16.4.3 | eslint-config-next bundles eslint-plugin-import 2.32, jsx-a11y 6.10.2, react 7.37.5, which declare `eslint <= ^9` | First install showed 3 `ERESOLVE overriding peer dependency` warnings and `npm ls` reported `eslint invalid`. ESLint 9.39.5 resolved cleanly but npm marks it **deprecated ("no longer supported")**. Final choice: **ESLint 10.13.0 without eslint-config-next**, using `typescript-eslint`, `@next/eslint-plugin-next` (no peer constraints) and `eslint-plugin-react-hooks` (declares `^10`). `npm ls --all` reports **no invalid, overridden or missing peer**. Trade-off: no jsx-a11y lint rules; accessibility is checked at runtime with axe-core |
| Better Auth 1.7.13 peers | next ^14\|\|^15\|\|^16, react ^18\|\|^19, drizzle-orm ^0.45.2, drizzle-kit >=0.31.4, pg ^8, vitest ^2..^5 (optional) | All satisfied; integration tests run the real library against PostgreSQL 17 |
| Vitest 5.0.5 engines | node ^22.12 \|\| ^24 \|\| >=26; @types/node ^22 \|\| >=24 (optional) | Runs on Node 24.22.1 |
| Next 16.4.3 engines | node >= 20.9.0 | Builds and runs on Node 24.22.1 (Turbopack production build) |
| Node engine strictness | `engines.node >=24.22.1 <25` in package.json | `npm ci --engine-strict` passes in Docker and in the remote CI run 40258019495 (Node 24.22.1) |

Install scripts: npm 11.19 reports `esbuild` postinstall scripts "not yet covered by allowScripts"; they were not run. esbuild resolves its platform binary through optional packages and `tsx`/`drizzle-kit` work in the containers.

## 4. Security audit (2026-10-26, final lockfile)

| Audit | Critical | High | Moderate | Low |
|---|---|---|---|---|
| `npm audit` (all) | 0 | 0 | 4 | 0 |
| `npm audit --omit=dev` | 0 | 0 | 4 | 0 |

The 4 moderate entries are one chain: `drizzle-kit 0.31.11 → @esbuild-kit/esm-loader → @esbuild-kit/core-utils → esbuild ≤ 0.24.2` (**GHSA-67mh-4wv8-2f99**, esbuild's development server answering cross-origin requests).

- **Why it appears in the `--omit=dev` view:** `better-auth` declares `drizzle-kit` as an *optional peer*, so npm does not classify drizzle-kit as dev-only even though this project installs it as a devDependency.
- **Reachability:** drizzle-kit is used only by `npm run db:generate` on a developer machine to *generate SQL*; it never starts esbuild's serve mode. The production image is the Next **standalone** output, which contains only traced runtime files (no drizzle-kit, no esbuild); the migrator image runs `tsx` scripts and never imports drizzle-kit.
- **Fix available?** npm's only proposal is a semver-major *downgrade* to drizzle-kit 0.18.1; the next line is a prerelease (1.0.0-beta). Not applied (Better Auth's drizzle tooling expects drizzle-kit ≥ 0.31.4). No ignore flag or override is used; CI runs `npm audit --omit=dev --audit-level=high`, which this finding does not trip.
- **Re-checked in correction-03 (2026-10-26T01:07Z, same lockfile, 280 packages):** `npm audit` and `--omit=dev` still 0 critical / 0 high / 4 moderate (the same chain); `npm audit --omit=dev --audit-level=high` exit 0; `npm ls --all` exit 0. The rebuilt runtime image (`teka-edu-phase3a-app`, see `app-ready.json`) was listed again: no `esbuild`, `drizzle-kit`, `@esbuild-kit`, `tsx` or `vitest` in `/app/node_modules`. Codex independently confirmed the same absence on the earlier image (`codex-runtime-boundaries-initial.json`). An `overrides` entry forcing a newer esbuild under the deprecated `@esbuild-kit` loader was considered and **not** applied: it would change an untested tooling path to silence a dev-server advisory that is not reachable here. **Residual:** 4 moderate, dev/tooling only, open (risk R28).
- **Independently re-run by Codex on the frozen source (2026-10-26T01:34Z, `evidence/codex/final/codex-independent-suite.json`):** clean install of the 280 locked packages, `npm ls --all` with no problems, `npm audit` full **and** `--omit=dev` each 0 critical / 0 high / 4 moderate; Codex's final review records esbuild and drizzle-kit as recursively absent from the actual runtime (`evidence/codex/final/codex-local-review.json`; Codex's detailed runtime-inventory receipt, 01:08Z, predates the frozen image `sha256:bd4cb2dd…` built at 01:24:40Z). No operating-system image vulnerability scan was run, and none of this is a security certification.

Advisory floors re-checked on the lockfile: Better Auth GHSA-44jh-23m7-hpcf (DB rate limiting, fixed 1.7.7) and GHSA-965c-763c-88jm (fixed 1.7.7) → 1.7.13 installed and no OAuth/magic-link plugin enabled; Next GHSA-2464-fhr4-w9xw (fixed 16.4.1) → 16.4.3 with `sharp` 0.35.5, and image optimisation is disabled (`images.unoptimized`). An audit is a point-in-time database lookup, **not** a guarantee of security.

## 5. GitHub Actions pins

| Action | Version | Commit (verified via GitHub API, signed) |
|---|---|---|
| actions/checkout | v7.0.1 | `3d3c42e5aac5ba805825da76410c181273ba90b1` |
| actions/setup-node | v7.1.0 | `949feb2413d6458794dcd2491c4babbbce0c15c1` |
| actions/upload-artifact | v7.0.2 | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` |
