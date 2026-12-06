# Teka Edu V2 Phase 05-B readiness

**PASS WITH BLOCKERS — 6 December 2026, Lubumbashi.** The worktree contains the canonical pilot candidate and corrected September evaluation editions. Production promotion and activation remain at the authorization gate.

Accepted parent `ff270a28824e18f96c2a31a5f8709b9777da9f8d`, branch `codex/v2-phase05b`. The original Phase 01 stylesheet and accepted September source files are byte-identical. All changes and rehearsals were isolated from the deployed service.

## Application and release controls

- The application has a default-closed canonical release path, a sealed database purpose check, two database switches for reads and progress, and invitations limited to five households. It keeps V1 profiles and history. Scoped media grants are checked per request. Historical editions retain their exact manifest approval and content digest.
- The household clock uses DRC civil dates in Kinshasa or Lubumbashi. The versioned calendar handles weekends, statutory holidays, configurable vacations and the academic-year boundary. Late enrollment can offer catch-up separately from current-day progression. Past work remains visible after grade changes, and a missing published daily edition directs the child to available revision. The profile uses the statutory days and observance rule from the ordinance and the September-to-July school-year settings. [DRC ordinance 23-042](https://natlex.ilo.org/dyn/natlex2/natlex2/files/download/118102/COD-118102.pdf) · [Signed school calendar](https://edu-nc.gouv.cd/docs/1784539953_CALENDRIER%20SCOLAIRE%202026%20%E2%80%93%202027%20F-2_copy.pdf)
- The operator validates exact content and media digests against a pinned approval key. The signed calendar command imports and publishes in one transaction. Activation uses a separate signed decision and requires read-only before write access, one to five admitted households, a published calendar, canonical approved editions and their exact media manifests. Offline guard tests passed. Authenticated TLS rehearsal and installation of the Compose overlay and one-shot operator command remain predeployment gates. The proposed overlay defaults to closed. [Application](application.md) · [Publishing](publishing.md) · [Rollout](rollout.md) · [Production changes and rollback](ops/apply-rollback.md)

## September and media

- The builder produced 22 immutable, fully pinned evaluation editions. It addressed reused answers, MS 22's single-cue distractors, GS 16 order cueing, MS 10 agreement, MS 04 narration and illustration, and GS 10 ambiguity. Eleven adult-led lesson plans remain identifiable, with audio support and digital interactions where appropriate. The physical or observational work remains adult-led.
- For the local rehearsal, exact prior wording and pins were required before appending. Two accepted Sept 3 routes already had restored-art runtime version 2, so the corrected local edition is version 3 there. The localized authoring revision stays v2. A dry run rolled back first, then the isolated seed preserved all earlier attempts, editions, approval rows and history digests. Fresh fictional profiles enabled replay testing without altering the earlier open runs.
- The package adds six images and 46 synthesized evaluation recordings, 52 exact hashes in all. The images were generated with the built-in image tool and checked visually against the briefs; some came from approved illustrations used as style or composition references. The new WAVs are mono 22.05 kHz PCM and matched their supplied French transcripts and file pins. Educator review, French listening and voice and art clearance remain open. See the known listening prompt near GS 25 and picture QA notes in the educator handoff. [Educator and media handoff](lessons.md) · [Illustration contact sheet](evidence/art-qa.png)
- The 44 legacy MP3s now map by exact hash to the Phase 03 provenance archive, including the Hi-Fi SIWIS voice, encoder and master hash. Together with the 909 September audio hashes, this resolves the known synthesis provenance for the 953 baseline runtime recordings. Release rights remain open. Previously recorded owner decisions were carried over by exact digest. The gallery found one exact prior acceptance in this corpus, 1,255 unique files and zero missing lesson pins. Its 16 browser checks covered all served hashes, filters, import/export, persistence and approval locking. [Legacy receipt](evidence/legacy-audio-provenance.json) · [Rights and original recording plan](../v2-phase05/rights-and-capacity.md) · [Media review gallery](http://127.0.0.1:4391/media-review.html)

## Independent verification

| Check | Verified result |
| --- | --- |
| Clean production build, TypeScript and lint | Passed. The static rerun covered the final operator additions and release tests |
| Unit | 1,482 passed in the consolidated run; the eight focused release unit tests also passed after static corrections |
| PostgreSQL | Consolidated run: 897 passed, one test assertion failed, 21 guarded tests skipped by the regular runner. The assertion was corrected to allow the current PS lesson to each eligible household via its own child while still denying access to someone else's child and to superseded media without an attempt. The corrected release and foundations files passed all 24 focused tests. All 21 guarded tests passed in a separate isolated suite |
| Corrected browser matrix | Chromium 22 of 22 across 15 dates, WebKit six of six across three dates. Both probes checked the exact pinned assets, answer flow, mobile layout at 390 px and desktop layout. No axe violation was reported in these checks |
| Design comparison | Common chooser and home styles matched the approved original at five widths. The scoped sorting fix preserved card sizes and contained the WebKit mobile layout |
| Operator and Compose | Offline signature, purpose, calendar, activation and manifest-store guard checks passed. Local Compose rendering confirmed empty release flags, a read-only shared media bind and the current resource limits |
| Recovery | Final migration installed once and reapplied with zero changes. The fictional backup and restore matched 98 relations and 12,439 rows, and all 1,311 media pins resolved. The app role saw zero other-household rows. The accepted Phase 05 app opened all three grades and a historic completed attempt on the restored schema |

[Test totals](evidence/suite-totals.txt) · [Corrected Chromium lessons](evidence/corrected-editions-chromium.json) · [Corrected WebKit lessons](evidence/corrected-editions-webkit.json) · [Recovery](evidence/recovery-result.json) · [Rollback](evidence/rollback-result.json) · [Design comparison](evidence/style-parity.json)

The focused PostgreSQL rehearsal also exercised calendar draft and publication and the ordered switches using the existing migrator role. The release integration exercised local canonical policy, versioned publication, historic media, cross-household isolation, revocation and the five-household cap. The broader application and editorial MFA tests ran in the consolidated suite. Physical-device use, screen-reader review and native Safari remain open. Stock Firefox was exercised in the accepted Phase 05 baseline. Phase 05-B's corrected editions were replayed in Chromium and WebKit.


## OVHCloud and shared capacity

- Read-only snapshots from 5 December 2026 confirmed the active WEB limits and persistent Compose files. FootRDC remains at 2.50 CPU and 1,024 MiB, ActuRDC at 1.50 and 640 MiB, SportRDC at 1.00 and 736 MiB, and Teka Edu at 0.75 and 512 MiB. The four CPU ceilings total 5.75 cores against four available, or 1.4375×, and the proposed paired redistribution also totals 5.75. The four memory ceilings total 2,912 MiB. The caps are not reservations. Shared host services, ingress, exporters and databases add load.
- SportRDC was healthy at inspection, but its current cgroup showed 17 OOM kills and a lifetime peak near its memory ceiling. There is no demonstrated safe lower limit. Keep SportRDC at 1.00 CPU and 736 MiB. Keep FootRDC and ActuRDC allocations intact. MariaDB's instantaneous container usage was near its 1.5 GiB cap on the two-core DB host. PostgreSQL had 100 maximum connections and 128 MB shared buffers, with no other clients active at inspection.
- The preserved 28 November FootRDC incident gives an actual historical stress observation, including container saturation and host load on four vCPUs. The unexecuted 48-hour follow-up checklist is not an observed baseline. Alloy was active on WEB and DB, and its local counters verified remote-write activity. The available session did not yield a Grafana historical export or a Better Stack time-series export. Representative current peak headroom, PHP job peaks and end-to-end service p95 remain unverified. Keep existing collectors and alerts, and use the proposed narrow panel and alert additions only once metric names and cardinality are confirmed. [Production evidence](ops/evidence-2026-12-05.md) · [Monitoring plan](ops/monitoring.md) · [Local Grafana dashboard draft](ops/ovh-teka-pilot-dashboard.json) · [Capacity audit](capacity-audit.md)

| CPU / RAM | Active child contexts | Baseline library p95 | Candidate library p95 | Candidate peak memory |
| --- | ---: | ---: | ---: | ---: |
| 0.75 CPU / 512 MiB | 1 | 1.41 s | 0.81 s | 185.6 MiB |
| 0.75 CPU / 512 MiB | 5 | 2.46 s | 0.83 s | 186.3 MiB |
| 0.75 CPU / 512 MiB | 10 | 4.62 s | 2.39 s | 218.0 MiB |
| 1.25 CPU / 736 MiB | 1 | 1.04 s | 0.64 s | 201.3 MiB |
| 1.25 CPU / 736 MiB | 5 | 1.06 s | 0.81 s | 213.8 MiB |
| 1.25 CPU / 736 MiB | 10 | 1.00 s | 0.80 s | 234.8 MiB |

Both profiles used the same synthetic household, browser scenario and short stages with think time. Across the 12 stages there were zero recorded request failures or OOM kills. At 10 active browser contexts the current-limit candidate reported 29.8 requests/s, 37.6% throttled periods and 0.31 average cores. The proposed-limit candidate reported 31.0 requests/s, 3.7% throttled periods and 0.23 average cores. PostgreSQL buffer activity remained material, around 4.25–4.30 million shared-buffer hits at 10 contexts, so this test does not establish DB CPU headroom. No pool increase was made. The two comparisons use the same branch-equivalent fixture runtime for the optimized media and library code. Later canonical-only gates and the WebKit practice CSS fix do not enter the measured home/library paths.

**Allocation recommendation.** Keep the current allocations for all four services. Start any future authorized five-household pilot at Teka’s existing 0.75 CPU and 512 MiB, with alert and stop thresholds. If a production-shaped rehearsal confirms CPU throttling at measured peaks, evaluate extra Teka CPU first with verified FootRDC and DB headroom. The local candidate never exceeded 235 MiB across these scenarios, so this workload provides no basis for a Teka memory increase or a reduction to SportRDC. The tests did not model classroom write bursts or 50 simultaneously active children, and the initial registered population is about 50. [Current limits](evidence/bench-candidate-current-full.json) · [Proposed limits](evidence/bench-candidate-proposed-full.json)

## Owner decisions and launch gate

1. Complete qualified Cycle 1 review for the corrected editions and the treatment of adult-led work. Review the six images and 46 new recordings by hash. Decide rights and territories for Hi-Fi SIWIS and the illustrations, or authorize the original adult-performer recording plan. No original recordings were commissioned.
2. Establish a recent FootRDC peak window and a meaningful SportRDC resource floor from historical monitoring and essential maintenance behavior. Retain existing allocations until the evidence supports a change.
3. Review the exact candidate, signed operator workflow, media store including approved shared assets, PostgreSQL changes, backup and rollout commands. Rehearse production-shaped rollback from the final candidate, verify the real shared-host limits and approve the stop thresholds.
4. Authorize a separate deployment with V2 disabled first. The proposed pilot is at most five invited households with a separate activation authorization, clear rollback authority and continued FootRDC priority.

Claude Code CLI performed implementation, corrections and local validation through the existing subscription. Codex verified the work and produced the six evaluation illustrations and 46 local evaluation recordings. No production changes or new monitoring services were applied.
