# Phase 05-C monitoring observations, 6 December 2026

Grafana Cloud Explore, existing Prometheus datasource, instant evaluation of 14-day lookback, queried read-only. The 14-day dashboard joined OOM export had 371 points at 30-minute cadence, first 2026-11-28T15:38:13Z and last 2026-12-06T08:38:13Z. This proves about 7 days 17 hours of coverage for that exported panel. Its 10-minute increase windows sampled every 30 minutes cannot by themselves exclude intervening events. Separately queried increase of ovh_container_memory_oom_kill_events_total over 14 days at the current instant: FootRDC 0, SportRDC 0, Teka 0 in available samples. Do not confuse delta with the Dec 5 cgroup lifetime counts (Sport 54 OOM events, 17 kills, near-cap peak). Missing prior dates, exact ages, historical PHP worker and PostgreSQL connection series, and Better Stack latency are still distinct gaps. The retained Nov 28 incident is independently dated.

Grafana Explore results, max_over_time(rate(ovh_container_cpu_usage_seconds_total[5m])[14d:2m]) and max_over_time(ovh_container_memory_working_set_bytes[14d])/1048576, with exact container-name filter:

| Service | Peak CPU cores, 5-minute rate | Peak working set MiB |
|---|---:|---:|
| FootRDC | 1.7529 | 776.2539 |
| ActuRDC | 1.3849 | 540.9336 |
| SportRDC | 1.0042 | 547.3828 |
| Teka | 0.0557 | 393 |
| MariaDB (DB host) | 0.6707 | 1531.8516 |

Apply the availability caveat, separate peaks are not simultaneous, current V1 Teka CPU cannot size V2. Sport's observed working set exceeds the proposed 512 MiB cap even without newly recorded OOM kills. Confirm cutover stock and keep allocations as authorized. Grafana home showed existing datasource and 1.46k active series / 1.47k points/min over last 24h. Home showed one unrelated asserts_up alert in Unknown state; application-specific alert evaluation not proven by that tile.

Better Stack session is authenticated but in personal team t637547 whose monitor page says Create your first monitor. Infrastructure project mirror docs/OVHCLOUD_MONITORING_PLAN.md identifies live OVHCloud team t636658 and confirms the personal team was deliberately separated. Owner asked for redacted monitor export from correct team. No dashboard settings changed. ChatGPT online OVHCloud project is behind a separate sign-in in the available in-app browser. Used the maintained local migration_ovhcloud project records and the authorized Grafana/Better Stack screens.

Exact V1 archive attested read-only then exported under the additional user authorization, source low-load preflight in v1-transfer-preflight.txt. See image-archive-proof.json, live-v1-image.txt and local-v1-image.txt for corroborated manifest, config, SHA and Linux/amd64 source.

Second Grafana instant query confirmed 11,164 one-minute samples each for FootRDC, SportRDC and Teka, and 11,163 for MariaDB. This independently corroborates about 7.75 days rather than 14. Active SportRDC cumulative kill counter was 17. Five-minute period-throttled share peaks, sampled at two-minute steps: FootRDC 24.10%, SportRDC 55.72%, Teka 54.94%, MariaDB 0%. Do not interpret a throttled-period ratio as CPU saturation or response latency. Peak host CPU busy WEB 69.96%, DB 70.35%; minimum available memory WEB 4909.59 MiB, DB 1986.77 MiB. These are independent extrema. The read-only attempt to open the exact OVHCloud Better Stack team was redirected to the empty personal team, confirming this session has no monitor/incident access there; use the authorized Grafana and historical incident fallback. No configuration changes.

Authenticated Grafana rule details, 6 Dec: Sustained CPU Throttling was Normal and had evaluated 27 seconds earlier. It requires more than half of periods throttled while usage is above 60% of the CPU limit for 15 minutes. WordPress 5xx Responses displayed four Normal states and evaluated 43 seconds earlier; its pending period is five minutes, and the rule excludes wp-login.php, xmlrpc.php and Traefik 429s. These affirm current evaluations only, not historical uptime, notification delivery or Teka response times.
