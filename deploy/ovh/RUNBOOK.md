# Teka Edu on OVHcloud: production runbook (V1 release executed 2026-11-21; V2 steps NOT AUTHORISED)

Status (corrected in Phase 08, 2026-12-09; this is not a GO). Prepared on branch `codex/phase4-ovh-production-readiness`.
The owner used it for the first OVHcloud release: V1 release `17d3b785` has been live at edu.tootiye.com since
2026-11-21 (`PROJECT_CONTEXT.md`, `docs/DECISIONS.md` 2026-11-21), migration head `0023_production_purpose`, offline
signed approval mode. The repository holds no read-back of the live hosts, so §10 still applies. **No V2 step has been
run against the WEB or DB VPS:** migrations 0024–0031, the V2 application, publication and activation each need the
owner's own authorisation (`docs/v2-phase08/readiness/RELEASE-GATES.md`, `ROLLOUT-PLAN.md`; the GO/NO-GO is
`docs/v2-phase08/readiness/GO-NO-GO.md`). A later web release is blocked by the offline mode's first-release gate
(R45, `docs/v2-phase08/readiness/RELEASE-MODE-PROPOSAL.md`). Every step marked OWNER needs the owner's separate,
explicit authorisation for that step. Infrastructure facts
come from the dated handoff (2026-11-18, `migration_ovhcloud/docs/handoffs/TEKA_EDU_OVHCLOUD_PRODUCTION_DEPLOYMENT_HANDOFF.md`)
and must be re-checked (§10) before use.

## 1. Target architecture

```
Internet → Cloudflare (edu.tootiye.com) → Cloudflare Tunnel → ovh-cloudflared (172.30.10.3)
  → ovh-traefik (file route tootiye.yaml, unchanged service URL http://tootiye-prod-web:3000, + one Teka-only
    request header, §5) → tootiye-prod-web (NEW image; networks: edge + teka-prod-db-egress)
  → teka-prod-db-egress bridge (172.30.24.0/24 proposed) → MASQUERADE → wg0 10.20.0.1
  → WireGuard → 10.20.0.2:5432 PostgreSQL 17 (hostssl, scram, Teka-CA certificate with IP SAN 10.20.0.2)
```

- **Unchanged:** Cloudflare, the tunnel, Traefik global configuration, the `edge` network, FootRDC / ActuRDC /
  SportRDC, MariaDB, other PostgreSQL databases, backups of other systems, Grafana Alloy, Better Stack monitors.
- **Same identity as the legacy release:** Compose project `tootiye-prod`, service `web`, container
  `tootiye-prod-web`, port 3000. The Traefik service URL and the tunnel need no change.
- **New (OWNER):** database `teka_production` and four roles; four `pg_hba` lines; a Teka-CA server certificate on the
  DB VPS; the `teka-prod-db-egress` bridge; secret files; one header in the Teka-only Traefik route; one entry in the
  backup script's `POSTGRES_DATABASES`.

## 2. Image distribution: recommendation

| | A. Private GHCR, pull by digest | B. Offline archive (recommended first) |
|---|---|---|
| New credentials | read-only package token stored on WEB; `packages: write` in a publish job | none |
| New network egress from WEB | `ghcr.io` | none |
| Supply chain | registry + token compromise surface | owner-verified archive SHA-256 + image ID + SBOM/provenance from the run |
| Effort per release | `docker pull` | download artifact, `scp`, `teka-release.sh load` |
| Matches existing practice | no (no registry today) | yes ("route L", owner decision 23 Oct) |

**Recommendation: B for the first production releases.** The `release-candidate` workflow builds two linux/amd64 image
archives off-server (web = Dockerfile target `runtime`, migrator = target `production-migrator`), with an SBOM and SLSA
provenance each. It does this for an exact commit whose `quality` push run passed ALL mandatory jobs:
- `quality` (unchanged gates);
- `production-purpose-lab` (the 21 migration-0023 cases on a separate `teka_s3_lab` cluster);
- `release-ops-tests`.

It then uploads a 7-day artifact (`teka-release-candidate-<sha>`). It does not push, deploy, use secrets or create
environments. A push on `codex/phase4-ovh-production-readiness` builds a REHEARSAL candidate that can never be approved.

**Approval is a separate act:** the manual `release-approval` workflow (protected environment `production`, GitHub's
recorded approval of the owner) writes `approval-record.json`. That record binds the commit, the candidate run, the
artifact digest and every archive / config / manifest digest. One evidence tool, `deploy/ovh/web/teka_release.py`,
checks all of this in CI, on the owner's Mac (`unpack`) and on WEB (`verify-bundle`, through `teka-release.sh`).
Prerequisites that are NOT VERIFIED and fail closed: §11.

GHCR (A) can be adopted later by owner decision; it would need a separate publish job behind a protected environment,
which this branch does not create.

## 3. Database provisioning (OWNER, DB VPS)

1. **PKI (owner's Mac, offline).** Create a Teka CA: an EC P-256 key kept offline and encrypted, with custody by the
   owner. The CA key never goes on a server or into GitHub. Issue a PostgreSQL server certificate with
   `subjectAltName=IP:10.20.0.2`, `extendedKeyUsage=serverAuth`. `deploy/ovh/pki/make-test-pki.sh` shows the exact
   OpenSSL shape, for disposable use only.
2. **Install the server certificate.** On the DB VPS, `/etc/postgresql/17/main/tls/teka-server.{pem,key}` (key
   postgres:postgres 0600). Set `ssl_cert_file` / `ssl_key_file` in a `conf.d` file, then `pg_reload_conf()`. This is a
   shared-cluster setting: first check that no client relies on the current certificate (§10).
3. **Provision.** `sudo -u postgres psql -X -v ON_ERROR_STOP=1 -f provision-teka-production.sql`. The script refuses if
   any Teka role or the database exists, or if `pg_control_system()` has a non-default ACL. Passwords are entered
   through `\password` (at least 32 random characters each, generated with e.g. `openssl rand -hex 24`). Record the
   output and `select system_identifier from pg_control_system()`.
4. **Access.** Back up `pg_hba.conf`, insert `db/pg_hba.teka.conf` above broader rules, `select pg_reload_conf()`, run
   `db/verify-hba.sql` (0 errors).
5. **Backups.** Add `teka_production` to `POSTGRES_DATABASES` in `/usr/local/sbin/ovh-db-backup.sh` (exactly one
   array entry; the shared script is not otherwise edited). Follow `deploy/ovh/backup/README.md` §2–4:
   - the proposed diff;
   - `teka_backup_include.py plan` / `preflight` / guarded `apply` / `rollback`;
   - state hygiene of the shared timer before and after.

   This gives the existing age encryption, OVH S3 upload, size check and Better Stack heartbeat. Age-key custody is
   unchanged (owner). Proposed retention for Teka: 35 days (draft privacy text; a per-prefix lifecycle rule is an owner
   decision).

## 4. WEB preparation (OWNER)

```sh
sudo docker network create --driver bridge --subnet 172.30.24.0/24 \
  --opt com.docker.network.bridge.name=br-teka-p --ipv6=false teka-prod-db-egress
sudo install -d -m 0750 -o root -g 1000 /srv/tootiye/production/secrets
# Files (root:1000 0440): teka_auth_secret (openssl rand -base64 48), teka_edge_proof (openssl rand -hex 32),
# teka_database_url / teka_migrator_database_url (postgresql://ROLE:PW@10.20.0.2:5432/teka_production),
# teka_db_ca.pem (the Teka CA certificate), teka_resend_api_key (only when mail is authorised).
sudo install -d -m 0700 /srv/tootiye/production/kit-teka /srv/tootiye/production/releases
# kit-teka/ (root-owned, not group/world writable; verify each SHA-256 against the release commit):
#   compose.production.yaml, compose.migrator.yaml, teka-release.sh (0700) and teka_release.py (0600) side by side
#   (the shell tool runs its verifier from its own directory). The WEB host needs python3 (Ubuntu default; NOT VERIFIED).
# teka-release-target.conf (root 0600; strict key=value, one line per key, never sourced):
#   TARGET_NAME=teka-edu-production
#   TARGET_HOSTNAME=vps-fd370808
#   TARGET_ARCH=amd64
#   LEGACY_COMPOSE=/srv/tootiye/production/kit/compose.production.yaml
#   LEGACY_ENV=/srv/tootiye/production/production.env
#   RELEASE_REPOSITORY=<owner>/<repo>
#   HEALTH_TIMEOUT_SECONDS=150      (optional, 9..900; an invalid value is refused, never defaulted)
#   RELEASE_APPROVAL_MODE=owner_offline_signed   (REQUIRED, exactly one line; first release: this value only, §6b)
#   ALLOWED_SIGNERS_SHA256=<64 hex>              (required in owner_offline_signed mode, §6b)
# A key that appears twice, a missing / unknown RELEASE_APPROVAL_MODE or a malformed second line refuses load and
# deploy before any work. The mode is the ONLY approval authority: never inferred from the evidence present, never set
# by an argument or the environment. The tool ignores every ambient TEKA_* / DOCKER_* / COMPOSE_* / RELEASE_* variable
# (TEKA_HEALTH_TIMEOUT no longer exists).
```

**Egress (OWNER):** `deploy/ovh/network/README.md` §2 (`teka_egress.py` plan / render / test / check, `DOCKER-USER`
rules scoped to `br-teka-p`):
- allowed: tcp 10.20.0.2:5432, DNS to the Docker resolver, tcp/443 to public addresses (Resend API);
- dropped: every other RFC 1918 / link-local destination, and 10.20.0.2:3306 (MariaDB).

Until those rules exist, the container can reach any destination the host routes; this is a known gap.

## 5. Shared edge contract (OWNER, Teka-only route file)

In production the app accepts a page, prefetch or `/api/v1` request only when ALL of these hold
(`src/server/config/production.ts` `productionIngress`):
1. the request carries `x-teka-edge-proof: <teka_edge_proof>` (constant-time digest comparison);
2. the **last** `X-Forwarded-For` hop is cloudflared (`172.30.10.3`);
3. the hop before it (appended by Cloudflare) is a PUBLIC address. Loopback, RFC 1918, CGNAT, link-local and IPv6
   ULA / link-local entries are refused, so internal traffic is never upgraded to a trusted client.

**Contract (fail-closed, tested):** any other request gets ONE fixed `403 {"code":"forbidden"}` (no-store, no cookie).
This covers a direct request from a container on the shared networks, a missing / empty / wrong / oversized proof, a
missing, one-hop or spoofed chain, and an internal or garbage client hop. The refusal happens:
- in `src/proxy.ts`, before any session lookup or database work;
- again in the authentication handler, before the body is read and before any transaction, rate-limit row, audit row,
  user / session write or mail.

One log line carries only `area=` and `reason=` (`proof_missing`, `proof_invalid`, `chain_missing`, `chain_untrusted`,
`client_invalid`), never a header value or an address. A trusted request is rate-limited on its own client (IPv4
address or IPv6 /64). Tests: `tests/unit/production-ingress.test.ts` and `tests/integration/production-ingress.test.ts`
(real PostgreSQL: no row, mail or rate-limit write on refusal).

**Not gated:**
- liveness `GET /api/health` (no database; container healthcheck and the external monitor);
- readiness `GET /api/health/ready`, which is PRIVATE: in production a request carrying the proof header or a
  non-loopback forwarding chain gets a fixed 404 before the database probe. Use `docker exec … 127.0.0.1:3000`, as the
  release tool does. The Teka-only Traefik deny rule `deploy/ovh/network/traefik-teka-readiness-private.yaml` is the
  network boundary; the in-app rule is defence in depth.

Add to `/srv/docker/traefik/dynamic/tootiye.yaml` only (back it up first; the file provider reloads it without a
restart):

```yaml
http:
  middlewares:
    teka-edge-proof:
      headers:
        customRequestHeaders:
          x-teka-edge-proof: "<value of teka_edge_proof>"
  # add `teka-edge-proof` to the middlewares of the edu.tootiye.com router
```

The header must be added by the edu.tootiye.com router that serves the application. Without it, every page and API
request is refused (403); liveness stays 200. The exact XFF shape through cloudflared → Traefik is NOT VERIFIED and must be
confirmed read-only at cutover (§10), for example with `deploy/ovh/network/verify_public_edge.py` against a release.
If the shape differs, the app refuses (403); it never trusts more. The fix is a reviewed change to the pinned contract,
never a weaker check.

## 6. Release and database sequence (OWNER)

Prerequisite: an APPROVED candidate. The owner dispatches `release-candidate` on `release/ovh-production` (input `sha`
= the branch head, which passed `quality` with all mandatory jobs), then `release-approval` with the four values typed
from the candidate summary (web / migrator archive SHA-256 and image IDs). It records the approval only after
GitHub's recorded approval of the protected `production` environment. NOT VERIFIED prerequisites: §11.

**Approval mode.** This GitHub-environment path runs only when the root-owned `teka-release-target.conf` says
`RELEASE_APPROVAL_MODE=github_environment`. It is **not** the mode of the first OVHcloud release, which is
`owner_offline_signed` (§6b), and a reviewed configuration edit is the only way to switch. In each mode the other kind
is refused outright, including in a dry run, with no fallback or downgrade. Evidence loaded under one mode never
deploys under the other. Evidence from before this change (no `APPROVAL_KIND` line) deploys only in explicit
`github_environment` mode. Known limitation of this unused mode: its branch check still reads the classic `.protected`
flag. With the ruleset-only release branch (§6b) that flag reads `false`, so this path refuses until it is re-reviewed
for rulesets. Until that review, it is no detached cryptographic authority.

1. **Owner's Mac.**
   - Download the candidate artifact zip and the approval artifact zip.
   - Run:
     `python3 -I deploy/ovh/web/teka_release.py unpack --candidate-zip <candidate.zip> --approval-zip <approval.zip>`
     `--approval-artifact-digest <sha256:… shown by the approval run> --out-dir <new empty dir>`

   `unpack` checks the approval zip against GitHub's digest, then the candidate zip against the digest bound by the
   record. It then extracts both safely and verifies the whole bundle: every blob, the SBOM / provenance binding and
   the approval record. Then `scp -r <dir> <WEB>:/home/ubuntu/teka-incoming/<sha>` (the drop zone; never verified in
   place).
2. **WEB, load (dry run first).**
   `sudo /srv/tootiye/production/kit-teka/teka-release.sh --root /srv/tootiye/production load`
   `/home/ubuntu/teka-incoming/<sha> <sha> --approval-record-sha256=<from the approval run summary> [--dry-run]`

   The bundle is copied into root-only `releases/bundles/<sha>` and THAT copy is verified. Then both images are loaded,
   and each tag must resolve to the verified config or manifest digest (classic or containerd store). Evidence goes to
   `releases/approved/<sha>.env`, and the web image ID to deploy is printed. The old form
   `load <tar> <sha256> <image-id>` is refused.
3. **DB operations (separate OWNER authorisations),** only through `kit-teka/teka-dbops.sh` (Phase 05-C B1, 2026-12-06).
   It takes the migrator image ID from the verified `releases/approved/<sha>.env` (`MIGRATOR_IMAGE_ID`; never a tag or
   a shell variable), checks that the local tag still resolves to it and its arch/os/user/revision/title, the pinned
   compose file (`MIGRATOR_COMPOSE_SHA256`), the secrets' ownership and the conf-pinned cluster identifier
   (`DBOPS_EXPECTED_SYSTEM_IDENTIFIER`). The command form is:
   `sudo /srv/tootiye/production/kit-teka/teka-dbops.sh --root /srv/tootiye/production migrator <release sha>`
   `--confirm=db-<first 12 hex of MIGRATOR_IMAGE_ID> [--dry-run] -- <command>`
   (the retired manual `TEKA_MIGRATOR_IMAGE=<id> docker compose … run` form accepted any image reference).

   The commands, in order:
   1. `verify`
   2. `migrate --fresh --expect-final-tag <tag>` (the last migration tag the owner authorized for this release; the
      CLI refuses before any change when the release tree's journal ends at another tag, Phase 06 review R-02)
   3. `curriculum`
   4. (S3, migration 0023) `seal` (dry run: `eligibleNow: true`, no blocker)
   5. `seal --execute`
   6. `verify`

   The seal is one-time and only possible on the FRESH database (before any account). Later releases use
   `migrate --backup-sha256=<hex> --expect-final-tag <tag>` ONLY after `teka_backup_receipt.py validate` printed `RECEIPT VALID` for that exact
   ciphertext (`deploy/ovh/backup/README.md` §5). `migrate` also refuses, before any change, when an already applied
   migration recorded another digest than the release tree's file (an applied SQL file was edited afterwards). After the
   owner has reviewed that change, add `--accept-changed-applied=<tag,...>` listing EXACTLY the tags the refusal names
   (any other list is refused; it never covers the database head when nothing is pending). The receipt checks:
   - the fresh hash and size of the stored object;
   - the database and cluster binding;
   - the restore evidence.

   `run.ts` only RECORDS the digest it is given (an audit reference); it verifies nothing. Since 0023,
   `/api/health/ready` is 200 ONLY on the sealed `teka_production` at the code's exact schema level as `teka_app`
   (`deploy/ovh/PRODUCTION_PURPOSE.md`): an unsealed or incompletely migrated database blocks step 4.

   **V2 release (Phase 08, R04/R05).** The V2 release's DB step is `verify` (expected 24 recorded: production's head
   `0023_production_purpose`), then `migrate --backup-sha256=<hex> --expect-final-tag 0031_v2_not_assessed` (expected 8
   pending 0024–0031, `applied 8, 32 recorded`), then `verify` (32). It runs BEFORE step 4: the running V1 image keeps
   serving (the legacy marker stays 0023), and the V2-capable application is ready only when the marker is 0023 AND one
   catalog object of each migration 0024–0031 exists (`src/server/health.ts` `V2_REQUIRED_OBJECTS`). Order and
   rollback: `docs/v2-phase07c/ops/README.md` § 1.1. Rehearsed locally only (`scripts/v2/phase05c-rehearsal/upgrade.sh`).
4. **WEB, deploy (dry run first).**
   `sudo …/teka-release.sh --root /srv/tootiye/production deploy <web image id printed by load> <sha>`
   `--confirm=<first 12 hex of that ID> [--dry-run]`

   Pre-state: Compose project `tootiye-prod` / service `web`, running AND healthy, with no drift from the recorded
   release. The tool records the rollback target, starts only `web`, and waits (`HEALTH_TIMEOUT_SECONDS`) for:
   - the exact image;
   - `healthy`;
   - private readiness `200 ready <sha>`.

   Exit codes:
   - **0:** deployed and verified;
   - **1:** refused, nothing changed;
   - **3:** the release failed and the previous application (previous Teka release, or the legacy compose/env on the
     first release) was restored AND verified;
   - **4:** `ROLLBACK FAILED`; the application is NOT verified. Act manually with `status`; the rollback record is
     kept.

   Exits 3 and 4 never touch the database.
5. **Smoke.**
   - Public: November report §9 step 10, plus `python3 -I deploy/ovh/network/verify_public_edge.py`:
     - liveness 200 with the release;
     - readiness NOT public (403/404);
     - HSTS for the exact host only.
   - The Better Stack monitor on `/api/health`.
   - FootRDC / ActuRDC / SportRDC returning 200.
   - Mail stays inactive until separately authorised (the Resend key file may hold a placeholder only if the owner
     accepts that sign-up mail fails until then).

**Never:** `db:bootstrap`, the local `migrator` image, migrations during Web start-up, `down` / `-v` / `prune` / `rm` of
anything else, an automatic database restore.

## 6b. Owner-signed offline approval (P3; first OVHcloud release only)

Owner directive « Final launch unblocking » §3 and the dated `PROJECT_CONTEXT.md` §9 amendment (P1). This is a
**separate approval kind** (`owner_offline_signed`). It is never a GitHub Environment reviewer approval and the tools
never present it as one. The GitHub path of §6 is unchanged and still fails closed without its prerequisites. No step
below is authorised by this document: each needs the owner's own act and, for the WEB / DB steps, the owner's GO.

**Prerequisites (owner).**
- GitHub Pro (or higher) and the ONE reviewed, repository-owned, exact-ref **repository ruleset**
  `release-ovh-production` (id **27648102**, applied 2026-11-19 before the branch existed, so the branch is never
  unprotected). It has to stay exactly as reviewed:
  - `enforcement: active`, no bypass actors, `current_user_can_bypass: never`;
  - scope exactly `refs/heads/release/ovh-production`;
  - rules exactly `deletion`, `non_fast_forward` and `required_status_checks`, with `quality`,
    `production-purpose-lab` and `release-ops-tests`, each pinned to the GitHub Actions app (integration id 15368);
  - `strict_required_status_checks_policy: false` and `do_not_enforce_on_create: false`.

  The tool proves this with read-only GETs from `api.github.com` using the owner's token: the ruleset list, the
  ruleset detail and the effective rules of the ref. Unrelated rulesets that do not touch the ref are tolerated.
  These are refused: a second ruleset with that name, any extra or overlapping effective rule on the ref, a disabled
  or evaluate-only ruleset, any bypass, another scope or app, and an unreadable answer (403 / 404). Classic branch
  protection is **not** a fallback: the classic `/protection` endpoint and the branch `.protected` flag are never
  used, because the ruleset-only branch reports `protected: false`. Changing or recreating the ruleset needs a
  reviewed code change (the id is pinned in `teka_release.py`).
- `release-candidate.yml` registered on the default branch (P2), then dispatched on `release/ovh-production`.
- One dedicated, passphrase-protected ed25519 key on the owner's Mac (never on a server, in GitHub, in an image or in a
  report; never handled by an agent):
  `ssh-keygen -t ed25519 -C teka-release-approval -f ~/.ssh/teka_release_approval_ed25519`.
- On WEB: `/srv/tootiye/production/kit-teka/allowed_signers` (root:root 0444, exactly one line,
  `teka-release-owner namespaces="teka-release-approval@v1" ssh-ed25519 AAAA… <comment>`), its SHA-256 as
  `ALLOWED_SIGNERS_SHA256=<64 hex>` in `teka-release-target.conf`, and `/usr/bin/ssh-keygen` present (not yet
  observed on WEB).
- On WEB, `RELEASE_APPROVAL_MODE=owner_offline_signed` in the same root-owned `teka-release-target.conf` (exactly
  one line). In this mode a GitHub JSON approval record (`--approval-record-sha256`) is never accepted, not even in a
  dry run, and cached evidence must carry `APPROVAL_KIND=owner_offline_signed`. Switch to `github_environment` only
  after the first release, by a reviewed edit. Never keep both. At load **and** deploy the shell re-hashes
  `allowed_signers` against the pin before the verifier runs. This proves which **public** key is trusted. It proves
  nothing about who holds the private key or its passphrase: key custody stays the owner's responsibility.

**Per release.**
1. **Mac, download and unpack** (new empty directory):
   `gh api repos/<owner>/<repo>/actions/artifacts/<id>/zip > candidate.zip`, then
   `python3 -I deploy/ovh/web/teka_release.py unpack-candidate --candidate-zip candidate.zip --artifact-digest sha256:<digest shown by GitHub> --out-dir <new dir>`
   (zip digest = GitHub's, safe extraction, full bundle verification, rehearsal refused).
2. **Mac, write the record** with live read-only GitHub checks made with the owner's own token
   (`GH_TOKEN=$(gh auth token)`):
   `python3 -I deploy/ovh/web/teka_release.py write-offline-approval <new dir> --sha <sha> --repo <owner>/<repo> --candidate-zip candidate.zip --artifact-id <id> --artifact-digest sha256:<digest> --candidate-run-id <run> --candidate-run-attempt <n> --quality-run-id <run> --quality-run-attempt <n> --target-hostname vps-fd370808 --web-operations load,deploy --valid-hours <1..24> --signer-fingerprint SHA256:<ssh-keygen -lf key.pub> --statement "J'approuve la mise en production de <first 12 hex>" --web-archive-sha256 <hex> --web-image-id sha256:<…> --migrator-archive-sha256 <hex> --migrator-image-id sha256:<…> --ruleset-id 27648102 --release-scope first-ovh-production`.
   **Later release (R45, Phase 08.2; kit change NOT installed on WEB, NOT authorized; needs the owner's dated P1
   amendment, `docs/v2-phase08/readiness/RELEASE-MODE-PROPOSAL.md`).** Same command with
   `--release-scope subsequent-ovh-production --replaces-release <sha of the current release> --replaces-image <its
   image ID> --expected-final-tag <last migration of this release, e.g. 0031_v2_not_assessed>`, the first two read by
   the owner from WEB `status` ("recorded current: teka image=… release=…"), and a statement naming the first 12 hex
   of **both** commits. `--expected-final-tag` is required for this scope (optional for the first scope) and signed. `--release-scope` is required (never defaulted). The writer
   also requires GitHub's compare to say the new commit is strictly **ahead** of the replaced release (behind 0).
   It refuses unless all of the following hold:
   - The release branch head is **exactly that SHA** under the ruleset above.
   - The three required checks are GitHub's **latest** GitHub Actions check runs of each name on the SHA
     (`filter=latest`), each `completed` / `success`, and they are the check runs of the typed quality run attempt.
     An earlier failed or cancelled attempt superseded by that successful re-run does not block. A later, pending or
     unsuccessful run of the same check, or an ambiguous answer, refuses.
   - Every file of `<new dir>` is byte-identical to its member in `candidate.zip`. The zip is streamed and hashed,
     never extracted: no separately edited manifest, SBOM, provenance or `SHA256SUMS` can be signed.
   - The candidate run is a successful `workflow_dispatch` on the release branch at the typed attempt.
   - The quality run passed all mandatory jobs, and every mandatory named step in them, at the typed attempt. Those
     steps include the audits, privacy, pedagogy and monthly content coverage / hash steps.
   - The artifact (id, name, run, SHA, not expired) has the typed digest, which is also the SHA-256 of the downloaded
     zip.
   - The bundle's manifest names the same runs and attempts, and the typed image identifiers match.

   The record signs the ruleset id, the issuer (`https://api.github.com`, app 15368), the branch head and the three
   check-run ids. WEB re-checks that exact shape. It prints the record's SHA-256.
3. **Mac, sign** (owner, passphrase):
   `ssh-keygen -Y sign -f ~/.ssh/teka_release_approval_ed25519 -n teka-release-approval@v1 <new dir>/offline-approval.json`.
4. **Transfer** the whole directory to `/home/ubuntu/teka-incoming/<sha>` (the drop zone is never verified in place).
5. **WEB, load** (dry run first; a dry run never consumes):
   `sudo …/kit-teka/teka-release.sh --root /srv/tootiye/production load /home/ubuntu/teka-incoming/<sha> <sha> --offline-approval-sha256=<record sha256> [--dry-run]`.
   The candidate files and the approval are copied into separate root-only stores (`releases/bundles/<sha>`,
   `releases/approvals/<record sha256>`), the signature and every binding are verified (pinned signer, principal,
   namespace, exact bytes, schema, commit, runs and attempts, artifact, images, manifest, target host, operation,
   expiry), then `releases/consumed/<record sha256>.load` is created and only then are the images loaded.
6. **DB steps** as in §6 step 3 (separate owner authorisations).
7. **WEB, deploy** (dry run first): the same `deploy … --confirm=…` command. For an offline-approved release the
   tool verifies **again** (expiry included), requires the `.load` marker of the same record, creates `.deploy`,
   then replaces the container (rollback behaviour unchanged).

**Single use and replay.** Each record is usable once for `load` and once for `deploy`. Markers are created with an
atomic `mkdir` before the mutation and are never removed: not by a refusal, a failure, an automatic restore (exit 3 / 4)
or `rollback`. After a rollback the same approval cannot deploy again. The route is refused once a Teka release is
recorded as current (first release only).

**Release scope (R45, Phase 08.2, local change; same not-authorized status as above).** The signed record carries
`release_scope`. After verification, under the lock, at `load` **and again** at `deploy`, the tool compares it with
`releases/current`:
- `first-ovh-production`: refused once a Teka release is current (unchanged behaviour);
- `subsequent-ovh-production`: refused unless `current` is exactly `replaces.release_sha` / `replaces.web_image_id`.
  A record therefore cannot be replayed onto another state (after a later deploy or a rollback it no longer matches),
  and it still lasts at most 24 h and is single-use per action.
- **After a rollback to legacy** (no Teka release recorded as current any more), the only scope that matches the host
  is `first-ovh-production` again. A first-scope record then becomes valid for a new release, but only as a **fresh
  record with a fresh owner signature**: any earlier first-scope record is already consumed (single use) or expired.

**Signed final migration tag (R45 review MINOR-1).** `expected_final_tag` is recorded at `load` in the evidence as
`EXPECTED_FINAL_TAG` (`none` when the record has none) and checked again at `deploy` against the re-verified record.
`teka-dbops.sh migrator <sha> … -- migrate …` then refuses, before any container starts, unless the operator-typed
arguments carry exactly one `--expect-final-tag` equal to it; subsequent-scope evidence without it is refused. Other
`run.ts` commands are unaffected; evidence without the key keeps `run.ts`'s own required `--expect-final-tag` check.
`rollback` is unchanged and never gated by the scope (one level only: after a later release, the target is the
release it replaced). If a record expires between `migrate` and `deploy`, the owner signs a fresh record for the same
commit, dry-runs and repeats `load` (an already loaded commit is accepted again), re-runs `verify`, then `deploy`;
`migrate` is not re-run. Rehearsed locally with the real tool, verifier and signatures on fictional bundles:
`deploy/ovh/web/tests/rehearse-r45/run.sh`.

The order of operations is fixed:
- A real `load`, `deploy` or `rollback` takes `releases/.lock` **before** it reads the authoritative state. That state
  is the evidence, the running image, `current` / `previous`, the legacy files, the first-release gate and the
  consumed markers. So two different signed approvals cannot interleave, and the rollback target is always the image
  the deploy actually replaced.
- Dry runs take no lock and are advisory only. The real run re-checks everything under the lock.
- The consumed receipt is written atomically, then the marker, `consumed/` and `releases/` are fsynced. If the fsync
  fails, the run is refused before any change and the marker is kept.

If WEB state is lost, or the host is restored from a snapshot taken before consumption, the markers are gone. Treat
every outstanding offline approval as void and issue fresh ones (expiry and host binding still limit a replay).
Backups and recovery are not part of the signed WEB approval.

**Genuinely fresh approval (history kept).** Repeat steps 2–4 into a **new** directory: a new `approval_id`, new
times, fresh live checks, a new signature, hence a new record SHA-256 and new markers. Never delete `consumed/`,
`approvals/`, `approved/`, `rejected/` or `audit.log`; they are the history. Under P1 the route's scope ends when the
first release is accepted or rolled back: a retry after a rollback needs the owner's new decision first.

**Interruption.** A run killed while holding `releases/.lock` leaves the lock: every later mutation is refused and
`status` prints a warning. The owner confirms no `teka-release.sh` process is running (`pgrep -fa teka-release.sh`),
reads `status` and `audit.log`, then removes the lock with `rmdir /srv/tootiye/production/releases/.lock`. An approval
consumed by an interrupted `load` or `deploy` stays consumed; issue a fresh approval. A half-finished deploy is
recovered with `rollback` exactly as in §7.

## 7. Rollback and recovery

- **Application:** `teka-release.sh --root /srv/tootiye/production rollback --confirm=rollback [--dry-run]`. It goes
  back to the recorded rollback target (the previous Teka image, or the legacy compose/env), then verifies:
  - the exact image;
  - `healthy`;
  - for a Teka release, private readiness `200 ready <sha>`.

  Exit **0** = restored and verified; **1** = refused (e.g. nothing recorded); **4** = `ROLLBACK FAILED`, NOT verified
  (act manually; `status` is read-only and flags drift). A failed `deploy` already rolls back automatically (exit
  3 / 4, §6). The rollback is APPLICATION-ONLY: the tool has no database, restore, `rm` / `rmi` / `pull` / `push` /
  `build` / `down` / `prune`, network or volume verb (static tests). Post-deployment database data is preserved.
- **Database (separate OWNER decision; never automatic):** use `deploy/ovh/backup/teka_restore_rehearsal.py` and
  `deploy/ovh/backup/README.md` §6. It restores the encrypted dump into a **new** database on a disposable cluster
  (`teka_restore_check_<date>`) and verifies it, then the owner decides. The purpose seal (0022 / 0023) binds the
  database name and cluster: a restore under another name or onto another cluster reads `closed` (expected,
  fail-closed). This was tested in the S3 lab and in the backup Docker rehearsal (other cluster, other name). The seal
  is never re-sealed, repaired or re-bound by any command. Promotion back to `teka_production` is a separate, reviewed
  owner operation; see `deploy/ovh/PRODUCTION_PURPOSE.md` §4.
- **Cross-cluster adoption (another PostgreSQL cluster):** the only prepared lane, and the authoritative text where it
  differs from this section, is `deploy/ovh/backup/RECOVERY_RUNBOOK.md` (prepared and lab-tested only, not
  authorised): a **fenced** source adopted into a new, empty `teka_production` with a fresh seal. Opening requires the
  **reachable**, still-fenced source to sign the generation-bound `T_open`, and the 24 h e-mail token TTL wait is
  mandatory (no waiver). Unplanned total loss, or a source that can no longer sign `T_open`, is **HOLD**: no rescue,
  no override; shared-cluster WAL / PITR is not a recommended or default answer (RECOVERY_RUNBOOK §9).

## 8. Legacy Teka Edu inventory and replacement

| Resource | Treatment |
|---|---|
| Container `tootiye-prod-web` (image `tootiye-web:81b759ff`) | Replaced in place by `up -d` of the new compose. Image retained for rollback |
| `/srv/tootiye/production/kit/` (compose, image scripts, Traefik copy, checksums) | Preserved unchanged (legacy rollback) |
| `production.env` and its two backups | Preserved; the legacy rollback reads `production.env` |
| `kit/production.env` (0644, browser-safe key only) | Preserved; owner may tighten it |
| Traefik `tootiye.yaml` | Edited only to add the edge-proof header (§5), with a backup |
| Users' browser `localStorage` (legacy origin) | NOT removed by a container swap. A versioned client-side retirement is a separate owner decision |
| Supabase PROD, Vercel | Untouched (owner decision) |
| Teka PostgreSQL database | None exists; nothing to delete |
| Legacy decommission | Only after production acceptance and a separate owner approval |

## 9. Disposable rehearsal (2026-11-18, commit 72e548e2, local Docker, linux/arm64)

Run step by step with single Docker commands; `rehearse.sh` and `teka-release.sh` were not executed (§11).
Exact-commit images were built from `git archive`.

- **Provisioning SQL (committed blob `bab31ce3`):** roles and attributes exact; the re-run was refused.
- **Production migrator:** verify ok over TLS 1.3 to the pinned 10.20.0.2 (cluster ID checked). `migrate --fresh`
  applied 23 of 23. Curriculum `curriculum-2026-2027-6137ecf47a6c` imported, then `unchanged`. Refused:
  `--fresh` re-run, a wrong cluster ID, an untrusted CA, and a trusted CA with the wrong IP SAN.
- **Web container (`TEKA_ENV=production`):** healthy; `/api/health/ready` 200 with the commit; HSTS present; no cookie
  on public pages; `/pedagogie` 303 to the HTTPS origin; API 401. A Better Auth sign-up wrote `auth_user` through the
  TLS 1.3 `teka_app` pool. A cross-origin sign-up got 403. Mail was attempted via the Resend client and failed on the
  internal network (no external send).
- **Outage and rollback:** during a DB outage, readiness was 503 while liveness stayed 200; it recovered without a
  restart. Candidate B (the pre-production `b03dccc` build) failed health. A Compose rollback restored release A ready,
  with data preserved.
- **Unrelated local containers, networks and volumes:** identical before and after (the one rehearsal volume was
  verified and removed).

## 10. Re-check list (read-only, before any owner operation)

cloudflared address and the XFF chain at the app; whether WEB 80/443 are reachable directly; the PostgreSQL current
`ssl_cert_file` and its clients; the `pg_control_system()` ACL; free subnet 172.30.24.0/24 and `gw_priority` support;
final database name; the legacy image still present; the backup script variable name; free memory on WEB/DB; Resend
domain / SPF / DKIM / DMARC; the Better Stack monitor URL (switch to `/api/health`).

## 11. Open items and GO / NO-GO (production stays NO-GO)

- **Implemented on this branch (no production effect):**
  - the production purpose seal and production editorial mode (migration 0023, `PRODUCTION_PURPOSE.md`);
  - the first staff role procedure (`run.ts provision-role`; no MFA bypass; all-factor-loss recovery stays disabled;
    B1 deferred);
  - the production ingress gate (§5);
  - the seal-aware restore rehearsal and pre-migration receipt (`deploy/ovh/backup/`);
  - the egress / edge verification tools (`deploy/ovh/network/`);
  - the converged release candidate / approval / WEB tool.
- **Superadmin surface:** `/admin` is the read-only, MFA-gated status page.
  - An MFA-qualified Superadmin sees « Espace en préparation » with no data, grant, configuration, action or
    impersonation (`STAFF_FUNCTIONS_AVAILABLE = false`, a constant).
  - Everyone else gets 401 / 403 `mfa_required` / 403 `forbidden`.
  - Any real administration function is a separate owner decision.
- **Remaining gaps:**
  - `rehearse.sh` as a script and `teka-release.sh` against a real Docker daemon: both need a disposable Linux host as
    root, and steps 7–10 need a genuine approved bundle;
  - a real-age restore of a real Teka object (backup README §5);
  - the egress rules on WEB.
- **Gate D (NOT VERIFIED; everything fails closed without it):**
  - a GitHub plan that offers required reviewers on this private repository;
  - environment `production` (the owner as the single required reviewer, `can_admins_bypass=false`, branch policy
    exactly `release/ovh-production` or protected branches, no secrets or variables) and a protected
    `release/ovh-production` branch;
  - the `workflow_dispatch` workflows registered on the default branch (`codex/approved-pedagogy`, unchanged by
    design; enabling them is a separate owner decision);
  - the `GITHUB_TOKEN` read access to the environment, approval and compare endpoints the tools assume;
  - private-repository artifact attestation eligibility (none is used; integrity rests on the artifact digest, the
    approval record and the owner's independent re-typing of the digests).

  An environment name, a job that ran or a dispatch is never treated as approval.
- **Owner decisions:** November acceptance (Gate B); GHCR vs offline (B recommended); the database name; HSTS policy
  (currently `max-age=31536000`, no subdomains, no preload); the risk decisions on R28 (esbuild via drizzle-kit,
  moderate), R99 (picomatch advisory discrepancy) and Next's vendored picomatch; the qualified legal / privacy text
  (still "non validé juridiquement"); mail activation and controlled recipient; the legacy localStorage treatment.
- **Main production cutover: NO-GO.** It stays NO-GO pending:
  - the owner's November QA / acceptance (Gate B);
  - the Gate D prerequisites above (protected GitHub environment, plan, workflow registration);
  - the actual host-specific read-only probes (§10, `network/README.md` §7, `backup/README.md` §1).
- **GO requires all of:**
  - an exact-head `quality` pass with all three mandatory jobs on the final commit;
  - an approvable candidate and a recorded approval;
  - Codex review;
  - the items above closed or accepted;
  - the owner's explicit authorisation naming the commit, image IDs, hosts and steps.
