# Phase 2B primary sources (research evidence)

> Attribution: the 20 primary sources below were **reviewed by Codex** (independent primary-source research, 2026-10-25 Africa/Lubumbashi, receipt `codex-research-final.json` in the Phase 2B scratch audit folder, which is outside the repository). Claude copied the URLs and the findings they support into this repository file so the documentation does not depend on scratch paths. Claude did **not** re-fetch them in the corrections pass. Nothing here is a compliance, security or legal certification.

| Topic | Primary source | Used for |
|---|---|---|
| Password requirements (minimum 15 characters when the password is the only factor; Codex cited the password-requirements passage of this page) | NIST SP 800-63B-4, *Authenticators*: https://pages.nist.gov/800-63-4/sp800-63b/authenticators/ | 15–128 characters, passphrases, paste, local blocklist ([AUTHENTICATION_AND_ONBOARDING_UX.md](../../AUTHENTICATION_AND_ONBOARDING_UX.md#3-password-rules-proposal), [AUTHENTICATION_SECURITY.md](../../../architecture/AUTHENTICATION_SECURITY.md#6-accounts-tokens-and-e-mail)). Not a conformance claim |
| Better Auth options, `basePath`, `baseURL`, `trustedOrigins` | https://better-auth.com/docs/reference/options | `/api/v1/auth` mount |
| Session management, `cookieCache` | https://better-auth.com/docs/concepts/session-management | cookie cache disabled; revocation |
| Admin plugin | https://better-auth.com/docs/plugins/admin | plugin excluded; native endpoints must not bypass domain checks |
| Organization plugin | https://better-auth.com/docs/plugins/organization | plugin excluded; per-child grants are domain tables |
| Two-factor plugin | https://better-auth.com/docs/plugins/2fa | staff TOTP, verify before enabling, all methods and recovery routes covered |
| Passkey plugin | https://better-auth.com/docs/plugins/passkey | staff candidate after Phase 3 tests; user verification required |
| Drizzle adapter | https://better-auth.com/docs/adapters/drizzle | `@better-auth/drizzle-adapter`, provider `pg` |
| Next.js installation (Node ≥ 20.9) | https://nextjs.org/docs/app/getting-started/installation | runtime floor |
| Node.js release schedule | https://github.com/nodejs/Release#release-schedule | « Node.js 24 LTS »; Node 26 not LTS before 28 Oct 2026 |
| Better Auth advisory (DB rate limiting) | https://github.com/better-auth/better-auth/security/advisories/GHSA-44jh-23m7-hpcf | candidate 1.7.13 beyond the patched 1.7.7; re-check at lock time |
| Better Auth advisory (token purpose) | https://github.com/better-auth/better-auth/security/advisories/GHSA-965c-763c-88jm | distinct-purpose single-use tokens |
| Next.js advisory (image optimisation) | https://github.com/vercel/next.js/security/advisories/GHSA-2464-fhr4-w9xw | candidate 16.4.3 beyond the patch; lockfile must resolve patched `sharp` |
| PostgreSQL row security | https://www.postgresql.org/docs/17/ddl-rowsecurity.html | RLS defence in depth; owner/BYPASSRLS caveats |
| PostgreSQL constraints (CHECK constrains only the row being written; partial unique indexes for conditional uniqueness) | PostgreSQL 17, *Constraints*: https://www.postgresql.org/docs/17/ddl-constraints.html | academic-year bound is not a plain CHECK (local bound copies + FK, or service/trigger); partial UNIQUE for one `activity_done` per slot and one pending deletion request; observation-chain acyclicity stated as a service guarantee, not inferred from self-FKs ([DATABASE_CONCEPTUAL_MODEL.md](../../../architecture/DATABASE_CONCEPTUAL_MODEL.md#3-household-zone-tenant-keys-and-composite-constraints)) |
| iPhone « Sur l’écran d’accueil » | https://support.apple.com/fr-ma/guide/iphone/iphea86e5236/ios | install instructions (labels vary by iOS version) |
| Chrome on Android install | https://support.google.com/chrome/answer/9658361?hl=en&co=GENIE.Platform%3DAndroid | install instructions (version-dependent) |
| Service worker lifecycle | https://developer.chrome.com/docs/workbox/service-worker-lifecycle | update deferral, no forced `skipWaiting` with dirty forms |
| DRC *Code du numérique* (ordonnance-loi of March 2023; the exact number is to be quoted from the official text in the legal review) | https://www.refworld.org/sites/default/files/2025-06/drc_ordonnance_-_loi_no_23-1-_du_mars_2023_portant_code_numerique.pdf | production prerequisites (Arts. 186–187, 192–194, 201–202); legal review required |
| ARPTC CADRAN portal | https://cadran.arptc.gouv.cd/ | regulator workflow to confirm before production |

Package versions, declared peer/engine compatibility (36 comparisons, not an installation) and the full findings are in the Codex receipts `codex-research-final.json` and `codex-package-compatibility.json` (scratch folder `/private/tmp/teka-phase2b-audit/`).
