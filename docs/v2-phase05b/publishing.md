# Phase 05-B operator publishing (local rehearsal only)

Written 2026-12-05, updated 2026-12-06 (several manifests, signed canonical calendar and activate). Evidence: the offline
selftest (`scripts/v2/release.selftest.ts`) and the focused fictional integration suite (`tests/integration/v2-release.test.ts`,
lab database only); exact totals are in the report. **No live or production execution.** Authorizes nothing. No approval,
key or canonical package exists in the repository.

## Source

| File | Content |
| --- | --- |
| `scripts/operator/v2-release.ts` | CLI |
| `scripts/v2/release-lib.ts` | validation, approval check, guards, SQL |
| `scripts/v2/release.selftest.ts` | offline guard checks (no SQL path) |

## Settings

| Variable (operator shell only) | Value |
| --- | --- |
| `TEKA_V2_RELEASE_EXERCISE` | exactly `local_rehearsal_only` |
| `TEKA_ENV` | `test` or `ci`; `NODE_ENV` must not be `production` |
| `DATABASE_MIGRATOR_URL` | local, user `teka_migrator`, database `teka_test_*` / `teka_e2e_*` |
| `TEKA_V2_APPROVER_KEY_SHA256` | SHA-256 of the approver's Ed25519 public key (SPKI DER), obtained from the approver separately |
| `TEKA_V2_FOUNDATION` | `fixture`, **for the `calendar` command only**: the repository importer's own gate |

The database must be migrated through 0026 and sealed `canonical_rehearsal` (`npm run operator:seal-purpose`).
Every transaction checks role, non-superuser / non-BYPASSRLS, database name, purpose class, presence of 0026 and that
`teka_app` has no write privilege on the release tables. `canonical_production` is refused by name.

## Commands

`tsx scripts/operator/v2-release.ts <command> --operator "<who>"`

| Command | Options | Approval for `--execute` |
| --- | --- | --- |
| `calendar` | | yes |
| `publish` | `--package <dir>` `[--pins ledger.json]` `[--media-store <dir>]` | yes |
| `invite` | `--time-zone` (id typed, hidden) | yes |
| `revoke` | (id typed, hidden) | no |
| `switches` | `--state on\|read-only\|off` | yes, except `off` |

Dry run is the default, connects to nothing and prints the digests to be approved. It therefore does **not** check
database state (purpose, calendar, routes, household count). `invite` and `revoke` need a terminal even in a dry run.
`--execute` also needs `--database <name>` and the typed phrase `<command> <name>`.

Order: `calendar`, `publish`, `invite`, `switches --state on`. Stop: `switches --state off`.

## Approval

The approver signs the exact file bytes with their own Ed25519 key; the tool never creates a key or approval.
`--approval approval.json --signature approval.sig` (base64) `--approver-key approver.pem`.

All fields are required: `schema` (`teka-v2-release-approval/1`), `action` (`calendar|publish|invite|activate`),
`subjectSha256` (from the dry run), `mediaManifestSha256` (publish; otherwise `null`), `purpose`
(`canonical_rehearsal`), `databaseName`, `operator` (equals `--operator`), `approvedBy`, `approvalReference` (≤ 80),
`approvedAt`, `expiresAt`, `actorUserId` (publish: uuid; otherwise `null`), `attestsNoFictionalContent` (true for
publish), `acknowledgesProvisionalCurriculum` (true for calendar: the release source says `provisional`).

`audioGateSha256` (09-A.2, TD-72; `publish` only, REQUIRED there, absent or null otherwise): sha256 of the audio gate file
given with `--audio-gate`; the production schema has the same member (template
`docs/v2-phase09a2/release/publish-envelope-production.TEMPLATE.json`). A publish envelope without it is refused
(`approval_mismatch`).
`approvedBy`, the reference, operator, approval digest and key prefix are stored in `edition_approval`.
`actorUserId` is attribution only: not a login and not checked against an account or role.
An approval can be reused until it expires.

## Package

A directory with `package.json`, `manifest.json` (`teka-v2-release-media/1`, eligibility `invited_household_pilot`)
and the digest-named media files. Symlinks and non-regular files are refused.

```
{ "schema": "teka-v2-canonical-package/1", "contentOrigin": "canonical",
  "sourceReleaseId": "fr-cycle1-2026-2027",
  "calendar": { "profileId": "drc-preschool-2026-2027", "versionNo": 1 },
  "editions": [ { "lessonKey": "...", "versionNo": 1, "grade": "PS", "date": "YYYY-MM-DD", "slot": 1,
                  "supersedes": null, "resumePolicy": null, "contentPin": "<sha256>", "content": { teka-v2-pilot/1 } } ] }
```

`contentPin` is SHA-256 of `canonicalJson(content)` (`src/server/v2/application/importer.ts`). One package is one
transaction. Editions are only inserted: an identical `(lessonKey, versionNo)` is `unchanged`, a differing one is
refused. A correction takes the next version and names the visible edition in `supersedes`. `--pins` takes an array of
`{lessonKey, versionNo, contentPin}`; a changed pin is refused and new ones are printed as `appendedPins`. The tool
writes no file, so append and keep the ledger yourself.

Fiction check: refuses fixture / provisional / authoring markers (keys and values). It cannot judge prose; the
approver attests that. `content/v2/phase05b` and the September candidates are `authoring_only` and are not packages.

## Several manifests (`--media-store`)

What the app does (`src/server/v2/pilot/media.ts`, read, not changed): for a media request it takes the manifest digest
recorded in `edition_approval` for each granting edition (at most `PILOT_MEDIA_MAX_MANIFEST_CANDIDATES` = 16 are
tried; the rest are silently ignored), loads `<TEKA_V2_RELEASE_MEDIA_ROOT>/<digest>/manifest.json` (or
`<root>/manifest.json` only if that subdirectory does not exist), requires its bytes to hash to exactly that digest,
validates it as a release manifest, and verifies the media bytes on every request.

Therefore a package whose `manifest.json` differs from earlier approvals is accepted only when:

1. `--media-store <dir>` is given: the exact local directory the app serves from, an absolute real path (no symlink,
   equal to its realpath) that **this process cannot write to** (`chmod -R a-w`; running as root is refused because
   it cannot be shown read-only). There is no environment fallback and no default.
2. **Every** digest already recorded in `edition_approval`, plus the new one, resolves in that store the way the app
   resolves it, is a regular file, hashes to its digest, has no fixture marker and parses with the release
   validator. Anything missing, altered or invalid refuses (`manifest_store_entry`, `manifest_invalid`,
   `fiction_refused`, `manifest_store_unsafe`, `manifest_store_writable`).
3. Together they number at most 16 (`manifest_candidates_exceeded`).

Without `--media-store`, a second digest still refuses with `manifest_would_orphan`, as before. The check runs inside
the publication transaction, so a refusal changes nothing. Existing editions are only ever reported `unchanged`
(their content pin and their recorded manifest must be among the verified digests, otherwise `pin_rewrite`); no
approval row is updated and `--pins` entries are never rewritten.

Limits: it reads manifests, not media bytes of earlier packages (the app re-verifies those on every request, and
`loadPackage` verifies the new package's bytes). It cannot prove the path is the one the app mounts; the operator
asserts that by choosing it and the approver should name it in the approval reference. The new package directory must
be installed into the store as `<store>/<sha256 of its manifest.json>/` **before** `--execute`, otherwise its media
would not be served. A dry run with `--media-store` verifies only the new manifest (it never opens the database).

## Approver key pin, terminal, local rehearsal

- **Key pin.** `TEKA_V2_APPROVER_KEY_SHA256` is set by the operator in their own shell from a fingerprint the approver
  gave through a separate channel. The `--approver-key` file is only the key material to verify with: it is trusted
  only if its SPKI-DER SHA-256 equals the pin, and an unset pin refuses (`approver_key_unpinned`). A key file
  shipped next to an approval therefore proves nothing by itself. The signature covers the exact approval bytes.
- **Terminal.** `--execute` and the household id for `invite` / `revoke` need an interactive terminal on both stdin
  and stdout (`tty_required`); nothing is read from a pipe or argv. Order for `--execute`: approval verified, then
  the local guard, then the typed phrase `<command> <database>`, then the first connection. A dry run of `calendar`,
  `publish` and `switches` needs no terminal and opens no connection.
- **Local rehearsal only.** `--execute` works only when `TEKA_V2_RELEASE_EXERCISE=local_rehearsal_only`,
  `TEKA_ENV` is `test`/`ci`, `NODE_ENV` is not `production`, and the migrator URL is a local `teka_test_*` /
  `teka_e2e_*` database; the database must also be sealed `canonical_rehearsal`. None of this is relaxed by
  `--media-store`. The store option reads files only.

## Production operator path (offline selftest and fictional integration only; NEVER run against any service)

Authorizes nothing. `--production` on `scripts/operator/v2-release.ts` selects it. `assertExercise` / `assertPurpose`
and the local rehearsal path are unchanged and still refuse production; the selftest asserts that.
`npx tsx scripts/v2/release.selftest.ts` must pass first.

**Commands.** `calendar`, `publish`, `invite`, `revoke`, `switches --state on|read-only|off` are all implemented with
offline canonical guards. **Implementing them is not authorization to run any of them.** Production activation and
deployment remain the owner's separate decision; nothing was run against any service.
- `calendar`: owner envelope `action: "calendar"`, `subjectSha256` = the foundations package digest the dry run prints,
  `manifestDigests: null`. In the one guarded `withProduction` transaction: `importFoundationsDraftInTransaction`
  (`importer.ts`; the existing `importLocked` flow under `V2_IMPORT_LOCK`, publish = false) then the reviewed
  `publishCalendarRelease`. **Atomic**: a refusal rolls back both. The draft operation accepts only an already open,
  guarded transaction on an existing client (checked with a savepoint), makes no connection and never begins, commits
  or rolls back; it re-checks the ACTUAL role (`teka_migrator`, session and current, no superuser/BYPASSRLS), database
  and sealed purpose (`canonical_production`), requires `pkg.kind = foundations` with no lesson, assignment or media,
  and leaves `importV2Package` and its test/ci/disposable gate untouched. Lock order: operator lock, then import lock.
- `switches --state on|read-only`: envelope `action: "activate"`, `subjectSha256` = `digestOf({action:"activate",
  ...switches})` of that exact state (so read-only and on cannot be swapped), `manifestDigests` = the exact sorted list
  recorded in the database, and `--media-store` (read-only, every recorded manifest verified). All reads come first,
  then the single write. Refused: ambiguous toggle state (not exactly on / read-only / off), `off` straight to `on`
  (read-only first: no implicit enablement), fewer than 1 or more than 5 admitted households, no published calendar,
  no visible edition or any visible edition that is not canonical and approved for its exact content, a manifest set
  that differs from the envelope. Already in the requested state: nothing is written. `off` is unchanged (no envelope).
- "Signed backup receipt" is the existing signed `attestsBackupReceipt: true` in the envelope; the tool verifies no
  receipt file or hash. If the owner wants a receipt digest bound into the envelope, that is a schema addition.

**Dry run** (default, with `--production`): offline, reads no secret and opens no connection; prints the digests an
envelope must name. `publish` needs `--package` and `--media-store` even here.

**`--execute --production` requirements, all checked before any secret is read or connection opened:**
1. `TEKA_V2_RELEASE_PRODUCTION=canonical_production_owner_signed` (separate opt-in; any other value, or the rehearsal
   variable `TEKA_V2_RELEASE_EXERCISE`, refuses). Without `--production` that variable makes `--execute` refuse.
2. `TEKA_ENV=production`, `TEKA_CONFIRM_DATABASE=teka_production`, `TEKA_EXPECTED_SYSTEM_IDENTIFIER=<owner-recorded>`,
   and the native checks (`refusedEnvironmentIssues`): no `DATABASE_*URL`, `PG*`, proxy, TLS override, mail or editorial
   variable; additionally no public-URL / integration variable (`NEXT_PUBLIC_*`, `BETTER_AUTH*`, `RESEND*`, `SMTP*`, ...).
3. `TEKA_V2_PRODUCTION_APPROVER_KEY_SHA256`: a pin distinct from the rehearsal pin.
4. Envelope (`--approval`, `--signature`, `--approver-key`), schema `teka-v2-release-approval-production/1`, Ed25519
   over the exact bytes, signed by the pinned key. Exact: `action` (publish|invite|calendar|activate), `subjectSha256`, `purpose`
   `canonical_production`, `databaseName` `teka_production`, `clusterSystemIdentifier` (equals the environment value),
   `operator` (equals `--operator`), unexpired, valid at most 24 h, `attestsBackupReceipt` true (publish also
   `actorUserId` and `attestsNoFictionalContent`). A rehearsal envelope fails the strict schema; a production one fails
   the rehearsal verifier.
5. `--database teka_production`, then the ordinary typed phrase `<command> teka_production` on a terminal.
6. Then, via the repository's own `readMigratorSettings` / `connectMigrator` / `assertDedicatedTarget`
   (`scripts/db/production/`): secret files `teka_migrator_database_url` and `teka_db_ca.pem`, pinned private endpoint,
   Teka CA with TLS 1.3 and pinned identity, `teka_migrator`, PostgreSQL 17, cluster identifier, role model. Then in the
   transaction: not superuser / BYPASSRLS, `current_database()`, class exactly `canonical_production`, 0026 present,
   `teka_app` has no write on the release tables. Any `ProductionDbError` becomes `production_target`; no driver text.

**Publish.** `--package` (verified offline like the rehearsal), `--media-store` mandatory. The envelope lists
`manifestDigests`: sorted, unique, containing the new manifest. In the transaction the tool reads every digest recorded
in `edition_approval`; the envelope list must equal recorded + new exactly (`approval_mismatch` otherwise), at most 16,
and every one must resolve in the read-only store (`verifyManifestStore`). Only then does the shared publisher run.

**Deliberate deviations to confirm.** `revoke` and `switches off` need no envelope (same rule as the rehearsal: the
off switch must always work) but keep every other guard. `invite` and `revoke` take the household id at the terminal.

**Offline canonical guards (scripted client, `release.selftest.ts`):** the draft operation's refusals (no transaction,
wrong role, session role, elevation, database, purpose, missing schema, non-foundations kind, lessons / assignments /
media) all happen before the lock and before any write; the calendar subject check; switch-state classification and
ordering; every activation refusal leaves no write; the envelope rules for calendar and activate. The focused fictional
integration suite exercises the SQL paths on a lab database only.

**Unresolved (needs real infrastructure and owner authorization):**
- Pinned TLS end to end: the handshake, target proof and `assertConnection` against a real `canonical_production`
  were never run. The selftest injects dependencies that must never be called.
- Installer / one-shot command integration: the migrator image has no `v2-release` entrypoint; see the Compose proposal.
- Owner authorization: signed envelopes, the production approver pin, the cluster identifier and a backup receipt.
- Acceptance checks before any real `--execute`: dry run, then a rehearsal-rig run of the same code, then the owner's
  written go-ahead. The first production use is also the first test of the TLS path.

**Compose release commands (proposal only, not added anywhere).** Run like the DB operations of `RUNBOOK.md` §5.3: a
separate one-shot `migrator`-style container on the private egress network with `TEKA_SECRETS_DIR`, the store mounted
read-only, and the approval files mounted read-only, for example
`... compose.migrator.yaml run --rm -it -e TEKA_V2_RELEASE_PRODUCTION=canonical_production_owner_signed -e TEKA_V2_PRODUCTION_APPROVER_KEY_SHA256=<pin> -e TEKA_EXPECTED_SYSTEM_IDENTIFIER=<owner-recorded> migrator v2-release --production --execute ...`.
That needs an entrypoint command in the migrator image and a `-it` terminal (the tool refuses a pipe), plus the
supervisor's decision on whether the owner-signed release record (`teka_release.py`) should also bind this envelope.
Nothing was changed in `deploy/ovh`.

**No exposure / no start.** Output carries digests, record keys and fixed codes only, never a URL, DSN or driver text.
The tool never starts, restarts or calls the app, mail or any integration.

### Earlier design notes (superseded where they conflict with the above)

1. A **separate** runner (as `scripts/db/production/`), never a mode of `v2-release.ts`, run on the host by a named
   operator with its own written authorization, after a restorable backup receipt (see `rollout.md`).
2. It reuses `loadPackage`, `verifyApproval` and `verifyManifestStore` unchanged, so the offline checks are identical
   to the rehearsal.
3. A distinct approval schema and purpose (`canonical_production`) signed by a distinct, separately pinned key; an
   approval for rehearsal is never valid for production and vice versa. The approval names the database identity,
   the package digest, **the full list of manifest digests expected in the store** and the store path.
4. Preconditions refused before connecting: database purpose sealed `canonical_production`, `teka_migrator` without
   superuser / BYPASSRLS, store read-only and listing exactly the approved digests, approval unexpired, two-person
   typed confirmation. The first production run is a dry run that records digests only.
5. Credentials come from the host secret store at run time, never from argv, files in the repository or output.
   Output carries digests and record keys only. Switches stay behind the same `off` always-available rule.
6. Review gates before any enablement: security review of the runner, a rehearsal with two real manifests in a
   disposable store, and the owner's go-ahead. Until all hold, production publishing remains impossible by design.

## Refusals

`unsafe_path`, `file_unreadable`, `invalid_json`, `*_invalid`: fix the input. `fiction_refused`, `media_unresolved`,
`pin_mismatch`, `pin_rewrite`: the content is not what may be published. `signature_invalid`, `approver_key_unpinned`,
`approval_mismatch`, `approval_expired`: obtain a correct approval. `exercise_guard`, `production_refused`,
`purpose_refused`, `connection_refused`, `permissions_unexpected`: wrong target; do not work around.
`calendar_state`, `route_refused`, `invitation_conflict`, `household_limit`, `switch_state`: database state differs.
`manifest_would_orphan`, `manifest_store_*`, `manifest_candidates_exceeded`: see "Several manifests".

## SQL changes needed (for the supervisor; 0026 was not edited)

1. **Second media batch: resolved without SQL** (follow-up 2026-12-06). The earlier reasoning assumed one
   mutable manifest. The app instead serves each edition from the immutable per-SHA directory recorded for it
   (`<root>/<sha256 of manifest.json>/`), up to 16 manifests per request, so old digests need no re-approval and no
   approval row or pin is rewritten. See "Several manifests" below. A primary key change is no longer needed.
2. No columns for provenance (package digest, signature, key). It is packed into `approval_reference` (≤ 300).
3. No audit history for invitations or switches: re-inviting overwrites `invited_at` / `revoked_at`.

## Deliberate limits and open points

- Production path exists in code (see above), is unreviewed and unrun against any service, and needs the owner's
  authorization, a backup receipt and the unresolved items listed there. Do not relax `assertExercise` to get there.
- Production `calendar` is atomic (draft import and publication in one guarded transaction). It publishes the
  foundations package, which the importer itself never publishes: please confirm this is intended. The rehearsal
  `calendar` still uses the importer's `fixture` gate (`TEKA_V2_FOUNDATION=fixture`).
- Profile id and year are fixed to 2026-2027. No calendar corrections or overrides, no withdrawal command, no package
  builder.
- The self-test is not part of `npm run test:unit`; run it explicitly.

## Deployment-plan handoff

1. `npm run typecheck && npm run lint && npx tsx scripts/v2/release.selftest.ts`.
2. Disposable database: create, migrate through 0026, seal `canonical_rehearsal`.
3. With a clearly synthetic approver key and synthetic households: `calendar`, `publish`, five `invite` plus a refused
   sixth, `switches on`, family read, `revoke`, `switches off`. Rerun `calendar` and `publish` (expect `unchanged`).
4. Check negatives: altered package, expired approval, symlinked media, fixture package, app role.
5. Two packages with different manifests: publish the first, install both `<sha>/` directories into a locked store,
   publish the second with `--media-store` (expect success), then remove one earlier directory or alter a byte and
   expect `manifest_store_entry`. Run `npx tsx scripts/v2/release.selftest.ts` (offline store checks).
6. Settle the production runner design above before any production plan.
