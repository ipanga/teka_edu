# Phase 07-D: capacity note (SportRDC and Teka Edu), 2026-12-09

Desk evaluation from recorded evidence only. **No VPS, Grafana or Better Stack access and no change in this phase.**
Allocations stay as recorded in `docs/DECISIONS.md` (2026-12-06): FootRDC 2.50 vCPU / 1024 MiB (priority), Teka Edu
0.75 / 512 MiB, ActuRDC 1.50 / 640 MiB, SportRDC 1.00 / 736 MiB.

## Question (owner order §10)
If Teka Edu needs more capacity, could SportRDC give some, since its publishing is paused?

## What the evidence says
- **Teka Edu needs nothing more today.** Optimized build at 0.75 / 512: cgroup peak 218 MiB (43 %) at 10 read-only active
  children, no OOM (`docs/v2-phase05c/CAPACITY-DECISION.md` §1). The pre-registered upgrade triggers there still apply.
- **SportRDC memory cannot safely shrink on current evidence.** Its cgroup recorded 54 `oom` and 17 `oom_kill` events at
  736 MiB (lifetime counters read on 2026-12-05) and a near-cap peak; the 14-day increase was 0 in the ≈ 7.75 days then
  available (`docs/v2-phase05c/evidence/monitoring-observed.md`). Paused publishing removes editorial writes, not
  public reads, bots or WordPress cron, which drive PHP worker memory.
- **SportRDC CPU** throttled-period share peaked at 55.7 % (same source). That is not saturation, but it does not show
  spare CPU either.

## Recommendation
No change now. Re-evaluate with the G6 window (not before **2026-12-12 15:40 UTC**, verified, never assumed): if over
14 days SportRDC shows no new `oom`/`oom_kill`, memory peak below 70 % of 736 MiB and throttling below 30 %, a
**reversible** CPU-only step (1.00 → 0.85 vCPU) would be the first candidate, memory unchanged, with a rollback rule
(any `oom_kill` or user-visible error → restore). Any change needs the owner's separate authorization. FootRDC is never
a donor.
