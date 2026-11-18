#!/usr/bin/env bash
# STATUS (2026-11-18): PREPARED, NOT YET EXECUTED AS A SCRIPT. In the authoring session, local script execution needed
# an approval that session could not grant; the same steps (except the teka-release.sh deploy/rollback calls) were run
# one Docker command at a time on commit 72e548e2 (receipts: RUNBOOK §9). Run this script in an approval-capable
# session to rehearse teka-release.sh itself.
# DISPOSABLE deployment + rollback rehearsal of the OVH production path (never production, never the canonical stack).
# Same images, compose files, provisioning SQL, migrator CLI and release script as production; only the infrastructure
# around them is local and throwaway:
#   - an INTERNAL Docker network named teka-prod-db-egress, subnet 10.20.0.0/24 (no Internet egress: nothing can reach
#     the Resend API, so no e-mail can leave), with PostgreSQL 17.11 at the PINNED address 10.20.0.2 serving a
#     disposable test-CA certificate (IP SAN 10.20.0.2);
#   - an internal network named edge (stand-in for the shared edge; no Traefik / cloudflared);
#   - a legacy stand-in container (tiny HTTP server) in Compose project tootiye-prod, service web, as "the old release".
# Deviations from production, stated: pg_hba allows 10.20.0.0/24 (container addresses; production: 10.20.0.1/32 after
# MASQUERADE) and peer-equivalent local trust for the postgres superuser inside the throwaway container; images are
# built for the local architecture; hostname/arch come from the rehearsal target file.
#
# Usage: rehearse.sh REPO_DIR COMMIT RUN_DIR PKI_DIR
#   RUN_DIR must not exist (created 0700); PKI_DIR holds make-test-pki.sh outputs (keys stay outside Git).
set -euo pipefail
umask 077

REPO=$1 COMMIT=$2 RUN=$3 PKI=$4
[[ "$COMMIT" =~ ^[0-9a-f]{40}$ ]] || { echo "commit must be 40 hex"; exit 1; }
[ ! -e "$RUN" ] || { echo "RUN_DIR exists"; exit 1; }
mkdir -p "$RUN"; chmod 700 "$RUN"
TAG=rh$(date -u +%Y%m%d%H%M%S)
LABEL="teka.rehearsal=$TAG"
PG_IMAGE=postgres:17.11-bookworm
NODE_IMAGE=55fb5f5a527e
R="$RUN/receipts.txt"
step() { printf '\n== %s %s\n' "$(date -u +%H:%M:%S)" "$*" | tee -a "$R"; }
note() { printf '%s\n' "$*" | tee -a "$R"; }
fail() { note "REHEARSAL FAILED: $*"; exit 1; }
rand() { docker run --rm --network none "$PG_IMAGE" openssl rand -base64 48 | tr -d '\n=+/' | cut -c1-"$1"; }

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
# Candidate B: same source, another release identity (used to rehearse a failed upgrade and its rollback).
SHA_B=$(printf '%s' "$COMMIT" | sed 's/.$/0/'); [ "$SHA_B" != "$COMMIT" ] || SHA_B=$(printf '%s' "$COMMIT" | sed 's/.$/1/')
docker build -q --target runtime --build-arg "TEKA_RELEASE_SHA=$SHA_B" -t "teka-ovh-rh-web:candidate-b" - < "$RUN/ctx.tar" > "$RUN/webb.id"
WEB_ID=$(cat "$RUN/web.id"); MIG_ID=$(cat "$RUN/mig.id"); WEB_B=$(cat "$RUN/webb.id")
note "web $WEB_ID"; note "migrator $MIG_ID"; note "candidate-b $WEB_B ($SHA_B)"
docker image inspect -f 'user={{.Config.User}} arch={{.Architecture}} rev={{index .Config.Labels "org.opencontainers.image.revision"}}' "$WEB_ID" | tee -a "$R"
docker run --rm --network none --entrypoint sh "$MIG_ID" -c 'test ! -e scripts/db/bootstrap.ts && test ! -e scripts/db/roles.ts && test ! -d scripts/operator && echo "migrator image: no bootstrap/roles/operator scripts"' | tee -a "$R"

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
docker run -d --name teka-rh-pg --label "$LABEL" --network teka-prod-db-egress --ip 10.20.0.2 \
  -e POSTGRES_PASSWORD="$PGPW" -v "$RUN/pg:/rh:ro" "$PG_IMAGE" \
  -c ssl=on -c ssl_cert_file=/var/lib/postgresql/server.pem -c ssl_key_file=/var/lib/postgresql/server.key \
  -c hba_file=/rh/pg_hba.conf -c password_encryption=scram-sha-256 >/dev/null
# Keys must be owned by postgres with 0600: copy them inside the container.
sleep 1
docker exec -u root teka-rh-pg sh -c 'for f in server; do cp /rh/test-server.pem /var/lib/postgresql/server.pem; cp /rh/test-server.key /var/lib/postgresql/server.key; done; chown postgres:postgres /var/lib/postgresql/server.*; chmod 600 /var/lib/postgresql/server.key'
for i in $(seq 1 60); do docker exec teka-rh-pg pg_isready -U postgres -q 2>/dev/null && break; sleep 1; done
docker restart teka-rh-pg >/dev/null
for i in $(seq 1 60); do docker exec teka-rh-pg pg_isready -U postgres -q 2>/dev/null && break; sleep 1; done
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

step "4. release root (secrets 0440, target file) and legacy stand-in"
ROOT="$RUN/root"; mkdir -p "$ROOT/secrets" "$ROOT/kit-teka" "$ROOT/legacy"
git -C "$REPO" show "$COMMIT:deploy/ovh/compose.production.yaml" > "$ROOT/kit-teka/compose.production.yaml"
git -C "$REPO" show "$COMMIT:deploy/ovh/compose.migrator.yaml" > "$ROOT/kit-teka/compose.migrator.yaml"
git -C "$REPO" show "$COMMIT:deploy/ovh/web/teka-release.sh" > "$ROOT/teka-release.sh"; chmod 700 "$ROOT/teka-release.sh"
printf '%s\n' "$(rand 64)" > "$ROOT/secrets/teka_auth_secret"
printf '%s\n' "$(rand 48)" > "$ROOT/secrets/teka_edge_proof"
printf 'postgresql://teka_app:%s@10.20.0.2:5432/teka_production\n' "$APPPW" > "$ROOT/secrets/teka_database_url"
printf 'postgresql://teka_migrator:%s@10.20.0.2:5432/teka_production\n' "$MIGPW" > "$ROOT/secrets/teka_migrator_database_url"
cp "$PKI/test-ca.pem" "$ROOT/secrets/teka_db_ca.pem"
printf 're_%s\n' "$(rand 32)" > "$ROOT/secrets/teka_resend_api_key"   # fake key; the network has no route out
chmod 444 "$ROOT/secrets"/*   # Docker Desktop file sharing: container uid 1000 must read (production: root:1000 0440)
cat > "$ROOT/teka-release-target.conf" <<EOF
TARGET_NAME=teka-edu-production
TARGET_HOSTNAME=$(hostname -s)
TARGET_ARCH=$(docker image inspect -f '{{.Architecture}}' "$WEB_ID")
LEGACY_COMPOSE=$ROOT/legacy/compose.legacy.yaml
LEGACY_ENV=$ROOT/legacy/legacy.env
EOF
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
printf 'LEGACY_IMAGE=%s\n' "$NODE_IMAGE" > "$ROOT/legacy/legacy.env"
docker compose -p tootiye-prod --env-file "$ROOT/legacy/legacy.env" -f "$ROOT/legacy/compose.legacy.yaml" up -d --no-build >/dev/null 2>&1
sleep 6
docker exec tootiye-prod-web node -e "fetch('http://127.0.0.1:3000/').then(r=>r.text()).then(t=>console.log('legacy serving: '+t))" | tee -a "$R"

migrator() { # args...
  docker compose -p teka-prod-dbops --env-file /dev/null -f "$ROOT/kit-teka/compose.migrator.yaml" run --rm -T \
    -e TEKA_EXPECTED_SYSTEM_IDENTIFIER="${SYSID:-}" migrator "$@" 2>&1
}
export TEKA_MIGRATOR_IMAGE="$MIG_ID" TEKA_SECRETS_DIR="$ROOT/secrets"

step "5. production migrator: verify (empty), migrate --fresh, curriculum, refusals"
SYSID=$(docker exec teka-rh-pg psql -U postgres -XAtc "select system_identifier from pg_control_system()")
migrator verify | tee -a "$R"
migrator migrate --fresh | tee -a "$R"
migrator curriculum | tee -a "$R"
migrator curriculum | tee -a "$R"
migrator verify | tee -a "$R"
note "refusal: migrate --fresh on a migrated database"; migrator migrate --fresh | tee -a "$R" || true
note "refusal: migrate without a backup digest"; migrator migrate | tee -a "$R" || true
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

rel() { "$ROOT/teka-release.sh" --root "$ROOT" "$@" 2>&1; }
export TEKA_HEALTH_TIMEOUT=45

step "7. first release with the database DOWN: must fail health and roll back to the legacy stand-in"
docker stop teka-rh-pg >/dev/null
rel deploy "$WEB_ID" "$COMMIT" "--confirm=${WEB_ID:7:12}" | tee -a "$R" || true
sleep 6
docker exec tootiye-prod-web node -e "fetch('http://127.0.0.1:3000/').then(r=>r.text()).then(t=>console.log('after rollback: '+t))" | tee -a "$R"
docker start teka-rh-pg >/dev/null; for i in $(seq 1 60); do docker exec teka-rh-pg pg_isready -U postgres -q 2>/dev/null && break; sleep 1; done

step "8. refusals before any change: wrong confirmation, wrong release label"
rel deploy "$WEB_ID" "$COMMIT" "--confirm=000000000000" | tee -a "$R" || true
rel deploy "$WEB_ID" "$SHA_B" "--confirm=${WEB_ID:7:12}" | tee -a "$R" || true

step "9. release A with the database UP: healthy + ready over verified TLS"
rel deploy "$WEB_ID" "$COMMIT" "--confirm=${WEB_ID:7:12}" | tee -a "$R"
docker inspect -f 'container {{.Name}} image={{.Image}} user={{.Config.User}} ro={{.HostConfig.ReadonlyRootfs}} caps={{.HostConfig.CapDrop}} nnp={{.HostConfig.SecurityOpt}} mem={{.HostConfig.Memory}} pids={{.HostConfig.PidsLimit}}' tootiye-prod-web | tee -a "$R"
docker exec tootiye-prod-web node -e "
(async()=>{const o='http://127.0.0.1:3000';
const h=await fetch(o+'/api/health');console.log('health',h.status,JSON.stringify(await h.json()));
const r=await fetch(o+'/api/health/ready');console.log('ready',r.status,JSON.stringify(await r.json()));
const c=await fetch(o+'/connexion',{redirect:'manual'});console.log('connexion',c.status,'hsts='+c.headers.get('strict-transport-security'),'set-cookie='+(c.headers.get('set-cookie')?'yes':'no'),'csp='+(c.headers.get('content-security-policy')?'yes':'no'));
const p=await fetch(o+'/pedagogie',{redirect:'manual'});console.log('pedagogie',p.status,p.headers.get('location'));
const m=await fetch(o+'/api/v1/me');console.log('me',m.status);
const s=await fetch(o+'/api/v1/auth/sign-up/email',{method:'POST',headers:{'content-type':'application/json',origin:'https://edu.tootiye.com','sec-fetch-site':'same-origin'},body:JSON.stringify({email:'rehearsal-parent@exemple.test',password:'Rehearsal-Passphrase-2026!x'})});
console.log('sign-up',s.status,JSON.stringify(await s.json()));
const x=await fetch(o+'/api/v1/auth/sign-up/email',{method:'POST',headers:{'content-type':'application/json',origin:'https://evil.example','sec-fetch-site':'cross-site'},body:'{}'});console.log('cross-origin sign-up',x.status);
})().catch(e=>{console.log('probe error',e.name);process.exit(1)})" | tee -a "$R"
sleep 3
docker exec teka-rh-pg psql -U postgres -d teka_production -XAtc "select 'auth_user rows=' || count(*) || ' rate-limit rows=' || (select count(*) from public.auth_rate_limit) from public.auth_user" | tee -a "$R"
docker exec teka-rh-pg psql -U postgres -d teka_production -XAtc "select 'sessions_with_real_ip=' || count(*) from public.auth_session where ip_address is not null and ip_address <> '127.0.0.1'" | tee -a "$R"
docker exec teka-rh-pg psql -U postgres -d teka_production -XAtc "select 'purpose_class=' || public.teka_database_purpose_class()" | tee -a "$R"
docker exec teka-rh-pg psql -U postgres -XAtc "select 'tls_clients=' || count(*) filter (where s.ssl) || '/' || count(*) || ' versions=' || string_agg(distinct s.version, ',') from pg_stat_ssl s join pg_stat_activity a using (pid) where a.datname='teka_production'" | tee -a "$R"
docker logs tootiye-prod-web 2>&1 | grep -E 'mail|resend|error' | head -5 | sed 's/^/app log: /' | tee -a "$R" || true

step "10. failed upgrade to candidate B (database DOWN): automatic rollback to release A"
docker stop teka-rh-pg >/dev/null
rel deploy "$WEB_B" "$SHA_B" "--confirm=${WEB_B:7:12}" | tee -a "$R" || true
docker inspect -f 'after failed upgrade: image={{.Image}}' tootiye-prod-web | tee -a "$R"
docker start teka-rh-pg >/dev/null; for i in $(seq 1 60); do docker exec teka-rh-pg pg_isready -U postgres -q 2>/dev/null && break; sleep 1; done
sleep 4
docker exec tootiye-prod-web node -e "fetch('http://127.0.0.1:3000/api/health/ready').then(async r=>console.log('ready after rollback',r.status,JSON.stringify(await r.json())))" | tee -a "$R"
[ "$(docker inspect -f '{{.Image}}' tootiye-prod-web)" = "$WEB_ID" ] && note "rolled back to release A image: yes" || fail "not on release A after rollback"

step "11. manual application rollback (owner command) and status"
rel rollback --confirm=rollback | tee -a "$R"
rel status | tee -a "$R"
docker exec teka-rh-pg psql -U postgres -d teka_production -XAtc "select 'data preserved after rollbacks: auth_user rows=' || count(*) from public.auth_user" | tee -a "$R"

step "12. clean-up (rehearsal-labelled resources only) and post-state baseline"
docker compose -p tootiye-prod --env-file "$ROOT/legacy/legacy.env" -f "$ROOT/legacy/compose.legacy.yaml" down --remove-orphans >/dev/null 2>&1 || true
docker rm -f tootiye-prod-web teka-rh-pg >/dev/null 2>&1 || true
for n in edge teka-prod-db-egress; do
  [ "$(docker network inspect -f '{{index .Labels "teka.rehearsal"}}' "$n" 2>/dev/null)" = "$TAG" ] && docker network rm "$n" >/dev/null
done
baseline > "$RUN/baseline-after.txt"
if diff -u "$RUN/baseline-before.txt" "$RUN/baseline-after.txt" > "$RUN/baseline.diff"; then note "unrelated containers/networks/volumes: UNCHANGED"; else cat "$RUN/baseline.diff" >> "$R"; fail "baseline changed"; fi
cp "$ROOT/releases/audit.log" "$RUN/audit.log"
rm -f "$RUN/ctx.tar"; rm -rf "$ROOT/secrets" "$RUN/pg"/*.key
note "REHEARSAL COMPLETE ($TAG)"
