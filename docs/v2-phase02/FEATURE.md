# V2 Phase 02 — C1: inactive application boundary

Base `17d3b785537f8e0f70661386e819fdc2bfcdbef1`, branch `codex/v2-phase02-foundations`.

## Files (C1 scope only)

| File | Role |
| --- | --- |
| `src/server/v2/feature.ts` | The single V2 switch `canUseV2Foundations(env = process.env)` and the probe payload builder |
| `src/app/api/v2/foundation/route.ts` | `GET /api/v2/foundation` capability probe |
| `tests/unit/v2-feature.test.ts` | Unit regression (gate + route) |
| `docs/v2-phase02/FEATURE.md` | This note |

No other file is changed: no V1 route, proxy, `env.ts` validation, schema, migration, contract, or dependency.

## Gate: `canUseV2Foundations(env = process.env): boolean`

It returns `true` only if **all** of these hold:

1. `TEKA_ENV` is not `"production"`. This is checked first. No production enable exists.
2. `TEKA_V2_FOUNDATION === "fixture"`, exactly: no trimming, no case folding, no `on`/`true`/`1`.
3. `TEKA_ENV` is exactly `"test"` or `"ci"`.
4. `DATABASE_URL` passes the existing guards in `src/server/config/local-guards.ts`:
   - `assertLocalDatabaseUrl`: strict parse, postgres protocol, no query string or fragment, a local host from `LOCAL_DB_HOSTS`, and an allowed Teka name;
   - then `assertDisposableDatabaseName`: only `teka_test_*` or `teka_e2e_*`, never `teka_dev`, `teka_ci`, or `teka_production`.

For every other input it returns `false`. That includes a non-object env, or a getter that throws. The gate is pure: no I/O, no cache, no logging, never throws. It never echoes a value. V1 never reads `TEKA_V2_FOUNDATION`, so the flag cannot change V1 behaviour or V1 config validation.

The host check is the existing guard unchanged. It accepts loopback names plus the Compose service name `db`, exactly as for the editorial `fixture` mode. No new host rule was invented.

## Route: `GET /api/v2/foundation`

- **Disabled:** returns `404`, `application/problem+json`, `code: "not_found"`, and the shared `PRIVATE_HEADERS` (`Cache-Control: no-store, max-age=0`, `Pragma: no-cache`, `nosniff`, `no-referrer`). This is the same answer as an unknown `/api/v1` path. It is decided before any work: `@/server/http/route` is not even imported (dynamic import on the enabled branch only), so `getEnv`, `getAuth`, `getDb`, `resolveIdentity`, and `loadActor` are never called and no Set-Cookie is sent. `POST/PUT/PATCH/DELETE` return the same 404.
- **Enabled:** goes through the existing `withActor` with no options. The existing auth steps run in order: Better Auth session with sliding refresh, then the identity denial (401/403, including the staff refusal), then one request-context transaction, then `loadActor` (an active, verified adult). After that the response is `200`, no-store:
  ```json
  { "capability": "v2_foundation", "probeVersion": 1, "mode": "fixture", "catalog": { "version": null, "ready": false } }
  ```
  No actor, household, child, grade, date, or lesson field is included. Other methods return `405` with `Allow: GET, HEAD`.
- `export const dynamic = "force-dynamic"`. No ISR, no fetch cache.
- **Proxy exposure:** `src/proxy.ts` matches `/api/v1/:path*` and page paths that exclude `api/`. `/api/v2/*` is therefore not matched: no proxy session lookup and no CSP rewrite. It is also outside `/api/v1/auth/*` (Better Auth). In production the gate is always false, so the route is a static 404.
- **If V2 is ever enabled in production:** the proxy matcher would need `/api/v2/:path*` so the production ingress gate covers it. That is a separate, owner-authorised change and not part of C1.

## API for C2 (child/date, editorial/import services)

```ts
import { canUseV2Foundations, v2FoundationProbe, V2_FOUNDATION_FIXTURE, V2_FOUNDATION_PROBE_VERSION, type V2FoundationProbe } from "@/server/v2/feature";
```

1. **Every V2 entry point** (route handler, page, server action, CLI) calls `canUseV2Foundations()` first. If it is false, return the disabled answer (`problem(404, "not_found")`; `notFound()` for pages) before importing or calling actor, DB, or V2 service code. Use a dynamic `await import(...)` of the plumbing, as `foundation/route.ts` does.
2. **Family reads** (child/date) use `withActor(req, (actor, { tx }) => …)` from `@/server/http/route`. Read inside `tx` (it already carries the request context and RLS). Authorise children through the existing household grants. The gate is not an authorisation.
3. **Editorial/import services** keep the existing staff path (`withResolution` + the editorial SQL purpose class). C1 does not relax it. A V2 import still requires the gate **and** the existing editorial mode/purpose checks.
4. **Catalog readiness:** C2 replaces the body of `v2FoundationProbe()` with the real catalog read. It keeps the type `V2FoundationProbe`: `catalog.version` becomes a string and `ready` becomes true once the schema batch exists. Bump `V2_FOUNDATION_PROBE_VERSION` only if the shape changes. The probe must stay metadata-only.
5. In tests, pass an explicit env object (`canUseV2Foundations({ TEKA_V2_FOUNDATION: "fixture", TEKA_ENV: "test", DATABASE_URL })`) or use `vi.stubEnv`. There is no cache to reset.

## Unit regression (`tests/unit/v2-feature.test.ts`)

- Enabled: `test` and `ci`, on both `teka_test_*` and `teka_e2e_*`.
- Default false: `{}` and the runner's `process.env` with the flag unset.
- Production false, even with the flag, with or without `DATABASE_URL`.
- `TEKA_ENV` local, absent, staging, or padded: false.
- Invalid flags (absent, empty, `on`, `true`, `1`, `FIXTURE`, padded, trailing newline, `production`, `canonical`): false.
- Incompatible DB targets (absent, empty, `teka_dev`, `teka_ci`, `teka_production`, `postgres`, remote host, public IP, `?host=` override, fragment, short suffix, mysql, malformed): false.
- A throwing env `Proxy`, `null`, or a string: false, no throw. No `console.*` call in any test.
- Route disabled (default, production + flag, `teka_dev`, invalid flag): 404 no-store problem JSON, no Set-Cookie, and other methods 404. `withActor`, `resolveIdentity`, `loadActor`, `getAuth`, `getDb`, and `getEnv` are never called.
- Route enabled: `withActor` is called once with the request, and the response is 200 no-store with exactly the probe body (no actor id or email). A `withActor` 401 passes through unchanged. `POST` returns 405 with `Allow` and no actor work.
