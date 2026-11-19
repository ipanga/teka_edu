# Teka Edu on OVHcloud: production runbook (PREPARED, NOT AUTHORISED)

Status: prepared on branch `codex/phase4-ovh-production-readiness`. **Nothing here has been run against the WEB or DB
VPS.** Every step marked OWNER needs the owner's separate, explicit authorisation for that step. Infrastructure facts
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

**Recommendation: B for the first production releases.** The `release-candidate` workflow builds linux/amd64 archives
off-server with SBOM and provenance for an exact commit that passed `quality`, and uploads a 7-day artifact. It does not
push, deploy, use secrets or create environments. GHCR (A) can be adopted later by owner decision; it would need a
separate publish job behind a protected environment, which this branch does not create.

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
5. **Backups.** Add `teka_production` to `POSTGRES_DATABASES` in `/usr/local/sbin/ovh-db-backup.sh`. That gives the
   existing age encryption, OVH S3 upload, size check and Better Stack heartbeat. Age-key custody is unchanged (owner).
   Proposed retention for Teka: 35 days (draft privacy text).

## 4. WEB preparation (OWNER)

```sh
sudo docker network create --driver bridge --subnet 172.30.24.0/24 \
  --opt com.docker.network.bridge.name=br-teka-p --ipv6=false teka-prod-db-egress
sudo install -d -m 0750 -o root -g 1000 /srv/tootiye/production/secrets
# Files (root:1000 0440): teka_auth_secret (openssl rand -base64 48), teka_edge_proof (openssl rand -hex 32),
# teka_database_url / teka_migrator_database_url (postgresql://ROLE:PW@10.20.0.2:5432/teka_production),
# teka_db_ca.pem (the Teka CA certificate), teka_resend_api_key (only when mail is authorised).
sudo install -d -m 0700 /srv/tootiye/production/kit-teka /srv/tootiye/production/releases
# copy compose.production.yaml, compose.migrator.yaml, web/teka-release.sh (verify SHA-256 against the commit)
# teka-release-target.conf (root 0600):
#   TARGET_NAME=teka-edu-production  TARGET_HOSTNAME=vps-fd370808  TARGET_ARCH=amd64
#   LEGACY_COMPOSE=/srv/tootiye/production/kit/compose.production.yaml
#   LEGACY_ENV=/srv/tootiye/production/production.env
```

**Egress (proposed `DOCKER-USER` rules for `br-teka-p`, OWNER).** Allow tcp 10.20.0.2:5432. Allow DNS to the Docker
resolver and tcp/443 to public addresses (Resend API). Drop all other RFC 1918, link-local and 10.20.0.2:3306 (MariaDB)
destinations. Until those rules exist, the container can reach any destination the host routes; this is a known gap.

## 5. Shared edge contract (OWNER, Teka-only route file)

The app trusts a client address only when both hold:
1. the request carries `x-teka-edge-proof: <teka_edge_proof>`;
2. the **last** `X-Forwarded-For` hop is cloudflared (`172.30.10.3`).

Otherwise every such client shares one strict rate-limit bucket (fail-safe, never a bypass). Add to
`/srv/docker/traefik/dynamic/tootiye.yaml` only (back it up first; the file provider reloads it without a restart):

```yaml
http:
  middlewares:
    teka-edge-proof:
      headers:
        customRequestHeaders:
          x-teka-edge-proof: "<value of teka_edge_proof>"
  # add `teka-edge-proof` to the middlewares of the edu.tootiye.com router
```

The exact XFF shape through cloudflared → Traefik must be confirmed read-only at cutover (§10).

## 6. Release and database sequence (OWNER)

1. Download the run's artifact and verify `SHA256SUMS` and `release-manifest-<sha>.json`: commit, quality run, archive
   SHA-256, image IDs, linux/amd64. `scp` the archives to WEB.
2. `teka-release.sh --root /srv/tootiye/production load <web.tar> <sha256> <image-id>`, and the same for the migrator.
3. Migrator (`compose.migrator.yaml`, project `teka-prod-dbops`): `verify`, then `migrate --fresh`, then `curriculum`,
   then (S3, migration 0023) `seal` (dry run: `eligibleNow: true`, no blocker) and `seal --execute` with the
   owner-recorded `TEKA_EXPECTED_SYSTEM_IDENTIFIER`, then `verify`. The seal is one-time and only possible on the FRESH
   database (before any account). Later releases use `migrate --backup-sha256=<digest of a verified encrypted dump>`
   (an audit reference the command records; the dump itself is verified by the owner beforehand, §7).
   Since 0023, `/api/health/ready` is 200 ONLY on the sealed `teka_production` at the code's exact schema level as
   `teka_app` (`deploy/ovh/PRODUCTION_PURPOSE.md`): an unsealed or incompletely migrated database blocks step 4.
4. `teka-release.sh ... deploy <image-id> <commit> --confirm=<first 12 hex of the image ID>`. The script records the
   previous image, starts only `web`, and waits for `healthy` plus `/api/health/ready` = `200 ready <commit>`. If that
   fails it rolls back automatically to the previous Teka image or, on the first release, the legacy compose/env.
5. Public smoke (November report §9 step 10), the Better Stack monitor, and FootRDC / ActuRDC / SportRDC returning 200.

**Never:** `db:bootstrap`, the local `migrator` image, migrations during Web start-up, `down` / `-v` / `prune` / `rm` of
anything else, an automatic database restore.

## 7. Rollback and recovery

- **Application:** `teka-release.sh ... rollback --confirm=rollback`. This goes back to the previous Teka image or the
  legacy release. Database data is preserved, because rollback never touches the database.
- **Database (separate OWNER decision):** restore the encrypted dump into a **new** database
  (`teka_restore_check_<date>`), verify it, then decide. The purpose seal (0022 / 0023) binds the database name and
  cluster: a restore under another name or onto another cluster reads `closed` (expected, fail-closed; tested in the
  S3 lab). It is never re-sealed, repaired or re-bound by any command. Promotion back to `teka_production` is a
  separate, reviewed owner operation, never automatic; see `deploy/ovh/PRODUCTION_PURPOSE.md` §4.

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

- **Implementation gaps:** the production purpose seal and production editorial mode (forward migration 0023, staged
  next); seal-aware restore-verify script; the production Superadmin / staff first-boot procedure (no MFA bypass;
  all-factor-loss recovery stays disabled; B1 deferred); `teka-release.sh` and `rehearse.sh` executions in an
  approval-capable session; the egress rules.
- **Owner decisions:** November acceptance (Gate B); GHCR vs offline (B recommended); the database name; HSTS policy
  (currently `max-age=31536000`, no subdomains, no preload); the risk decisions on R28 (esbuild via drizzle-kit,
  moderate), R99 (picomatch advisory discrepancy) and Next's vendored picomatch; the qualified legal / privacy text
  (still "non validé juridiquement"); mail activation and controlled recipient; the legacy localStorage treatment.
- **GO requires all of:** an exact-head CI pass on the final commit; Codex review; the items above closed or accepted;
  the §10 re-checks; the owner's explicit authorisation naming the commit, image IDs, hosts and steps.
