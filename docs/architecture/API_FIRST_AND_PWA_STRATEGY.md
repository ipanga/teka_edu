# API-first and Web/PWA strategy (Phase 2B proposal)

> Web application + PWA is the **owner-approved delivery strategy** (2026-10-25). No native app now. Nothing in this document was installed or tested on real devices; the static prototype registers **no** manifest and **no** service worker. Contracts: [ADMIN_API_CONTRACTS.md](ADMIN_API_CONTRACTS.md).

## 1. One service layer, several clients

```
 Next.js UI (server components / route handlers)  ─┐
 Browser JS calling /api/v1 (same origin, cookie)  ─┼─▶  /api/v1 handlers ─▶ service layer ─▶ PostgreSQL
 Future Flutter iOS/Android (later phase)          ─┘     (same Zod contracts, same authorisation, same audit)
```

- Every business rule lives in the service layer (actor → `can()` → service), not in pages. UI server code and REST handlers call the same functions.
- Contracts are Zod schemas in `shared/contracts`. Phase 3 can generate an OpenAPI description from them for future clients. That is a build artifact, not a separate source of truth.
- Versioning: `/api/v1` stays backward compatible. Breaking changes go to `/api/v2` with a deprecation window. Error `code`s are part of the contract.

## 2. Future Flutter clients

Not implemented now. Constraints for the later phase:
- Same `/api/v1` endpoints, idempotency keys, version checks and error codes. Mobile networks retry, so idempotency is already mandatory on recording endpoints.
- **Separate credentials and transport.** A native client gets its own authentication mechanism (e.g. a library-maintained token flow with secure device storage), evaluated and tested in that phase. Browser routes keep cookie + origin checks. No native convenience may relax CSRF, CORS or cookie rules for browsers.
- Native offline storage would be a new privacy decision (encrypted, minimal, wiped on sign-out); it is not assumed.

## 3. Devices and browsers (design targets, not tested claims)

| Platform | Mode | Notes |
|---|---|---|
| Desktop Chrome / Edge / Firefox / Safari | Website; Chrome/Edge can install | Firefox desktop has no install prompt; works as a website |
| iPhone / iPad Safari | Website or home-screen web app | Share (or menu, by iOS version) → « Sur l'écran d'accueil » → leave « Ouvrir en tant qu'app web » on when offered → « Ajouter ». The installed app may keep its own storage and session, so the user may need to sign in once there |
| Android Chrome | Website or installed web app | ⋮ → « Installer l'application », or « Ajouter à l'écran d'accueil » then « Installer » (labels vary by version). No install prompt is guaranteed; manual guidance always shown |
| Tablets | Responsive layouts (768 px matrix) | — |

The prototype's « Installer l'application » page shows these steps per platform (labelled "not verified on real devices"), app icon previews, and the states below. **No real-device, Safari, Firefox or native-zoom test was performed in Phase 2B.**

## 4. PWA strategy

### Manifest (Phase 3)
French `name` « Teka Edu », `short_name` « Teka », `start_url` `/app`, `display` `standalone`, `theme_color` and `background_color` from Direction A tokens (`#254F43`, `#FAF8F2`), icons generated from the existing leaf mark: standard 192/512, maskable with a safe zone, and monochrome. Previews are on the prototype install page.

### Service-worker cache allow-list (proposed)
| May be cached | Never cached |
|---|---|
| Hashed, public, immutable static assets (JS/CSS chunks, fonts if any, icons) | Any authenticated HTML or React Server Component payload |
| The public offline notice page | Any `/api/*` response, including auth and session reads |
| The web app manifest | Family records, child profiles, sessions, observations, statistics |
| — | Exports and downloads, `/admin` and `/pedagogie` pages and data |

- The service worker uses a **network-only** strategy for navigations and API calls. Only the allow-listed static files use cache-first by content hash.
- Authenticated responses carry `Cache-Control: no-store`. Private data never enters framework shared caches ("use cache") or HTTP caches.
- **No offline personal write queue initially.** Offline, the app shows « Vous êtes hors ligne » and suggests the paper sheet. The parent records later with the **actual date**, which the 14-day back-dating window allows.
- A file the user downloads, such as an export, is under their control on the device, and the copy says so (Codex PWA-COPY-01).

### Updates
- A new service worker waits. The app shows « Une nouvelle version est prête » with « Mettre à jour » / « Plus tard ».
- **Unsaved input defers the update.** While a form is dirty (an observation or session close), « Mettre à jour » is disabled with a reason. Never force `skipWaiting()`/`clients.claim()` over open forms, because old clients can stay under an old worker (Workbox lifecycle note in Codex research).
- Breaking API changes are versioned (§1), so an old client keeps working until it updates.

### Logout, revocation, household switch
- Logout: server session deleted; client in-memory state and live announcements cleared; navigation to a public page; nothing private remains in caches by construction.
- Session revoked elsewhere or suspended: the next API call returns 401/403, and the app shows « Votre session a été fermée… ».
- Household switch: in-memory state cleared before rendering the other household.

## 5. Prototype coverage

`famille/index.html#/installer` (public and signed-in), `?plateforme=iphone|android|ordinateur|autre`, `?etat=maj` (update; tick "saisie en cours" to see the deferral), `?etat=hors-ligne`, and `#/connexion?etat=session-revoquee`. Self-QA verifies 0 service-worker registrations, one namespaced `sessionStorage` key, no `localStorage`, and no request outside the preview origin.
