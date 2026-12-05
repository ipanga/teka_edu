# Capacity: readiness notes

**Nothing has been measured.** The probe has not been run against any server.

## Limits of one synthetic household

All VUs share one session, one household and three children. So 50 VUs means 50 concurrent browsing loops, **not** 50 families.

Not covered:

- many sessions and households (row-level security selectivity, identity table size, cache locality);
- sign-in, sign-up and rate limiting;
- writes: opening runs, answers, completion, lock contention;
- possible contention on the single session row, which can make results worse than real traffic;
- real networks, TLS, reverse proxy, browser caching and rendering time;
- production topology: the probe, app and PostgreSQL share one machine. The local pool holds up to 10 connections, production up to 8 (`src/server/db/client.ts`);
- library and tutorial media routes, and public pages.

## Read from the code, to confirm by the run

- Pilot media is served `private, no-store, max-age=0` with an ETag (`src/server/v2/pilot/media.ts`).
- The media handler shows no `If-None-Match` handling, so a conditional request is expected to answer 200 with the full body.
- Each media request does an entitlement query, loads and validates the manifest, reads the file and hashes it. Nothing is cached. This is a likely cost under load, and it grows with manifest size and file size.

A cache policy change is a privacy decision, not part of this probe.

## Estimated storage growth

These are assumptions, not measurements. Replace them with real sizes before any planning use.

Database, per school year:

`bytes = children × lessons per child × (attempt bytes + events per attempt × event bytes) × index factor`

| Input | Assumed |
| --- | --- |
| lessons per child per year | 190 |
| replays | +30 % |
| attempt row | 1 KiB |
| events per attempt | 12 |
| event row | 0.6 KiB |
| index and bloat factor | 2 |

Per attempt: (1 + 12 × 0.6) × 2 = 16.4 KiB. Per child per year: 190 × 1.3 × 16.4 KiB ≈ 4.0 MiB. For 100 children ≈ 0.4 GiB; for 1,000 children ≈ 3.9 GiB. Excluded: WAL, backups and their retention, auth and audit tables, logs.

Media grows with content, not with children:

`bytes = distinct assets × average size`

At an assumed 100 KiB average, 1,000 assets are about 98 MiB, and ten such months about 1 GiB. The run gives sizes for a small sample only (`cache.audio`, `cache.art`: bytes ÷ assets). A whole-library figure should come from the manifest.

Transfer per cold visit can be estimated from `cache.*.bytes`, but the sample takes at most 3 audio and 3 illustrations, so a full lesson transfers more.

## Before calling it ready

1. Supervisor verifies the guard.
2. Smoke run with 1 VU.
3. Full ladder on a production build, machine otherwise idle, at least twice.
4. Owner states targets (for example p95 per class and expected concurrent children). Without them there is no pass or fail.
5. Separate, approved work for multi-household and write load.
