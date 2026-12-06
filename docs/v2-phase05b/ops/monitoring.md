# Draft monitoring extension (proposal only)

Nothing was created or changed in Grafana or Better Stack. **No Grafana access, no query was run, and no result below is
measured.** Extend the existing dashboard « OVHcloud Containers » (`/d/ovh-containers`). No new collector, agent,
exporter or dashboard stack.

## 1. What already exists (from the 28–29 Nov records)

- Alloy on WEB and DB; root textfile collector every 30 s (`ovh-container-metrics`).
- Dashboard panels: running, health, CPU % of limit, CPU cores, throttling, memory % of limit, OOM kills, restarts,
  collector file age, plus two panels added 29 Nov.
- 23 custom rules, including the « OVHcloud Containers » group and the host OOM rules.

## 2. Discover names before writing panels

Only these collector names appear in the records: `ovh_container_memory_anon_bytes`,
`ovh_container_memory_limit_hits_total` (label `name`), `ovh_http_requests_5m` and `ovh_http_5xx_5m` (WordPress only).
The slab metric is abbreviated in the record. CPU, throttle, memory-percentage, OOM, restart and health metric names
were **not** supplied. In Explore:

```promql
count by (__name__) ({__name__=~"ovh_.*"})
count by (__name__, name) ({__name__=~"ovh_container_.*", name=~"tootiye-prod-web|footrdc-prod-wp|sportrdc-prod-wp|mariadb-wp"})
```

Reuse the queries of the existing panels for everything they already show; add only a Teka filter or variable.

## 3. Draft panels (row « Teka V2 pilot »)

Label values and units are to be confirmed. "Existing" means copy the current panel and filter it.

| Panel | Draft query | Status |
| --- | --- | --- |
| Memory limit hits | `increase(ovh_container_memory_limit_hits_total{name=~"tootiye-prod-web\|sportrdc-prod-wp\|footrdc-prod-wp"}[10m])` | Name recorded; coverage unverified |
| Non-reclaimable memory | `ovh_container_memory_anon_bytes{name=~"tootiye-prod-web\|footrdc-prod-wp\|sportrdc-prod-wp\|mariadb-wp"}` | Name recorded |
| CPU % of limit, throttling, memory % of limit | existing panels, filtered | Names unknown |
| OOM kills, restarts, health | existing panels | Names unknown |
| Host OOM kills | `increase(node_vmstat_oom_kill{job="integrations/node_exporter"}[10m])` | Used by live rules |
| Host available memory % | `100 * node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes` | Standard node exporter |
| Host CPU busy % | `100 * (1 - avg by (instance) (rate(node_cpu_seconds_total{mode="idle"}[5m])))` | Reference rule |
| CPU pressure | `rate(node_pressure_cpu_waiting_seconds_total[5m])` | Confirm series exists |
| I/O stall | `rate(node_pressure_io_stalled_seconds_total[5m])` | Confirm series exists |
| FootRDC requests and 5xx | `ovh_http_requests_5m`, `ovh_http_5xx_5m` with the FootRDC label | Existing panel |
| Collector age | existing panel | Existing |

Not available from current collection: Teka requests, 5xx and latency; PostgreSQL connections, CPU and query time; PHP
busy workers. Leave these as text panels saying « not collected ». Do not draw empty or invented series.

### 3b. Portable dashboard proposal: import and verification

[ovh-teka-pilot-dashboard.json](ovh-teka-pilot-dashboard.json) is a **local proposal**. It was not imported, no query was
run, and its layout is monitored, not live. Metric names come only from the supplied Alloy config and the container
exporter README (names in §3 marked « unknown » are now taken from that README). It adds no collector and no alert rule.

Import (by an authorized Grafana user; nothing is published from this repo):

1. Dashboards → New → Import → upload the JSON.
2. At the `DS_PROMETHEUS` input, choose the **existing** Grafana Cloud Prometheus datasource. Do not create a datasource.
3. Keep the uid `ovh-teka-pilot` (separate from `/d/ovh-containers`; the existing dashboard is not overwritten).

Windows: default 20 min. For the 7-day baseline pick « Last 7 days » and set the `window` variable to `7d`; both are
configurable. Variables: `server` and `db_server` (existing `server` label), `container` (exact names: footrdc-prod-wp,
acturdc-prod-wp, sportrdc-prod-wp, tootiye-prod-web, ovh-traefik, ovh-cloudflared, mariadb-wp).

Verify after import (record results, do not assume):

- `server` lists the real WEB and DB label values; if the DB host is not selected under `db_server`, pick it manually.
- Each panel returns series for the expected host or container. An empty panel is a finding, not a fix to paper over.
- Confirm `node_pressure_*` and `node_vmstat_oom_kill` exist (Explore); otherwise leave those panels empty and note it.
- CPU % panels hide containers whose limit is 0 (no CPU limit).
- Host panels added from the Phase 05-B draft gaps (existing Alloy `prometheus.exporter.unix` series; **availability not yet verified live**, confirm each in Explore before relying on it):
  - Swap used %: `100 * (1 - node_memory_SwapFree_bytes / (node_memory_SwapTotal_bytes > 0))`. A host with no swap shows **no data by design** (the `> 0` filter drops it); a flat **0** means swap is configured and unused. Both are expected, not faults.
  - Disk I/O latency (average seconds per operation): `rate(node_disk_read_time_seconds_total[5m]) / (rate(node_disk_reads_completed_total[5m]) > 0)` and the write equivalents `node_disk_write_time_seconds_total` / `node_disk_writes_completed_total`. The denominator must be > 0, so idle devices show no data. Alloy sets no diskstats device filter; the exporter's default exclusion applies, so check the `device` values returned.
  - Network throughput: `sum by (server, instance) (rate(node_network_receive_bytes_total{device!="lo"}[5m]))` and `node_network_transmit_bytes_total`. Loopback is excluded in the query; `veth*`, `cali*` and container-id devices are already excluded by the Alloy `netdev` filter.
  - Host CPU busy % (and DB host CPU busy %) now aggregate `by (server, instance)` so the `server` tag is kept and the legend reads `{{server}} {{instance}}`.
- PostgreSQL and Teka latency/error panels are text only: collect or export an existing signal first. Do not add series or duplicate alert rules.

## 4. Manual read-only database check (no exporter)

Run only with approved access, on the DB host, at the start, peak and end of a session:

```sql
BEGIN TRANSACTION READ ONLY;
SELECT now();
SELECT current_setting('max_connections');
SELECT datname, usename, state, count(*) FROM pg_stat_activity
 WHERE backend_type = 'client backend' GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;
SELECT datname, numbackends, blks_hit, blks_read, temp_files, temp_bytes, deadlocks FROM pg_stat_database
 WHERE datname = 'teka_production';
SELECT max(now() - xact_start) FROM pg_stat_activity WHERE datname = 'teka_production' AND state <> 'idle';
ROLLBACK;
```

Query text is deliberately not selected (it can carry personal data). A read-only role may see limited detail.
Counters in `pg_stat_database` are cumulative: compare two readings.

## 5. Alerts

Add no duplicate rule. Existing: CPU saturation (> 90 % of limit, 5 min), throttling (> 50 % and CPU > 60 %, 15 min),
memory pressure (> 90 %, 5 min, not mariadb), unhealthy, not running, restarted, collector stale, host CPU / memory /
disk / OOM, MariaDB near limit, WordPress 5xx. Confirm they still evaluate and e-mail arrives after the Grafana plan
change (no result recorded).

The host OOM rule cannot name the container. For a pilot window, check `oom_kill` per container before and after.

## 6. Better Stack criteria

Keep the existing monitors; « Teka Edu Production » is recorded as HTTPS, every 3 min, 4 regions. Its URL, timeout and
confirmation settings must be read before the pilot. Add no paid check.

- `/api/health` is a liveness check. It does not exercise V2, media or the database, and readiness is private. An Up
  monitor is **not** proof that the pilot works.
- A 3-minute probe can miss slow periods (28 Nov: probes passed while the site was slow).

| Proposed criterion | Action |
| --- | --- |
| Before start: Teka, FootRDC Production, FootRDC App API Up with no open incident for 24 h; heartbeats Up | otherwise do not start |
| Any FootRDC incident during a session | stop V2 (switches off), then investigate |
| Any Teka incident during a session | V2 off; application rollback if V1 is affected |
| Any other site incident coinciding with V2 use | pause and attribute before resuming |
| Backup or snapshot heartbeat missed | pause the pilot |
| FootRDC response time above 1.25 × its pre-pilot value for 10 min | stop; baseline value still to be read |

Manual checks fill the Teka gap: a named person runs one invited-account lesson with audio at the start of each session
and records failures. This is a spot check, not an error rate.

Stop lines for containers and hosts are in [../rollout.md](../rollout.md) §7.

## 7. Baseline still required

At least 14 days including a real FootRDC match peak, with min / p95 / max. Neither the 5 Dec instant nor the 28 Nov
crawler event provides it ([evidence-2026-12-05.md](evidence-2026-12-05.md)).
