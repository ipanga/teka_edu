# Teka V2: promotion plan (planning only)

Written 2026-12-05 against branch `codex/v2-phase05-readiness`, HEAD `91d77f1`. **This document authorises nothing.** No production host, database or API was accessed to write it, and nothing was built, run or tested. Source reading was partial and static. Commit `17d3b785` was not diffed against HEAD. Implementation is done by separate CLI agents.

**Bottom line: V2 cannot be promoted by configuration.** It needs new code, at least one new migration, a media delivery path and a working release approval route.

## 1. Status flags (technical only)

These are independent of any educational, content or pedagogical decision. A content approval changes none of them.

| Flag | State | Basis |
|---|---|---|
| `PRODUCTION_ACCESSED_FOR_THIS_PLAN` | no | |
| `CURRENT_PRODUCTION_STATE_KNOWN` | no | Latest evidence is dated 2026-12-03 |
| `V2_ACTIVATABLE_IN_PRODUCTION` | no | `src/server/v2/feature.ts`, 0025 gates |
| `LIVE_CLOCK_READY` | no | `pilot/fixture-day.ts` |
| `CANONICAL_GATE_READY` | no | Not written |
| `CANONICAL_MEDIA_READY` | no | `pilot/media.ts` is fixture-only |
| `MIGRATIONS_APPROVED_FOR_PRODUCTION` | no | 0024 and 0025 headers |
| `RELEASE_ROUTE_READY` | no | §6 |
| `BACKUP_RECEIPT_FOR_NEXT_MIGRATION` | none seen | |
| `ROLLBACK_REHEARSED_FOR_V2` | no evidence | |
| `V2_MONITORING_READY` | no | §8 |
| `OWNER_AUTHORIZATION_TO_PROMOTE` | none | §10 |

## 2. Historical production evidence (2026-12-03)

Source: `prior-readonly-production.json` (scratch reference, not in the repository). It is accepted here as a trusted record of that day only. It was not re-verified.

| Item | Value recorded |
|---|---|
| Result | `reconciled` |
| Compose project / service | `tootiye-prod` / `web`, healthy, read-only root, no profile declarations |
| Compose source SHA-256 | `51150d3dadbab3c364b1a59da559eddee999faf583d6310043a6891b35731ebd` |
| Active service config hash | `f92b90475fa8ecb299058a40953ca344342f320ca734e4165828cce8f86aab73` |
| Release SHA | `17d3b785537f8e0f70661386e819fdc2bfcdbef1` |
| Web manifest digest (linux/amd64) | `sha256:f3000c6b62248f6090bfaf71556ee7b2b0d0552455d01ed8e9ca4be82d09ec7d` |
| Web config digest | `sha256:9d6c1f2db6014b93e19557a49c26f4710d3efc2a1e2af570acceadfb841f89d3` |
| Web archive SHA-256 | `48e12c96b61db27e5e082493de1812626dcce2e71ec775526869b9f6acec8df5` |
| Release manifest SHA-256 | `6beb6c6fe876dc489f0abb8f6bdad46554d32859692728c38b9d2753c908b495` |
| Approval / candidate run | `owner_offline_signed`, approved / `44887060448` |
| Database | `canonical_production`, marker `0023_production_purpose` |
| Journal | 24 entries, digest `a0616b11dd94d481583b1c885ecc53660a04c2258242e991ed0bf72a743b985d` |
| Catalog | 30 relations compared, matched a disposable catalog, RLS relations all forced |
| Rollback image present | `sha256:9ffa724471a76b609c14d2b1cb8ad0476efa0b5fff08bd5fd2535629efd6f033`, "legacy application-only", never performed |

Limits:

- It says nothing about state after 2026-12-03: health, drift, data, secrets, backups, monitors or host capacity.
- The 24 entries are consistent with indices 0000–0023 in this tree. The journal digest was not recomputed from source.
- `deploy/ovh/RUNBOOK.md` and related headers still say nothing has run in production. This record shows a release was deployed, so those headers are stale as a description of state. Their authorisation requirements still apply.
- The recorded rollback image is the target for backing out `17d3b785`. It is not automatically the target for a V2 release (§9).

## 3. Migrations

### What the source shows

- The journal at HEAD has **26 entries** (0000–0025). Against the recorded 24, **two are pending**: `0024_v2_foundations` and `0025_v2_pilot`. If "24→25" means one added entry, that does not match this tree.
- `scripts/db/production/run.ts migrate` applies **every** pending migration in one transaction. It has no subset option. Since the Phase 06 review fix R-02 it requires `--expect-final-tag <tag>` and refuses, before any change, a tree whose journal ends at another tag (and checks the database head afterwards).
- The `production-migrator` image copies all of `src`. Any release built from this tree therefore carries 0024 and 0025, even a V1-only fix.
- Both leave `public.teka_schema_release()` at `0023_production_purpose`. Readiness will **not** reveal whether they were applied. Check the journal count instead.
- 0024 adds schema `teka_v2`; 0025 adds `teka_v2_pilot`. Toggles are seeded off. Foreign keys add internal triggers on referenced tables, including `public.child_profile`, so migration takes locks on a live V1 table. Duration and lock impact are unmeasured.
- Both headers say authored, not applied, pending review. Local test application has happened since, according to project history; this was not re-verified. It is not production approval.

### Additive gate migration: required

Source confirms that 0025 cannot serve production by design:

- `lesson_edition` is CHECKed to `content_origin = 'fictional_fixture'` and to September.
- `staff_roles()` and `family_open()` require purpose class `fictional_fixture`.

So a further forward migration (next index 0026, journal `when` greater than 0025's) is needed, giving 27 entries. Its design is not decided. Requirements:

1. A canonical gate separate from the fixture switches, default off.
2. Canonical editions, or constraints changed in a reviewed way, without letting fixture content qualify.
3. An explicit date window or calendar rule replacing the month-9 CHECK.
4. Publication tied to recorded approvals and pinned media digests.
5. A decision on the readiness marker. If it changes, the previous image stops being ready, which changes rollback (§9).
6. No edit to 0000–0025 once any of them is applied in production. Before that, the owner may choose revision instead; record the choice.

### Disposable proof (never production)

Against a disposable local or CI database only, with the repository's local guards:

```sh
npm run db:bootstrap
npm run db:migrate && npm run db:migrate      # second run must apply nothing
npm run db:curriculum && npm run db:curriculum
npm run test:integration
```

`DATABASE_MIGRATOR_URL` and the other variables follow `.github/workflows/quality.yml`. Additionally required, not found as an existing CI step: upgrade a synthetic database sealed `canonical_production` at 24 entries to the target count, then prove V1 row counts and digests are unchanged and the `17d3b785` image still works against it.

## 4. Gap list

### Live clock and historical reads

Today one fixture day drives both. `TEKA_V2_PILOT_FIXTURE_DAY` accepts September 2026 only, and today is outside it.

| # | Gap |
|---|---|
| C1 | A server-side live "today" with a decided timezone (Kinshasa/Lubumbashi/household). `calendarDayAt` exists; no caller was found. |
| C2 | **Separate** the write day (new or replay start) from the history read range. An invalid or closed "today" must not hide history, as it does now. |
| C3 | Library is limited to September up to the fixture day. Define history across months, years, grade and calendar changes. |
| C4 | With the gate off, `pilotFixtureDay` returns a default day, not null. A new resolver must not inherit a fallback date. |
| C5 | Vacations, weekends, exceptions: the calendar marks vacation days eligible by default. Needs a decision. |
| C6 | Test clock injection that cannot be set in production; midnight and boundary tests. |

### Late enrollment

| # | Gap |
|---|---|
| E1 | No V2 UI sending `startDate` was found. A null value opens everything up to the selected day. |
| E2 | Decide the backlog rule for a child joining mid-month or mid-year. |
| E3 | `startDate` changes only by replacing the enrollment; V1 edits do not propagate. |
| E4 | V1 signup offers PS and GS only. There is no MS route. |
| E5 | A new calendar version leaves existing enrollments on the old one. |

### Transition from V1

| # | Gap |
|---|---|
| T1 | Decide coexistence or cut-over per household. V2 enrollment requires an existing V1 child and writes no V1 rows. |
| T2 | No V1 history is converted. State this to the owner; do not re-date or synthesise attempts. |
| T3 | Define which "today" the family sees while both run. V1 uses its own Kinshasa date (`learningToday`). |
| T4 | Define the off switch: V2 hidden, V1 unchanged, V2 rows kept. |
| T5 | Confirm erasure and retention: child deletion cascades through V2 enrollment and attempts. |

### Editorial, media, activation

| # | Gap |
|---|---|
| M1 | No canonical publisher or canonical calendar profile ID. The importer is test/CI and fictional only. |
| M2 | Pilot media entries are `isolated_evaluation_only`, with no rights or approval fields. A canonical manifest must bind digest, rights, human review and approver. |
| M3 | No production media store. `compose.production.yaml` has a read-only root and no media volume; the runtime image copies only the standalone build, static files and `public`. Bytes must not go into `public/`. |
| M4 | Backup and restore of media bytes is separate from the database dump and is not defined here. |
| M5 | Child-scoped entitlement must be kept and re-tested for the canonical path. |
| M6 | `src/server/config` mentions no V2 setting. Add strict validation: exact values, both-or-neither confirmation (the editorial pattern in `PRODUCTION_PURPOSE.md` §2), refuse anything else. |

## 5. Bounded rollout (proposed design, not implemented)

Activation must be two independent acts: a deployed capability that is off, then an owner-authorised enablement. Each stage is a **manual checkpoint** with no automatic promotion.

| Stage | Exposure | Continue only if | Stop action |
|---|---|---|---|
| R0 | Schema and code deployed, all V2 switches off | V1 regression and smoke pass | Application rollback |
| R1 | Staff editorial only | Import, review, publish, withdraw exercised | Staff switch off |
| R2 | A named allow-list of consenting households, one grade, a fixed date window | Owner reviews errors, access checks and feedback | Family write, then read, off |
| R3 | Wider scope, each step authorised again | Same | Same |

A household allow-list does not exist in 0024/0025, whose toggles are global. R2 requires new code. Activation commands are deliberately omitted here.

## 6. Release envelope and provenance

### What the existing pipeline does

`quality.yml` → `release-candidate.yml` → `release-approval.yml` or the offline record → `deploy/ovh/web/teka-release.sh`. The candidate builds two linux/amd64 archives (`runtime`, `production-migrator`) with SBOM and SLSA provenance, uploaded as a 7-day artifact, with no registry push.

### Blockers found in source

| # | Blocker |
|---|---|
| P1 | `quality` runs on push only for `codex/phase3*` and `codex/phase4*`. `codex/v2-phase05-readiness` does not trigger it on push. |
| P2 | The candidate requires a successful push run on exactly the candidate SHA, from a branch matching `^codex/phase4`, and an approvable one is dispatched from the head of `release/ovh-production`. |
| P3 | The offline signed route is **first release only**: `first_release_gate` refuses once `current` is recorded. A release was deployed, so expect refusal (WEB state not checked). |
| P4 | The remaining `github_environment` route needs Gate D (RUNBOOK §11), and `teka_release.py` requires the classic `.protected` flag, which the RUNBOOK says reads false on the ruleset-only branch. It needs re-review. |
| P5 | No V2-specific step is in `QUALITY_REQUIRED_STEPS`. `playwright.pilot.config.ts` and V2 content validation are not workflow steps. Whether the unit and integration steps cover V2 suites was not checked per file. |

Whether workflows are registered on the default branch and the repository settings are current was not checked.

### Envelope to record for the next release (fill at the time, never reuse 2026-12-03 values)

- Release SHA; quality run ID and attempt; candidate run ID; artifact ID and digest.
- Release manifest, web and migrator archive SHA-256, config and manifest digests, platform.
- SBOM and provenance files; approval kind, record SHA-256, expiry, target host.
- Installed Compose and kit file hashes (any V2 environment or volume change alters them and is its own step).
- Journal count and digest before and after; catalog comparison.
- Content set ID, media manifest digest, approver.
- Backup object SHA-256 and `RECEIPT VALID` output.
- Rollback target image ID.

### Source verification commands (local or CI, no production)

```sh
npm ci --engine-strict && npm ci --prefix tools/test-runner --engine-strict
npm run typecheck && npm run lint && npm run test:unit
npm run build && npm run test:mail-bundle
python3 -I deploy/ovh/web/tests/test_teka_release.py
python3 -I deploy/ovh/web/tests/test_workflows.py
python3 -I deploy/ovh/backup/tests/run_all.py --tmp <empty scratch dir> --with-network-suites
```

These are not the whole gate; `quality.yml` is the authority. The backup suites use mock `age`/`zstd`.

## 7. Secrets

- Existing files (per `compose.production.yaml`): `teka_auth_secret`, `teka_database_url`, `teka_db_ca.pem`, `teka_resend_api_key`, `teka_edge_proof`. The migrator uses `teka_migrator_database_url` and the CA, in a separate Compose project. RUNBOOK §4 specifies `root:1000 0440`.
- The web service never receives the migrator URL. Agents never receive secrets, the signing key or its passphrase.
- Values never go in Git, images, argv, environment files, logs, evidence or this document. The edge proof also lives in the Traefik route file; treat that file and its backups as secret.
- No new V2 secret has been identified. A media store needing credentials would add one and requires review.
- Present permissions, rotation status and key custody are unverified. Do not print secret files to check them.

## 8. Health, smoke, alerts

| Signal | Proves | Does not prove |
|---|---|---|
| `GET /api/health` | Process serving; release SHA | Database, V2 |
| `GET /api/health/ready` (private, loopback) | Database, runtime role, seal, marker `0023` | 0024+ applied, V2 gate or media |
| Container healthcheck | Liveness | Same limits |

Read-only procedures, each needing owner authorisation for production access:

- `teka-release.sh --root /srv/tootiye/production status` (described as read-only in RUNBOOK §7).
- Migrator `verify`: identity audit and journal count (RUNBOOK §6 step 3).
- `python3 -I deploy/ovh/network/verify_public_edge.py`: follow `deploy/ovh/network/README.md` for arguments.

Smoke after a future authorised release (manual checklist):

- [ ] Public liveness 200 with the expected SHA; readiness not public; private readiness `200 ready <sha>`.
- [ ] Journal count equals the approved target.
- [ ] V1: sign-in, child list, today, calendar, a session, progress, editorial access control.
- [ ] Switches off: V2 pages, APIs and media refused.
- [ ] After enablement, with a consented test household: allowed child works; other household and non-listed household refused; late-enrollment and history cases behave as decided; withdrawal takes effect.
- [ ] Other sites on the shared host still answer 200 (RUNBOOK §6 step 5).

Alerts: the runbook names a Better Stack monitor on `/api/health` and the backup heartbeat. Their current state is unverified. No V2 alert was found. Before R2, define who watches, how often, and thresholds for 5xx, refused-access anomalies, media integrity failures, database connections, memory (limit 512 MiB) and disk. Logs must stay free of child data.

## 9. Backup and rollback

**Before any migration** (owner, per `deploy/ovh/backup/README.md` §3–5): confirm Teka is in the backup job; take a fresh backup; collect `source`, `object`, `restore` and `gate` evidence; run `teka_backup_receipt.py validate`. `run.ts` records the digest but verifies nothing, so `RECEIPT VALID` is the gate. Backup age ≤ 24 h, gate evidence ≤ 1 h. Writes after the dump are not covered.

**Application rollback** (RUNBOOK §7): restores the recorded previous image and never touches the database. Exit 3 means the previous application was restored and verified; exit 4 means unverified, act manually. For a V2 release the target should be the then-current release (expected `17d3b785`, to be confirmed), not the legacy image. A consumed approval cannot be reused.

**Order of response:**

1. Turn the V2 switch off (once a canonical switch exists).
2. Application rollback if V1 is affected.
3. Keep the schema. Do not drop `teka_v2*`: the header's `DROP SCHEMA` note describes catalog compatibility, not a production procedure, and would destroy any V2 rows.
4. Database restore is a separate incident decision. It goes to a new name and reads `closed`; see RUNBOOK §7 and `RECOVERY_RUNBOOK.md`.

A failed migration run is expected to leave the database unchanged (single transaction). Old image on the new schema is expected to stay ready because the marker is unchanged; this is inferred from HEAD source and must be rehearsed with the actual image.

## 10. Owner authorization still needed

Nothing below is granted. Each item is separate; approval of one does not imply another.

| # | Authorization or decision | Must name |
|---|---|---|
| A1 | Live-clock, timezone, vacation, backlog, grade-change, MS and V1 transition rules | The chosen rules |
| A2 | Implementation of the canonical gate, publisher and media path | Scope and branch |
| A3 | Release route: repair of the approval path (P1–P4), GitHub settings | Route chosen |
| A4 | Content and media publication approval | Content set and manifest digest |
| A5 | Production read-only re-check (RUNBOOK §10) | Hosts and commands |
| A6 | Backup run and restore rehearsal on real data | Operator, object |
| A7 | Production migration | SHA, migrator image ID, exact migration list, backup digest, window |
| A8 | Compose, kit, secret or volume changes | Exact files and hashes |
| A9 | Web deployment, switches off | SHA, image ID, host, rollback target |
| A10 | Enablement of each rollout stage | Households, grade, dates, stop criteria |
| A11 | Rollback authority | Who may act without further approval, and on which triggers |

## 11. Manual checkpoint order

1. [ ] A1 recorded.
2. [ ] A2: code and gate migration implemented, reviewed; all required jobs pass on one SHA.
3. [ ] Disposable upgrade (24 → target), V1 regression, old-image compatibility and rollback rehearsed with synthetic data.
4. [ ] A3: release route proven in dry run.
5. [ ] A4 recorded.
6. [ ] A5: current production state re-established and compared with §2.
7. [ ] A6: `RECEIPT VALID`.
8. [ ] A7, then verify journal and V1.
9. [ ] A8, A9, then smoke with switches off.
10. [ ] A10, one stage at a time.

Any mismatch, unexplained drift or unverifiable item means stop.
