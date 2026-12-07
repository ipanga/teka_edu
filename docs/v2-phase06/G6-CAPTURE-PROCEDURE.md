# G6 — 14-day monitoring capture procedure (read-only), prepared 2026-12-07

Not executed: the 14-day window cannot exist before **2026-12-12T15:40Z** (Grafana series start 2026-11-28T15:38Z).
Run it in a session where the owner has the Grafana Cloud UI open (Explore, existing Prometheus datasource). No
dashboard, alert, datasource, VPS or allocation change; no new monitoring service. FootRDC stays the priority service.

## Preconditions
1. Current time ≥ 2026-12-12T15:40Z (UTC). Earlier: stop, record "window not yet available".
2. Check the series still starts on 2026-11-28 (retention). If the start moved later, record the actual coverage; do
   not back-fill or extrapolate.

## Queries (instant evaluation, same exact container-name filters as 2026-12-06)
| # | Purpose | Query |
| --- | --- | --- |
| Q1 | Coverage (one-minute samples per container; 14 d ≈ 20 160) | `count_over_time(ovh_container_memory_working_set_bytes{name=~"<FootRDC>|<SportRDC>|<Teka>|<MariaDB>"}[14d])` |
| Q2 | OOM events over 14 d | `increase(ovh_container_memory_oom_kill_events_total[14d])` |
| Q3 | Peak CPU (5-min rate) | `max_over_time(rate(ovh_container_cpu_usage_seconds_total[5m])[14d:2m])` |
| Q4 | Peak working set MiB | `max_over_time(ovh_container_memory_working_set_bytes[14d]) / 1048576` |
| Q5 | Throttled-period share peak | as on 2026-12-06 (period-throttled ratio, 5-min, 2-min step) |
| Q6 | Host CPU busy peak / min available memory (WEB, DB) | as on 2026-12-06 |
| Q7 | Alert rules state | Sustained CPU Throttling, WordPress 5xx: state + last evaluation (UI) |

Better Stack: only if the owner supplies the redacted OVHCloud-team export (this session reaches only the empty
personal team).

## Record
New file `docs/v2-phase05c/evidence/monitoring-observed-2026-12-12.md` (never edit earlier evidence): timestamp UTC,
each query verbatim, results table, sample counts, gaps. Then G6 verdict proposal:
- **COMPLETE** only if Q1 ≥ ~20 000 samples for FootRDC, SportRDC, Teka and MariaDB and no unexplained gap;
- otherwise **PARTIAL** with the measured days.
SportRDC reallocation is proposed only if Q2/Q4 measurements show it is necessary and safe; FootRDC is never reduced.
The owner reviews and closes G6; no agent closes it.
