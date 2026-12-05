# Teka Edu V2 Phase 05 readiness

**PASS WITH BLOCKERS — 5 December 2026.** The September fixture is technically validated. Keep V2 disabled in production. The existing application and database gates support fictional fixtures only. A production calendar, controlled activation, rights clearance, educator review and a shared-host capacity decision are still required.

The local candidate starts from accepted Phase 04 commit `91d77f18d3d5345ac6d3d75b12c0532dbf18d245` on `codex/v2-phase05-readiness`. The product change is a narrow-screen CSS fix to keep text inside sorting cards. The approved original Phase 01 stylesheet, September lesson sources, media decisions and V1 behavior were preserved. No production system or subsequent month was changed. The exact checkpoint SHA is recorded with the delivery.

## September and teaching review

- The 22 eligible September days each have a PS, MS and GS assignment. All 66 map to the September matrix and the versioned French Cycle 1 objectives. The desk audit found 11 adult-led lessons and 55 with a child response after a demonstration. Correct responses, retries and assisted practice do not by themselves establish attainment.
- The audit found reused demonstration answers, single-cue distractors in MS 22, order cueing in GS 16, French agreement in MS 10 and a narrator/illustration mismatch in MS 04. The GS 10 picture sample confirmed that all three answer cards portray the same child. The instruction *Touche Moïse* depends on the context to single out his condition. The corrected wording and art briefs are staged for educator review without changing accepted editions.
- I inspected sample art from the actual lesson pins. PS September 30 flower counts and MS September 28 turtle counts match the answer keys, including the differently arranged groups. I also reviewed the GS 10 card set and the MS 04 turn-taking illustrations. This targeted sample leaves full illustration and answer-neutrality review open. [Sample sheet](evidence/independent-art-sample.png)
- Review by grade and objective. [PS](educator-pack-PS.md) · [MS](educator-pack-MS.md) · [GS](educator-pack-GS.md) · [Coverage](educator-coverage.md) · [Findings](educator-findings.md) · [Proposed corrections](educator-corrections.md)

## Multimedia and rights

- The Phase 04 inventory contains 909 unique September audio files and 207 unique illustrations. I verified file hashes, bytes, full PCM and WebP decoding, WAV durations and illustration dimensions. The 66 resolved runtime editions also use legacy materials. Their pinned set totals 953 unique audio and 228 unique illustrations, all marked for isolated evaluation in the runtime manifest. Exact hash and image dimensions matched throughout. The full Chromium lesson probes decoded the legacy MP3s and all other served pins.
- The gallery verifies 1,203 available hashes from the runtime and comparison archive, with one exact prior acceptance and 17 assets without a current use. Pin traces cover the 66 lessons and tutorial. Its 16 browser checks covered SHA-256, filters, transcripts, contact sheets, queue order, persistent decisions, JSON import/export, legacy value mapping and protection of prior acceptance. The storage key is the exact hash. The existing receipts are preserved. The aggregate 66 prior clip approvals cannot be applied to other hashes. Only one dated accepted audio candidate in the available receipts matches the gallery corpus. The two original Desktop exports were unavailable at the supplied paths.
- The 909 batch audio hashes match manifests naming `piper.fr_FR-siwis-medium.hifi92-ft.cf910fb`. The remaining 44 legacy lesson clips are outside those batch provenance records and still need exact release provenance. Available licenses support an attribution review. Review of performer/voice-likeness rights, illustration provenance and intended territories remains open. The fallback is original adult-performer recordings under signed terms, followed by exact-hash listening review. [Rights and capacity](rights-and-capacity.md)
- Start with the flagged pronunciation items and the educator correction examples. [Local media review](http://127.0.0.1:4382/media-review.html) · [Rebuild instructions](evidence/GALLERY.md)

## Application, database, and privacy

| Check | Final result |
| --- | --- |
| Lint, TypeScript and clean Next.js 16.4.5 production-mode build | Passed |
| Unit | 1,466 passed |
| Regular PostgreSQL integration | 891 passed, 21 guarded tests skipped by the regular runner |
| Separate guarded production-purpose lab | All 21 passed on disposable PostgreSQL |
| Family browser suites | 8 Chromium and 8 WebKit passed |
| Editorial browser and privacy | 6 passed, including editorial lifecycle and MFA navigation. Privacy gate passed and artifact scan found zero hits |


- The browser family suites covered child selection, daily assignment, the mouse tutorial, independent library use, historical read, correct and incorrect answers, help, pause/resume, completion, replay and safe parent navigation. PostgreSQL suites cover V2 enrollment and household isolation. Fixture browser profiles were already enrolled. Normal parent form sign-in, profile and progression navigation passed in the dedicated PS test. It interrupted one audio fetch and one answer request before delivery. French text stayed visible, retry preserved the current activity, and the answer was stored once. A complete device outage and a lost response after server commit were outside this test.
- Repeating the migration runner against the isolated restored database twice applied zero migrations with 26 recorded. V2 stays closed when `TEKA_ENV=production`. September 30 was exercised as a fixture date. Verification did not backdate production or imply that the calendar works there.
- Source and database evidence supports the existing V1 coexistence boundary. Phase 05 did not attempt to deploy a production-gated replacement or expose real data.

## Browsers, accessibility, and device review

| Browser | Verification |
| --- | --- |
| Chromium 156 | All 66 assignments passed across 22 days, with 1,414 served media references hash-checked and decoded across lesson visits |
| Playwright WebKit 27.2 | Nine assignments across PS, MS and GS, covering all seven mechanics |
| Native Firefox 161.0.1 | Nine assignments across PS, MS and GS, covering all seven mechanics and progress after reload |
| Bundled Playwright Firefox | Profile-launch failure before navigation. The native run above did not include axe, audio or touch |
| Native Safari | WebDriver did not establish a session within the bounded preflight |
| Accessibility and input | Automated axe checks found no reported violations in the tested Chromium and WebKit assignment and family screens. Mouse, keyboard and emulated touch were exercised |


- I reviewed the narrow-screen before and after screenshots. The full words now sit inside the cards at 390 px. The regression probe checks actual text bounds on sort screens. Five-width computed styles matched the approved original on the chooser and common child-home controls. The screenshots include different fixture progress states and the authorized library/tutorial entry points.
- Parent and child physical-device use, screen-reader behavior, audible French and real touch ergonomics await supervised review. [Device checklist](browser-device-checklist.md) · [Mobile fix before](evidence/sort-mobile-before.png) · [Mobile fix after](evidence/sort-mobile-after.png)

## Backup, restoration, and rollback

- The successful fictional PostgreSQL 17 rehearsal restored 95 relations and 11,394 rows with matching relation, schema and ACL checks. It found zero violations across 144 foreign keys and zero unresolved references across 1,311 edition media pins. All 1,195 archived media files matched their SHA-256 values. The first rehearsal exposed a probe using the wrong session relation. Claude corrected it and repeated the restore.
- The restored app role saw zero attempt and event rows without context. With a valid scoped session, one own row was visible and zero of 343 existing other-household rows were visible. All 3,282 history events passed the continuity check, and a direct mutation was rejected. A transaction that removed a pointer and appended a withdrawal was killed before commit. Both pointer and audit state recovered unchanged. Four separately injected media staging interruptions kept the prior pointer and allowed reruns.
- The accepted Phase 04 app on the restored synthetic database and media opened all three September 30 lesson editions, validated audio and illustration digests for each, and read a completed PS September 3 attempt. Reads preserved the migration journal and history. The local dump took 0.194 s, database restore 0.601 s, media archive 0.403 s and extract 0.332 s. These are step times on a quiesced same-cluster snapshot. PostgreSQL roles, whole-cluster loss, failover and hosted RTO/RPO remain unproven. [Recovery runbook](recovery.md) · [Evidence](evidence/recovery-result.json)

## Capacity and FootRDC

- The short local authenticated read test had 1, 10, 25 and 50 simultaneous loops using one fictional household and all grades. No HTTP errors were observed. At 50 loops the aggregate p95 was 1.32 s, page p95 was 1.83 s, and the local process reached 640 MiB RSS and 1.19 CPU cores. Across the four stages this database peaked at 16 connections. The current checked-in web limits are 512 MiB and 0.75 core. The local figures do not establish that capacity on the shared host.
- The 12 unthrottled Chromium navigation samples measured `Jouer` visible in 192–250 ms cold and 135–171 ms warm. The cover decoded in 342–400 ms cold and 280–304 ms warm. Chromium cancelled some same-origin fetches after HTTP 200; there were zero HTTP errors and no external responses in the trace. These timings apply to the local browser and fixture, with no physical-device or network simulation. [Browser timing](evidence/browser-timing-result.json)
- The corrected-build capacity repeat also finished with zero HTTP errors. At 50 loops its aggregate p95 was 1.47 s and page p95 was 2.08 s. The instrumented PostgreSQL stage saw 10 web connections at peak, with up to nine active, 7.60 million shared-buffer hits and zero temporary bytes. Sampled application backends used approximately 66.6 CPU seconds combined. Their 237 MiB summed RSS includes shared pages and cannot be treated as a memory budget. This finding supports measuring database CPU headroom as well as web CPU and memory before any shared-host pilot. [Instrumented repeat](evidence/capacity-results-final.json)
- Public immutable bundle checks returned 304. Private audio and illustration retries returned 200 with `no-store`. The 18-asset sample transferred 589,108 audio bytes and 159,434 illustration bytes per sweep. The guide includes modeled egress and later monthly storage, with no October material created.
- The trusted 3 December read-only receipt recorded the healthy Linux amd64 deployment at `17d3b785537f8e0f70661386e819fdc2bfcdbef1`, manifest digest `sha256:f3000c6b62248f6090bfaf71556ee7b2b0d0552455d01ed8e9ca4be82d09ec7d`, a default Compose profile and the recorded legacy rollback target. Its canonical production marker was 0023 with 24 recorded migrations. This Phase 05 used that receipt and local measurements. Current host headroom, a controlled V2 deployment and hosted recovery remain unverified. Future tests require a separate authorization, a FootRDC peak baseline and agreed stop thresholds. [Capacity results](evidence/capacity-results.json) · [Deployment plan](promotion-plan.md)

## Owner decisions at the release gate

1. Confirm the DRC civil calendar, closures, late-entry backlog, profile and grade changes, MS enrollment and V1 transition rules. Approve the scope of the canonical feature gate, publication and private delivery work. A production configuration change alone cannot provide them.
2. Have a qualified preschool educator review the grade packs and the specific versioned corrections. Decide which responses should be treated as practice versus independent observation, and how assessment cues are conveyed accessibly.
3. Record exact-hash French listening and illustration decisions. Clear voice and art provenance and intended distribution terms, or approve the original-recording path. An earlier hash stays accepted only for its matching bytes.
4. Complete the supervised device checklist and agree a FootRDC baseline, operating limits and pilot stop rules. The plan proposes at most five invited households initially once technical controls exist.
5. Once those gates have passed, separately authorize the exact release envelope, migrations and backup receipt, web rollout with V2 disabled, rollback authority and capped activation. [Order of approvals](promotion-plan.md#10-owner-authorization-still-needed)

Claude Code CLI authored the correction, test helpers, gallery, educator tooling and release documentation, and ran the isolated build and validation with the existing CLI workflow. Codex independently audited scope, media, runtime evidence, the approved styling and the release decision. [Execution record](evidence/EXECUTION.md)
