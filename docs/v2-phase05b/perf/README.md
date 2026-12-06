# Phase 05-B local constrained benchmark

**Status: written 2026-12-05. A baseline smoke (1 child) ran in constrained Docker: app healthy, 57 `requestfailed`, no screen error, no external or non-GET request. Failure classification was added afterwards and has not been run.**

## What it measures

The prebuilt standalone app in a container on the pinned, already-cached Node image, limited to one profile, driven by headless Chromium on the host against the host's synthetic database.

| Profile | CPU | Memory (swap off) | Source |
| --- | --- | --- | --- |
| `current` | 0.75 | 512 MiB | last documented allocation; not verified on production |
| `proposed` | 1.25 | 736 MiB | hypothesis in the Phase 05-B authorization |

One **active child** is one browser context repeating: child home, 8 s dwell, library, 12 s dwell. Sizes 1, 5, 10. This is not a number of registered users (the fixture has one household and three children), nor a request rate (reported separately as `requestsPerSecond`), nor the Phase 05 probe's loop with a 250 ms pause. Do not compare these figures with the Phase 05 ones.

## Prerequisites (supervisor)

1. Docker local socket; the Dockerfile's pinned Node image cached for the host architecture (`--pull=never`, nothing is downloaded).
2. PostgreSQL on `127.0.0.1:45530`, database `teka_test_phase05b_candidate`, fictional fixture, no other `teka-web` client. App loopback port 4392 free. The runner refuses any other database name, database port or role. Both variants run against this one database, so its schema must serve the baseline and the candidate build.
3. Private files outside the repository, mode 600:
   - env file with `DATABASE_URL` (role `teka_app`), `BETTER_AUTH_SECRET`, `TEKA_V2_PILOT_FIXTURE_DAY`. The Phase 05 `runtime-env.sh` may serve: it is parsed, not sourced.
   - fixture JSON `{ "cookie": "…", "children": [PS, MS, GS] }`, with a live session.
4. The pilot media root (the directory holding `manifest.json`).
5. A production build per variant: `npm run build` in that variant's checkout, with no `.env*` file that Next would copy into `.next/standalone`. This worktree has no `.next`, and its `node_modules` is a symlink to another worktree; if the build refuses that, run `npm ci` here (network access, needs authorization).

The image is not built: `docker build` would run `npm ci` and download packages. The runner makes the Dockerfile runtime stage's three copies into a temporary directory and mounts it read-only. A host (macOS) build runs under Linux only if it loads no native addon; `build.nativeAddons` reports the `.node` files traced, and a failed start shows as `app_did_not_start`.

The launcher runs the plain Node image (not the Dockerfile runtime stage, which sets `TEKA_ENV=production`) in explicit test mode: `TEKA_ENV=test`, `TEKA_V2_FOUNDATION=fixture`, no release flag. By source reading, its values pass the app's local guards (loopback origin, host `db`, disposable database name, local SMTP). No start-up has verified this.

## Commands

```sh
node docs/v2-phase05b/perf/run.mjs --guard-selftest

INPUTS=(--env-file "$ENVFILE" --fixture "$FIXTURE" --media-root "$MEDIA")
node docs/v2-phase05b/perf/run.mjs --label baseline --profile current --build-root "$BASE_CHECKOUT" "${INPUTS[@]}" --out "$OUT/base-current.json"            # plan only
node docs/v2-phase05b/perf/run.mjs --label baseline --profile current --build-root "$BASE_CHECKOUT" "${INPUTS[@]}" --out "$OUT/base-current.json" --execute
# repeat for --profile proposed, then both profiles with --label candidate and the candidate checkout
node docs/v2-phase05b/perf/run.mjs --compare "$OUT/base-current.json" "$OUT/cand-current.json"
```

Smoke first: `--sizes 1 --seconds 30`. Defaults: sizes `1,5,10`, 180 s each. Run each configuration at least twice, alternating baseline and candidate, on an idle machine.

`--compare` refuses runs whose configuration differs or that did not finish cleanly.

## Failed requests

`requestFailures.groups` counts every `requestfailed` by category, `net::ERR_*` code, resource type, URL class and observed response status (`none` if no response was seen). At most 40 groups are listed; `omitted` sums the rest. No URL or error text is kept.

| Category | Condition | In `failedRequests` |
| --- | --- | --- |
| `rscCancelledAfter200` | same-origin `/app` GET fetch with `_rsc`, `ERR_ABORTED`, response 200, during the run | no |
| `rscCancelledAtContextStop` | the same request shape, seen while contexts close, response 200 or none | no |
| `failure` | everything else | yes |

HTTP status 400 or above (`httpErrorResponses`) is always in `failedRequests`. The categories record what was observed, not who cancelled or why. Context-stop events are left out of `requests`, `requestsPerSecond` and latencies; Playwright may report none at close. Latency figures still exclude every failed request, cancelled ones included.

Reports written before this change lack these fields. Rerun into new `--out` files (existing files are never overwritten), for baseline and candidate alike.

## Safeguards

- Database URL pinned to IPv4 loopback, port, name and role; the server must report that name and the `fictional_fixture` class before the app starts, and the app's connections must then appear there.
- Inside the container the host is `db` (`--add-host db:host-gateway`), the only non-loopback name the app's local guard accepts. No source change.
- App published on `127.0.0.1` only; read-only root, no capabilities, non-root, PID limit. Browser resolves only `localhost`. Non-GET and external requests count as findings.
- Secrets never appear in argv or output. They are visible to local Docker users through `docker inspect` while the container exists.

## Limits

- The container keeps normal bridge networking, so it has outbound access; an internal network would also cut the path to the host database. Mail points at a closed local port.
- The app's database connections are not read-only: session refresh may write. No write request is made by the scenario, so no lesson is opened or answered. Write load is unmeasured.
- PostgreSQL is **not** constrained and shares the machine with the browser. Database figures are counter deltas, not DB CPU, and include the sampler's own queries.
- Docker Desktop VM networking and bind mounts differ from the VPS (media reads may be slower). ARM cores are not VPS cores. No TLS, proxy or production claim.
- No production access of any kind.
