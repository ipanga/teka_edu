# V2 media overlay: later application and rollback

**Nothing in this procedure has been run against production. It authorizes nothing.** Only synthetic local evidence exists (see the gate table). Every block belongs to a later window with its
own written production authorization. `<…>` is fixed at approval time. Stop on any mismatch. Resource changes are not
part of this procedure ([../rollout.md](../rollout.md) is a separate, unapproved plan).

## 0. Gates that must be closed first

| # | Gate | State on 2026-12-06 |
| --- | --- | --- |
| A | **Root-level manifest dependency.** Media serving, the daily lesson and the library read `<root>/<digest>/`. Shared mascot and tutorial media use a separately approved exact digest, not an unpinned root-level `manifest.json` | **Resolved in code, not in production.** Optional exact `TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256` names the shared root-level manifest; its value is fixed at approval time. **Human clearance of the shared media remains open** (rights pending) |
| B | A teka-release.sh release containing V2-aware code is deployed, verified, and `releases/teka.env` exists. **Phase 08 order: AFTER gate C** (the 07-D.1/08 app needs 0031; its readiness refuses a database without 0024–0031) | Not done |
| C | Migrations through `0031_v2_not_assessed.sql` (0024–0031, 8 migrations; Phase 08 correction, formerly "through 0026") applied under its own authorization (§2), BEFORE gate B | Not applied to production (final 0026 applied and repeated in the lab). Synthetic candidate recovery with the final 0026 (27 migrations in total) passed: 98 relations, 12439 rows, 1311 pins, 0 unresolved. A separate app fallback accepted the Phase 05 verified PS/MS/GS data, including completed history. Synthetic evidence, not production approval |
| D | Compatibility of the **previous** application image with the migrated database proven (rollback target) | **Local only (Phase 08):** the exact V1 image `sha256:f3000c6b…` served a 0031 database holding V2 learner rows on the production-shaped rig (`scripts/v2/phase05c-rehearsal/upgrade.sh`, R10 in `docs/v2-phase08/readiness/RELEASE-GATES.md`). Production: unverified |
| E | Reviewed production route for calendar, publication, approvals, invitations and switches | **Written, not authorized.** `scripts/operator/v2-release.ts --production` has signed, offline-guarded `calendar` (atomic draft import and publication), `publish`, `invite` and `switches on\|read-only` (activation needs read-only before on, exact manifests, 1..5 unrevoked admissions, canonical approved visible editions and a published calendar); `switches off` and `revoke` need no envelope. Evidence: offline selftest and focused fictional integration, no live execution. **Open:** pinned TLS end to end, installer / one-shot command integration (no migrator entrypoint), owner authorization and acceptance checks (see `../publishing.md`) |
| F | Second media batch: multiple per-SHA approved manifests (`scripts/v2/release-lib.ts`, app resolution per digest) | Supported in code; not executed in production. An approval is still one immutable row per edition |
| G | Media root included in an encrypted backup with a tested restore | **Tooling and a local restore rehearsal only (2026-12-08):** `scripts/v2/media-backup/teka_media_backup.py`, procedure and MH-2 rule in `docs/v2-phase07b/ops/MEDIA-BACKUP.md`, evidence in `docs/v2-phase07b/ops/REHEARSAL.md`. **Production: not done** (install, schedule, off-site copy and a production restore drill each need owner authorization) |
| H | Manual `docker compose up` is an exception to "run only through teka-release.sh". Owner accepts it, or the tool is changed and tested to take the overlay | Open. A local `docker compose` render passed with every release flag empty, a read-only bind, and limits unchanged at 0.75 CPU / 512 MiB. Not applied anywhere |

## 1. Paths

```sh
ROOT=/srv/tootiye/production
BASE=$ROOT/kit-teka/compose.production.yaml          # ACTIVE file; never edited by this procedure
OVER=$ROOT/kit-teka/compose.v2-release.yaml          # new, from compose.v2-release.proposal.yaml
REL=$ROOT/releases/teka.env                          # written by teka-release.sh; never edited by hand
OPT=$ROOT/v2-release.env                             # new, root 0600, no secrets
MEDIA=$ROOT/media/v2-release                         # new, proposed location
```

The dormant `/srv/tootiye/production/kit/` is the older kit. Do not edit or use it here.

Every later example quotes these variables (`"$ROOT"`, `"$OPT"`, …) so a path with whitespace is never split. The
`<…>` placeholders below are always assigned inside single quotes, so `<`, `>` and spaces stay literal.

Host env file `$OPT` (plain `KEY=value` lines, no quotes, no `export`) uses **host-side names**. The Compose overlay maps
them to the app's variables, for example `TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256_OPT_IN` (host) becomes
`TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256` (app). Never write the app-side name into `$OPT`.

Run every Compose command with a clean environment, because exported variables override `--env-file`:

```sh
dc() { sudo env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin docker compose -p tootiye-prod "$@"; }
# Base only, and base plus overlay. Both pass every path quoted.
dc_base() { dc --env-file "$REL" -f "$BASE" "$@"; }
dc_over() { dc --env-file "$REL" --env-file "$OPT" -f "$BASE" -f "$OVER" "$@"; }
```

## 2. Migrations 0024–0031 (separate authorization; Phase 08 correction, formerly "Migration 0026")

Follow `deploy/ovh/RUNBOOK.md` § 6 step 3 and `docs/v2-phase07c/ops/README.md` § 1.1: verified encrypted
pre-migration dump (`RECEIPT VALID`), then the one-shot migrator of the reviewed release through `teka-dbops.sh`:

```text
… migrator <sha> -- verify                      # production's recorded head: expected 24 migrations (0023_production_purpose)
… migrator <sha> -- migrate --backup-sha256=<hex of the verified dump> --expect-final-tag 0031_v2_not_assessed
                                                # expected: 8 pending (0024 … 0031), "migrate ok: applied 8, 32 recorded"
… migrator <sha> -- verify                      # "verify ok: 32 migration(s) recorded"
```

- This runs BEFORE the V2-aware application is deployed (gate B). The exact V1 image keeps serving on the migrated
  database: its readiness reads only `public.teka_schema_release()`, which every V2 migration leaves at
  `0023_production_purpose`.
- Review the exact SQL of 0024–0031 (pins: `docs/v2-phase07c/ops/README.md` § 1.0). Read the real applied list first
  (step `verify`); production's head is inferred, not yet recorded.
- After it, both `teka_v2_release` switches are false and no household is invited. `canonical_db()` also requires the
  sealed `canonical_production` class.
- 0026 adds a foreign key to `public.household` (brief lock on a V1 table), replaces `teka_v2_pilot.family_open`,
  replaces two checks on `lesson_edition` and adds restrictive RLS policies. `public.teka_schema_release()` is unchanged
  by every migration 0024–0031.
- Forward only in normal operation. Application rollback (to V1) does not undo it and needs no down script and no
  rollback preflight (the preflight concerns a 07-C application target only; production never ran 07-C or 07-D). The
  reviewed emergency down scripts exist (0031 → 0030 → 0029 → 0028 → 0027, files and pins in
  `docs/v2-phase07c/ops/README.md` § 1.0) and run only on an explicit owner decision, as `teka_migrator`. Do not
  hand-write another one. No down script exists for 0024, 0025 or 0026, so the chain ends at 0027. A full undo of 0024–0031 means restoring the
  verified pre-migration dump. That restore loses **every** write since the snapshot, V1 included: accounts,
  households, children, sessions, mail ledger, plus all V2 rows. It is a disaster-recovery decision for the owner,
  not a rollback step.
- **Cascades from V1 rows into V2 learner history.** Two V2 → V1 foreign keys are `ON DELETE CASCADE`, and they
  chain on:
  - `public.household` → `public.child_profile` → `teka_v2.child_grade_enrollment` → `teka_v2_pilot.lesson_attempt` →
    `attempt_event` and `attempt_not_assessed`;
  - `public.household` → `teka_v2_release.pilot_household`.

  The V2 guard triggers fire on INSERT/UPDATE only (TRUNCATE is refused). So a row DELETE of a household or child
  silently erases that child's V2 history.

  Who can trigger it today:
  - `teka_app` has no DELETE on household, child_profile or auth_user, so neither the V1 nor the V2 app can.
  - better-auth `deleteUser` is disabled (`src/server/auth/auth.ts:452`).
  - No script under `scripts/` or `deploy/` deletes these rows. The operator and recovery scripts delete only auth
    session, challenge, permit and verification rows (`scripts/operator/*-lib.ts`, `deploy/ovh/backup/teka_db_recovery.py`).
  - `teka_migrator` and the superuser *do* hold DELETE.

  Rule: never hand-delete a household, child or user in production. Any future purge or erasure procedure must
  account for the V2 history first (owner decision).

## 3. Install media (private, read-only, digest-addressed)

Layout: `$MEDIA/<sha256 of manifest.json>/{manifest.json, <sha256>.<ext>}`. Manifest schema
`teka-v2-release-media/1`, eligibility `invited_household_pilot`, at most 2048 assets and 1.5 MiB. The digest must equal
`media_manifest_sha256` in the recorded approval. Container user is `1000:1000`.

```sh
D='<64 lowercase hex manifest digest from the signed approval>'
PKG='<absolute path of the reviewed package dir>'
case "$D" in *[!0-9a-f]*) echo "D is not lowercase hex" >&2 ;; esac; [ "${#D}" -eq 64 ] || echo "D is not 64 characters" >&2   # stop if either message printed
INCOMING="$MEDIA/.incoming-$D"

sudo install -d -o root -g 1000 -m 0750 "$ROOT/media" "$MEDIA"   # check parents are not group/world writable
sudo test ! -e "$MEDIA/$D"                                       # never overwrite an existing digest folder
sudo install -d -o root -g 1000 -m 0750 "$INCOMING"
# manifest.json plus the media files only; package.json is NOT copied. A literal loop, so no brace expansion or empty glob.
sudo sh -c '
  set -e
  src=$1; dst=$2
  install -o root -g 1000 -m 0440 "$src/manifest.json" "$dst/"
  for f in "$src"/*.png "$src"/*.webp "$src"/*.mp3 "$src"/*.ogg "$src"/*.wav; do
    [ -e "$f" ] || continue
    install -o root -g 1000 -m 0440 "$f" "$dst/"
  done
' sh "$PKG" "$INCOMING"
sudo sha256sum "$INCOMING/manifest.json"                         # must equal $D
sudo sh -c 'cd "$1" && for f in *.png *.webp *.mp3 *.ogg *.wav; do [ -e "$f" ] || continue; echo "${f%.*}  $f"; done | sha256sum -c --quiet' sh "$INCOMING"
sudo find "$INCOMING" -type l                                    # must print nothing
sudo mv "$INCOMING" "$MEDIA/$D"
```

Also check that the file set equals the manifest entries. No web server, Traefik route or `public/` path may expose
`$MEDIA`. Never delete a digest folder that an approval references.

## 4. Apply the overlay, still disabled

Preconditions: gates closed; no `teka-release.sh` running (`pgrep -fa teka-release.sh`), since manual Compose does not
take `releases/.lock`; outside a FootRDC peak and the 02:00 UTC backup.

```sh
OVERLAY_SRC='<absolute path of the reviewed overlay file>'
sudo sha256sum "$BASE"    # expected 51150d3d…31ebd as captured 5 Dec; a later reviewed release may differ: record it
sudo "$ROOT/kit-teka/teka-release.sh" --root "$ROOT" status
sudo docker inspect tootiye-prod-web -f '{{.Image}} {{.RestartCount}} {{.HostConfig.Memory}} {{.HostConfig.NanoCpus}}'
sudo cat "$REL"           # image ID and secrets directory path only; image must match the running one
sudo install -o root -g root -m 0644 "$OVERLAY_SRC" "$OVER" && sudo sha256sum "$OVER"
sudo install -o root -g root -m 0600 /dev/null "$OPT"
printf 'TEKA_V2_MEDIA_HOST_ROOT=%s\n' "$MEDIA" | sudo tee "$OPT" >/dev/null
dc_over config --quiet
dc_over up -d --no-build --no-deps --pull never web   # recreates Teka: brief restart
```

Verify: same image ID; healthy; private readiness per RUNBOOK; `/api/health` 200; the three WordPress sites 200; limits
unchanged; mount is read-only; both `TEKA_V2_RELEASE*` flags empty; `TEKA_V2_FOUNDATION` absent; V2 closed.

```sh
sudo docker inspect tootiye-prod-web -f '{{range .Mounts}}{{if eq .Destination "/srv/teka-v2-release-media"}}{{.Source}} rw={{.RW}}{{end}}{{end}}'   # rw=false
sudo docker exec tootiye-prod-web printenv TEKA_V2_RELEASE TEKA_V2_RELEASE_CONFIRM                                  # two empty lines
```

## 5. Enable (later, separate pilot authorization)

Guarded order. Each step is its own operator invocation with its own signed envelope where stated; stop on any mismatch.

1. **Calendar**: `calendar`, signed (subject: the foundations package digest). Atomic draft import and publication.
2. **Publish** the exact approved editions: `publish`, signed (subject: the package digest; new manifest digest named in the approval).
3. **Invite** up to five households: `invite`, signed, one invocation per household (household id typed at the terminal).
4. **Opt in the app**: add the two flags below and recreate `web`. If a shared approved common-manifest digest applies (gate A), also add `TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256_OPT_IN=<64 lowercase hex approved digest>` to `$OPT` (host-side name; the overlay maps it to the app's `TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256`; see "Flags for step 4").
5. **Read-only first**: `switches --state read-only`, signed with its own exact owner approval (subject: the activation digest for read-only). `on` is refused until read-only has been set.
6. **Check** while read-only: smoke, access, household isolation, no writes, health. Record the result.
7. **Only after separate approval**: `switches --state on`, signed with a **distinct** subject (the activation digest for `on`; the read-only approval does not cover it).

Guarded invocation (production path). Run from the reviewed tool checkout. Assign every `<…>` once, in single quotes, at
approval time. Parse flags are those of `scripts/operator/v2-release.ts`: `--production`, `--operator`, `--database`,
`--package`, `--pins`, `--media-store`, `--time-zone`, `--state`, `--approval`, `--signature`, `--approver-key`,
`--execute`. Any other flag is refused (strict parsing).

```sh
export TEKA_V2_RELEASE_PRODUCTION='<exact opt-in value from the reviewed release>'
export TEKA_EXPECTED_SYSTEM_IDENTIFIER='<owner-recorded decimal cluster system identifier>'
export TEKA_V2_PRODUCTION_APPROVER_KEY_SHA256='<64 hex pin of the approver public key>'

OPERATOR='<operator name exactly as in the approval>'          # may contain spaces; always used quoted
DBNAME='<production database name>'
APPROVAL='<absolute path of approval.json>'
SIGNATURE='<absolute path of approval.sig>'
APPROVER_KEY='<absolute path of approver-public.pem>'
PKG='<absolute path of the reviewed package dir>'               # publish only
PINS='<absolute path of ledger.json, or leave empty>'           # publish only, optional
INVITE_ZONE='Africa/Kinshasa'                                    # or Africa/Lubumbashi; one value per household. Not TZ.

# Offline dry run: no signature, no database connection. Prints the digest the approval must name.
v2rel() {
  tsx scripts/operator/v2-release.ts --production --operator "$OPERATOR" --database "$DBNAME" "$@"
}
# Executed run: the same command plus the owner-signed envelope.
v2rel_signed() {
  local sub=$1; shift
  v2rel "$sub" "$@" --approval "$APPROVAL" --signature "$SIGNATURE" --approver-key "$APPROVER_KEY"
}
# Appends --pins "$PINS" to a command only when PINS is non-empty (flag order is free).
with_pins() { if [ -n "$PINS" ]; then "$@" --pins "$PINS"; else "$@"; fi; }
```

Step by step, dry run first, then execute with the digest the approval names (each pair is a separate operator
invocation; `--execute` and the household prompts need an interactive terminal):

```sh
# 1 calendar
v2rel calendar
v2rel_signed calendar --execute

# 2 publish
with_pins v2rel publish --package "$PKG" --media-store "$MEDIA"
with_pins v2rel_signed publish --package "$PKG" --media-store "$MEDIA" --execute

# 3 invite (household id is typed at the prompt, hidden; repeat per household)
v2rel invite --time-zone "$INVITE_ZONE"
v2rel_signed invite --time-zone "$INVITE_ZONE" --execute

# 5 read-only, then 7 on (each with its own approval; re-assign APPROVAL and SIGNATURE between them)
v2rel switches --state read-only --media-store "$MEDIA"
v2rel_signed switches --state read-only --media-store "$MEDIA" --execute
v2rel switches --state on --media-store "$MEDIA"
v2rel_signed switches --state on --media-store "$MEDIA" --execute
```

Without `--execute` each command is an offline dry run that prints the digest the approval must name. With it, the tool
also requires the exact `--database`, a typed confirmation (`<command> <database>`) and the owner-signed envelope.
`--media-store` is required for `publish` and for `switches --state on|read-only`; it is refused for every other command
and for `switches --state off`. Activation additionally requires exact recorded manifests present in the store, 1..5
unrevoked admissions, canonical approved visible editions and a published calendar.

**No claim is made that this entrypoint exists in the deployed image.** Gate E still lists the installer / one-shot
integration as open; how the command is run in production (separate reviewed tool image, not the web container) is part
of the later authorization.

Flags for step 4:

```sh
printf '%s\n' TEKA_V2_RELEASE_OPT_IN=canonical_pilot TEKA_V2_RELEASE_CONFIRM_OPT_IN=invited_households_only | sudo tee -a "$OPT" >/dev/null

# Only if gate A applies: the shared approved digest, under the HOST-side name (never the app-side name).
COMMON='<64 lowercase hex approved common-manifest digest>'
case "$COMMON" in *[!0-9a-f]*) echo "COMMON is not lowercase hex" >&2 ;; esac; [ "${#COMMON}" -eq 64 ] || echo "COMMON is not 64 characters" >&2   # stop if either message printed
printf 'TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256_OPT_IN=%s\n' "$COMMON" | sudo tee -a "$OPT" >/dev/null

dc_over config --quiet
dc_over up -d --no-build --no-deps --pull never web
```

**A later `teka-release.sh deploy` or `rollback` uses the base file only.** The mount and flags disappear and V2 closes.
Reapplying the overlay is a new approved step.

## 6. Rollback with V2 off

Do these in order. Name beforehand who may run them without further approval.

1. **Database switches off** through the guarded operator invocation (no envelope needed; it clears the switches in both
   `teka_v2_release.runtime_toggle` and `teka_v2.runtime_toggle`). It keeps every other guard: `--production`, the opt-in
   and system-identifier environment, the exact `--database`, and the typed confirmation:

   ```sh
   # v2rel and its variables as defined in §5. No --media-store and no signature for "off".
   v2rel switches --state off                 # offline dry run
   v2rel switches --state off --execute
   ```

   If this route is not available, go straight to step 2 (base-only fallback); do not improvise a database session or
   hand-written SQL.
2. **Recreate Teka from the active base file only** (no overlay, no `$OPT`):

   ```sh
   dc_base config --quiet
   dc_base up -d --no-build --no-deps --pull never web
   sudo docker inspect tootiye-prod-web -f '{{range .Config.Env}}{{println .}}{{end}}' | grep -c '^TEKA_V2_'   # expect 0 (grep exits 1 on zero matches: that is the pass)
   ```

3. **Only if V1 is still affected, roll back the application:**

   ```sh
   sudo "$ROOT/kit-teka/teka-release.sh" --root "$ROOT" rollback --confirm=rollback --dry-run
   sudo "$ROOT/kit-teka/teka-release.sh" --root "$ROOT" rollback --confirm=rollback
   ```

   The tool reuses the current base file with the previous image (so V2 stays off) and never touches the database.
   Exit 3/4 and manual recovery: see the tool header and RUNBOOK. A "legacy" target would use the old kit with 384 MiB,
   below the 414.5 MiB peak already seen: do not assume it is safe. Gate D must hold.
4. Verify health, readiness, V1 sign-in and the other sites.
5. **Keep** the schema, data, approvals and media folders. Leave `$OVER` and `$OPT` in place but unused, or rename them.
   Remove the two flag lines from `$OPT` before any reuse. Record what happened.

Revoking one household or turning switches off needs no restart and is the narrower action when it is enough.
