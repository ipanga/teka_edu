# Teka V2 Phase 05-B: conditional resource change, rollback and five-household gate

2026-12-05. **Authorizes nothing and has not been run, rehearsed or syntax-checked. No change has been applied.** Every command is for a later, separately approved window. Live values come from the 5 Dec read-only captures. Evidence and reasoning: [capacity-audit.md](capacity-audit.md). Release order stays in [promotion-plan.md](../v2-phase05/promotion-plan.md); database and application rollback stay in `deploy/ovh/RUNBOOK.md`.

## 1. Rules

- A resource change is its own step, never bundled with a release, migration or activation.
- FootRDC, ActuRDC, SportRDC: no change. No RAM or CPU reduction anywhere.
- No load test on production. No `down`, `rm`, `prune`, `pull` or `--build`.
- Roll back from **captured values**, never from the figures in these documents.
- `<…>` is a value fixed at approval time. Stop on any mismatch.

## 2. Persistence map (captured 5 Dec 19:34–19:36 UTC)

| Target | Persistent file | File values | Recorded hash |
| --- | --- | --- | --- |
| Teka, **active** | `/srv/tootiye/production/kit-teka/compose.production.yaml`; source `deploy/ovh/compose.production.yaml` | 0.75 CPU, 512 MiB, pids 256 | `51150d3d…31ebd` |
| Teka older kit, **dormant** (do not edit) | `/srv/tootiye/production/kit/compose.production.yaml` (path from the 18 Nov handoff) | 0.5 CPU, 384 MiB, pids 128 | `9a105a27…cce35` |
| FootRDC | `/srv/footrdc/production/kit/compose.production.yaml` | 2.5, 1024 MiB | `fd3ed498…62530` |
| ActuRDC | `/srv/acturdc/production/kit/compose.production.yaml` | 1.5, 640 MiB | `e752217c…b4170` |
| SportRDC | `/srv/sportrdc/production/kit/compose.production.yaml` | 1.0, 736 MiB | `110844cf…9259cc` |

Hashes are as captured and taken to be file SHA-256; confirm that before comparing.

The Teka release tool's `rollback` reuses the current `kit-teka` compose file for a Teka release. **Application rollback therefore does not restore old resource limits.** A first-release rollback to the older kit would bring back 384 MiB, below the 414.5 MiB peak seen on the current release. Do not assume it is safe for memory.

## 3. Capture inventory (read-only, needs access approval)

```sh
sudo docker ps -a --format '{{.Names}} {{.Status}}'
sudo docker inspect <every container from the list> -f \
 '{{.Name}} cpus={{.HostConfig.NanoCpus}} shares={{.HostConfig.CpuShares}} mem={{.HostConfig.Memory}} swap={{.HostConfig.MemorySwap}} restarts={{.RestartCount}} started={{.State.StartedAt}} image={{.Image}} hash={{index .Config.Labels "com.docker.compose.config-hash"}}'
free -m; nproc; cat /proc/pressure/cpu /proc/pressure/memory /proc/pressure/io
sudo /srv/tootiye/production/kit-teka/teka-release.sh --root /srv/tootiye/production status
```

Also record each container's cgroup `memory.current`, `memory.peak`, `memory.events` and `cpu.stat`.

Do not print env files, secrets or the Traefik route file. Compare with the audit §3. If Teka's live values differ from its compose file, stop and explain the drift first.

## 4. Conditional Teka change (not approved, not applied)

**Candidate: memory 512 → 736 MiB. CPU stays 0.75. No other container changes.** Apply only if all hold:

- the constrained test shows 512 MiB is not enough and 736 MiB passes at 0.75 CPU;
- historical or repeated readings (audit §8) show at least 1 GiB available at FootRDC peak with the new ceiling;
- no unexplained host or container OOM since the 5 Dec capture;
- current usage is below the limit; backups and heartbeats healthy;
- quiet window outside FootRDC peak and the 02:00 UTC backup; named operator and stopper; written approval.

Expected patch to `deploy/ovh/compose.production.yaml` (value lines only; check indentation and context in the file):

```diff
-mem_limit: 512m
-memswap_limit: 512m
+mem_limit: 736m
+memswap_limit: 736m
 cpus: 0.75
```

Repository first: make that change, review, run the deployment tests, record the file SHA-256. Leave `cpu_shares` unset.

```sh
K=/srv/tootiye/production/kit-teka
E=/srv/tootiye/production/releases/teka.env
TS=<UTC timestamp, written once>
sudo cp -p $K/compose.production.yaml $K/compose.production.yaml.pre-res-$TS
sudo sha256sum $K/compose.production.yaml*            # record
sudo docker inspect tootiye-prod-web -f '{{.HostConfig.NanoCpus}} {{.HostConfig.Memory}} {{.HostConfig.MemorySwap}} {{.RestartCount}}'   # record
# install the reviewed file
sudo install -m <recorded mode> -o root -g root <reviewed file> $K/compose.production.yaml
sudo sha256sum $K/compose.production.yaml             # must equal the reviewed hash
sudo docker compose -p tootiye-prod --env-file $E -f $K/compose.production.yaml config --quiet
sudo diff $K/compose.production.yaml.pre-res-$TS $K/compose.production.yaml   # only the two memory lines
# apply live, without restart
sudo docker update --memory 736m --memory-swap 736m tootiye-prod-web
```

This requires an existing `teka.env`, which only a Teka release writes. If it is absent, stop.

Verify: inspect shows memory and swap 771751936 and `NanoCpus` 750000000; same image; healthy; restart count unchanged; private readiness per RUNBOOK §6; `/api/health` 200; the three WordPress sites 200; panels normal for 30 minutes.

`docker update` leaves the container's config hash older than the file, so a later `up -d` is expected to recreate it (a brief restart) with the same limits. Record this. To avoid a surprise during a release, the owner may instead choose, in the window:

```sh
sudo docker compose -p tootiye-prod --env-file $E -f $K/compose.production.yaml up -d --no-build --no-deps --pull never web
```

## 5. Teka rollback

Triggers: any Teka OOM kill or unplanned restart; unhealthy; any FootRDC outage or §7 stop line that coincides; host available memory below the line; verification failure.

This undoes the §4 increase and returns Teka to its present 512 MiB. CPU is not touched.

```sh
sudo cp -p $K/compose.production.yaml.pre-res-$TS $K/compose.production.yaml
sudo sha256sum $K/compose.production.yaml             # equals the recorded old hash
sudo docker compose -p tootiye-prod --env-file $E -f $K/compose.production.yaml config --quiet
sudo docker update --memory <OLD_BYTES> --memory-swap <OLD_SWAP_BYTES> tootiye-prod-web   # expected 536870912 for both
```

- Use the values captured in the window. Stop if they differ from 536870912 and explain why.
- Turn V2 off **before** restoring the lower limit. Lowering below current use can fail or kill the process. If the live update is refused, use the `up -d` command in §4 and accept the restart.
- Then verify as in §4, expecting 536870912. The database is never touched.

## 6. FootRDC, ActuRDC, SportRDC

No change and no reduction procedure. SportRDC's cgroup records 17 OOM kills and a peak at its 736 MiB limit (audit §3.3, §7). Any later change needs new evidence, its own plan and its own approval.

## 7. Five-household pilot gate

At most **five invited households**, expected no more than three children active at once. Registered, active and request rate are separate counts.

**Entry. Every line required; today none is claimed met.**

| # | Gate |
| --- | --- |
| G1 | Canonical activation, household allow-list capped at five, and off switch exist and are tested; V2 off by default |
| G2 | Release route, migrations, backup receipt and rollback rehearsal per the promotion plan |
| G3 | Content, audio, art and rights approvals by named people |
| G4 | Household isolation, RLS, MFA and private media tests pass on the exact release |
| G5 | Constrained test at the chosen limits: 5 children with writes and several households, no OOM, p95 ≤ 1,000 ms, 5xx 0, cgroup peak ≤ 85 % of limit |
| G6 | Database CPU measured and judged safe for a 2 vCPU host shared with MariaDB |
| G7 | 7 days or more of baseline including a FootRDC peak; Teka 5xx and latency observable, or a named manual check |
| G8 | Alerts confirmed delivering after the Grafana plan change |
| G9 | Concurrency control or an agreed operating rule; named watcher and stopper; window dates |
| G10 | Owner's written authorization naming households, grade, dates and stop lines |

Entry host values (proposed): at FootRDC peak, at least 1 GiB available, CPU below 60 %, disk below 70 %; DB host available memory above 25 %. The 5 Dec instant (WEB 5,440 MiB available, disk 53 %; DB 55 % available) is not a peak reading and does not satisfy G7.

At a 512 MiB limit the 85 % line is about 435 MiB; the live V1 peak is already 414.5 MiB.

**Stages.** One internal test household, then at least 2 days; two households, 3 days; up to five, the rest of a two-week window. Each step is a manual decision. Avoid FootRDC match peaks for first sessions.

**Stop lines (proposed; baselines to be filled from monitoring).** These are separate from the existing alert thresholds (audit §8.3) and stricter, so watch panels; do not add duplicate rules.

| Signal | Stop when |
| --- | --- |
| Privacy or access | Any cross-household data or media access. Immediately |
| Any container | `oom_kill` rises above its value at pilot start (Sport read 17 on 5 Dec) |
| FootRDC | Outage during V2 use; or p95 > 1.25 × baseline for 10 min; or 5xx above both baseline and 1 % for 5 min |
| Teka | OOM kill, unhealthy or unplanned restart; memory > 85 % of limit for 5 min; CPU > 90 % of limit for 5 min with latency breach; p95 > 1,000 ms for 5 min; 5xx > 1 % with at least 3 failures in 5 min |
| WEB host | Available < 1 GiB for 5 min or swapping; CPU > 75 % for 10 min |
| DB host | CPU > 70 % for 10 min; available < 20 %; MariaDB near-limit alert |
| Database | Teka connections ≥ 12 (role limit) or repeated pool timeouts |
| ActuRDC, SportRDC | Down, OOM or 5xx alert coinciding with V2 use |
| Disk | > 80 % |
| Observation | Metrics or collector stale while sessions are active |

**On stop:** (1) V2 writes then reads off; (2) application rollback if V1 is affected; (3) resource rollback (§5) only if resources are implicated; (4) keep the schema and data; (5) record what was seen. No automatic restart of the pilot.

## 8. Approvals still needed

Each is separate: historical monitoring access or export; repeat read-only capture; monitoring additions; code release; migration; Teka resource change; pilot activation; each pilot stage. Name who may stop and roll back without further approval.

Added for a later media batch: installing a new `<sha256 of manifest.json>/` directory into the release media store, and any
production use of the operator publisher (written, not authorized; see `publishing.md` and `ops/apply-rollback.md` §5).

## 9. Release media store across batches (added 2026-12-06, unrun)

- The store (`TEKA_V2_RELEASE_MEDIA_ROOT`) keeps **one immutable directory per approved manifest**; a later batch adds a directory and never edits or removes an earlier one. Earlier approvals keep their digest; no approval row or content pin is rewritten.
- Install the new directory **before** the publication that records it, otherwise the new editions' media return 404. The app reads at most 16 distinct manifests per request.
- Rollback of a batch is by the stop procedure of §7 (V2 writes, then reads, off), not by deleting a directory: an earlier approval whose directory is missing makes its media 404 and makes the next `publish` refuse.
- Operator publishing defaults to local rehearsal; a separate `--production` path is written but never run and needs its own authorization. The publisher's read-only store check, approver key pin and terminal rules are in `publishing.md`. Activation goes through `switches --state read-only`, then (separately approved) `switches --state on`; see `ops/apply-rollback.md` §5.
