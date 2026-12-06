# Teka V2 Phase 05-B: shared WEB capacity audit

Primary report, 2026-12-05, **updated with sanitized, read-only production captures of 2026-12-05 19:34–19:36 UTC** (§3). The captures are instants plus cumulative cgroup counters. **No historical time series was obtained**: Grafana showed loading or sign-in only. No load test and no infrastructure change.

## 1. Verdict

| Question | Answer |
| --- | --- |
| Adopt Foot 2.5/1024, Actu 1.5/640, Sport 0.5/512, Teka 1.25/736? | **No** |
| Reduce any current RAM or CPU ceiling? | **No. No evidence supports it** |
| Sport 1.0/736 → 0.5/512 | **Contradicted for memory.** Its cgroup peaked at about 737 MiB and records 54 `oom` events and 17 `oom_kill` |
| Does Teka V1 fit 512 MiB today? | Yes so far in this cgroup: peak 414.5 MiB (81 %), no limit hit, no OOM |
| Teka memory above 512 MiB for V2? | **Likely beyond very light use** (local measurement). 736 MiB is a test candidate, not a proven size |
| Teka CPU above 0.75 | **Unproven.** 37.9 % of periods throttled, with no latency evidence |
| Must Sport be reduced to fund Teka? | **No.** The WEB host had about 5,440 MiB available at the capture |
| Production change now | **None** |

Priority applied (owner, Phase 05-B): **FootRDC > Teka > ActuRDC > SportRDC.** It supersedes the 17 Oct policy order (Foot > Actu > Sport > Teka). Priority alone is not a reason to take capacity from a lower rank.

## 2. Evidence and its standing

| Source | Date | Standing |
| --- | --- | --- |
| Phase 05-B authorization | current | **Active** rules |
| `live-web.txt`, `live-db.txt` | 5 Dec 19:34 UTC | **Verified production instant**: host, `docker stats`, container settings |
| `live-detail-web.txt`, `live-detail-db.txt` | 5 Dec 19:36 UTC | **Verified production**: cgroup counters, units, active Teka compose |
| `OVHCLOUD_RESOURCE_ALLOCATION_POLICY.md` | 17 Oct | **Historical.** Pre-migration, assumes a 2 vCPU / 4 GiB target. Its method (peak + margin, hard ceilings counted) is still useful. Its bands and order are not |
| `OVHCLOUD_MIGRATION_STATUS.md` | to 29 Nov | Top sections are the latest record. Everything under the later rule is history |
| Deployment handoff | 18 Nov | Verified that day. Its Teka facts (384 MiB, 0.5 CPU) describe the older release |
| `RESILIENCE_REMEDIATION.md` | 28–29 Nov | Latest record of workers, collector and alerts |
| `alert-rules.md` | 17–18 Nov | Host rules and dated baselines. Its count of 14 is superseded by 23 custom rules (29 Nov) |
| `containers.web.conf`, `containers.db.conf` | undated | Collector lists. Installed copies not verified |
| `deploy/ovh/compose.production.yaml` | repository | Teka 512 MiB, 0.75 CPU; matches the live values |
| `../v2-phase05/promotion-plan.md` §2 | 3 Dec | Production receipt: `17d3b785` |
| `../v2-phase05/evidence/capacity-results-final.json` | 5 Dec | Local macOS measurement, not the VPS |

## 3. Live production evidence (5 Dec 2026, 19:34–19:36 UTC)

### 3.1 Hosts (instant)

| | WEB | DB (separate host, shared with MariaDB) |
| --- | --- | --- |
| vCPU | 4 | 2 |
| Memory total / available, MiB | 7,746 / 5,440 (70 %) | 3,815 / 2,116 (55 %) |
| Swap | none | none |
| Load 1 / 5 / 15 min | 0.66 / 0.84 / 0.89 | 0.69 / 0.55 / 0.44 |
| Root disk used | 53 % | 30 % |
| CPU pressure `some` avg300 | 3.33 | 2.78 |
| Memory pressure `some` avg300 | 0 | 0 |
| I/O pressure `some` avg300 | 0 | 0.15 |

### 3.2 Settings

| Container | CPU ceiling | Shares → cgroup weight | Memory MiB | Restarts | Compose |
| --- | --- | --- | --- | --- | --- |
| footrdc-prod-wp | 2.50 | 2048 → 174 | 1024 | 0 | active, file values match |
| tootiye-prod-web | 0.75 | default → 100 | 512 | 0 | active `kit-teka`, values match; `pids_limit` 256 |
| acturdc-prod-wp | 1.50 | 768 → 80 | 640 | 0 | active, file values match |
| sportrdc-prod-wp | 1.00 | 512 → 59 | 736 | 0 | active, file values match |
| ovh-cloudflared | 0.50 | default → 100 | 128 | 0 | not captured |
| ovh-traefik | none | default → 100 | none | 0 | not captured |
| mariadb-wp (DB) | none | default | 1,536 | **3** (dates unknown) | not captured |

The weights are derived from the shares, not read from the host. The older Teka kit (0.5 CPU, 384 MiB, `pids_limit` 128) is **dormant**; it is not the live configuration.

### 3.3 Memory and OOM

`stats` is the `docker stats` instant. `current` and `peak` are cgroup values and include page cache, so the two accountings differ. `peak` and the event counts cover the life of the current cgroup, whose start was not captured.

| Container | Limit MiB | `stats` MiB | `current` MiB | `peak` MiB | peak / limit | `max` hits | `oom` / `oom_kill` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| tootiye-prod-web | 512 | 355.1 | 356.7 | 414.5 | 81 % | 0 | 0 / 0 |
| footrdc-prod-wp | 1024 | 447.3 | 634.5 | 1,028.5 | 100 % | 143,378 | 0 / 0 |
| acturdc-prod-wp | 640 | 350.6 | 486.9 | 640.8 | 100 % | 87,417 | 0 / 0 |
| **sportrdc-prod-wp** | 736 | 301.9 | 457.4 | **737.0** | 100 % | 55,901 | **54 / 17** |
| ovh-cloudflared | 128 | 44.2 | 64.0 | 128.3 | 100 % | 65 | 0 / 0 |
| ovh-traefik | none | 59.0 | 202.7 | 384.4 | n/a | 0 | 0 / 0 |
| mariadb-wp | 1,536 | 1,507 (1.472 GiB) | 1,509.8 | 1,536.0 | 100 % | 2,039 | 0 / 0 |

```text
          lifetime peak, % of limit    stats instant, % of limit    (# = 5 %)
teka      ################       81    ##############         69
foot      ####################  100    #########              44
actu      ####################  100    ###########            55
sport     ####################  100    ########               41    17 OOM kills
mariadb   ####################  100    ####################   98
```

- **A low instant does not show headroom.** Sport read 41 % while its counters record kills.
- A peak at the limit with `max` hits may be reclaimable cache. It is not by itself a fault, and it is not spare capacity.
- Sport's kills are **undated**. They may include kills from before the 18 Nov increase. Two dated readings of `memory.events` are needed.
- Sport's `inspect` also reports `oom=true`; health is healthy.
- MariaDB at 98 % is an instant. The 29 Nov review found 962 MiB process memory and about 620 MiB reclaimable cache; today's capture does not split them.

### 3.4 CPU

| Container | `stats` instant, % of one core | Periods | Throttled periods |
| --- | --- | --- | --- |
| tootiye-prod-web | 0.00 | 524,537 | 37.9 % |
| footrdc-prod-wp | 42.27 | 17,203,151 | 9.8 % |
| acturdc-prod-wp | 24.89 | 13,062,735 | 19.6 % |
| sportrdc-prod-wp | 0.00 | 6,344,594 | 8.8 % |
| ovh-cloudflared | 0.58 | 22,717,903 | under 0.01 % |
| mariadb-wp | 20.32 | no quota | n/a |

Throttle ratios are lifetime averages. They give no peak, no timing and no latency effect.

### 3.5 Services and telemetry

- Native PostgreSQL 17 (`postgresql@17-main`, DB host): active, **about 69 MiB** `MemoryCurrent`, no restart. PostgreSQL 18 is inactive. CPU, connections and query times were not captured.
- Alloy is active on both hosts (one restart each): about 224 MiB WEB, 159 MiB DB.
- Alloy remote-write failed samples: 0 on both; retried 3,439 WEB, 98 DB. This indicates samples leave the hosts. **It does not show that history can be queried.**

Not captured: worker settings and busy workers (the `php-fpm-processes 0` lines are not a worker measurement), latency, 5xx, database connections.

### 3.6 Earlier dated snapshots (not today's state)

| Date | Reading |
| --- | --- |
| 17 Nov | WEB CPU 15–25 % normal, 50 % during the outage; memory available 76 % |
| 18 Nov | DB CPU 11–18 % normal, 24 % day peak; available 2.2–2.3 GiB |
| 28 Nov | FootRDC 15–43 % of 2.5 CPU just after the change; Teka throttled 42–48 % of periods at 3 % CPU |
| 29 Nov | MariaDB non-reclaimable memory 60 % of limit |

Workers and pools as recorded, not re-verified: FootRDC 14 (guard 10), ActuRDC 6 (guard 4), SportRDC 6 (guard 4), Teka pool 8, role limit 12, database limit 16.

## 4. CPU ceilings and contention

Ceilings are limits, not reservations; the current values are verified (§3.2). Non-current rows below are comparisons, not proposals. Traefik is uncapped, so the true sum is unbounded; the figures cover the capped containers.

| Scenario | Apps | + cloudflared 0.5 | Ratio to 4 vCPU |
| --- | --- | --- | --- |
| Current: 2.5 + 1.5 + 1.0 + 0.75 | 5.75 | 6.25 | **1.56×** |
| Hypothesis: 2.5 + 1.5 + 0.5 + 1.25 | 5.75 | 6.25 | **1.56×** |
| Teka 1.25, Sport kept at 1.0 | 6.25 | 6.75 | **1.69×** |
| Teka 1.0, Sport kept at 1.0 | 6.00 | 6.50 | **1.63×** |

**Equal sums do not mean equal effect.** Model of the four applications all saturated, other work ignored, CPU divided by weight with ceilings applied:

| Allocation (Foot / Teka / Actu / Sport ceilings) | Foot | Teka | Actu | Sport |
| --- | --- | --- | --- | --- |
| Current 2.5 / 0.75 / 1.5 / 1.0 | 1.81 | 0.75 | 0.83 | 0.61 |
| Hypothesis 2.5 / 1.25 / 1.5 / 0.5 | 1.72 | 0.99 | 0.79 | 0.50 |
| 2.5 / 1.25 / 1.5 / 1.0 (Sport kept) | 1.69 | 0.97 | 0.77 | 0.57 |
| 2.5 / 1.0 / 1.5 / 1.0 | 1.69 | 0.97 | 0.77 | 0.57 |

- **Raising Teka's ceiling lowers FootRDC's contended share by about 0.1 core** (about 5–7 %), with its configuration untouched. ActuRDC loses about 0.04–0.06.
- With proxies also saturated (weight 100 each, cloudflared capped at 0.5), the current configuration gives Foot about 1.19 and Teka 0.68. Teka's ceiling then does not bind.
- This is arithmetic, not a measurement. It treats containers as siblings and ignores host services in other cgroups.
- FootRDC saturated 1.5 CPU in the 17 and 28 Nov crawls, which is why "unchanged limit" is not sufficient proof of "not penalized".

**Shares:** current weights already follow the priority (174 > 100 > 80 > 59). No share change is proposed.

## 5. Memory envelope

WEB at the capture: 7,746 MiB total, 5,440 available, so about 2,306 in use.

| Quantity | MiB |
| --- | --- |
| Application limits now (1024 + 512 + 640 + 736) | 2,912 |
| Unused room under the five capped containers' limits (limit − `current`) | about 1,040 |
| Same with Teka at 736 | about 1,264 |
| Available left if all of that were used at once | about 4,180 |

- Host memory does not block a Teka increase **at this instant**.
- This excludes growth of Traefik, host services, staging and page cache needs, and it is not a minimum over time.
- The DB host is the tighter one: 3,815 MiB, 2 vCPU, no swap, about 2,116 MiB available, MariaDB at 1.472 of 1.5 GiB.

## 6. What the Teka measurement shows

Instrumented local run, one synthetic household, 12–13 s stages, zero errors, no resource limits, local pool 10 (production 8), read-only, 250 ms pause between visits.

| Loops | Visits | req/s | p95 ms | page p95 ms | App CPU, cores | App RSS MiB | Database backend CPU-s (approx) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 20 | 40.8 | 106.8 | 85.6 | 0.28 | 333 | 11.0 |
| 10 | 116 | 230.2 | 232.1 | 265.6 | 1.09 | 608 | 58.9 |
| 25 | 124 | 249.6 | 631.6 | 830.4 | 1.16 | 637 | 67.6 |
| 50 | 113 | 230.0 | 1469.8 | 2084.6 | 1.13 | 636 | 66.6 |

The earlier 5 Dec run reported up to 640 MiB and 1.19 cores.

- Throughput stops rising near 10 loops. More loops only add latency.
- A **loop** is not a child, a household or a registered user. The 50 registered-user target says nothing about concurrency.
- Live V1 Teka peaked at 414.5 MiB of 512 (§3.3). It does not measure V2.
- Summed RSS can double-count and is not cgroup working set. 736 MiB would leave about 96 MiB (13 %) over the 640 MiB peak.
- No measurement exists at 5 loops, under a 512 or 736 MiB cgroup, under a CPU quota, with writes, or with several households.
- **Database CPU is the larger shared-host concern.** 58.9 CPU-seconds in 12.4 s is about 4.7 local cores at 10 loops, roughly 0.5 CPU-second per cold visit. Local cores differ from VPS vCPUs, but the DB VPS has 2 and also serves FootRDC's MariaDB. A pool of 8 limits connections, not CPU cost per query. Optimize entitlement and repeated queries first, as the authorization requires.
- Throttle ratio alone is not evidence of insufficient CPU (28 Nov: 42–48 % of periods at 3 % CPU).

**Required before sizing (local or disposable, never production):** linux/amd64 production image with `--memory` equal to `--memory-swap`; cells {512, 736 MiB} × {0.75, 1.0, 1.25 CPU}; 1, 5, 10 children with think time and writes, then higher; several households; at least 30 minutes for retention; record cgroup peak, OOM events, throttled time, latency, database CPU and connections; before and after optimization.

## 7. SportRDC: keep 1.0 CPU, 736 MiB

**No reduction is proposed.** The current cgroup reached its limit and records 17 OOM kills. 512 MiB is about 225 MiB below that peak. Nothing supports 0.5 CPU either: only a lifetime throttle ratio (8.8 %) and one idle instant exist.

Known: publications paused about a year (owner); a theme redesign was released (2 Nov record); a crawler sent 1,470 requests in one hour on 27 Nov; page cache and guard added 28–29 Nov, effect not measured.

Needed before a reduction could even be discussed: dated OOM history; working set, anonymous memory and CPU peaks over at least 14 days including weekly jobs, scans, cron, updates and backup; busy workers. No target values are set here.

A Sport increase is not proposed either. If `oom_kill` rises above 17 in a later reading of the same cgroup, treat it as an open Sport fault and review it on its own.

## 8. Monitoring

Extend what exists: Alloy, the 30 s textfile collector, 23 custom rules (29 Nov), dashboards `ovh-containers` and the two VPS ones, Better Stack. Install no second agent or collector.

### 8.1 Desired time-series export (not obtained)

At least 14 days including a FootRDC peak, UTC, with min, p95 and max; sanitized, no personal data.

| Scope | Series |
| --- | --- |
| Both hosts | CPU busy, available memory, CPU / memory / I/O pressure, disk free, OOM kill increase |
| Each container | CPU cores, throttled ratio, working set, non-reclaimable memory, limit, OOM kills, restarts, health |
| FootRDC, Teka | p95 latency, 5xx, request rate |
| DB | MariaDB and PostgreSQL 17 CPU and memory; connections by state |
| Monitoring | Rule states and firing history; collector age; Better Stack history |

Gaps in the recorded setup: no Teka 5xx, no p95, no PostgreSQL metrics, no Traefik access log. Whether they remain is unverified.

### 8.2 Minimum validation if no export is possible

1. Sign in to Grafana; confirm data older than 24 hours is queryable and note the retention.
2. Confirm rules still evaluate and one test email arrives (the 2 Dec check has no recorded result; 511 plugin rules against a 500 free limit).
3. Repeat the §3 capture at a FootRDC peak and again 7 days later; compare `oom`, `oom_kill`, `max` and throttle counters as differences.
4. Record each container's start time with the counters.
5. Time a few FootRDC and Teka requests by hand at the peak. This is a spot check, not p95.

Items 3–5 do not replace history.

### 8.3 Existing alert thresholds (from the records, live state unverified)

| Rule | Condition |
| --- | --- |
| Host CPU | > 85 % for 15 min |
| Host available memory | < 10 % WEB, < 15 % DB, for 10 min |
| Root disk free | < 20 % for 30 min |
| Disk I/O busy | > 90 % for 15 min |
| OOM kill | any increase in 10 min |
| Container throttling | > 50 % of periods and CPU > 60 % of limit, 15 min |
| Container memory | working set > 90 % of limit, 5 min (not `mariadb-wp`) |
| MariaDB | non-reclaimable > 85 % of limit, 15 min |
| WordPress 5xx | > 25 in 5 min, for 5 min |

**FootRDC peak baseline: still not available.**

## 9. Evidence status

| # | Item | Status after the 5 Dec capture |
| --- | --- | --- |
| E1 | Limits, shares, swap, restarts | **Obtained** (§3.2) |
| E2 | Compose matches live | **Obtained** for the four applications' resource values; cloudflared and Traefik not captured |
| E3 | Installed worker settings | Missing |
| E4 | Host memory, CPU, PSI over 14 days | Instant only |
| E5 | FootRDC peak CPU, memory, p95, 5xx | Missing; lifetime cgroup peak only |
| E6 | Sport history | Partial: lifetime peak and OOM counts, undated |
| E7 | Teka working set, CPU, throttling | Partial: instant and lifetime counters |
| E8 | PostgreSQL and MariaDB | Partial: memory, MariaDB instant CPU; no connections or I/O attribution |
| E9 | Grafana rules and history, Better Stack | Missing |
| E10 | Disk | **Obtained**: WEB 53 %, DB 30 % |

## 10. Recommendation

1. Change nothing in production now.
2. Reduce no RAM or CPU ceiling. Keep Foot, Actu, Sport and Teka as live.
3. Obtain §8.1, or at least complete §8.2. Date Sport's OOM kills and MariaDB's three restarts.
4. Reduce Teka database CPU and memory in code, then run the constrained matrix in §6.
5. If the V2 pilot needs more memory, the conditional candidate is **Teka 736 MiB, CPU unchanged at 0.75, all others unchanged**.
6. Consider more Teka CPU only if the constrained test misses the latency target; try 1.0 before 1.25 and accept the FootRDC effect in §4 explicitly.

Conditional patch, rollback and pilot gate: [rollout.md](rollout.md).
