# Teka V2 Phase 05-C: capacity decision (work order D)

Written 2026-12-06 from archived Phase 05 / 05-B evidence and the supplied `ref/` records; §6.0 updated the same day with
read-only Grafana observations. **No production load and no production change.** The load harness is written and its guard
self-test passes; **the sustained scenario completed on 2026-12-06 with findings** (§5.1.1, `evidence/sustained/`).
V2 stays disabled in production. **Decision unchanged: current caps retained.**

## 1. Decision

| Question | Decision | Basis |
| --- | --- | --- |
| Change any production allocation now? | **No** | §2. Nothing here is a production change |
| Teka Edu | **Keep 0.75 vCPU / 512 MiB** | The optimized build at this cell shows no OOM and a cgroup peak of 218 MiB (43 %) at 10 read-only active children. No evidence of need yet. The pilot gate G5 (writes, several households) is still **open** |
| FootRDC | **Keep 2.50 / 1024 MiB**, highest priority | No Foot peak baseline exists (§6) |
| ActuRDC | **Keep 1.50 / 640 MiB** | No evidence either way |
| SportRDC | **Keep 1.00 / 736 MiB, public and operational** | Reduction contradicted by 54 `oom` / 17 `oom_kill`; increase not supported either (§4) |
| Take capacity from Sport or Actu for Teka | **No** | Not needed by any measurement |

Priority applied: FootRDC > Teka > ActuRDC > SportRDC (Phase 05-B owner order). Priority is not a reason to take
capacity from a lower rank.

**Upgrade triggers, pre-registered** (so a later result cannot be read to fit a wish). They apply to the §5 run and to
the pilot, never to an instant:

| Observation | Action |
| --- | --- |
| All gates in §5.3 pass at 5 active children with writes | Keep 0.75 / 512 |
| Gate fails only on p95 at 10 children, with throttled periods above 30 % and cgroup peak under 60 % of limit | Candidate: CPU 1.0 (not 1.25), memory unchanged. Needs the FootRDC contention check of the 05-B audit §4 and an owner decision |
| Cgroup peak above 85 % of 512 MiB (435 MiB), a memory-limit hit that coincides with a latency rise, or any `oom_kill` | Candidate: memory 736 MiB, CPU unchanged (the 05-B conditional). Needs a rerun at that cell and an owner decision |
| Any real failure (§3), write conflict or failed write | A defect first, not a resource question. Fix, then rerun |
| Anonymous memory rises from the first to the second half of a 20-minute run | Leak candidate. Investigate before sizing |

## 2. Reconciliation: stale Phase 05 versus optimized Phase 05-B

The two sets measure different things and must not be compared as one series.

| | Phase 05 (stale) | Phase 05-B, baseline build | Phase 05-B, optimized build |
| --- | --- | --- | --- |
| Where | macOS host, no resource limits | Docker, **0.75 CPU / 512 MiB**, swap off, linux/arm64 | same |
| Load model | one household, "loops" with a 250 ms pause, read-only | 1 / 5 / 10 active children, 8 s + 12 s dwell, read-only | same |
| Request rate at the top size | about 230 req/s | 27.8 req/s | 29.8 req/s |
| CPU at the top size | 1.09 cores (10 loops) | 0.44 cores | **0.31 cores** |
| Memory | App RSS 608–637 MiB (summed RSS, no cgroup) | cgroup peak 235.2 MiB, anon max 201.1 | cgroup peak **218.0 MiB**, anon max 184.0 |
| Throttled periods | n/a | 62.9 % | 37.6 % |
| Home / library screen p95 | n/a | 1,178 / 4,624 ms | 1,103 / 2,389 ms |
| Page request p95 | 265–830 ms (10–25 loops) | 1,426 ms | 648 ms |
| DB buffer hits per dynamic request | n/a | 4,097 | 4,232 |
| Real failures | 0 | 0 | 0 |

Sources: `docs/v2-phase05b/evidence/bench-baseline-current-full.json`, `bench-candidate-current-full.json` (10-child rows);
Phase 05 figures as transcribed in `docs/v2-phase05b/capacity-audit.md` §6 (`../v2-phase05/evidence/capacity-results-final.json`).

Reconciled statements:

1. **"Teka memory above 512 MiB for V2 is likely beyond very light use" (05-B audit §1, §6): not supported as measured.**
   The 608–637 MiB came from an uncapped Node process driven at about 8 times the request rate, counted as summed RSS.
   Under a 512 MiB cgroup, at a realistic rate, the optimized build peaked at 218 MiB with no limit hit. It is **not
   disproved** either, for three reasons: runs were 42–57 s, so retention is unobserved; no write was made; and the
   container started cold (155 MiB at rest) while **production V1 idles at 355 MiB and has peaked at 414.5 MiB (81 %)**.
2. **"Throughput stops rising near 10 loops, 1.1 cores": obsolete as a sizing input.** A loop is not a child. Ten active
   children used 0.31 cores. At about 0.016 CPU-seconds per dynamic request (16.3 s over 1,016 requests) the 0.75 ceiling
   is not the binding constraint on average; throttling is a **burst** effect (37.6 % of periods at 0.31 average cores).
3. **The optimization worked on the application side and not on the database side.** CPU per run −35 %, library p95 −48 %,
   page p95 −55 % (10 children), but buffer hits per dynamic request are unchanged (4,097 → 4,232; 6.0 → 6.1
   transactions). The 05-B audit's concern that **database CPU is the larger shared-host risk is therefore not reduced**
   by the optimization. Database CPU was never measured (counter deltas only).
4. **The 1.25 CPU / 736 MiB cell helps latency at 10 children, not memory.** Candidate at 10 children: library p95 2,389 →
   796 ms and throttling 37.6 % → 3.7 %, while the cgroup peak moves 218 → 235 MiB. The sensitivity is CPU, at 10
   simultaneous children. At 5 children the 0.75 / 512 cell already gives library p95 833 ms and page p95 299 ms.
5. **Additive memory caution (arithmetic, not a measurement).** Production V1 at 355 MiB idle plus the V2 increment seen
   in the bench (about 63 MiB from idle to peak at 10 children) is about 420 MiB, **82 % of 512**, close to the 85 %
   gate (435 MiB). Heaps do not simply add, and how much of 355 MiB is anonymous rather than reclaimable cache is
   unknown. That split is the single most useful missing number (§6, item 1).
6. **Limits shared by all four 05-B cells:** one run per cell; baseline (5 Dec 19:49 UTC) and candidate (6 Dec 07:33 UTC)
   not alternated; arm64 Docker Desktop, not the VPS; the app's local pool was 10 against production's 8 (the runs saw 10
   connections), so production queueing would add latency; no TLS, proxy, Traefik or Cloudflare path. A difference of
   10–15 % between single runs should not be read as a result. The −35 % to −55 % changes are large enough to be
   probable and still need the replication that the 05-B README already asks for.

## 3. Cancellations versus real failures

05-B result: 0 failed requests and 0 HTTP errors in all 12 runs. Cancelled requests were all the same shape: a
same-origin Next RSC `GET` fetch, `net::ERR_ABORTED`, after an observed HTTP 200 (candidate 0.75 / 512: 56 / 289 / 577 at
1 / 5 / 10 children, about 36 % of requests at 10). The runner labels what was observed (`rscCancelledAfter200`), not who
cancelled or why. **The cause is unconfirmed**; a client abandoning prefetch fetches when the page navigates is the likely
reading and no server log was used to confirm it.

Definitions used by the new harness (`scripts/v2/phase05c-capacity.mjs`):

| Label | Condition | Counts as real failure |
| --- | --- | --- |
| `rscCancelledAfter200` | RSC GET fetch, `ERR_ABORTED`, 200 seen, during the run | No |
| `rscCancelledAtContextStop` | same shape while the browser contexts close | No |
| `writeFailed` | **any** failed `POST` to the pilot API, including `ERR_ABORTED` | **Yes.** The outcome of a progress write is unknown |
| `failure` | any other failed request | Yes |
| HTTP status ≥ 400 | any request | Yes, listed by status |
| write `conflict` | 200 with `outcome.status = conflict` | Reported in `writeOutcomes`; the scenario stops that lesson with `write_conflict` and counts a screen error |

A cancelled GET never excuses a write: a `POST` abort is never put in a cancellation category.

## 4. SportRDC: 54 `oom` / 17 `oom_kill`

**Facts** (5 Dec 19:36 UTC capture, `docs/v2-phase05b/ops/evidence-2026-12-05.md` §A): cgroup `memory.peak` 772,845,568 B
(737.0 MiB) against a 736 MiB limit; `max` hits 55,901; Docker `OOMKilled` flag true; **restart count 0**; healthy;
`docker stats` 301.9 MiB (41 %) at the instant; throttled 8.8 % of periods. Counters are cumulative over the cgroup's
life and **undated**; the cgroup start time was not captured. The limit was raised to 736 MiB on 18 Nov.

**Read as follows.** 54 events against 17 kills and no restart fit worker processes being killed while the container
stayed up. That is an inference, not an observation. The kills may predate 18 Nov. **A fault is open only if
`oom_kill` rises above 17 in a later reading of the same cgroup** (05-B audit §7).

Known context: publishing suspended about a year (owner); theme redesign released 2 Nov (GeneratePress child theme;
Newspaper and tagDiv files retained); a crawler sent 1,470 requests in one hour on 27 Nov; page cache with Cloudflare
purge and an overload guard (4 pages in flight) added 29 Nov, effect unmeasured; workers recorded as 6 (guard 4), not
re-verified.

Conditional root-cause hypotheses. None is confirmed. Each names the signal that would confirm or reject it, using only
existing collectors or read-only commands:

| # | Hypothesis | Signal that supports it | Signal that rejects it |
| --- | --- | --- | --- |
| S1 | Kills are old (before 18 Nov or before the 29 Nov cache and guard) | `increase(ovh_container_memory_oom_kill_events_total{name="sportrdc-prod-wp"}[14d])` is 0; kernel log lines dated before 18 Nov | any increase after 29 Nov |
| S2 | Worker count × per-worker memory exceeds 736 MiB at peaks (too many workers) | `ovh_container_memory_anon_bytes` near the limit before a kill; `pm.max_children` × mean worker RSS above limit minus baseline | anon memory stays under about 60 % while kills occur |
| S3 | Background work, not visitors: WP-Cron, plugin scanners (security scans are memory-heavy), backups, leftover scheduled jobs from the paused publishing | kills or anon spikes recur at the same clock minute on several days; `wp cron event list` shows heavy recurring events | kills coincide with request peaks, not clock times |
| S4 | Crawler or scanner traffic bypassing the cache | `ovh_http_requests_5m{name="sportrdc-prod-wp"}` spikes with anon memory; Cloudflare events and cache HIT share per zone (follow-up review items 1, 3, 5) | flat request rate during kills |
| S5 | Ineffective page cache after 29 Nov | HIT share low on Sport; `age` header on old articles near 0 (follow-up item 5) | HIT share up versus before 29 Nov |
| S6 | Heavy theme and plugin set after the redesign (GP Premium, GenerateBlocks, retained Newspaper/tagDiv files, no object cache) | many active plugins; large autoloaded options; per-request peak memory in the PHP error log | few plugins, small autoload |
| S7 | `max` hits are reclaimable page cache, not a fault | `max` hits rise while anon + unreclaimable slab stays well under the limit and `oom_kill` is flat | anon + slab at the limit when hits occur |

Read-only commands for S1–S6 are in §6.3. **Conditional optimization recommendation** (nothing applied here, nothing
before the evidence exists):

- If S1 and S7 are confirmed: no change; keep monitoring. This is the most likely cheap outcome and it is not assumed.
- If S2: lower the worker ceiling or guard before touching the memory limit, so the container stops depending on a limit.
- If S3: move or stagger the recurring job (a system cron instead of page-load WP-Cron, scan window away from peaks).
- If S4 or S5: fix cache rules and rate limits at the edge before any resource change.
- If S6: remove idle plugins and retained theme code after an owner-approved staging check.
- **Sport stays public and operational. Its resources and configuration are not changed in this phase**, and a reduction is
  not on the table until 14 days of data show anon memory and kills that support it.

### 4.1 Dated kernel kills (added 2026-12-06)

`ref/sport-oom-by-day.txt` (kernel log, `apache2` processes killed): **2026-11-08: 4, 11-11: 3, 11-14: 5, 11-17: 1** (13 in
total, matching `ref/live-worker-counts-retry.txt`). All four dates precede the 18 Nov limit raise and the 29 Nov cache and
guard. **No kernel kill is recorded in the observed week-long window** (from 28 Nov), and the 14-day counter increase is 0 in
available samples. This is consistent with S1 for the observed window; it is **not** a root cause. The cause of the memory
demand behind the November kills stays **conditional** (S2–S6 are unrejected), and kills could recur, so the §4 trigger
(`oom_kill` above 17) stays in force. **Current caps are retained.**

## 5. Sustained multi-household scenario (executed locally 2026-12-06; `completed_with_findings`)

### 5.1 What exists

`scripts/v2/phase05c-capacity.mjs` (guard self-test: `node scripts/v2/phase05c-capacity.mjs --selftest` passed on
2026-12-06). It reuses the 05-B constrained-container approach and adds what the 05-B runs lacked:

- 2–5 fictional households, children spread across them, each on its own session.
- Seeded think time: 8–20 s on home, 3–6 s after opening, 4–15 s before each answer, 2–5 s after feedback, 10–25 s
  between lessons; 15 % of cycles add a library visit.
- **Real progress writes** through the UI: open (a completed run replays), start, answer, advance; one write per step,
  correct answers from the same solvers as the Phase 04 probe.
- Minutes, not seconds (default 20 per size, sizes 5 and 10, one fresh container each).
- One cell only: **0.75 CPU / 512 MiB**, swap off, pinned image, read-only root, no capabilities.
- Per size: cgroup CPU, throttling, anon and total memory, peak, `max` hits, `oom`, `oom_kill`; first-half versus
  second-half anon memory; a per-minute series; database counter deltas including inserts and updates, rows written per
  progress write, connections, database size growth; host busy %, free memory and load; optional `docker stats` of a
  **local, named, non-production** database container (`--db-container`); gates of §5.3; failure classes of §3.
- Guards: loopback IPv4 database `teka_test_phase05c_capacity`, port 45530, role `teka_app`, and the server must report
  `fictional_fixture` before the app starts; the app port is 4393; the browser resolves only `localhost`; any non-write
  non-GET and any external request is a finding; output files are never overwritten; no production name is accepted as
  `--db-container`.

### 5.1.1 Result slot

Executed locally (arm64 Mac, Docker Desktop, cell 0.75 CPU / 512 MiB, fresh container per size, four fictional
households, fixture day 2026-09-16). The detached run used **about 5 minutes per size** (`P05C_MINUTES=4` plus ramp),
not the 20 planned: a shorter run was chosen after the 12-minute foreground attempt hit the CLI limit. Raw results:
`evidence/sustained/sustained.json` (5 and 10 children) and `evidence/sustained/smoke.json` (1 child).

| Size | Lessons | Writes (opened + applied) | Req/s | p95 page / write / media | Home ready p95 | Cgroup peak | CPU avg / throttled | OOM | HTTP errors | Gate |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 (smoke) | – | 30 | – | 83 / 172 ms / – | – | – | – | 0 | 0 | findings (5 media aborts) |
| 5 | 16 | 160 (16 + 144) | 3.9 | 124 / 115 / 147 ms | 920 ms | 164.9 MiB (32 %) | 0.05 cores / 9.8 % | 0 | 0 | findings (21 media aborts) |
| 10 | 33 | 330 (33 + 297) | 7.7 | 266 / 159 / 174 ms | 757 ms | 191.8 MiB (37 %) | 0.10 cores / 12.7 % | 0 | 0 | findings (57 media aborts) |

All latency, memory, OOM and HTTP-error gates pass at both sizes; 0 write failures, 0 conflicts, 0 external requests,
max 9 database connections. **The run is `completed_with_findings`, not a pass:** the harness counts browser
`ERR_ABORTED` on media requests (status none, or 206 once per size) as real failures (5 → 21, 10 → 57, about 4 % of media
requests). They are most likely the browser cancelling audio/image loads when the player advances, but **that cause is
unconfirmed** and the gate was not relaxed after the fact. Anonymous memory rose 10.4 MiB (5) and 3.9 MiB (10) between
halves: too short to call a leak or to exclude one. **Reporting defect found and fixed after the run:** the
`progressWrites` field (40 at both sizes) lost concurrent increments (`counts.x += await …`); the write counts above come
from the per-response `writeOutcomes`, which match the 160 timed write requests at size 5. `rowsWrittenPerProgressWrite`
in the JSON is inflated for the same reason. Not production: arm64 instead of amd64, local disk, no network latency,
the Phase 05-B build root (application sources unchanged since `30ce3b3`).

### 5.2 What it needs (supplied by Codex, none created here)

1. Local Docker socket and the pinned Node image cached for the host architecture (no pull).
2. A disposable PostgreSQL at `127.0.0.1:45530`, database `teka_test_phase05c_capacity`, fictional fixture, schema through
   the final candidate migration. The run **writes** to it; recreate it before a repeat.
3. A mode 600 file outside the repository: `{ households: [{cookie, children: [{grade, id}…]}…], lessons: {PS, MS, GS} }`
   (at least 2 households, each with a live session; `lessons` in the Phase 04 probe `content` shape).
4. An env file as in 05-B, a production build of the candidate (`npm run build`, no `.env*` in the output), and the pilot
   media root. This worktree has no `node_modules` and no `.next`.

```sh
node scripts/v2/phase05c-capacity.mjs --selftest
node scripts/v2/phase05c-capacity.mjs --label candidate --build-root "$BUILD" --env-file "$ENVFILE" --fixture "$FIXTURE" --media-root "$MEDIA" --out "$OUT/cap-candidate.json"            # plan
node scripts/v2/phase05c-capacity.mjs <same inputs> --sizes 5,10 --minutes 20 --db-container <local-db-container-name> --execute
```

Run once at 5 and 10 children (about 45 minutes). One repetition only if a gate fails marginally. Do not loop it.

### 5.3 Gates (from 05-B `rollout.md` G5, applied to the 5-child size; the 10-child size is a stress bound)

| Gate | Pass |
| --- | --- |
| Write and page request p95 | ≤ 1,000 ms |
| Cgroup peak | ≤ 435 MiB (85 % of 512) |
| `oom`, `oom_kill` | 0 |
| HTTP errors | 0 |
| Real failures (§3) | 0 |
| Anon memory, second half versus first half | no sustained rise (leak candidate otherwise) |
| Database | connections reported; rows written per progress write recorded; no deadlocks |

Outcomes map to §1's triggers. A `completed_with_findings` result is not a pass. Host figures are the load generator's
host (it shares the machine with the browser and database); they bound host impact, not VPS CPU.

### 5.4 Not covered even after the run

Production V1 co-resident memory (355 MiB idle) and real traffic mix; VPS CPU; TLS, Traefik and Cloudflare; database CPU on
the real DB VPS shared with MariaDB (2 vCPU); multi-day retention; Foot peak contention. The run narrows the Teka
question; it does not replace the observation window of §6.

### 5.5 B4 closure run (2026-12-06, full planned duration; supersedes the ~5-minute results of §5.1.1)

Local, disposable, fictional data; not production and not production load. App container 0.75 vCPU / 512 MiB, candidate
built from the Phase 05-B worktree at `30ce3b3` (verified clean in `src`, `content/v2` and the package files; this
branch has no application change since `30ce3b3`), fixture day 2026-09-16, 4 households, think times
of §5.1, harness `scripts/v2/phase05c-capacity.mjs` (label `candidate-b4-closure`, seed 5). Fresh setup (27
migrations), 3-minute one-child smoke, then sustained 20 minutes per size. Exit receipt 0. Evidence:
`evidence/sustained/sustained.json` (archived from `capacity-work-b4-run/sustained-20261206-154615.json`).

| Measure | 5 children | 10 children |
| --- | --- | --- |
| Duration | 21.4 min | 21.4 min |
| Lessons completed / progress writes | 79 / 790 (711 applied + 79 opened) | 156 / 1560 (1404 + 156) |
| Requests (per second) | 5842 (4.6) | 11413 (8.9) |
| p95 page / API / write / media / RSC (ms) | 130 / 263 / 148 / 168 / 110 | 191 / 272 / 196 / 165 / 89 |
| Home screen ready p95 / max (ms) | 490 / 918 | 511 / 926 |
| App CPU average / throttled periods | 0.06 cores / 8.9 % | 0.10 cores / 11.4 % |
| cgroup peak memory | 194.9 MiB (38 % of limit) | 210.2 MiB (41 %) |
| Anonymous memory median, 1st → 2nd half | 144.9 → 153.6 MiB | 167.7 → 170.2 MiB |
| OOM events / kills, memory-limit hits | 0 / 0, 0 | 0 / 0, 0 |
| DB web connections max, deadlocks, growth | 10, 0, 0.8 MiB | 10, 0, 0.7 MiB |
| HTTP errors, failed writes, real failures | 0, 0, 0 | 0, 0, 0 |
| Media element errors | 0 (474 clips played) | 0 (936 clips played) |
| Media `ERR_ABORTED` → attributed to the player's source change | 148 | 272 |
| Attribution lag p50 / max | 14 / 17 ms | 14 / 17 ms |
| Unattributed media aborts, navigation-attributed | 0, 0 | 0, 0 |
| Gate (§5.3) | **met** | **met** (stress bound) |

**Media aborts, cause confirmed (B4).** A page-side hook records every media `src` change, `src` removal and `load()`
with the URL being left, plus `playing` and element `error`. Every media `ERR_ABORTED` in both sizes followed, 14–17
ms later, the player itself leaving exactly that clip URL: the single-channel controller (`src/components/v2/pilot/audio.ts`)
replaces the source on the next clip and removes it on stage change, and Chromium cancels the clip's still-open range
request. No abort was unattributed, none coincided only with navigation, and no media element reported an error, so no
clip failed to play. The classification is causal: a cause must precede the abort (≤ 250 ms clock skew allowed after
it; this run's window was wider, [−5 s, +2 s], but every observed lag is ≤ 17 ms, so the stricter rule gives the
same result); everything else still counts as a real failure. The previous runs' 21 and 57 "real failures" were these
cancellations. **The progress-write counter fix is validated** (writes = applied + opened in both sizes).

Host during the run (macOS, 12 cores): busy 11.8 % / 15.3 % overall. Not covered: production hardware, WAN latency,
real devices, concurrent FootRDC load, more than 20 minutes.

## 6. Historical metrics and observation plan (existing collectors only)

### 6.0 Observed 2026-12-06 (read-only; added after the first draft, supersedes §6.1 where they differ)

Source: `ref/monitoring-observed.md` (Grafana Cloud Explore on the existing Prometheus datasource, read-only; no dashboard
settings changed) and `ref/live-worker-counts-retry.txt` (read-only snapshot, 2026-12-06T09:33Z; it parses as three
host-level fields: Apache process count per WordPress container, and a 30-day kernel OOM-line count for Sport).

| Service | Peak CPU, cores (5-min rate, 14-day lookback) | Peak working set, MiB | Current limit | Reading |
| --- | ---: | ---: | --- | --- |
| FootRDC | 1.7529 | 776.25 | 2.50 / 1024 MiB | Within limits; not shown to be a match-day peak |
| ActuRDC | 1.3849 | 540.93 | 1.50 / 640 MiB | CPU peak at 92 % of limit |
| SportRDC | 1.0042 | 547.38 | 1.00 / 736 MiB | CPU peak at the limit; working set **above 512 MiB**, below its 736 MiB limit |
| Teka (V1) | 0.0557 | 393 | 0.75 / 512 MiB | V1 only; cannot size V2 |
| MariaDB (DB host) | 0.6707 | 1531.85 | n/a | Host shared with PostgreSQL |

Other observations: `increase(ovh_container_memory_oom_kill_events_total[14d])` is 0 for FootRDC, SportRDC and Teka **in the
available samples**; the Dec 5 cgroup lifetime counts (Sport 54 `oom` / 17 `oom_kill`) are cumulative and are not contradicted
by a zero delta. The active SportRDC cumulative kill counter was 17. Worker snapshot: FootRDC 6 and SportRDC 5 Apache processes
(a process count, not busy workers). Sport kernel OOM lines: 13 over 30 days, now dated (§4.1). Grafana home showed 1.46k
active series and one unrelated `asserts_up` alert in Unknown state; application-specific alert evaluation is **not proven**.

**Additional values from the second Grafana query** (`ref/monitoring-observed.md`):

| Measure | FootRDC | SportRDC | Teka | MariaDB |
| --- | ---: | ---: | ---: | ---: |
| One-minute samples in lookback | 11,164 | 11,164 | 11,164 | 11,163 |
| Peak 5-minute throttled-period share (2-min steps) | 24.10 % | 55.72 % | 54.94 % | 0 % |

11,164 samples is about **7.75 days**, which independently corroborates that the lookback holds less than 14 days. A throttled-period
ratio is not CPU saturation or response latency. Host extrema (independent, not simultaneous): peak CPU busy WEB 69.96 %, DB 70.35 %;
minimum available memory WEB 4909.59 MiB, DB 1986.77 MiB. Teka's figures are V1 and cannot size V2.

**Evidentiary caveats (binding on every use of this table):**

1. The exported OOM panel has 371 points at 30-minute cadence, 2026-11-28T15:38:13Z to 2026-12-06T08:38:13Z: about
   **7 d 17 h of coverage, not 14 days**. Its 10-minute increase windows sampled every 30 minutes cannot exclude events
   between samples. **No full 14-day series is proved.**
2. The peaks are separate maxima, not simultaneous; they are not a combined load.
3. **Better Stack access is restricted.** The authenticated session is the empty personal team (t637547, "Create your first
   monitor"); an attempt to open the live OVHCloud team (t636658, per `docs/OVHCLOUD_MONITORING_PLAN.md`) was redirected to the
   personal team, so this session has no monitor or incident access there. Per the owner's fallback, **the authorized Grafana
   data and the historical incident record are used instead, and no further owner request is made.** No Better Stack
   availability or latency history is used here; latency stays a stated gap. No configuration was changed.
4. Still missing: dates before 2026-11-28, exact container ages, PHP busy-worker and PostgreSQL connection series, a Foot
   match-day peak, Sport kill dates, request latency.
5. These figures confirm cutover stock only. **Decision unchanged: keep the authorized allocations (§1).**

### 6.1 Status (first draft; read with §6.0)

- **No historical authentication and no export exist yet.** Grafana showed loading or sign-in only on 5 Dec; Codex gathers
  read-only metrics separately.
- What exists is the 5 Dec 19:34–19:46 UTC **instant** and cumulative counters, plus dated snapshots of 17, 18, 28 and
  29 Nov (05-B audit §3, §3.6). **There is no 14-day series and no FootRDC peak baseline.** Do not derive one from the
  28 Nov crawler incident (abnormal, older limits).
- **Required:** at least 14 days including a real FootRDC peak (a match day; the owner or editors name the date, or
  take the top days of `ovh_http_requests_5m{name="footrdc-prod-wp"}`). If no match falls in the window, extend it. A
  quiet window is not a peak.
- **Time-sensitive:** the Grafana plan is probably the Free tier (the 2 Dec note cites the 500-rule Free limit), whose
  metric retention is commonly 14 days. That is unverified here. If so, **the 28 Nov incident window leaves retention
  about 12 Dec** and the 17–18 Nov data is already gone. Export what exists first.

### 6.2 Series (sanitized, UTC, min / p95 / max, no personal data)

Metric names are from the container-metrics README (28–29 Nov); existence on the live Prometheus is **to be confirmed
in Explore** with `count by (__name__) ({__name__=~"ovh_.*"})`. Label `name` is the container; hosts carry `server`.

| Need | Series |
| --- | --- |
| CPU and throttling | `ovh_container_cpu_usage_seconds_total`, `_cpu_limit_cores`, `_cpu_throttled_periods_total`, `_cpu_periods_total`, `_cpu_throttled_seconds_total` |
| Memory | `ovh_container_memory_working_set_bytes`, `_memory_anon_bytes`, `_memory_slab_unreclaimable_bytes`, `_memory_limit_bytes`, `_memory_limit_hits_total` |
| OOM, lifetime | `ovh_container_memory_oom_kill_events_total`, `_oom_killed`, `_restart_count`, `_started_time_seconds`, `_up`, `_health`; host `node_vmstat_oom_kill` |
| Host pressure | `node_pressure_{cpu_waiting,memory_waiting,io_stalled}_seconds_total`, `node_memory_MemAvailable_bytes`, `node_load*` (existence unverified) |
| PHP and traffic | `ovh_http_requests_5m`, `ovh_http_5xx_5m` per `*-prod-wp` (WordPress only; wp-login and xmlrpc excluded from 5xx) |
| Alerts | Grafana rule states and firing history for the 23 custom rules; the e-mail record for each firing |
| Availability and latency | Better Stack response-time chart and incident history for FootRDC Production, FootRDC App API and Teka Edu Production; heartbeats |
| Databases | MariaDB container series above (`mariadb-wp`, DB host); PostgreSQL 17 has **no collector**: use §6.3 item 7 |

Priority order if access is short: (1) `memory_anon_bytes` and `working_set` for `tootiye-prod-web` (how much of the 355
MiB is non-reclaimable), (2) Sport kill timing, (3) Foot peak CPU and 5xx, (4) throttling and latency for Teka,
(5) MariaDB, (6) Better Stack history.

Not collected today, so shown as "not collected", never invented: Teka request rate, 5xx and p95; PostgreSQL CPU,
connections and query time; busy PHP workers (the `php-fpm-processes 0` lines are not a measure); Traefik access log.

### 6.3 Read-only commands on the hosts (only with existing approved access; each one reads, none writes)

1. Container start and OOM flag: `docker inspect --format '{{.State.StartedAt}} {{.RestartCount}} {{.State.OOMKilled}}' <name>`.
2. Counters, twice (now and 7 days later), as differences: `memory.events`, `memory.peak`, `cpu.stat` of each container's cgroup.
3. **Dated kernel kills (settles S1):** `journalctl -k --since "-30 days" | grep -i 'out of memory'` or `dmesg -T`, filtered to the Sport cgroup; counts per day.
4. **History on disk:** sysstat `sa01`–`sa05`, `sa27`–`sa30` were listed on one host and **never read**: `sar -u -r -q -B -f /var/log/sysstat/saDD` per day, after approval (host-level CPU, memory, run queue, paging).
5. Sport workers and jobs (S2, S3, S6): the PHP-FPM pool settings, `wp cron event list`, `wp plugin list --status=active --format=count`, autoloaded option size, inside `sportrdc-prod-wp`.
6. Cache and crawler (S4, S5): Cloudflare analytics per zone (status codes, cache status, Managed Challenge events); the follow-up review items 1, 3, 5, 6, 7 of `footrdc-unexecuted-followup.md`.
7. PostgreSQL 17: the read-only transaction in `docs/v2-phase05b/ops/monitoring.md` §4 at start, peak and end of a session; `pg_stat_database` is cumulative, so compare two readings.

### 6.4 Plan if no export is possible

Use the existing 30 s textfile collector and the draft dashboard `ovh-teka-pilot` (proposal, not imported; no collector is
added):

1. Day 0: import the dashboard JSON by an authorized Grafana user; confirm in Explore which series exist; record the plan's
   retention. Capture §6.3 items 1–2 on both hosts.
2. Days 1–14: no action except the collector keeping running. Record any Grafana or Better Stack e-mail with time and cause.
3. At the first FootRDC match peak: repeat §6.3 item 2, time five FootRDC and five Teka requests by hand (a spot check, not
   p95), and screenshot Better Stack response times.
4. Day 7 and day 14: repeat §6.3 items 1–2; compute `oom_kill`, `max` and throttle **differences**; export the dashboard panels
   (CSV per panel) before retention expires.
5. Decide only on the §1 triggers. Anything missing is written as missing.

### 6.5 Exact evidence access, with fallbacks

| Evidence | Preferred access | Fallback 1 | Fallback 2 (missing, stated as such) |
| --- | --- | --- | --- |
| 14-day container, host and OOM series | Grafana Cloud Explore or a read-only service-account token, CSV or API range queries; **interactive sign-in by the owner** | Dashboard panel CSV export (`ovh-containers`, `ovh-teka-pilot`) | Counter differences from §6.3 items 1–2; no series, no peak |
| Sport kill dates | `journalctl -k` or `dmesg -T` on WEB | Alloy-delivered `node_vmstat_oom_kill` increase (host-level, cannot name the container) | `oom_kill` differences from now on |
| Host history before today | sysstat `sar` files, **approval needed to read** | Grafana `node_*` series | none |
| FootRDC peak baseline | Grafana series on a match day | Better Stack response chart plus hand timings | none; the plan waits for a real peak |
| FootRDC and Teka availability | Better Stack incident and response history (login or status export) | alert e-mails in the monitoring mailbox (follow-up item 11) | none |
| Grafana alert state | Grafana alert rules page and test notification | firing e-mails | none |
| PostgreSQL load | `monitoring.md` §4 transaction, twice | sampler during the §5 run (local only) | none for production |
| Retention of the plan | Grafana usage page | ask the owner | assume 14 days and export early |

Interactive authentication, if ever required again, is the owner's Grafana sign-in; Better Stack is not requested (owner fallback, §6.0). No new
system, agent, collector, dashboard stack or paid check is introduced.

## 7. Gaps (explicit)

1. No full 14-day series (about 7.75 days proved, §6.0), no proved Foot match-day peak; Sport kill dates now known (§4.1) but their cause is not; Better Stack history unavailable (access restricted, owner fallback accepted).
2. Sustained multi-household run with writes: executed for about 5 minutes per size, not 20; media-abort finding with unconfirmed cause; arm64 local only (§5.1.1).
3. Anonymous share of Teka's 355 MiB idle memory in production: unknown.
4. Database CPU for V2 on the real DB VPS (shared with MariaDB): unmeasured; the optimization did not reduce per-request database work.
5. Worker settings for the four sites: unverified. Installed collector lists: unverified copies.
6. Cause of the RSC cancellations: unconfirmed. Bench pool (10) differs from production (8).
7. 05-B baseline versus candidate: single, non-alternated runs on an arm64 laptop.
8. The harness executed end to end on 2026-12-06 (smoke plus 5 and 10 children); its `progressWrites` counter race was fixed afterwards and has not been re-executed.

## 8. Evidence paths

- `docs/v2-phase05b/capacity-audit.md`, `perf/README.md`, `perf/run.mjs`, `rollout.md` (G5), `ops/monitoring.md`, `ops/evidence-2026-12-05.md`
- `docs/v2-phase05b/evidence/bench-{baseline,candidate}-{current,proposed}-full.json`, `live-web.txt`, `live-db.txt`, `live-detail-web.txt`, `live-detail-db.txt`, `postgres-live.txt`
- `ref/authorization.md`, `ref/container-metrics-README.md`, `ref/containers.{web,db}.conf`, `ref/OVHCLOUD_MIGRATION_STATUS.md`, `ref/footrdc-incident.md`, `ref/footrdc-unexecuted-followup.md`
- `scripts/v2/phase05c-capacity.mjs`
