# Capacity probe: usage

`capacity-probe.mjs` measures the local pilot app on `http://localhost:4380`. The origin is fixed in the source and cannot be set by an argument or variable.

**Status: prepared, not run.** No load is allowed until the supervisor has verified the guard.

## Order of operations

Run from the repository root.

1. Supervisor reads `guardUrl`, `ALLOWED`, `get`, `loadFixture`, `loadPgUrl`.
2. `node docs/v2-phase05/capacity-probe.mjs --guard-selftest` (offline).
3. `node docs/v2-phase05/capacity-probe.mjs --fixture "$FIXTURE"` (offline plan: checks arguments and private files).
4. Smoke: add `--execute --stages 1 --stage-seconds 5`.
5. Full ladder: add `--execute --pg-url-file "$PGURL" --out "$OUTSIDE/capacity.json"`.

## Inputs

- `--fixture`: JSON outside the repository, mode 600: `{ "cookie": "…", "children": [{ "grade": "PS", "id": "…" }, MS, GS] }`. Synthetic accounts only. The probe never signs in; an expired cookie ends the run.
- `--pg-url-file` (optional): mode 600, outside the repository, one loopback `teka_test_*` or `teka_e2e_*` URL without query. The session is opened with `default_transaction_read_only=on`. It must be the database the app uses; the probe cannot check this.
- `--stages` (ascending subset of `1,10,25,50`), `--stage-seconds` 5–60 (default 30), `--timeout-ms` 1000–20000 (default 10000), `--out` (must not exist).

The app must be a production build (`next build`, `next start` on 4380) with a fixture day that plans one lesson for each of PS, MS and GS. Numbers from `next dev` are not capacity evidence.

## Guards

- GET only; fixed path allowlist (pilot chooser and child pages, child view and session API, pilot media, static assets). No auth, admin, editorial or write route.
- Redirects are not followed. `localhost` must resolve only to loopback. `NODE_USE_ENV_PROXY` is refused.
- Stage stops on 401, 403 or 429, on 5 consecutive errors, or above 10 % errors after 20 requests. A stopped stage ends the ladder. No retry.
- At most 6000 requests per stage (discovery and the cache survey add a few hundred at most), 8 MiB per response, 6 minutes of load plus 30 s watchdog.
- Output has no cookie, child id, URL or error text.

## Side effects

The probe sends no write request, but a GET is not guaranteed write-free: page requests may refresh the session (sliding expiry), and the server may log requests. Use a disposable database.

## Load shape

A virtual user (VU) is a loop: child page, view API, session API, then static assets, up to 3 audio and 3 illustrations, six at a time, then 250 ms pause. VUs rotate over PS, MS, GS. Nothing is cached between loops, so each visit is a cold-cache visit. VUs start over 2 s; stages are 5 s apart.

## Report

| Field | Meaning |
| --- | --- |
| `stages[].all`, `byClass`, `byGrade` | requests, error codes, p50/p95/max ms (full body, nearest rank), body bytes |
| classes | `page`, `api`, `application` (JS, CSS, fonts), `audio`, `art` |
| `server` | CPU seconds, % of one core, RSS of the process tree listening on 4380, sampled each second. RSS sums shared pages more than once |
| `postgres` | maximum sampled connections; `web*` uses `application_name = teka-web`. `webActiveMax` is meaningful only if `webStateVisibleMax` equals `webMax` (the role must be allowed to see state) |
| `cache` | per class: `Cache-Control`, encoding, ETag count, status and bytes of the conditional request |
| `databaseBytesBefore/After` | database size; GET load should change it very little |

`bytes` are response body bytes as received (gzip where the server applies it), without headers. Requests cut off by a stage deadline still finish, so a stage can run past its duration by up to one timeout.

`completed_without_errors` is not a capacity pass: no latency threshold is defined.
