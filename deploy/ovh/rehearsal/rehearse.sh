#!/usr/bin/env bash
# STATUS (2026-11-19): PREPARED, NOT YET EXECUTED AS A SCRIPT. Adapted to the converged release tool (approval bundle,
# `load BUNDLE_DIR SHA --approval-record-sha256=`, verified rollback exit codes 0/1/3/4), the S3 purpose seal and the
# production ingress gate (edge proof + trusted chain; private readiness). The steps without the release tool were run
# one Docker command at a time (receipts: RUNBOOK §9). It must run AS ROOT ON A DISPOSABLE LINUX HOST: the release tool
# refuses a non-root or non-Linux operator by design, so a Mac / Docker Desktop session cannot run it.
#
# Release-tool steps (7-11) need a GENUINE approved bundle: a candidate built by `release-candidate` on
# release/ovh-production, approved through the protected `release-approval` workflow and unpacked on the owner's Mac
# with `teka_release.py unpack` (RUNBOOK §6). This script never fabricates an approval record. Without one it runs the
# tool's read-only and refusal paths only (status, load / deploy refusals) and rehearses the Compose-level replacement
# and application rollback directly (a stated deviation: no automatic tool rollback is exercised then).
#
# DISPOSABLE deployment + rollback rehearsal of the OVH production path (never production, never the canonical stack).
# Same images, compose files, provisioning SQL, migrator CLI and release script as production; only the infrastructure
# around them is local and throwaway:
#   - an INTERNAL Docker network named teka-prod-db-egress, subnet 10.20.0.0/24 (no Internet egress: nothing can reach
#     the Resend API, so no e-mail can leave: the mail transport is blocked, not faked), with PostgreSQL 17.11 at the
#     PINNED address 10.20.0.2 serving a disposable test-CA certificate (IP SAN 10.20.0.2);
#   - an internal network named edge (stand-in for the shared edge; no Traefik / cloudflared): the probes add the edge
#     proof and an edge-shaped X-Forwarded-For themselves, exactly what the Teka-only Traefik route would add;
#   - a legacy stand-in container (tiny HTTP server) in Compose project tootiye-prod, service web, as "the old release".
# Deviations from production, stated: pg_hba allows 10.20.0.0/24 (container addresses; production: 10.20.0.1/32 after
# MASQUERADE) and peer-equivalent local trust for the postgres superuser inside the throwaway container; locally built
# images are for the host architecture (an approved bundle is linux/amd64); hostname/arch come from the target file.
#
# Usage: rehearse.sh REPO_DIR COMMIT RUN_DIR PKI_DIR RELEASE_REPOSITORY [APPROVED_BUNDLE_DIR APPROVAL_RECORD_SHA256]
#   RUN_DIR must not exist (created 0700); PKI_DIR holds make-test-pki.sh outputs (keys stay outside Git);
#   RELEASE_REPOSITORY is <owner>/<repo> (teka-release-target.conf); the optional pair is an unpacked approved bundle
#   for COMMIT and the approval record SHA-256 shown by the protected approval run.
set -euo pipefail
umask 077

[ $# -eq 5 ] || [ $# -eq 7 ] || { echo "usage: rehearse.sh REPO_DIR COMMIT RUN_DIR PKI_DIR RELEASE_REPOSITORY [APPROVED_BUNDLE_DIR APPROVAL_RECORD_SHA256]"; exit 1; }
REPO=$1 COMMIT=$2 RUN=$3 PKI=$4 RELEASE_REPOSITORY=$5 BUNDLE=${6:-} APPROVAL_SHA=${7:-}
[ "$(uname -s)" = Linux ] && [ "$(id -u)" = 0 ] || { echo "run as root on a disposable Linux host (the release tool refuses anything else)"; exit 1; }
[[ "$COMMIT" =~ ^[0-9a-f]{40}$ ]] || { echo "commit must be 40 hex"; exit 1; }
[[ "$RELEASE_REPOSITORY" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || { echo "RELEASE_REPOSITORY must be <owner>/<repo>"; exit 1; }
if [ -n "$BUNDLE" ]; then
  [ -d "$BUNDLE" ] && [[ "$APPROVAL_SHA" =~ ^[0-9a-f]{64}$ ]] || { echo "approved bundle dir and a 64-hex approval record SHA-256 are required together"; exit 1; }
fi
[ ! -e "$RUN" ] || { echo "RUN_DIR exists"; exit 1; }
mkdir -p "$RUN"; chmod 700 "$RUN"
TAG=rh$(date -u +%Y%m%d%H%M%S)
LABEL="teka.rehearsal=$TAG"
PG_IMAGE=postgres:17.11-bookworm@sha256:858bb5e98eed02eb8cafbcdc007f9a65d1b613972028944a8ec2133ccaf80d27
NODE_IMAGE=node:24.22.1-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205
R="$RUN/receipts.txt"
step() { printf '\n== %s %s\n' "$(date -u +%H:%M:%S)" "$*" | tee -a "$R"; }
note() { printf '%s\n' "$*" | tee -a "$R"; }
fail() { note "REHEARSAL FAILED: $*"; exit 1; }
rand() { docker run --rm --network none "$PG_IMAGE" openssl rand -base64 48 | tr -d '\n=+/' | cut -c1-"$1"; }
# Runs a command and records its exit code; fails the rehearsal unless it is the expected one.
expect_exit() { # expected-code label command...
  local want=$1 label=$2 got=0; shift 2
  "$@" >> "$R" 2>&1 || got=$?
  note "exit $got ($label; expected $want)"
  [ "$got" = "$want" ] || fail "$label: exit $got, expected $want"
}

baseline() { # every container / network / volume NOT created by this rehearsal
  {
    docker ps -a --format '{{.ID}} {{.Names}} {{.Image}} {{.Status}}' --filter "label!=teka.rehearsal" | sed -E 's/ (Up|Exited) .*$/ \1/' | sort
    docker network ls --format '{{.ID}} {{.Name}} {{.Driver}}' | sort
    docker volume ls --format '{{.Name}}' | sort
  } | grep -v -E ' (tootiye-prod-web|teka-rh-pg)( |$)| (edge|teka-prod-db-egress) ' || true
}

step "0. pre-state baseline (unrelated resources)"
baseline > "$RUN/baseline-before.txt"
note "baseline lines: $(wc -l < "$RUN/baseline-before.txt" | tr -d ' ')"
for n in edge teka-prod-db-egress; do docker network inspect "$n" >/dev/null 2>&1 && fail "network $n already exists locally"; done
docker inspect tootiye-prod-web >/dev/null 2>&1 && fail "a tootiye-prod-web container already exists locally"

step "1. images from the exact commit (git archive, clean context)"
git -C "$REPO" archive --format=tar -o "$RUN/ctx.tar" "$COMMIT"
docker build -q --target runtime --build-arg "TEKA_RELEASE_SHA=$COMMIT" -t "teka-ovh-rh-web:${COMMIT:0:12}" - < "$RUN/ctx.tar" > "$RUN/web.id"
docker build -q --target production-migrator --build-arg "TEKA_RELEASE_SHA=$COMMIT" -t "teka-ovh-rh-migrator:${COMMIT:0:12}" - < "$RUN/ctx.tar" > "$RUN/mig.id"
WEB_ID=$(cat "$RUN/web.id"); MIG_ID=$(cat "$RUN/mig.id")
note "web $WEB_ID"; note "migrator $MIG_ID"
docker image inspect -f 'user={{.Config.User}} arch={{.Architecture}} rev={{index .Config.Labels "org.opencontainers.image.revision"}}' "$WEB_ID" | tee -a "$R"
docker run --rm --network none --entrypoint sh "$MIG_ID" -c 'test ! -e scripts/db/bootstrap.ts && test ! -e scripts/db/roles.ts && echo "migrator image: no bootstrap / roles script"' | tee -a "$R"

step "2. disposable networks and PostgreSQL 17 with test-CA TLS at the pinned 10.20.0.2"
docker network create --internal --subnet 10.20.0.0/24 --label "$LABEL" teka-prod-db-egress >/dev/null
docker network create --internal --label "$LABEL" edge >/dev/null
mkdir -p "$RUN/pg"; cp "$PKI/test-server.pem" "$PKI/test-server.key" "$PKI/test-wrong-ip.pem" "$PKI/test-wrong-ip.key" "$RUN/pg/"
cat > "$RUN/pg/pg_hba.conf" <<'EOF'
local     all              postgres                       trust
hostnossl teka_production  all            0.0.0.0/0       reject
hostssl   teka_production  teka_app       10.20.0.0/24    scram-sha-256
hostssl   teka_production  teka_migrator  10.20.0.0/24    scram-sha-256
EOF
PGPW=$(rand 32)
POSTGRES_PASSWORD="$PGPW" docker run -d --name teka-rh-pg --label "$LABEL" --network teka-prod-db-egress --ip 10.20.0.2 \
  -e POSTGRES_PASSWORD -v "$RUN/pg:/rh:ro" --tmpfs /var/lib/postgresql/data:rw,size=1024m "$PG_IMAGE" \
  -c ssl=on -c ssl_cert_file=/var/lib/postgresql/server.pem -c ssl_key_file=/var/lib/postgresql/server.key \
  -c hba_file=/rh/pg_hba.conf -c password_encryption=scram-sha-256 >/dev/null
# Keys must be owned by postgres with 0600: copy them inside the container.
sleep 1
docker exec -u root teka-rh-pg sh -c 'cp /rh/test-server.pem /var/lib/postgresql/server.pem; cp /rh/test-server.key /var/lib/postgresql/server.key; chown postgres:postgres /var/lib/postgresql/server.*; chmod 600 /var/lib/postgresql/server.key'
for i in $(seq 1 60); do docker exec teka-rh-pg pg_isready -U postgres -q 2>/dev/null && break; sleep 1; done
docker exec teka-rh-pg psql -U postgres -XAtc "select pg_reload_conf()" >/dev/null
docker exec teka-rh-pg psql -U postgres -XAtc "select 'ssl=' || current_setting('ssl') || ' hba=' || current_setting('hba_file')" | tee -a "$R"

step "3. owner provisioning SQL (unchanged file), passwords through psql \\password on stdin"
MIGPW=$(rand 40); APPPW=$(rand 40)
git -C "$REPO" show "$COMMIT:deploy/ovh/db/provision-teka-production.sql" | docker exec -i teka-rh-pg sh -c 'cat > /tmp/provision.sql'
printf '%s\n%s\n%s\n%s\n' "$MIGPW" "$MIGPW" "$APPPW" "$APPPW" | docker exec -i teka-rh-pg psql -U postgres -X -v ON_ERROR_STOP=1 -f /tmp/provision.sql > "$RUN/provision.out" 2>&1 \
  || { cat "$RUN/provision.out" >> "$R"; fail "provisioning"; }
grep -E 'teka_|rolname|role' "$RUN/provision.out" | tee -a "$R"
note "re-run must refuse:"
if printf 'x\nx\nx\nx\n' | docker exec -i teka-rh-pg psql -U postgres -X -v ON_ERROR_STOP=1 -f /tmp/provision.sql > "$RUN/provision2.out" 2>&1; then fail "second provisioning was not refused"; fi
grep -o 'a Teka role already exists[^"]*' "$RUN/provision2.out" | head -1 | tee -a "$R"

step "4. release root exactly as RUNBOOK §4 (kit-teka/, secrets root:1000 0440, target file) and legacy stand-in"
ROOT="$RUN/root"; install -d -m 0755 "$ROOT"; install -d -m 0700 "$ROOT/kit-teka" "$ROOT/legacy"
install -d -m 0750 -o root -g 1000 "$ROOT/secrets"
for f in compose.production.yaml compose.migrator.yaml; do git -C "$REPO" show "$COMMIT:deploy/ovh/$f" > "$ROOT/kit-teka/$f"; chmod 0600 "$ROOT/kit-teka/$f"; done
git -C "$REPO" show "$COMMIT:deploy/ovh/web/teka-release.sh" > "$ROOT/kit-teka/teka-release.sh"; chmod 0700 "$ROOT/kit-teka/teka-release.sh"
git -C "$REPO" show "$COMMIT:deploy/ovh/web/teka_release.py" > "$ROOT/kit-teka/teka_release.py"; chmod 0600 "$ROOT/kit-teka/teka_release.py"
printf '%s\n' "$(rand 64)" > "$ROOT/secrets/teka_auth_secret"
printf '%s\n' "$(rand 48)" > "$ROOT/secrets/teka_edge_proof"
printf 'postgresql://teka_app:%s@10.20.0.2:5432/teka_production\n' "$APPPW" > "$ROOT/secrets/teka_database_url"
printf 'postgresql://teka_migrator:%s@10.20.0.2:5432/teka_production\n' "$MIGPW" > "$ROOT/secrets/teka_migrator_database_url"
cp "$PKI/test-ca.pem" "$ROOT/secrets/teka_db_ca.pem"
printf 're_%s\n' "$(rand 32)" > "$ROOT/secrets/teka_resend_api_key"   # fake key; the network has no route out
chown root:1000 "$ROOT/secrets"/*; chmod 0440 "$ROOT/secrets"/*
cat > "$ROOT/teka-release-target.conf" <<EOF
TARGET_NAME=teka-edu-production
TARGET_HOSTNAME=$(hostname -s)
TARGET_ARCH=$(docker image inspect -f '{{.Architecture}}' "$WEB_ID")
LEGACY_COMPOSE=$ROOT/legacy/compose.legacy.yaml
LEGACY_ENV=$ROOT/legacy/legacy.env
RELEASE_REPOSITORY=$RELEASE_REPOSITORY
HEALTH_TIMEOUT_SECONDS=45
EOF
chmod 0600 "$ROOT/teka-release-target.conf"
cat > "$ROOT/legacy/compose.legacy.yaml" <<EOF
name: tootiye-prod
services:
  web:
    image: \${LEGACY_IMAGE}
    pull_policy: never
    container_name: tootiye-prod-web
    labels: ["$LABEL"]
    user: "1000:1000"
    read_only: true
    networks: { edge: { aliases: [tootiye-prod-web] } }
    entrypoint: ["node", "-e", "require('http').createServer((q,s)=>{s.setHeader('content-type','application/json');s.end(JSON.stringify({status:'ok',release:'legacy-standin'}))}).listen(3000)"]
    healthcheck: { test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"], interval: 5s, retries: 5 }
networks: { edge: { external: true } }
EOF
printf 'LEGACY_IMAGE=%s\n' "$NODE_IMAGE" > "$ROOT/legacy/legacy.env"; chmod 0600 "$ROOT/legacy/legacy.env" "$ROOT/legacy/compose.legacy.yaml"
docker compose -p tootiye-prod --env-file "$ROOT/legacy/legacy.env" -f "$ROOT/legacy/compose.legacy.yaml" up -d --no-build >/dev/null 2>&1
for i in $(seq 1 30); do [ "$(docker inspect -f '{{.State.Health.Status}}' tootiye-prod-web 2>/dev/null)" = healthy ] && break; sleep 2; done
docker exec tootiye-prod-web node -e "fetch('http://127.0.0.1:3000/').then(r=>r.text()).then(t=>console.log('legacy serving: '+t))" | tee -a "$R"

migrator() { # args...  (RUNBOOK §6 step 3: project teka-prod-dbops, kit-teka/compose.migrator.yaml)
  docker compose -p teka-prod-dbops --env-file /dev/null -f "$ROOT/kit-teka/compose.migrator.yaml" run --rm -T \
    -e TEKA_EXPECTED_SYSTEM_IDENTIFIER="${SYSID:-}" migrator "$@" 2>&1
}
export TEKA_MIGRATOR_IMAGE="$MIG_ID" TEKA_SECRETS_DIR="$ROOT/secrets"

step "5. production migrator: verify (empty), migrate --fresh, curriculum, seal (dry run, --execute), refusals"
SYSID=$(docker exec teka-rh-pg psql -U postgres -XAtc "select system_identifier from pg_control_system()")
migrator verify | tee -a "$R"
migrator migrate --fresh --expect-final-tag "${TEKA_REHEARSE_EXPECT_FINAL_TAG:?set the release tag (review R-02)}" | tee -a "$R"
migrator curriculum | tee -a "$R"
migrator curriculum | tee -a "$R"
migrator seal | tee -a "$R"
migrator seal --execute | tee -a "$R"
migrator seal --execute | tee -a "$R"   # idempotent replay
migrator verify | tee -a "$R"
docker exec teka-rh-pg psql -U postgres -d teka_production -XAtc "select 'purpose_class=' || public.teka_database_purpose_class()" | tee -a "$R"
note "refusal: migrate --fresh on a migrated database"; migrator migrate --fresh --expect-final-tag "$TEKA_REHEARSE_EXPECT_FINAL_TAG" | tee -a "$R" || true
note "refusal: migrate without a backup digest"; migrator migrate --expect-final-tag "$TEKA_REHEARSE_EXPECT_FINAL_TAG" | tee -a "$R" || true
note "refusal: wrong expected system identifier"; SYSID=1234 migrator verify | tee -a "$R" || true

step "6. TLS identity refusals (migrator path)"
note "untrusted CA:"; ( cp "$ROOT/secrets/teka_db_ca.pem" "$RUN/ca.keep"; cat "$PKI/test-other-ca.pem" > "$ROOT/secrets/teka_db_ca.pem"; migrator verify | tee -a "$R" || true; cat "$RUN/ca.keep" > "$ROOT/secrets/teka_db_ca.pem" )
note "server certificate for another address:"
docker exec -u root teka-rh-pg sh -c 'cp /rh/test-wrong-ip.pem /var/lib/postgresql/server.pem; cp /rh/test-wrong-ip.key /var/lib/postgresql/server.key; chown postgres:postgres /var/lib/postgresql/server.*; chmod 600 /var/lib/postgresql/server.key'
docker exec teka-rh-pg psql -U postgres -XAtc "select pg_reload_conf()" >/dev/null; sleep 1
migrator verify | tee -a "$R" || true
docker exec -u root teka-rh-pg sh -c 'cp /rh/test-server.pem /var/lib/postgresql/server.pem; cp /rh/test-server.key /var/lib/postgresql/server.key; chown postgres:postgres /var/lib/postgresql/server.*; chmod 600 /var/lib/postgresql/server.key'
docker exec teka-rh-pg psql -U postgres -XAtc "select pg_reload_conf()" >/dev/null; sleep 1
migrator verify | tee -a "$R"

rel() { "$ROOT/kit-teka/teka-release.sh" --root "$ROOT" "$@"; }

# Probes of the running release from INSIDE the container (never a published port). The edge-shaped requests read the
# proof from the container's own secret file and never print it; the private readiness probe is the release tool's own.
probe() {
  docker exec tootiye-prod-web node -e "
(async()=>{const o='http://127.0.0.1:3000';const p=require('fs').readFileSync('/run/secrets/teka_edge_proof','utf8').trim();
const edge={'x-teka-edge-proof':p,'x-forwarded-for':'203.0.113.10, 172.30.10.3'};
const show=async(n,r)=>console.log(n,r.status,(r.headers.get('content-type')||'').includes('json')?JSON.stringify(await r.json()):'');
await show('liveness',await fetch(o+'/api/health'));
await show('ready private',await fetch(o+'/api/health/ready'));
await show('ready via edge (must be 404)',await fetch(o+'/api/health/ready',{headers:edge}));
const c=await fetch(o+'/connexion',{headers:edge,redirect:'manual'});console.log('connexion via edge',c.status,'hsts='+c.headers.get('strict-transport-security'),'set-cookie='+(c.headers.get('set-cookie')?'yes':'no'),'csp='+(c.headers.get('content-security-policy')?'yes':'no'));
await show('connexion direct, no proof (must be 403)',await fetch(o+'/connexion',{redirect:'manual'}));
await show('me via edge',await fetch(o+'/api/v1/me',{headers:edge}));
const body=JSON.stringify({email:'rehearsal-parent@exemple.invalid',password:'Rehearsal-Passphrase-2026!x'});
const json={'content-type':'application/json',origin:'https://edu.tootiye.com','sec-fetch-site':'same-origin'};
await show('sign-up direct, no proof (must be 403)',await fetch(o+'/api/v1/auth/sign-up/email',{method:'POST',headers:json,body}));
await show('sign-up with an internal client hop (must be 403)',await fetch(o+'/api/v1/auth/sign-up/email',{method:'POST',headers:{...json,'x-teka-edge-proof':p,'x-forwarded-for':'172.30.10.5, 172.30.10.3'},body}));
await show('sign-up via edge',await fetch(o+'/api/v1/auth/sign-up/email',{method:'POST',headers:{...json,...edge},body}));
await show('cross-origin sign-up via edge',await fetch(o+'/api/v1/auth/sign-up/email',{method:'POST',headers:{...edge,'content-type':'application/json',origin:'https://evil.example','sec-fetch-site':'cross-site'},body:'{}'}));
})().catch(e=>{console.log('probe error',e.name);process.exit(1)})" | tee -a "$R"
  docker exec teka-rh-pg psql -U postgres -d teka_production -XAtc "select 'auth_user rows=' || count(*) || ' rate-limit rows=' || (select count(*) from public.auth_rate_limit) || ' outbox rows=' || (select count(*) from public.mail_outbox) from public.auth_user" | tee -a "$R"
  docker exec teka-rh-pg psql -U postgres -XAtc "select 'tls_clients=' || count(*) filter (where s.ssl) || '/' || count(*) || ' versions=' || string_agg(distinct s.version, ',') from pg_stat_ssl s join pg_stat_activity a using (pid) where a.datname='teka_production'" | tee -a "$R"
}

if [ -n "$BUNDLE" ]; then
  step "7. release tool with the GENUINE approved bundle: status, load (dry run, real), deploy (dry run)"
  expect_exit 0 "status (read-only)" rel status
  expect_exit 1 "load with a wrong approval record hash" rel load "$BUNDLE" "$COMMIT" "--approval-record-sha256=$(printf '0%.0s' $(seq 1 64))" --dry-run
  expect_exit 0 "load --dry-run" rel load "$BUNDLE" "$COMMIT" "--approval-record-sha256=$APPROVAL_SHA" --dry-run
  expect_exit 0 "load" rel load "$BUNDLE" "$COMMIT" "--approval-record-sha256=$APPROVAL_SHA"
  AWEB=$(grep -E '^WEB_IMAGE_ID=sha256:[0-9a-f]{64}$' "$ROOT/releases/approved/$COMMIT.env" | cut -d= -f2)
  note "approved web image $AWEB"
  expect_exit 1 "deploy with a wrong confirmation" rel deploy "$AWEB" "$COMMIT" --confirm=000000000000
  expect_exit 0 "deploy --dry-run" rel deploy "$AWEB" "$COMMIT" "--confirm=${AWEB:7:12}" --dry-run

  step "8. first release with the database DOWN: health/readiness fails, verified restore of the legacy stand-in (exit 3)"
  docker stop teka-rh-pg >/dev/null
  expect_exit 3 "deploy with the database down" rel deploy "$AWEB" "$COMMIT" "--confirm=${AWEB:7:12}"
  docker exec tootiye-prod-web node -e "fetch('http://127.0.0.1:3000/').then(r=>r.text()).then(t=>console.log('after verified restore: '+t))" | tee -a "$R"
  docker start teka-rh-pg >/dev/null; for i in $(seq 1 60); do docker exec teka-rh-pg pg_isready -U postgres -q 2>/dev/null && break; sleep 1; done

  step "9. release with the database UP: running, healthy and private readiness 200 ready <commit> (exit 0)"
  expect_exit 0 "deploy" rel deploy "$AWEB" "$COMMIT" "--confirm=${AWEB:7:12}"
  docker inspect -f 'container {{.Name}} image={{.Image}} user={{.Config.User}} ro={{.HostConfig.ReadonlyRootfs}} caps={{.HostConfig.CapDrop}} nnp={{.HostConfig.SecurityOpt}} mem={{.HostConfig.Memory}} pids={{.HostConfig.PidsLimit}}' tootiye-prod-web | tee -a "$R"
  probe

  step "10. manual application rollback to the legacy stand-in (exit 0), then no second rollback (exit 1)"
  expect_exit 0 "rollback --dry-run" rel rollback --confirm=rollback --dry-run
  expect_exit 0 "rollback" rel rollback --confirm=rollback
  expect_exit 1 "second rollback (nothing recorded)" rel rollback --confirm=rollback
  expect_exit 0 "status" rel status
else
  step "7. release tool WITHOUT an approved bundle: read-only status and the refusals (nothing changes)"
  expect_exit 0 "status (read-only)" rel status
  mkdir -p "$RUN/unapproved"
  expect_exit 1 "load of an unapproved directory" rel load "$RUN/unapproved" "$COMMIT" "--approval-record-sha256=$(printf '0%.0s' $(seq 1 64))" --dry-run
  expect_exit 1 "former load form (unauthenticated evidence)" rel load "$RUN/web.tar" "$(printf '0%.0s' $(seq 1 64))" "$WEB_ID"
  expect_exit 1 "deploy of an image that no verified load recorded" rel deploy "$WEB_ID" "$COMMIT" "--confirm=${WEB_ID:7:12}" --dry-run
  expect_exit 1 "rollback with nothing recorded" rel rollback --confirm=rollback --dry-run
  [ ! -e "$ROOT/releases/current" ] || fail "a refusal wrote release state"

  step "8-9. Compose-level replacement (STATED DEVIATION: no approved bundle, so the release tool cannot deploy)"
  printf 'TEKA_PROD_IMAGE=%s\nTEKA_SECRETS_DIR=%s\n' "$WEB_ID" "$ROOT/secrets" > "$RUN/teka.env"
  docker compose -p tootiye-prod --env-file "$RUN/teka.env" -f "$ROOT/kit-teka/compose.production.yaml" up -d --no-build --no-deps --pull never web >/dev/null 2>&1
  for i in $(seq 1 30); do [ "$(docker inspect -f '{{.State.Health.Status}}' tootiye-prod-web 2>/dev/null)" = healthy ] && break; sleep 3; done
  docker inspect -f 'container {{.Name}} image={{.Image}} user={{.Config.User}} ro={{.HostConfig.ReadonlyRootfs}} caps={{.HostConfig.CapDrop}} nnp={{.HostConfig.SecurityOpt}} mem={{.HostConfig.Memory}} pids={{.HostConfig.PidsLimit}} health={{.State.Health.Status}}' tootiye-prod-web | tee -a "$R"
  probe

  step "10. application rollback to the legacy stand-in (Compose, database untouched) and data preserved"
  docker compose -p tootiye-prod --env-file "$ROOT/legacy/legacy.env" -f "$ROOT/legacy/compose.legacy.yaml" up -d --no-build --no-deps --pull never web >/dev/null 2>&1
  for i in $(seq 1 30); do [ "$(docker inspect -f '{{.State.Health.Status}}' tootiye-prod-web 2>/dev/null)" = healthy ] && break; sleep 2; done
  docker exec tootiye-prod-web node -e "fetch('http://127.0.0.1:3000/').then(r=>r.text()).then(t=>console.log('after rollback: '+t))" | tee -a "$R"
fi
docker exec teka-rh-pg psql -U postgres -d teka_production -XAtc "select 'data preserved after rollback: auth_user rows=' || count(*) from public.auth_user" | tee -a "$R"

step "11. clean-up (rehearsal-labelled resources only) and post-state baseline"
docker compose -p tootiye-prod --env-file "$ROOT/legacy/legacy.env" -f "$ROOT/legacy/compose.legacy.yaml" down --remove-orphans >/dev/null 2>&1 || true
docker rm -f tootiye-prod-web teka-rh-pg >/dev/null 2>&1 || true
for n in edge teka-prod-db-egress; do
  [ "$(docker network inspect -f '{{index .Labels "teka.rehearsal"}}' "$n" 2>/dev/null)" = "$TAG" ] && docker network rm "$n" >/dev/null
done
baseline > "$RUN/baseline-after.txt"
if diff -u "$RUN/baseline-before.txt" "$RUN/baseline-after.txt" > "$RUN/baseline.diff"; then note "unrelated containers/networks/volumes: UNCHANGED"; else cat "$RUN/baseline.diff" >> "$R"; fail "baseline changed"; fi
[ ! -f "$ROOT/releases/audit.log" ] || cp "$ROOT/releases/audit.log" "$RUN/audit.log"
rm -f "$RUN/ctx.tar"; rm -rf "$ROOT/secrets" "$RUN/pg"/*.key
note "REHEARSAL COMPLETE ($TAG)"
