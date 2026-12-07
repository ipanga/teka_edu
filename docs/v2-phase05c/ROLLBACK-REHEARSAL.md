# TEKA V2 Phase 05-C, Work Order B: isolated rollback / recovery rehearsal with RTO and RPO evidence

Written 2026-12-06, results added the same day. **Status: executed locally; results recorded and re-checked by Claude Code on 2026-12-06 against the archived receipts (no Codex verification exists; see `QA-QC.md` for review independence).**
Nothing here touches production, a remote host, a registry or a secret. Committed at the Phase 05-C checkpoints (`READINESS.md` G8). The exact V1 archive `sha256:d297b05f…e2143` was re-hashed on 2026-12-06 and matches `rollback-image.json`; it was not re-downloaded.

## Results (2026-12-06, local Docker, fictional data)

| Run | Outcome | Evidence (relative, populated at the final checkpoint) |
| --- | --- | --- |
| `run`: distinct local encrypted DB + media recovery (total loss, restore) | **All executed stages passed.** Fixture **RTO 10351 ms**, measured fixture **RPO window 874 ms** | `evidence/recovery/summary.json` |
| Exact V1 image identity | Local artifact and live manifest cross-checked: manifest `sha256:f3000c6b…09ec7d`, release `17d3b785…`, linux/amd64, 10 layers verified | `ref/image-archive-proof.json` |
| Real V1 fallback stage (done separately from `run`) | Pinned real PostgreSQL TLS; readiness 200; actual V1 sign-up/sign-in, profile, household, child creation and history route passed (10/10, incl. tampered 401, no-edge-proof 403, other-family 404) | `ref/exact-v1-session.json` |
| V1 data after forward migration | 31 V2 relations unchanged; 59 public tables never decreased in row count; 27 journal rows identical by an independent check | `ref/exact-v1-fingerprints.json` |
| Final strictly integrated operator test; optional exact operator proof | **Passed (2026-12-06, local Linux/amd64 rig).** Exact V1 smoke on `sha256:f3000c6b…09ec7d`: 29 PASS, 1 `NOT_EXECUTED` (`v2_progress_replay`: V1 has no V2 routes), verdict PASS_WITH_BLOCKERS for that reason only. Operator image `sha256:e0769517…d7138` (linux/amd64), scope full: **28/28 PASS** incl. 8 negative guards (non-TTY, expired envelope, missing backup receipt, unpinned key, wrong cluster/database/phrase/system identifier), calendar, emergency off, signed publish, invite, read-only then on, revoke, final off, least privilege, no leftovers. No RTO/RPO is measured by this run | `evidence/operator-exact/run.txt`, `operator-summary.json`, `summary.json` |

**Do not read RTO / RPO as production.** They time a small fictional fixture on one machine and do not represent total loss
on production data, volume or network. A production figure needs the production backup cadence, volume and transfer.
Still `NOT_EXECUTED` by design: progress writes and any V2 behaviour (V1 has no V2 routes), populated history content, real mail,
Cloudflare, Traefik, WireGuard, host firewall, `teka-release.sh` locking. Everything below this line describes the harness as
authored; where it says "authored, NOT RUN" or "expected first-run defects", the results above supersede it for the runs listed.
Defects found during the first runs and their fixes are in the run logs, not repeated here.
(`stages.ts` was also edited by another party while the smoke change was made; only its `facts` call was changed there.)

## Operational rollback (B2, closure 2026-12-06)

**Strategy.** A rollback is an *application* rollback only. The web returns to the exact V1 image; the database stays at
migration 0026 (additive, forward-only: nothing is reversed, no V2 object is dropped, V2 rows are kept and V2 is
closed by its switches). Database tooling does **not** roll back: the exact V1 *migrator* recognises only the V1
schema set and refuses the extra V2 schemas, so verify, backup checks, switches and later migrations keep using the
newer, schema-compatible production migrator of the release that applied 0026, launched by `teka-dbops.sh` with that
release's SHA (its approved evidence and images are kept after `rollback`). A later forward deploy uses the same
migrations ledger.

**Rehearsed** on the isolated exact-V1 rig (`operator.sh all`, run `operator-exact.QtQgZK`, exit 0; fictional data,
internal networks only, local images, nothing pulled), after the smoke's rollback to the exact V1 image
`sha256:f3000c6b…` and the full signed-operator sequence (V2 switched off at the end):

| Stage | Result |
| --- | --- |
| `b2_v1_serving_on_0026` | PASS: the running container is the exact V1 image and private readiness is 200 on the migrated schema |
| `b2_newer_migrator_verify_after_rollback` | PASS: `verify ok: 27 migration(s) recorded` (candidate production migrator `sha256:e0769517…`) |
| `b2_backup_encrypted` / `b2_backup_verified` | PASS: age-encrypted custom dump, ciphertext digest unchanged, 1729 archive entries listing `teka_v2`, `public` and the journal data; a wrong key does not decrypt |
| `b2_newer_migrator_migrate_is_noop` | PASS: `migrate ok: applied 0, 27 recorded` with the backup reference (forward-only, nothing pending) |
| `b2_journal_unchanged_by_tools` | PASS: the migrations journal is identical before and after the tooling |
| `b2_forward_deploy` | PASS: candidate web `sha256:59b077cf…` started on the same database, readiness 200, no V2 settings |
| `b2_journal_unchanged_by_forward` | PASS |
| `b2_exact_v1_migrator_refusal` | NOT_EXECUTED: the exact V1 migrator image is not in the archived release evidence; the refusal is a code finding (`scripts/db/production/run.ts` schema rule), not re-observed |

Release/rollback image handling is covered by the fake-Docker scenario "B2: after an application rollback to V1,
database tooling keeps the newer verified migrator" (`deploy/ovh/web/tests/test-teka-release.sh`): the rollback keeps
the newer release's approved evidence, `teka-dbops.sh migrator <newer sha>` launches exactly its verified migrator
without touching the running V1 application, and a forward redeploy of that release works and does not re-inherit
V2. Evidence: `evidence/operator-exact/{operator-summary.json,b2-j-*.json}`, `evidence/operator-exact/run.txt`.

## What it is

| Path | Role |
| --- | --- |
| `scripts/v2/phase05c-rehearsal/run.sh` | Orchestrator: rig, PKI, encrypted backup, restore, evidence. Run as `bash …/run.sh` (the file is not marked executable). |
| `scripts/v2/phase05c-rehearsal/stages.ts` | In-process stages (roles, migrations, seal, fingerprint, TLS / least-privilege facts, signed release operations, history). |
| `scripts/v2/phase05c-rehearsal/rollback-probe.mjs` | Edge-side prober for `run.sh smoke` (Node, no dependencies): edge proof + Cloudflare-shaped chain, statuses only in its output. |
| `scripts/v2/phase05c-rehearsal/evidence.py` | Event log, fingerprint comparison, exact-V1 proof check, RTO / RPO summary (standard library, `python3 -I`). |

### Isolation (all enforced in code, not by convention)

- Docker resources only, all named `teka-p05c*` and labelled `teka.p05c=1`: internal network `teka-p05c-net` (`--internal`, nothing published to the
  host), container `teka-p05c-pg`, volumes `teka-p05c-pgdata` / `teka-p05c-tls`, one-shot `teka-p05c-tools-*`. `run.sh down` removes only those.
- `run.sh` calls Docker through one wrapper that allows only `run exec network volume image inspect rm ps cp kill logs stop`; every `run` uses
  `--pull never`. A missing image is a refusal. **No pull, login, push or registry access exists in the harness.**
- `stages.ts` refuses unless `P05C_RIG=teka-p05c`, `TEKA_ENV=test`, TLS configured, host `db`, database `teka_e2e_p05c_rehearsal` (a disposable
  name), then reuses the repository guards unchanged: `assertLocalAdminUrl`, `assertLocalDatabaseUrl`, `assertDisposableDatabaseName`,
  `ensureRoles` / `ensureDatabase`, `runMigrations`, `sealDatabasePurpose`, `readTargetFacts` / `targetIssues`, and the release operator functions
  through `withRehearsal` (`assertExercise`, purpose `canonical_rehearsal`, role checks, advisory lock, one transaction).
- **No production check is weakened or bypassed.** `withProduction`, `assertProductionEnv`, `canonical_production`, the production approval envelope and the
  pinned production endpoint are never called; `PRODUCTION_DATABASE` is only read to report that the rig does not use it. The rehearsal uses the
  repository's own rehearsal path, which already exists for this purpose. No guard was edited.
- Credentials: ephemeral CA (2 days), server certificate (SAN `db`, `localhost`), a second unrelated CA, three random role passwords, an Ed25519
  approver key, an `age` key: all generated per run into a 0700 run directory, fictional, never printed. Secrets reach containers by `--env-file`.

## Inputs, and the exact-V1 gate

| Input | Meaning |
| --- | --- |
| `--v1-image REF` | The currently deployed production V1 image: `repo@sha256:<64 hex>` as before, **or** the bare immutable image ID `^sha256:[a-f0-9]{64}$` of an untagged imported OCI archive (the 2026-12-06 import: `sha256:f3000c6b…09ec7d`). |
| `--v1-proof FILE` | JSON `{"image":"<same ref>","imageId":"sha256:…","migrationTag":"00NN_…","observedFrom":"<manifest / host observation>"}` (`ref/v1-exact-proof.json`). |
| `--attested FILE` | `ref/attested-v1.json`. **Mandatory with a bare image ID**: its `image.manifestDigest` and `provenance.webManifestDigest` must equal the inspected ID. |
| `--archive-proof FILE` | `ref/image-archive-proof.json`: its `manifest` must equal the inspected ID and its `release` the attested revision. |
| ~~`--v1-run-args`~~ | Removed: the V1 container is now built by `smoke` in the production shape; an arbitrary-arguments escape hatch is not needed. |
| `--assume-v1-tag TAG` | Used only when there is no proof. Recorded `ASSUMED_NOT_OBSERVED`. Default `0023_production_purpose`. |
| `--tools-image IMAGE` | Local image with Node and this repository's dependencies. Default `teka-dec-auth-qa-8f554b25-tools:local`. Not verified to contain a compatible `node_modules`: `prepare_src` fails clearly if not. |

`v1_gate` yields **`EXACT_VERIFIED` only if**: an immutable `repo@sha256:` reference that does not look like a dev / earlier-phase / `:latest` / `:local` image, **or** a bare
`sha256:<64 hex>` that equals the locally inspected image ID; a proof naming the same reference; the image already present locally with an ID equal to the proof's; an observed migration
tag; platform `linux/amd64` (inspected; and equal to the attested platform); and, for a bare ID, the attested manifest digest (and the archive proof, when given) equal to that same ID. Anything else is
**`BLOCKED`** with a reason (`no_exact_v1_image_supplied`, `no_proof_supplied`, `image_not_present_locally`, `proof_rejected`). It never falls back to another image.
Local images such as `teka-edu-phase3e-app:*` are rejected by name even if supplied. Loading the real image is a separate Codex action.

Without the exact image the rehearsal still runs everything else, records `v1_rollback_exact_image: BLOCKED`, starts the schema at the **assumed** tag, and
the verdict is at best `PASS_WITH_BLOCKERS`.

## Sequence (maps to authorization section 4)

1. Rig up: PostgreSQL 17.11 (pinned digest), TLS 1.3 minimum, `hostssl … scram-sha-256`, `hostnossl … reject`, no host port.
2. TLS probes (stock `psql`, independent of the Node driver): `verify-full` with the ephemeral CA succeeds and reports TLSv1.3; an unrelated CA, plaintext, and a
   certificate-name mismatch are each refused.
3. Roles and database (`ensureRoles`, `ensureDatabase`; `teka_app` connection limit 20, `teka_migrator` 5, the production provisioning bounds), migrations to the V1 tag
   (journal truncated in a temporary copy; the repository is untouched), accepted curriculum import, seal `canonical_rehearsal` while empty (as production seals before accounts),
   then the repository's synthetic V1 fixture `deploy/ovh/backup/tests/fixtures/recovery_source_data.sql` (accounts, households, children, enrolments, invitations; triggers live).
4. `facts_v1` (strict): TLS 1.3, PG 17, owner, no PUBLIC connect, role attributes and memberships via `targetIssues` (only the two rig-by-construction deviations,
   database name and server address, are tolerated), and as `teka_app`: not superuser / BYPASSRLS, TLS, DDL and `drop` refused, no write on `teka_v2_release`.
5. Fingerprint (per-relation count + digest) = the V1 reference state.
6. **Pre-deployment encrypted backup A** (`pg_dump -Fc -C`, `pg_dumpall --globals-only`, media tree; `age`, straight from the pipe, no plaintext file), then **integrity verification**
   (ciphertext digest unchanged, decrypts, archive and tar list, a wrong key does not decrypt).
7. Apply all remaining migrations (N = journal entries after the V1 tag) in one drizzle transaction; fingerprint; **every V1 relation must be unchanged** (`fp-subset`).
8. Default-disabled check: all four switches false.
9. Media store: two synthetic packages built from the packaged PS lesson (variant A: two editions, yesterday and today; variant B: supersedes today with bumped media = new digests),
   installed as `<store>/<manifest sha>/…`, made read-only; manifest integrity verified through the repository's `verifyManifestStore` with the store mounted read-only.
10. Signed operations, each with a freshly signed Ed25519 approval verified by `verifyApproval` against the pinned key: calendar publication, publish A, invite two fictional households,
    `switches read-only`, `switches on`, publish B (coexisting manifest, older manifest re-verified), `history`, revoke one household, **emergency `switches off`** (unsigned by design), toggles closed.
11. **Progress write: `NOT_EXECUTED`.** The operator functions cannot create learner progress; that needs the V2 candidate app (routes + session). It is recorded as such, not simulated.
12. Application rollback: **not done in `run`** any more (a bare container cannot satisfy the production configuration validator). It is recorded `NOT_EXECUTED` (image proven) or `BLOCKED` (no proof); the exact-image
    rollback is the separate `smoke` command below. `run` still re-fingerprints: V1 data unchanged (`fp-subset` against step 5).
13. **Restore point B** (the "latest periodic backup"), verified; then a marker table is written after it (this is the RPO window), and `disaster` is marked.
14. **Total loss**: the PostgreSQL container and data volume and the media store are deleted. A fresh cluster is started (same TLS material), globals replayed, database restored with `pg_restore --create`,
    media extracted. Required: fingerprint equals the one taken before backup B, both manifests verify in the restored store, role / TLS / privilege facts hold, and the marker table is absent.
    Also restore point A into a scratch database and require equality with the step-5 fingerprint (the data-level rollback path; migrations are forward only).

## RTO and RPO: how they are measured, and what they are not

- **RTO** = `restore_verified` minus `disaster`: cluster re-creation, globals, database restore, media extraction, fingerprint equality, store verification, privilege facts. Per-step milliseconds are in `summary.json`.
- **RPO** = `disaster` minus `backup_b_snapshot` (start of the dump), plus the proof that a write made after the backup is gone (marker table). It describes the rehearsal's own gap, **not** a schedule.
- These are timings of a small synthetic fixture on one laptop with a local Docker VM. They are **not** a production RTO / RPO. A realistic figure needs the production backup cadence
  (`deploy/ovh/backup`, owned elsewhere), production data volume and network transfer; this harness supplies the method and the evidence format only. Do not quote the numbers as production commitments.

## Findings from reading the code (written before the run; the passed stages above are consistent with them, findings 2 and 3 remain design notes)

1. *(Withdrawn: this finding was stale.)* The earlier text said the production guard rejects the V2 schemas. The working tree's `targetIssues(f, sysid, schemas)` takes an explicit `"v1"` / `"v2-final"` expectation
   (`v2-final` = exactly `teka_v2`, `teka_v2_pilot`, `teka_v2_release`, each owned by `teka_migrator`, no CREATE for `teka_app` / PUBLIC, no PUBLIC USAGE), and `scripts/db/production/run.ts` selects it from the schemas present.
   `stages.ts facts` now passes `"v1"` before the V2 migrations and `"v2-final"` after, and `run.sh` checks the post-migration facts **strictly** (no tolerated issue). That is code reading, not an observed run.
2. The rehearsal path signs and verifies approvals but `loadPackage` refuses any package carrying a machine fiction marker; the synthetic packages here therefore carry none and rely on the approver
   attestation. The repository has no canonical package; the synthetic one proves mechanics, not content.
3. Restoring into a new cluster (or another name) makes the purpose seal read **closed** by design (the seal binds database name and cluster system identifier). Restoring B under the same name into a new
   cluster has a new identifier, so the class is expected to be `closed`; the rehearsal does not re-seal. How production re-seals after a restore is the recovery tooling's concern
   (`deploy/ovh/backup`, other worker); this harness does not claim it.

## Exact-image rollback smoke: `run.sh smoke` (see Results above for the outcome)

Order matters: run the `run` rehearsal first (it carries the journal fix through the encrypted backup / restore on its own rig), then `smoke`. The two rigs share no name, label, network or volume, and `down` / `smoke-down`
each remove only their own. Do not start either while the other's containers are mid-run in another session (a second `run` reuses `teka-p05c-net`).

**Gate.** Without `EXACT_VERIFIED` (see the table above) `smoke` creates nothing and exits. It never substitutes another image. The container is started from the inspected image ID, `--platform linux/amd64`, and the
identity step reads the running container's image back from Docker and fails if it differs.

**Rig (local Docker only, `teka-p05c-rb-*`, label `teka.p05c.rb=1`, nothing published):**
- `teka-p05c-rb-db`: `--internal`, explicit subnet `10.20.0.0/24`; PostgreSQL 17.11 (pinned digest) at fixed `10.20.0.2:5432`, TLS 1.3 minimum, ephemeral CA, server certificate with **IP SAN 10.20.0.2 only**,
  `hostnossl … reject`, `hostssl teka_production teka_app|teka_migrator 10.20.0.0/24 scram-sha-256` (production uses `10.20.0.1/32` after MASQUERADE: a stated deviation). Data directory on tmpfs.
- `teka-p05c-rb-edge`: `--internal`; the web container is attached to both (alias `tootiye-prod-web` on the edge). No route out exists, so mail cannot leave (blocked, not faked).
- Roles and database: `deploy/ovh/db/provision-teka-production.sql`, **unchanged**; a second run must refuse.
- Schema and seal: the repository's production migrator CLI (`scripts/db/production/run.ts`) from the tools image in migrator shape (`TEKA_ENV=production`, pinned endpoint, secrets read-only at `/run/secrets`,
  expected system identifier): `verify` (empty), `migrate --fresh --expect-final-tag <tag>` (all migrations through the pinned tag; `TEKA_RB_EXPECT_FINAL_TAG`, e.g. `0026_v2_release`; since the Phase 06 review fix R-02 the CLI refuses before any change when the tree's journal ends at another tag, so this rehearsal must be re-run on the exact release tree), `curriculum` twice, `seal` dry run, `seal --execute` (**the real `canonical_production` seal**), `verify` (v2-final facts).
- Data: the repository's fictional V1 fixture (`recovery_source_data.sql`, applied after the seal with triggers live). **This is a production-path rebuild with the same migrations and a fictional fixture, not a byte clone of
  the `run` rehearsal database** (that database is sealed `canonical_rehearsal` under another name and cannot be re-sealed; a copy would read `closed` by design). V2 pilot publications are therefore absent from it.
- Secrets: `teka_auth_secret`, `teka_database_url` (`teka_app@10.20.0.2:5432/teka_production`), `teka_db_ca.pem`, `teka_resend_api_key` (fake), `teka_edge_proof`, generated per run, fictional, in volumes owned `root:1000`
  mode `0440`, mounted **read-only** at `/run/secrets` (web and migrator volumes are separate: the web container never sees the migrator DSN).
- Web container: the flags and environment of `deploy/ovh/compose.production.yaml` at the working tree (user 1000:1000, read-only root, 64 MiB `noexec` tmpfs, `cap_drop ALL`, `no-new-privileges`, 512 MiB, 0.75 CPU, 256 pids,
  the same healthcheck, the production editorial pair). It is **not** verified byte-for-byte against the installed V1 Compose (`ref/attested-v1.json` records its SHA-256 `51150d3d…`); compare them before relying on "just like V1 Compose".

**Checks, in order:** `teka_app` facts as a stock `psql` client (verify-full against the IP SAN, TLS 1.3, not superuser / BYPASSRLS, class `canonical_production`, schema marker `0023_production_purpose`; an unrelated CA, plaintext and DDL are refused) →
fingerprints and journal before V1 → V1 up and healthy → private readiness (`/api/health/ready` from inside the container, as the release tool asks) → edge prober (`rollback-probe.mjs`, edge proof + `X-Forwarded-For: <public>, 172.30.10.3`):
liveness, readiness-via-edge 404, no-proof and internal-hop refusals, unauthenticated 401s, sign-up, sign-in refused before verification, **email verified in SQL by the harness** (no mail can leave), sign-in, `/api/v1/me`, tampered-cookie and no-proof
negatives, household list / create, child create / list, the child's **session history route**, another family's household 404 → readiness again → fingerprints and journal after: `teka_v2*` relations and the migration journal must be identical,
no `public` relation may lose rows (V1 may add its own), no suspicious log lines. Every step is an event; `summary.json` holds the verdict.

**What a PASS would and would not mean.** It would show that the exact V1 image starts, passes its own production configuration validator, connects to a forward-migrated (post-0026) database over pinned-IP TLS, reads `canonical_production` and the 0023 schema marker,
answers liveness / readiness, signs a synthetic adult in through the edge chain, serves profile / household / child routes and an (empty) history route, and leaves the V2 schemas and journal untouched. It would **not** show:
- progress replay or any V2 behaviour (`v2_progress_replay` is recorded `NOT_EXECUTED`; V1 has no V2 routes, and the V2 app is covered only by the existing focused runtime probes);
- history *content* (the synthetic child has no sessions; the route and the database read are exercised, a populated history is not), or any lesson / media route;
- real mail, Cloudflare, Traefik, WireGuard (`10.20.0.1` source), the host firewall rules, `teka-release.sh` locking or the real Compose network names;
- production data volume, timing or a production RTO / RPO;
- the SHA-256 identity of the installed V1 Compose file;
- a populated V2 release state in the V1 database (see Data above).
Expected first-run defects: the tools image may export `NODE_OPTIONS` / `PG*` / proxy variables, which the production validator refuses; the repository copy's permissions under Docker Desktop's uid mapping; amd64 emulation slowness against the 240 s health wait;
a 10.20.0.0/24 overlap with an existing local network (the create fails loudly); a verification-email trigger that refuses the harness's `UPDATE`; request-shape differences in the V1 routes at `17d3b785` versus the working tree the probe was written against.

## Not covered

Production-shaped Compose and `teka-release.sh` locking (the other worker's `deploy/ovh`; `smoke` uses `docker run` with the Compose flags instead); learner progress writes and historical-edition reads through the V2 app; the production
endpoint outside an isolated network (`10.20.0.2` and `teka_production` exist **only** inside `smoke`'s `--internal` rig, never on a host network); mail delivery; capacity.

## Bounded QA commands (each needs local Docker; no network access and no credentials)

Authoring-time checks, run from the worktree root:

    bash -n scripts/v2/phase05c-rehearsal/run.sh
    python3 -I -m py_compile scripts/v2/phase05c-rehearsal/evidence.py
    bash scripts/v2/phase05c-rehearsal/run.sh v1check                       # expect BLOCKED no_exact_v1_image_supplied
    echo '{}' > /tmp/p.json; bash scripts/v2/phase05c-rehearsal/run.sh v1check --v1-image teka-edu-phase3e-app:latest --v1-proof /tmp/p.json   # expect BLOCKED (never a substitute)

`stages.ts` has not been type-checked or linted. The first `run.sh run` compiles it through `tsx` (no type check). A `tsc --noEmit` / ESLint pass needs the repository dependencies (none are installed in this worktree) and is still to do.

Full rehearsal (about minutes; needs the pinned `postgres:17.11-bookworm` digest, `curlimages/curl:8.10.1` (only for the V1 probe), the tools image and `age`, `openssl` on the host; pulls nothing):

    bash scripts/v2/phase05c-rehearsal/run.sh run --run-dir "$(mktemp -d)/p05c"            # exact image BLOCKED
    REF=<ref dir>                                                                            # holds the proofs listed above
    IMG=sha256:f3000c6b62248f6090bfaf71556ee7b2b0d0552455d01ed8e9ca4be82d09ec7d
    bash scripts/v2/phase05c-rehearsal/run.sh v1check --v1-image "$IMG" --v1-proof "$REF/v1-exact-proof.json" --attested "$REF/attested-v1.json" --archive-proof "$REF/image-archive-proof.json"
    bash scripts/v2/phase05c-rehearsal/run.sh run   --v1-image "$IMG" --v1-proof "$REF/v1-exact-proof.json" --attested "$REF/attested-v1.json" --archive-proof "$REF/image-archive-proof.json"
    bash scripts/v2/phase05c-rehearsal/run.sh smoke --v1-image "$IMG" --v1-proof "$REF/v1-exact-proof.json" --attested "$REF/attested-v1.json" --archive-proof "$REF/image-archive-proof.json"
    bash scripts/v2/phase05c-rehearsal/run.sh down          # removes only the `run` rig (teka-p05c-*, label teka.p05c=1)
    bash scripts/v2/phase05c-rehearsal/run.sh smoke-down    # removes only the `smoke` rig (teka-p05c-rb-*, label teka.p05c.rb=1)

Read `<run-dir>/evidence/summary.json` (verdict, `rtoMs`, `rpoMs`, per-step ms), `<run-dir>/log.txt`, `<run-dir>/evidence/*.json`. The run directory holds fictional secrets: delete it afterwards.

## Known limitations of the harness itself

- Executed once per Results above (single run, local). The list below was written before execution and is kept as a caution for other hosts; likely issues: tools image dependency mismatch with this commit; `age`/`bash 3.2` differences; the synthetic package's calendar profile or objective not matching the foundations
  fixture (`calendar_state` / `route_refused`); `loadPackage` / manifest validator details; `pg_restore --create` ownership on the fresh cluster; `curl` image presence.
- Container run as the host uid against bind mounts depends on the Docker VM's ownership mapping.
- Fingerprints are `md5` of row text per relation: equality is strong evidence, not a proof of byte-identical storage, and they ignore sequences, large objects and permissions (privileges are checked separately by `facts`).
- The 'media' backup is of the rig's store; the media size is tiny.
