# Phase 09-A.1: R51 shared-host capacity assessment (method, what is known now, what waits for R50)

OPS stream, 2026-12-11.
- Desk assessment from recorded evidence only. There was no access to Grafana, Better Stack, the OVH hosts or
  production, and no allocation was changed.
- **No production measurement was made for this document.** Every production figure quoted below comes from earlier
  owner-authorized read-only observations, cited with its source. Every V2 figure is local and was measured on fictional
  data.
- R51 is the owner's decision. This file and the tool give a proposal only.

## 1. Inputs already decided (not re-opened here)

| Decision | Value | Source |
|---|---|---|
| Allocations | Teka 0.75 vCPU / 512 MiB; FootRDC 2.50 / 1024 (highest priority); ActuRDC 1.50 / 640; SportRDC 1.00 / 736 (not reduced); no additional infrastructure cost | `docs/DECISIONS.md` 2026-12-06 « Infrastructure unchanged »; `docs/v2-phase07d/CAPACITY-NOTE.md` |
| FootRDC | priority, **never a donor** | same; RELEASE-GATES R51 |
| Teka memory stop line | 435 MiB (85 % of 512) | `docs/v2-phase05c/CAPACITY-DECISION.md` §1; `STAGED-ROLLOUT.md` |
| Teka memory trigger | cgroup peak above 435 MiB, a limit hit that coincides with a latency rise, or any `oom_kill` → candidate 736 MiB, CPU unchanged, rerun + owner decision | CAPACITY-DECISION §1 |
| Teka CPU trigger | p95 gate failure at 10 children with throttled periods above 30 % and memory under 60 % → candidate CPU 1.0, memory unchanged, owner decision | CAPACITY-DECISION §1 |
| SportRDC as a CPU source | 1.00 → 0.85 vCPU, CPU only, reversible. Only if necessary **and** over 14 days: no new `oom`/`oom_kill`, memory peak < 70 % of 736 MiB (515.2 MiB), throttling < 30 %. Rollback: any `oom_kill` or user-visible error → 1.00 | CAPACITY-NOTE; RELEASE-GATES R51 |
| Shared-host stop line | any `oom_kill` increase on Teka, FootRDC, SportRDC or MariaDB | `STAGED-ROLLOUT.md` monitoring |

## 2. Pilot load estimate for 1 / 3 / 5 households (local evidence only)

Basis: `docs/v2-phase05c/CAPACITY-DECISION.md` §5.5, the B4 closure run of 2026-12-06. Conditions:
- local Docker, arm64, cell 0.75 vCPU / 512 MiB, swap off;
- fictional households;
- real progress writes through the UI, seeded think times, 20 minutes sustained per size.

**Assumption:** at most 3 children per household, one per grade. No per-household child limit was found in the pilot
documents. The estimate also assumes every child plays at the same time, which is a worst case.

| Stage | Households | Children (max) | Closest measured cell | Measured there (local) | Reading |
|---|---|---|---|---|---|
| 1 | 1 | 3 | 5 simultaneous children | cgroup peak 194.9 MiB (38 %), CPU 0.06 cores avg, throttled 8.9 %, p95 write 148 ms, page 130 ms, 0 OOM, 0 errors | covered by a heavier measured cell |
| 2 | 3 | 9 | 10 simultaneous children | 210.2 MiB (41 %), 0.10 cores avg, throttled 11.4 %, p95 write 196 ms, page 191 ms, 0 OOM, 0 errors | covered by a heavier measured cell |
| 3 | 5 | 15 | none (above 10) | — | **not measured, not extrapolated**. Re-assess before stage 3 from the stage 1–2 production observations |

V2 increment used by the tool: about **63 MiB** idle → peak at 10 children (CAPACITY-DECISION §2 item 5), and about
**0.06 / 0.10 cores** average at 5 / 10 children. This is arithmetic from local runs:
- heaps do not simply add;
- the local container started cold (about 155 MiB), while production V1 does not;
- the runs used arm64, local disk, no TLS / Traefik / Cloudflare, and no V1 co-traffic;
- database CPU on the shared DB VPS was never measured.

## 3. What can be concluded now (from existing evidence)

Production figures below are from the owner-authorized read-only observation of 2026-12-06
(`docs/v2-phase05c/CAPACITY-DECISION.md` §6.0). They cover about 7.75 days, not 14.

1. **CPU is not the binding constraint for the pilot, on current evidence.**
   - Teka V1's peak 5-minute CPU was 0.056 cores.
   - V1 peak + 0.10 (local V2 at 10 children) ≈ 0.16 of the 0.75 cap.
   - So nothing on current evidence makes taking CPU from SportRDC necessary. The SportRDC criterion is therefore
     **not reached**: no SportRDC change.
   - Also, SportRDC's observed working-set peak of 547 MiB is above the 515.2 MiB safety bound, and its throttled share
     peaked at 55.7 % (bound 30 %). On these figures **a SportRDC reduction would also not be safe**.
2. **Memory is the number to watch.**
   - Observed Teka V1 working-set peaks: 393 MiB (Grafana, 2026-12-06 window) and 414.5 MiB (instant, 2026-12-05).
   - Adding the local V2 increment gives **456 to 478 MiB**, above the 435 MiB stop line, as arithmetic.
   - With the 5-child increment instead (about 40 MiB: 194.9 MiB peak against about 155 MiB at rest), stage 1 gives
     393 + 40 ≈ 433 MiB: just under the line.
   - Working set includes some reclaimable page cache. The anonymous (non-reclaimable) share of V1 memory is **unknown**,
     and it is the single most useful missing number (CAPACITY-DECISION §6.2).
   - Reading: **stage 1 at 512 MiB is defensible with the 435 MiB stop line active.** Before stage 2 or 3, a 736 MiB
     memory candidate may be needed. That would be an owner authorization (AUTH-CAPACITY-TEKA-MEM).
   - The memory would come from the WEB host's free memory: the minimum available observed was 4,909 MiB of 7,746, and
     the memory ceilings sum to about 3,040 MiB. It would not come from FootRDC or SportRDC, and costs nothing extra.
3. **FootRDC:** peak 1.75 cores of 2.50 and 776 MiB of 1024 (76 %). No `oom_kill` increase was seen in the available
   samples. Nothing here asks anything of FootRDC.
4. **Coverage limits:**
   - no 14-day series exists yet;
   - no FootRDC match-day peak was identified;
   - Teka latency and request rate are not collected;
   - the PostgreSQL CPU on the DB VPS has no collector.

**Proposal now (pre-R50):** keep every allocation. Stage 1 is acceptable at 0.75 / 512, subject to R50. R51 itself
stays open until the 14-day record exists.

## 4. What must wait for R50 (not before 2026-12-12T15:40:00Z)

- A 14-day, gap-free record (`teka_r50_capture.py capture` → `verify-record` → `acceptable: true`, proposal
  `COMPLETE`), with these inputs:
  - Teka, FootRDC, SportRDC and MariaDB peaks;
  - the `oom_kill` increase per container over the full window;
  - Q6 anonymous memory. It is optional in the R50 catalog, but **the owner should export it**: it decides point 2
    above;
  - **a throttled-share export**. It is not in the R50 catalog. Without it the SportRDC CPU criterion is « not
    evaluable », and the answer stays « no SportRDC change ».
- **Retention risk:** if the Grafana plan keeps 14 days, an export at about 2026-12-12T15:40Z sits on the retention
  edge. Export promptly; a late start of the series makes the record PARTIAL, and nothing is filled in.
- R51 is decided by the owner after reading the R50 record and the tool's proposal.

## 5. Tool: `deploy/ovh/monitoring/teka_r51_assess.py`

```sh
python3 -I deploy/ovh/monitoring/teka_r51_assess.py assess RECORD.json --input-dir EXPORT_DIR [--throttle THROTTLE.json] [--out R51.json]
```

How it works:
- It first verifies the record with `teka_r50_capture.verify_record`:
  - no edited field;
  - inputs unchanged;
  - a 14-day window;
  - not a test record.

  An unacceptable record → exit 1. A refusal → exit 3.
- It extracts per container: the Q2 `oom_kill` observed increase, the Q3 peak cores, the Q4 peak MiB, and the Q6 peak
  anon.
- It applies §1 and gives one proposal, in this priority order:
  1. `INCONCLUSIVE_PARTIAL_KEEP_ALLOCATIONS`: the record is PARTIAL.
  2. `HOLD_INVESTIGATE_KEEP_ALLOCATIONS`: one of these holds:
     - an `oom_kill` increase on any container;
     - Teka over 435 MiB;
     - FootRDC memory over 85 % of 1024 MiB. This ratio is a watch level proposed by this tool, **not** a decided
       threshold;
     - a missing series.
  3. `CHANGE_CANDIDATE_FOR_OWNER`: projected Teka headroom at risk, or a SportRDC CPU step that is necessary and safe.
  4. `KEEP_ALLOCATIONS`.
- SportRDC is evaluated only when Teka shows a CPU need. A memory need never draws on SportRDC, and FootRDC is always
  `donor: false`.
- Test mode (`TEKA_R51_TEST=1` + `--allow-test-record`) is for synthetic fixtures. It stamps `testMode: true` and
  `productionMeasurement: false`.

Tests: `python3 -I deploy/ovh/monitoring/tests/test_r51_assess.py` → **11 OK** on synthetic fixtures. The test covers:
- a quiet window, and a lifetime counter without increase;
- an `oom_kill` increase;
- Teka headroom, and Teka over the stop line;
- a CPU need without throttling data, with SportRDC safe, and with SportRDC unsafe;
- FootRDC high memory;
- a partial window;
- refusals: no input dir, test record outside test mode, a test record on the production path, throttle out of range,
  not an R50 record.

The R50 suite still passes: 11 OK. Log: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/ops/r51-unit-tests.log`.

Synthetic demonstration, with no production data:
- A record shaped on the 2026-12-06 observed peaks, held constant over 14 synthetic days, gives
  `CHANGE_CANDIDATE_FOR_OWNER` with the single finding `TEKA_MEMORY_HEADROOM` (projected 456 MiB) and SportRDC « not
  necessary ».
- File: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/ops/r51-synthetic/assessment-synthetic-observed-shape.json`.
- This is a demonstration of the logic, not an R51 result.

Self-check only. The tool and its tests have not been reviewed by a fresh-context session.
