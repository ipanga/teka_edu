#!/usr/bin/env bash
# Phase 05-C WORK ORDER B: isolated, repeatable rollback / recovery rehearsal with RTO / RPO evidence.
# Documentation: docs/v2-phase05c/ROLLBACK-REHEARSAL.md. Status when written: authored, see the document for what has run.
#
# ISOLATION. Everything is a disposable local Docker resource whose name starts with `teka-p05c` and carries the label
# teka.p05c=1: network teka-p05c-net (--internal: no route out, nothing is published to the host), container teka-p05c-pg
# (PostgreSQL 17, TLS 1.3 only, plaintext refused), volumes teka-p05c-pgdata / teka-p05c-tls, and short-lived
# teka-p05c-tools-* containers. No production host, secret, registry or remote is addressed; images are NEVER pulled
# (`--pull never`; a missing image is a refusal). Accounts, keys, certificates and passwords are generated here, fictional,
# kept in a 0700 run directory and never printed.
#
# Usage:
#   run.sh v1check  [--v1-image REF@sha256:... --v1-proof FILE]      offline (no Docker): the exact-V1-image gate only
#   run.sh run      [options]                                         full rehearsal (creates and, unless --keep, removes the rig)
#   run.sh smoke    [options]                                         exact-V1-image rollback smoke on a production-shaped isolated rig
#                                                                     (needs --v1-image + --v1-proof; never substitutes another image)
#   run.sh down                                                       remove ONLY the `run` rig (teka-p05c-*, label teka.p05c=1)
#   run.sh smoke-down                                                 remove ONLY the `smoke` rig (teka-p05c-rb-*, label teka.p05c.rb=1)
# Options (run, smoke):
#   --v1-image REF                   immutable current-production V1 image: repo@sha256:<64 hex>, or the bare image ID sha256:<64 hex>
#                                    of an untagged imported OCI archive (supplied separately; never a dev image)
#   --v1-proof FILE                  JSON {image, imageId, migrationTag, observedFrom} proving it (Codex's observed manifest)
#   --attested FILE                  attested-v1.json (image.manifestDigest, provenance.webManifestDigest): MANDATORY with a bare image ID
#   --archive-proof FILE             image-archive-proof.json (manifest, release): must name the same manifest
#   --assume-v1-tag TAG              migration tag to start from when no proof exists (recorded as ASSUMED, never as observed)
#   --tools-image IMAGE              local image with node + this repo's node_modules (default: the local dec-auth tools image)
#   --run-dir DIR                    evidence + secrets directory (default: a new 0700 temp directory)
#   --keep                           leave the rig running afterwards (run.sh down removes it)
set -euo pipefail
umask 077

REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)
HERE="$REPO/scripts/v2/phase05c-rehearsal"
EV="python3 -I $HERE/evidence.py"
# Phase 06 (rehearsal at 0027): resource names and labels are parametric so a second rehearsal can run under its own
# prefix (e.g. teka-p06c-rh-run / teka-p06c-rh-sm) without touching another rig. Defaults are the Phase 05-C names.
RIGP=${TEKA_RH_RUN_PREFIX:-teka-p05c}
RBP=${TEKA_RH_SMOKE_PREFIX:-teka-p05c-rb}
[[ "$RIGP" =~ ^teka-p[0-9]{2}c(-[a-z0-9]+)*$ && "$RBP" =~ ^teka-p[0-9]{2}c(-[a-z0-9]+)*$ && "$RIGP" != "$RBP" ]] || { echo "phase05c: bad TEKA_RH_RUN_PREFIX / TEKA_RH_SMOKE_PREFIX" >&2; exit 1; }
NET=$RIGP-net
PG=$RIGP-pg
VOL_DATA=$RIGP-pgdata
VOL_TLS=$RIGP-tls
LABEL_KEY=${TEKA_RH_RUN_LABEL_KEY:-teka.p05c}
RB_LABEL_KEY=${TEKA_RH_SMOKE_LABEL_KEY:-teka.p05c.rb}
[[ "$LABEL_KEY" =~ ^teka\.p[0-9]{2}c(\.[a-z0-9]+)*$ && "$RB_LABEL_KEY" =~ ^teka\.p[0-9]{2}c(\.[a-z0-9]+)*$ && "$LABEL_KEY" != "$RB_LABEL_KEY" ]] || { echo "phase05c: bad label keys" >&2; exit 1; }
LABEL="$LABEL_KEY=1"
PG_IMAGE="postgres:17.11-bookworm@sha256:858bb5e98eed02eb8cafbcdc007f9a65d1b613972028944a8ec2133ccaf80d27"
PSQL_IMAGE="$PG_IMAGE"
DB=teka_e2e_p05c_rehearsal
ADMIN=teka_p05c_admin
DEFAULT_TOOLS_IMAGE="teka-dec-auth-qa-8f554b25-tools:local"

V1_IMAGE="" V1_PROOF="" V1_ATTESTED="" V1_ARCHIVE="" ASSUME_TAG="" TOOLS_IMAGE="$DEFAULT_TOOLS_IMAGE" RUN="" KEEP=0

die() { echo "phase05c: $*" >&2; exit 1; }

# ---------------------------------------------------------------------------------------------- scoped Docker access
# Phase 06 (review R-7): the local Docker Desktop / default daemon only. DOCKER_HOST must be unset (or the local socket) and the
# active context one of the allow-list; otherwise every rig, removal and build would go to another daemon (e.g. a remote host).
docker_endpoint_guard() {
  case "${DOCKER_HOST:-}" in ""|unix:///var/run/docker.sock|unix://"$HOME"/.docker/run/docker.sock) ;; *) die "DOCKER_HOST is set to a non-local endpoint: refusing";; esac
  [ -z "${DOCKER_CONTEXT:-}" ] || [[ "$DOCKER_CONTEXT" =~ ^(desktop-linux|default)$ ]] || die "DOCKER_CONTEXT is not a local context: refusing"
  local c; c=$(docker context show 2>/dev/null) || die "docker context unavailable"
  [[ "$c" =~ ^(desktop-linux|default)$ ]] || die "active docker context '$c' is not local (desktop-linux/default): refusing"
  # Review F-2: the context NAME is not enough (its endpoint can be repointed); the endpoint must be a local unix socket.
  local ep; ep=$(docker context inspect "$c" --format '{{.Endpoints.docker.Host}}' 2>/dev/null) || die "docker context endpoint unavailable"
  case "$ep" in unix:///var/run/docker.sock|unix://"$HOME"/.docker/run/docker.sock) ;; *) die "docker context '$c' points at '$ep', not a local socket: refusing";; esac
  # Review Q-4: pin the verified socket for the rest of the run (a later context switch cannot redirect it) and check the daemon.
  export DOCKER_HOST="$ep"; unset DOCKER_CONTEXT
  local name; name=$(docker info --format '{{.Name}}' 2>/dev/null) || die "docker daemon unavailable"
  [[ "$name" =~ ^(docker-desktop|colima|orbstack|$(hostname -s))$ ]] || die "docker daemon '$name' is not the local Docker Desktop: refusing"
}
# The only docker verbs this file uses are listed here; none of them can pull, push, log in or touch a name outside teka-p05c.
dk() {
  case "$1" in run|exec|network|volume|image|inspect|rm|ps|cp|kill|logs|stop) ;; *) die "docker verb not allowed: $1";; esac
  docker "$@"
}
tools() { # tools <command...>: one-shot container on the rig network; repo copy + node_modules of the tools image
  dk run --rm --pull never --label "$LABEL" --name "$RIGP-tools-$$-$RANDOM" --network "$NET" \
    --user "$(id -u):$(id -g)" --env-file "$RUN/tools.env" -e HOME=/tmp \
    -v "$RUN/src:/repo:ro" -v "$RUN:/run/p05c" -w /repo "$TOOLS_IMAGE" "$@"
}
stage() { tools node_modules/.bin/tsx scripts/v2/phase05c-rehearsal/stages.ts "$@"; }
pgx() { dk exec -i "$PG" "$@"; }

# ---------------------------------------------------------------------------------------------- evidence
ev() { $EV ev "$RUN/events.jsonl" "$@"; }
mark() { ev "$1" MARK; }
# step NAME cmd...: records :start / :end with PASS or FAIL; a failure stops the rehearsal (summary is still written).
step() {
  local name=$1; shift
  local rc=0
  ev "$name:start" INFO
  set +e; ( set -e; "$@" ) >>"$RUN/log.txt" 2>&1; rc=$?; set -e
  if [ $rc = 0 ]; then ev "$name:end" PASS; echo "  PASS $name"; else ev "$name:end" FAIL; echo "  FAIL $name (see $RUN/log.txt)"; return 1; fi
}
# stagejson NAME cmd...: like step, and keeps the stage's JSON line in evidence/NAME.json.
stagejson() {
  local name=$1; shift
  local rc=0
  ev "$name:start" INFO
  set +e; ( set -e; "$@" ) >"$RUN/evidence/$name.json" 2>>"$RUN/log.txt"; rc=$?; set -e
  if [ $rc = 0 ]; then ev "$name:end" PASS; echo "  PASS $name"; else ev "$name:end" FAIL; echo "  FAIL $name (see $RUN/log.txt)"; return 1; fi
}
skip() { ev "$1" "$2" "$3"; echo "  $2 $1 ($3)"; }

# ---------------------------------------------------------------------------------------------- exact V1 image gate
# Never substitutes: EXACT_VERIFIED only with an immutable reference, a Codex-supplied proof naming that same reference and
# image ID, and the image already present locally with exactly that ID. Otherwise BLOCKED with the reason.
v1_gate() {
  local out=$1
  if [ -z "$V1_IMAGE" ]; then echo '{"status":"BLOCKED","reason":"no_exact_v1_image_supplied"}' >"$out"; return 0; fi
  if [ -z "$V1_PROOF" ]; then echo '{"status":"BLOCKED","reason":"no_proof_supplied"}' >"$out"; return 0; fi
  local id="" platform=""
  if command -v docker >/dev/null 2>&1 && docker image inspect "$V1_IMAGE" >/dev/null 2>&1; then
    id=$(docker image inspect --format '{{.Id}}' "$V1_IMAGE")
    platform=$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$V1_IMAGE")
  fi
  if [ -z "$id" ]; then
    echo "{\"status\":\"BLOCKED\",\"reason\":\"image_not_present_locally\",\"note\":\"loading it (docker pull or load) is a separate Codex action\"}" >"$out"; return 0
  fi
  local r rc=0 extra=()
  [ -z "$V1_ATTESTED" ] || extra+=(--attested "$V1_ATTESTED")
  [ -z "$V1_ARCHIVE" ] || extra+=(--archive "$V1_ARCHIVE")
  r=$($EV v1proof "$V1_PROOF" "$V1_IMAGE" "$id" --platform "$platform" ${extra[@]+"${extra[@]}"}) || rc=$?
  if [ "$rc" = 0 ]; then echo "{\"status\":\"EXACT_VERIFIED\",\"image\":\"$V1_IMAGE\",\"imageId\":\"$id\",\"platform\":\"$platform\",\"proof\":$r}" >"$out"
  else echo "{\"status\":\"BLOCKED\",\"reason\":\"proof_rejected\",\"proof\":$r}" >"$out"; fi
}

# ---------------------------------------------------------------------------------------------- rig
rand() { openssl rand -hex 16; }

make_secrets() {
  mkdir -p "$RUN/certs" "$RUN/keys" "$RUN/backups" "$RUN/media" "$RUN/evidence"
  chmod 700 "$RUN" "$RUN/certs" "$RUN/keys" "$RUN/backups" "$RUN/media" "$RUN/evidence"
  ADMIN_PW=$(rand); MIG_PW=$(rand); APP_PW=$(rand)
  cat >"$RUN/tools.env" <<EOF
P05C_RIG=teka-p05c
TEKA_ENV=test
PGSSLMODE=require
NODE_EXTRA_CA_CERTS=/run/p05c/certs/ca.pem
P05C_KEYS_DIR=/run/p05c/keys
P05C_ADMIN_URL=postgres://$ADMIN:$ADMIN_PW@db:5432/postgres
DATABASE_MIGRATOR_URL=postgres://teka_migrator:$MIG_PW@db:5432/$DB
P05C_APP_URL=postgres://teka_app:$APP_PW@db:5432/$DB
TEKA_DB_MIGRATOR_PASSWORD=$MIG_PW
TEKA_DB_APP_PASSWORD=$APP_PW
EOF
  chmod 600 "$RUN/tools.env"
  echo "$ADMIN_PW" >"$RUN/certs/.admin-pw"
}

make_pki() {
  local d="$RUN/certs"
  # Ephemeral CA (2 days), the server certificate (SAN db, localhost only), and an unrelated CA for the negative probe.
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 2 -subj "/CN=teka-p05c ephemeral test CA" -keyout "$d/ca.key" -out "$d/ca.pem" -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign"
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 2 -subj "/CN=teka-p05c unrelated CA" -keyout "$d/other-ca.key" -out "$d/other-ca.pem"
  openssl req -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -subj "/CN=db" -keyout "$d/server.key" -out "$d/server.csr"
  printf 'subjectAltName=DNS:db,DNS:localhost\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature\nextendedKeyUsage=serverAuth\n' >"$d/ext.cnf"
  openssl x509 -req -in "$d/server.csr" -CA "$d/ca.pem" -CAkey "$d/ca.key" -CAcreateserial -days 2 -extfile "$d/ext.cnf" -out "$d/server.crt"
  printf 'local all all trust\nhostssl all all 0.0.0.0/0 scram-sha-256\nhostssl all all ::/0 scram-sha-256\nhostnossl all all 0.0.0.0/0 reject\nhostnossl all all ::/0 reject\n' >"$d/pg_hba.conf"
  chmod 644 "$d/ca.pem" "$d/other-ca.pem"
}

up_rig() {
  dk network inspect "$NET" >/dev/null 2>&1 || dk network create --internal --label "$LABEL" "$NET"
  dk volume inspect "$VOL_TLS" >/dev/null 2>&1 || dk volume create --label "$LABEL" "$VOL_TLS"
  dk volume inspect "$VOL_DATA" >/dev/null 2>&1 || dk volume create --label "$LABEL" "$VOL_DATA"
  # Certificate, key and hba file go into the TLS volume owned by the postgres uid (999), key mode 0600.
  tar -C "$RUN/certs" -cf - server.crt server.key pg_hba.conf | dk run --rm -i --pull never --label "$LABEL" --name "$RIGP-tlsload-$$" --user 0:0 --network none --entrypoint sh -v "$VOL_TLS:/tls" "$PG_IMAGE" \
    -c 'tar -x -C /tls && chown 999:999 /tls/* && chmod 600 /tls/*'
  dk run -d --pull never --label "$LABEL" --name "$PG" --network "$NET" --network-alias db --memory 1g --cpus 1 \
    -e POSTGRES_USER="$ADMIN" -e POSTGRES_PASSWORD="$(cat "$RUN/certs/.admin-pw")" -e POSTGRES_DB=postgres -e POSTGRES_INITDB_ARGS="--auth-host=scram-sha-256 --encoding=UTF8" \
    -v "$VOL_DATA:/var/lib/postgresql/data" -v "$VOL_TLS:/tls:ro" "$PG_IMAGE" \
    postgres -c ssl=on -c ssl_cert_file=/tls/server.crt -c ssl_key_file=/tls/server.key -c ssl_min_protocol_version=TLSv1.3 \
      -c hba_file=/tls/pg_hba.conf -c password_encryption=scram-sha-256 -c max_connections=30 -c log_connections=on
  wait_pg
}
wait_pg() {
  local i
  for i in $(seq 1 90); do
    if pgx pg_isready -q -h 127.0.0.1 -U "$ADMIN" && pgx psql -X -q -U "$ADMIN" -d postgres -c 'select 1' >/dev/null 2>&1; then
      # The entrypoint restarts the server once after initialisation: require two consecutive successes.
      sleep 2; pgx psql -X -q -U "$ADMIN" -d postgres -c 'select 1' >/dev/null 2>&1 && return 0
    fi
    sleep 1
  done
  return 1
}
down_rig() {
  local c
  for c in $(docker ps -aq --filter "label=$LABEL" --filter "name=^$RIGP-" 2>/dev/null); do docker rm -f "$c" >/dev/null 2>&1 || true; done
  docker network inspect "$NET" >/dev/null 2>&1 && docker network rm "$NET" >/dev/null 2>&1 || true
  local v; for v in "$VOL_DATA" "$VOL_TLS"; do docker volume inspect "$v" >/dev/null 2>&1 && docker volume rm "$v" >/dev/null 2>&1 || true; done
}

prepare_src() {
  # A copy of the tracked + new (uncommitted) repository files: the rig never runs from, or writes into, the worktree.
  rm -rf "$RUN/src"; mkdir -p "$RUN/src"
  git -C "$REPO" ls-files -z --cached --others --exclude-standard | tar -C "$REPO" --null -T - -cf - | tar -C "$RUN/src" -xf -
  local wd; wd=$(dk image inspect --format '{{.Config.WorkingDir}}' "$TOOLS_IMAGE")
  [ -n "$wd" ] || die "tools image has no working directory"
  ln -s "$wd/node_modules" "$RUN/src/node_modules"
  # Phase 06 (R-1/R-8): the candidate-built tools image also carries tools/test-runner (vitest) for the learner stage.
  [ -e "$RUN/src/tools/test-runner/node_modules" ] || ln -s "$wd/tools/test-runner/node_modules" "$RUN/src/tools/test-runner/node_modules"
  tools test -x node_modules/.bin/tsx
}

# Negative and positive TLS probes with the stock psql client (independent of the Node driver used by the stages).
tls_probes() {
  local pw; pw=$(cat "$RUN/certs/.admin-pw")
  local base=(dk run --rm --pull never --label "$LABEL" --name "$RIGP-probe-$$-$RANDOM" --network "$NET" -e PGPASSWORD="$pw" -v "$RUN/certs:/ca:ro" --entrypoint psql "$PSQL_IMAGE" -X -q -t -A)
  local dsn="user=$ADMIN dbname=postgres connect_timeout=5"
  "${base[@]}" "host=db $dsn sslmode=verify-full sslrootcert=/ca/ca.pem" -c "select ssl, version from pg_stat_ssl where pid = pg_backend_pid()" | grep -q '^t|TLSv1.3$' || { echo "verify-full with the ephemeral CA failed or was not TLS 1.3"; return 1; }
  if "${base[@]}" "host=db $dsn sslmode=verify-full sslrootcert=/ca/other-ca.pem" -c 'select 1' >/dev/null 2>&1; then echo "unrelated CA was accepted"; return 1; fi
  if "${base[@]}" "host=db $dsn sslmode=disable" -c 'select 1' >/dev/null 2>&1; then echo "plaintext connection was accepted"; return 1; fi
  if "${base[@]}" "host=$PG $dsn sslmode=verify-full sslrootcert=/ca/ca.pem" -c 'select 1' >/dev/null 2>&1; then echo "certificate name mismatch was accepted"; return 1; fi
  echo "tls ok: verify-full accepted; unrelated CA, plaintext and name mismatch refused"
}

# ---------------------------------------------------------------------------------------------- backup / restore
# The repository's own synthetic V1 fixture (accounts, households, children, enrolments, invitations; real triggers live).
seed_v1() { pgx psql -X -q -v ON_ERROR_STOP=1 -U "$ADMIN" -d "$DB" <"$REPO/deploy/ovh/backup/tests/fixtures/recovery_source_data.sql"; }

AGE_KEY=""; AGE_RECIPIENT=""
make_age() {
  AGE_KEY="$RUN/keys/backup.agekey"
  age-keygen -o "$AGE_KEY" 2>"$RUN/keys/age.txt"; chmod 600 "$AGE_KEY"
  AGE_RECIPIENT=$(age-keygen -y "$AGE_KEY")
}
# backup LABEL: custom-format dump (with CREATE DATABASE) + cluster globals + media tree, each age-encrypted straight from the
# pipe (no plaintext file); the CIPHERTEXT digests are recorded. Quiesce writers first: the rig has none running.
backup() {
  local label=$1 b="$RUN/backups/$1"
  mkdir -p "$b"
  mark "backup_${label}_snapshot"
  pgx pg_dump -U "$ADMIN" -Fc -C -d "$DB" | age -r "$AGE_RECIPIENT" -o "$b/db.dump.age"
  pgx pg_dumpall -U "$ADMIN" --globals-only | age -r "$AGE_RECIPIENT" -o "$b/globals.sql.age"
  tar -C "$RUN" -cf - media-store | age -r "$AGE_RECIPIENT" -o "$b/media.tar.age"
  local f; for f in db.dump globals.sql media.tar; do [ -s "$b/$f.age" ]; shasum -a 256 "$b/$f.age" | cut -d' ' -f1 >"$b/$f.age.sha256"; done
}
# verify_backup LABEL: ciphertext digests unchanged, decryption works, the archive lists, the tar lists; a wrong key does not decrypt.
verify_backup() {
  local b="$RUN/backups/$1" f
  for f in db.dump globals.sql media.tar; do [ "$(shasum -a 256 "$b/$f.age" | cut -d' ' -f1)" = "$(cat "$b/$f.age.sha256")" ]; done
  age -d -i "$AGE_KEY" "$b/db.dump.age" | pgx pg_restore --list >"$b/db.list"
  [ "$(wc -l <"$b/db.list")" -gt 50 ]
  age -d -i "$AGE_KEY" "$b/globals.sql.age" | grep -q "CREATE ROLE teka_migrator;"
  age -d -i "$AGE_KEY" "$b/media.tar.age" | tar -tf - >"$b/media.list"
  # One fixture-unique wrong key per backup label (age-keygen refuses to overwrite an existing output file).
  local wrong="$RUN/keys/wrong-$1.agekey"
  rm -f "$wrong"
  age-keygen -o "$wrong" 2>/dev/null || { echo "could not generate the wrong-key fixture $wrong for backup $1"; return 1; }
  if age -d -i "$wrong" "$b/db.dump.age" >/dev/null 2>&1; then echo "a wrong key decrypted backup $1"; return 1; fi
}
restore_full() { # restore_full LABEL: new cluster state -> globals -> database -> media. Caller removed the old cluster.
  local b="$RUN/backups/$1"
  age -d -i "$AGE_KEY" "$b/globals.sql.age" | grep -v "^CREATE ROLE $ADMIN;" | pgx psql -X -q -v ON_ERROR_STOP=1 -U "$ADMIN" -d postgres
  age -d -i "$AGE_KEY" "$b/db.dump.age" | pgx pg_restore -U "$ADMIN" -d postgres --create --exit-on-error
  rm -rf "$RUN/media-store"
  age -d -i "$AGE_KEY" "$b/media.tar.age" | tar -C "$RUN" -xf -
}

# ---------------------------------------------------------------------------------------------- learner history (Phase 06, review R-1)
# learner v1|v2: scripts/v2/phase05c-rehearsal/learner.rehearsal.ts through vitest (the candidate's real route handlers, in process,
# as teka_app) in a one-shot tools container: the run directory read-write (evidence, state), the media store read-only.
learner() {
  mkdir -p "$RUN/learner"; chmod 700 "$RUN/learner"
  cat >"$RUN/learner/vitest.config.mjs" <<'CFG'
const alias = { "@": "/repo/src" };
export default {
  root: "/repo",
  cacheDir: "/tmp/vite-cache",
  resolve: { alias },
  test: { include: ["scripts/v2/phase05c-rehearsal/learner.rehearsal.ts"], environment: "node", fileParallelism: false, cache: false, fsModuleCache: false, testTimeout: 600000, hookTimeout: 600000 },
};
CFG
  dk run --rm --pull never --label "$LABEL" --name "$RIGP-tools-$$-$RANDOM" --network "$NET" \
    --user "$(id -u):$(id -g)" --env-file "$RUN/tools.env" -e HOME=/tmp -e "P05C_LEARNER_PHASE=$1" \
    -v "$RUN/src:/repo:ro" -v "$RUN:/run/p05c" -v "$RUN/media-store:/run/p05c/media-store:ro" -w /repo "$TOOLS_IMAGE" \
    tools/test-runner/node_modules/.bin/vitest run --config /run/p05c/learner/vitest.config.mjs
  [ -s "$RUN/evidence/learner_$1.json" ]
}
learner_hid() { python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["householdId"])' "$RUN/learner/state.json"; }
# The learner relations: V1 history (sessions, events, day bindings, the published synthetic lessons it pins) and V2 attempts.
LEARNER_V1_RELS="public.learning_session public.activity_event public.session_day_binding public.published_lesson public.lesson_revision"
HOUSEHOLD_RELS="public.household public.household_membership public.household_invitation public.child_profile public.child_enrollment public.child_grant public.invitation_child_grant"
LEARNER_V2_RELS="teka_v2_pilot.lesson_attempt teka_v2_pilot.attempt_event teka_v2.child_grade_enrollment"
fp_equal_rels() { # fp_equal_rels A B REL...: each named relation identical (rows + digest) in both fingerprints
  local a=$1 b=$2 r; shift 2
  for r in "$@"; do $EV fp-equal "$a" "$b" "$r" >/dev/null || { echo "changed: $r"; return 1; }; done
  echo "identical: $*"
}

# ---------------------------------------------------------------------------------------------- the rehearsal
rehearse() {
  docker_endpoint_guard
  mkdir -p "$RUN" 2>/dev/null; chmod 700 "$RUN"; : >"$RUN/events.jsonl"; : >"$RUN/log.txt"; mkdir -p "$RUN/evidence"
  v1_gate "$RUN/evidence/v1.json"
  local v1status; v1status=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["status"])' "$RUN/evidence/v1.json")
  local v1tag="" v1basis=""
  if [ "$v1status" = EXACT_VERIFIED ]; then v1tag=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["proof"]["migrationTag"])' "$RUN/evidence/v1.json"); v1basis=observed
  elif [ -n "$ASSUME_TAG" ]; then v1tag=$ASSUME_TAG; v1basis=ASSUMED_NOT_OBSERVED
  else v1tag="0023_production_purpose"; v1basis=ASSUMED_NOT_OBSERVED; fi
  echo "V1 image: $v1status; starting migration: $v1tag ($v1basis)"
  trap 'finish' EXIT
  command -v docker >/dev/null && command -v openssl >/dev/null && command -v age >/dev/null || die "docker, openssl and age are required"
  dk image inspect "$PG_IMAGE" >/dev/null 2>&1 || die "pinned PostgreSQL image missing locally (no pull is performed)"
  dk image inspect "$TOOLS_IMAGE" >/dev/null 2>&1 || die "tools image missing locally (no pull is performed)"
  ev setup:start INFO; make_secrets; make_pki; make_age; ev setup:end PASS

  step rig_up up_rig
  step tls_probes tls_probes
  step prepare_src prepare_src
  stagejson init_db stage init-db
  stagejson migrate_to_v1 stage migrate "$v1tag"
  stagejson curriculum_seal stage curriculum-seal
  step seed_v1 seed_v1
  mkdir -p "$RUN/media-store"
  step learner_v1 learner v1
  stagejson facts_v1 stage facts v1
  step facts_v1_least_privilege facts_check "$RUN/evidence/facts_v1.json" strict
  stagejson fingerprint_pre stage fingerprint /run/p05c/evidence/fp-pre.json
  stagejson journal_pre stage journal /run/p05c/evidence/j-pre.json
  step learner_v1_rows_present_pre $EV fp-nonempty "$RUN/evidence/fp-pre.json" $LEARNER_V1_RELS

  # Pre-deployment encrypted backup (restore point A), integrity verified without restoring.
  step backup_a backup a
  step backup_a_verify verify_backup a

  # Phase 07-C: optional stepwise forward migration (TEKA_RH_MIGRATE_STEPS="0026_v2_release 0027_v2_calendar_learning_days"):
  # the release path 0026 -> 0027 -> head, one migrate per step, with a fingerprint and the V1 subset check after each step.
  local prev_fp="$RUN/evidence/fp-pre.json" mt
  for mt in ${TEKA_RH_MIGRATE_STEPS:-}; do
    [[ "$mt" =~ ^[0-9]{4}_[a-z0-9_]{1,60}$ ]] || die "bad TEKA_RH_MIGRATE_STEPS entry: $mt"
    stagejson "migrate_step_${mt%%_*}" stage migrate "$mt"
    stagejson "fingerprint_step_${mt%%_*}" stage fingerprint "/run/p05c/evidence/fp-step-${mt%%_*}.json"
    step "v1_data_preserved_after_step_${mt%%_*}" $EV fp-subset "$prev_fp" "$RUN/evidence/fp-step-${mt%%_*}.json"
    step "learner_v1_identical_after_step_${mt%%_*}" fp_equal_rels "$RUN/evidence/fp-pre.json" "$RUN/evidence/fp-step-${mt%%_*}.json" $LEARNER_V1_RELS
    # Phase 07-D: the catalog at this tag, the reference a down script back to this tag must reproduce exactly.
    step "catalog_step_${mt%%_*}" catalog_snapshot "$RUN/evidence/cat-step-${mt%%_*}.json"
    prev_fp="$RUN/evidence/fp-step-${mt%%_*}.json"
  done
  stagejson migrate_all stage migrate all
  step catalog_migrated catalog_snapshot "$RUN/evidence/cat-migrated.json"
  # The repository's own post-0026 expectation (targetIssues(..., "v2-final")): exactly teka_v2, teka_v2_pilot, teka_v2_release, each owned by
  # teka_migrator with no CREATE for teka_app / PUBLIC. Strict: nothing is tolerated here.
  stagejson facts_v2 stage facts v2
  step facts_v2_least_privilege facts_check "$RUN/evidence/facts_v2.json" strict
  stagejson fingerprint_migrated stage fingerprint /run/p05c/evidence/fp-migrated.json
  stagejson journal_migrated stage journal /run/p05c/evidence/j-migrated.json
  step migration_journal_prefix_and_append $EV journal-append "$RUN/evidence/j-pre.json" "$RUN/evidence/j-migrated.json" "$v1tag"
  step v1_data_preserved_after_migration $EV fp-subset "$RUN/evidence/fp-pre.json" "$RUN/evidence/fp-migrated.json"
  step learner_v1_identical_after_migration fp_equal_rels "$RUN/evidence/fp-pre.json" "$RUN/evidence/fp-migrated.json" $LEARNER_V1_RELS
  [ -z "${TEKA_RH_MIGRATE_STEPS:-}" ] || step data_preserved_by_last_step $EV fp-subset "$prev_fp" "$RUN/evidence/fp-migrated.json"
  # Phase 07-C: the 0028 objects and their least-privilege contract (no-op when the tree's head has no edition_resumable).
  step head_0028_contract head_0028_contract
  # Phase 07-D: the 0029 / 0030 objects' least-privilege contract (no-op on an earlier head).
  step head_0029_0030_contract head_0029_0030_contract
  stagejson toggles_default stage toggles
  step toggles_default_off python3 -I -c 'import json,sys;t=json.load(open(sys.argv[1]))["toggles"];sys.exit(0 if not any(t.values()) else 1)' "$RUN/evidence/toggles_default.json"

  # Media store (immutable, read-only mount for the verifier) and signed publication.
  stagejson make_keys stage make-keys /run/p05c/keys
  stagejson make_package_a stage make-package /run/p05c/pkg A
  stagejson make_package_b stage make-package /run/p05c/pkg B
  install_store
  local ma mb
  ma=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["manifestSha256"])' "$RUN/evidence/make_package_a.json")
  mb=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["manifestSha256"])' "$RUN/evidence/make_package_b.json")
  step store_integrity_a tools_ro stage verify-store /run/p05c/media-store "$ma"
  # The release steps are given the pinned approver key as the environment would pin it; keys never leave the run directory.
  stagejson rel_calendar stage release calendar
  stagejson rel_publish_a tools_ro stage release publish /run/p05c/pkg/package-A /run/p05c/media-store
  stagejson rel_invite_h1 stage release invite d0000000-0000-4000-8000-000000000001
  stagejson rel_invite_h2 stage release invite d0000000-0000-4000-8000-000000000002
  stagejson rel_invite_learner stage release invite "$(learner_hid)"
  stagejson rel_read_only stage release switches read-only
  stagejson rel_write_on stage release switches on
  step learner_v2 learner v2
  stagejson fingerprint_learner stage fingerprint /run/p05c/evidence/fp-learner.json
  step learner_rows_present_after_v2 $EV fp-nonempty "$RUN/evidence/fp-learner.json" $LEARNER_V1_RELS $LEARNER_V2_RELS
  stagejson rel_publish_b tools_ro stage release publish /run/p05c/pkg/package-B /run/p05c/media-store
  step store_integrity_ab tools_ro stage verify-store /run/p05c/media-store "$ma" "$mb"
  # Phase 06: learner progress IS written now (learner_v2 above, real pilot routes); the old placeholder is gone.
  stagejson history_after_publish stage history
  stagejson rel_revoke_h2 stage release revoke d0000000-0000-4000-8000-000000000002
  stagejson rel_emergency_off stage release switches off
  stagejson toggles_off stage toggles
  step toggles_closed python3 -I -c 'import json,sys;t=json.load(open(sys.argv[1]))["toggles"];sys.exit(0 if not any(t.values()) else 1)' "$RUN/evidence/toggles_off.json"
  stagejson history_after_off stage history

  # Application rollback of the exact V1 image needs production-shaped configuration (secret files, pinned 10.20.0.2 endpoint, TLS IP SAN,
  # edge chain): it is the separate `smoke` command, never approximated here with a bare container.
  if [ "$v1status" = EXACT_VERIFIED ]; then skip v1_rollback_exact_image NOT_EXECUTED "image proven (see v1.json); production-shaped rollback is run.sh smoke"; else skip v1_rollback_exact_image BLOCKED "no exact production V1 image proof: $(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1])).get("reason"))' "$RUN/evidence/v1.json")"; fi
  stagejson fingerprint_after_rollback stage fingerprint /run/p05c/evidence/fp-rollback.json
  # Phase 06: the learner's V2 sign-in legitimately writes public.auth_session / auth_rate_limit / audit_event / mail_outbox (sign-in
  # notice), so the strict subset of the V1 (public.) relations is taken from the fingerprint AFTER the learner writes: release ops,
  # revoke and emergency off change no existing V1 row (they change V2 release/toggle rows by design; V2 learner rows are checked below). Against the pre-deployment state the household / child /
  # V1 learning relations are identical (a whole-schema row-loss check is not used: public.auth_rate_limit is a rolling window the
  # sign-in path prunes by design).
  step v1_data_preserved_after_rollback $EV fp-subset "$RUN/evidence/fp-learner.json" "$RUN/evidence/fp-rollback.json" public.
  step v1_household_and_learning_identical_since_pre fp_equal_rels "$RUN/evidence/fp-pre.json" "$RUN/evidence/fp-rollback.json" $HOUSEHOLD_RELS $LEARNER_V1_RELS
  # Publish B (superseding edition), revoke, emergency off: the learner history written before them is unchanged.
  step learner_identical_after_release_ops fp_equal_rels "$RUN/evidence/fp-learner.json" "$RUN/evidence/fp-rollback.json" $LEARNER_V1_RELS $LEARNER_V2_RELS

  # Latest periodic backup (restore point B), a write after it (the RPO window), then total cluster loss and full restore.
  step backup_b backup b
  step backup_b_verify verify_backup b
  # Phase 07-C: the production media path as well, teka_media_backup.py (MEDIA-BACKUP.md § 4.1), encrypted, DB dump bound to
  # the same snapshot, required digests = the two approved manifests; deep verify with the identity; an off-site-shaped copy.
  step media_tool_backup media_tool_backup "$ma" "$mb"
  step media_tool_verify_deep media_tool_ok verify --repo "$RUN/mbrepo" --snapshot latest --deep --identity "$AGE_KEY" --expect-snapshot-sha256 "$(cat "$RUN/mb-snapshot.sha256" 2>/dev/null)"
  step media_tool_wrong_snapshot_sha_refused media_tool_refused snapshot_sha256_mismatch verify --repo "$RUN/mbrepo" --snapshot latest --expect-snapshot-sha256 "$(printf '0%.0s' $(seq 1 64))"
  mark disaster_marker_written
  pgx psql -X -q -U "$ADMIN" -d "$DB" -c "create table public.p05c_post_backup_marker as select now() as written_at" >>"$RUN/log.txt" 2>&1
  mark disaster
  step disaster_remove_cluster disaster_remove_cluster
  step restore_cluster up_rig
  step restore_data restore_full b
  stagejson fingerprint_restored stage fingerprint /run/p05c/evidence/fp-restored.json
  stagejson journal_restored stage journal /run/p05c/evidence/j-restored.json
  step restored_journal_equals_migrated $EV fp-equal "$RUN/evidence/j-migrated.json" "$RUN/evidence/j-restored.json"
  # Phase 07-D: the catalog comparator is stable across dump + restore (else the down-chain comparisons below would mean nothing).
  step catalog_restored catalog_snapshot "$RUN/evidence/cat-restored.json"
  step restored_catalog_equals_migrated catalog_equal "$RUN/evidence/cat-migrated.json" "$RUN/evidence/cat-restored.json"
  step restored_equals_backup_b $EV fp-equal "$RUN/evidence/fp-rollback.json" "$RUN/evidence/fp-restored.json"
  step learner_rows_present_restored $EV fp-nonempty "$RUN/evidence/fp-restored.json" $LEARNER_V1_RELS $LEARNER_V2_RELS
  step restored_store_integrity tools_ro stage verify-store /run/p05c/media-store "$ma" "$mb"
  # Phase 07-C: the same store restored from the media-tool repository (the off-site-shaped copy: no tmp/, no .lock) into a
  # new empty directory; equal to the tar restore byte for byte, verified by the app's verifier, DB dump identical.
  step media_tool_restore media_tool_restore
  step media_tool_restore_equals_tar_restore diff -r "$RUN/media-store" "$RUN/mb-restore/store"
  step media_tool_compare media_tool_ok compare --repo "$RUN/mb-offsite" --snapshot latest --tree "$RUN/mb-restore/store" --expect-snapshot-sha256 "$(cat "$RUN/mb-snapshot.sha256" 2>/dev/null)"
  step media_tool_restored_store_integrity tools_ro_store "$RUN/mb-restore/store" stage verify-store /run/p05c/media-store "$ma" "$mb"
  step media_tool_db_dump_identical bash -c '[ "$(shasum -a 256 "$1" | cut -d" " -f1)" = "$(cat "$2")" ] && echo "restored dump sha256 equal to the dump taken at backup time"' _ "$RUN/mb-restore/db.dump" "$RUN/backups/mb-db.dump.sha256"
  stagejson facts_restored stage facts restored
  step facts_restored_least_privilege facts_check "$RUN/evidence/facts_restored.json" strict
  step post_backup_marker_lost bash -c "[ \"\$(docker exec -i $PG psql -X -q -t -A -U $ADMIN -d $DB -c \"select to_regclass('public.p05c_post_backup_marker') is null\")\" = t ]"
  mark restore_verified
  # The pre-deployment point A is the DATABASE rollback path (migrations are forward only): restore it into a scratch database and
  # require the exact pre-deployment state. Its purpose seal reads closed there (another name); only data equality is claimed.
  step restore_point_a restore_point_a
  stagejson fingerprint_point_a stage fingerprint /run/p05c/evidence/fp-point-a.json teka_e2e_p05c_prerestore
  stagejson journal_point_a stage journal /run/p05c/evidence/j-point-a.json teka_e2e_p05c_prerestore
  step point_a_journal_equals_pre $EV fp-equal "$RUN/evidence/j-pre.json" "$RUN/evidence/j-point-a.json"
  step point_a_equals_pre_deployment $EV fp-equal "$RUN/evidence/fp-pre.json" "$RUN/evidence/fp-point-a.json"
  step learner_v1_rows_present_point_a $EV fp-nonempty "$RUN/evidence/fp-point-a.json" $LEARNER_V1_RELS

  # Phase 07-C: the head migration's emergency down script on the (disposable) restored rig database, then a forward re-apply
  # with the repository migrator: rows identical throughout, journal back to the migrated one, strict least privilege again.
  # Phase 07-D: a CHAIN of down scripts, head first (TEKA_RH_DOWN_CHAIN="…/rollback-0030.sql …/rollback-0029.sql …/rollback-0028.sql");
  # TEKA_RH_DOWN_SCRIPT (one script) is the chain of one. For script k (k = 1..n) the k-th journal entry from the end is removed:
  #   refused as superuser; the NEXT script of the chain refused out of order (the database is not at its tag yet); the script as
  #   teka_migrator; journal = the first N-k entries with the right head; rows identical; the catalog EXACTLY equal to the
  #   forward-step catalog captured at that tag (TEKA_RH_MIGRATE_STEPS must include it); a second run refused.
  # Then one forward re-apply by the repository migrator: applied n, journal and catalog equal to the migrated ones, rows kept,
  # contracts and strict least privilege again.
  local chain="${TEKA_RH_DOWN_CHAIN:-${TEKA_RH_DOWN_SCRIPT:-}}"
  if [ -n "$chain" ]; then
    local -a downs; read -r -a downs <<<"$chain"
    local s k=0 n=${#downs[@]} tag prev
    for s in "${downs[@]}"; do
      [[ "$s" =~ ^docs/[A-Za-z0-9_./-]+\.sql$ && "$s" != *..* && -f "$REPO/$s" ]] || die "bad down script in the chain: $s"
    done
    stagejson fingerprint_before_down stage fingerprint /run/p05c/evidence/fp-before-down.json
    for s in "${downs[@]}"; do
      k=$((k + 1))
      tag=$(journal_tag_from_end "$k"); prev=$(journal_tag_from_end "$((k + 1))")
      step "down_${tag%%_*}_refused_as_superuser" down_refused_superuser "$s"
      [ "$k" -lt "$n" ] && step "down_${tag%%_*}_next_script_refused_out_of_order" down_refused_not_at "${downs[$k]}"
      step "down_${tag%%_*}" down_one "$s" "$k"
      stagejson "fingerprint_after_down_${tag%%_*}" stage fingerprint "/run/p05c/evidence/fp-after-down-${tag%%_*}.json"
      step "down_${tag%%_*}_kept_all_rows" $EV fp-equal "$RUN/evidence/fp-before-down.json" "$RUN/evidence/fp-after-down-${tag%%_*}.json"
      step "down_${tag%%_*}_catalog_snapshot" catalog_snapshot "$RUN/evidence/cat-after-down-${tag%%_*}.json"
      step "down_${tag%%_*}_catalog_equals_forward_${prev%%_*}" catalog_equal "$RUN/evidence/cat-step-${prev%%_*}.json" "$RUN/evidence/cat-after-down-${tag%%_*}.json"
      step "down_${tag%%_*}_second_run_refused" down_refused_not_at "$s"
    done
    stagejson reapply_head stage migrate all
    step reapply_applied_exactly_chain python3 -I -c 'import json,sys;d=json.load(open(sys.argv[1]));print(d);sys.exit(0 if d.get("applied")==int(sys.argv[2]) else 1)' "$RUN/evidence/reapply_head.json" "$n"
    stagejson journal_reapplied stage journal /run/p05c/evidence/j-reapplied.json
    step reapplied_journal_equals_migrated $EV fp-equal "$RUN/evidence/j-migrated.json" "$RUN/evidence/j-reapplied.json"
    step catalog_reapplied catalog_snapshot "$RUN/evidence/cat-reapplied.json"
    step reapplied_catalog_equals_migrated catalog_equal "$RUN/evidence/cat-migrated.json" "$RUN/evidence/cat-reapplied.json"
    stagejson fingerprint_reapplied stage fingerprint /run/p05c/evidence/fp-reapplied.json
    step reapply_kept_all_rows $EV fp-equal "$RUN/evidence/fp-before-down.json" "$RUN/evidence/fp-reapplied.json"
    step head_0028_contract_after_reapply head_0028_contract
    step head_0029_0030_contract_after_reapply head_0029_0030_contract
    stagejson facts_reapplied stage facts restored
    step facts_reapplied_least_privilege facts_check "$RUN/evidence/facts_reapplied.json" strict
  else
    skip head_down_script NOT_EXECUTED "neither TEKA_RH_DOWN_CHAIN nor TEKA_RH_DOWN_SCRIPT set"
  fi
}

# ---------------------------------------------------------------------------------------------- Phase 07-D additions
journal_tag_from_end() { # journal_tag_from_end K: the tag of the K-th entry from the end of this tree's journal (1 = head)
  python3 -I -c 'import json,sys;e=json.load(open(sys.argv[1]))["entries"];print(e[-int(sys.argv[2])]["tag"])' "$REPO/src/server/db/migrations/meta/_journal.json" "$1"
}
# catalog_snapshot FILE: the security-relevant catalog of every Teka schema (public, teka_v2, teka_v2_pilot, teka_v2_release,
# teka_superadmin), by name and definition digest; ACL items SORTED (a dump + restore may reorder them) and a NULL ACL read as
# its explicit default (acldefault: pg_dump drops an explicit ACL equal to the default, the restored copy then holds NULL);
# CHECK constraints by name + columns only (r1 of 07-D: 13 of 694 CHECK expressions deparse differently after a pg_dump
# round trip, e.g. re-parsed casts; every other constraint by its full definition); plus the journal.
# Same shape as tests/integration/security-0029-rollback.test.ts catalog(), widened to all V2 schemas.
catalog_snapshot() {
  pgx psql -X -q -t -A -v ON_ERROR_STOP=1 -U "$ADMIN" -d "$DB" >"$1" <<'SQL'
with ns as (select oid, nspname from pg_namespace where nspname in ('public', 'teka_v2', 'teka_v2_pilot', 'teka_v2_release', 'teka_superadmin'))
select json_build_object(
  'schemas', (select coalesce(json_agg(json_build_object('n', n.nspname, 'o', pg_get_userbyid(n.nspowner),
      'acl', (select coalesce(string_agg(i::text, ',' order by i::text), '') from unnest(coalesce(n.nspacl, acldefault('n', n.nspowner))) i)) order by n.nspname), '[]')
    from pg_namespace n where n.nspname !~ '^pg_' and n.nspname <> 'information_schema'),
  'functions', (select coalesce(json_agg(json_build_object('sig', p.oid::regprocedure::text, 'd', md5(pg_get_functiondef(p.oid)), 'o', pg_get_userbyid(p.proowner),
      'sd', p.prosecdef, 'acl', (select coalesce(string_agg(i::text, ',' order by i::text), '') from unnest(coalesce(p.proacl, acldefault('f', p.proowner))) i),
      'c', md5(coalesce(obj_description(p.oid, 'pg_proc'), ''))) order by p.oid::regprocedure::text), '[]')
    from pg_proc p join ns on ns.oid = p.pronamespace where p.prokind in ('f', 'p')),
  'relations', (select coalesce(json_agg(json_build_object('n', c.oid::regclass::text, 'k', c.relkind, 'o', pg_get_userbyid(c.relowner), 'rls', c.relrowsecurity, 'force', c.relforcerowsecurity,
      'acl', (select coalesce(string_agg(i::text, ',' order by i::text), '') from unnest(coalesce(c.relacl, acldefault((case when c.relkind = 'S' then 's' else 'r' end)::"char", c.relowner))) i),
      'c', md5(coalesce(obj_description(c.oid, 'pg_class'), ''))) order by c.oid::regclass::text), '[]')
    from pg_class c join ns on ns.oid = c.relnamespace),
  'columns', (select md5(coalesce(string_agg(concat_ws('|', a.attrelid::regclass::text, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull,
      (select coalesce(string_agg(i::text, ',' order by i::text), '') from unnest(a.attacl) i)), ';' order by a.attrelid::regclass::text, a.attnum), ''))
    from pg_attribute a join pg_class c on c.oid = a.attrelid join ns on ns.oid = c.relnamespace where a.attnum > 0 and not a.attisdropped),
  'constraints', (select coalesce(json_agg(json_build_object('t', con.conrelid::regclass::text, 'n', con.conname, 'v', con.convalidated,
      'd', case when con.contype = 'c' then 'check(' || coalesce((select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a where a.attrelid = con.conrelid and a.attnum = any(con.conkey)), '') || ')'
                else md5(pg_get_constraintdef(con.oid)) end) order by con.conrelid::regclass::text, con.conname), '[]')
    from pg_constraint con join ns on ns.oid = con.connamespace where con.conrelid <> 0),
  'triggers', (select coalesce(json_agg(json_build_object('t', tg.tgrelid::regclass::text, 'g', tg.tgname, 'd', md5(pg_get_triggerdef(tg.oid))) order by tg.tgrelid::regclass::text, tg.tgname), '[]')
    from pg_trigger tg join pg_class c on c.oid = tg.tgrelid join ns on ns.oid = c.relnamespace where not tg.tgisinternal),
  'policies', (select coalesce(json_agg(json_build_object('s', schemaname, 't', tablename, 'p', policyname, 'r', roles::text, 'cmd', cmd, 'q', md5(coalesce(qual, '')), 'w', md5(coalesce(with_check, ''))) order by schemaname, tablename, policyname), '[]')
    from pg_policies where schemaname in ('public', 'teka_v2', 'teka_v2_pilot', 'teka_v2_release', 'teka_superadmin')),
  'journal', (select json_build_object('n', count(*), 'head', max(created_at)::text) from drizzle.__drizzle_migrations))::text
SQL
  python3 -I -c 'import json,sys;d=json.load(open(sys.argv[1]));print(json.dumps({k:(len(v) if isinstance(v,list) else v) for k,v in d.items()}))' "$1"
}
catalog_equal() { # catalog_equal REFERENCE ACTUAL: identical catalogs; on a difference, name the keys and the first differing items
  python3 -I - "$1" "$2" <<'PY'
import json, sys
a, b = (json.load(open(p)) for p in sys.argv[1:3])
diff = sorted(k for k in set(a) | set(b) if a.get(k) != b.get(k))
for k in diff:
    x, y = a.get(k), b.get(k)
    if isinstance(x, list) and isinstance(y, list):
        sx, sy = {json.dumps(i, sort_keys=True) for i in x}, {json.dumps(i, sort_keys=True) for i in y}
        print(json.dumps({"key": k, "onlyInReference": sorted(sx - sy)[:5], "onlyInActual": sorted(sy - sx)[:5]}))
    else:
        print(json.dumps({"key": k, "reference": x, "actual": y}))
print(json.dumps({"equal": not diff, "differingKeys": diff}))
sys.exit(0 if not diff else 1)
PY
}
down_refused_superuser() { # down_refused_superuser SCRIPT: refused for a superuser session; nothing changes (one transaction)
  local out rc=0
  out=$(pgx psql -X -q -v ON_ERROR_STOP=1 -U "$ADMIN" -d "$DB" -f - <"$REPO/$1" 2>&1) || rc=$?
  echo "$out" | tail -2
  [ "$rc" != 0 ] && printf '%s' "$out" | grep -q 'non-superuser'
}
down_refused_not_at() { # down_refused_not_at SCRIPT: as teka_migrator, refused because the database is not exactly at its tag
  local out rc=0
  out=$(pgx psql -X -q -v ON_ERROR_STOP=1 -U "$ADMIN" -d "$DB" -c "set role teka_migrator" -f - <"$REPO/$1" 2>&1) || rc=$?
  echo "$out" | tail -2
  [ "$rc" != 0 ] && printf '%s' "$out" | grep -q 'not exactly at migration'
}
down_one() { # down_one SCRIPT K: the script as teka_migrator; then journal = first N-K entries, head = the (K+1)-th from the end
  pgx psql -X -q -v ON_ERROR_STOP=1 -U "$ADMIN" -d "$DB" -c "set role teka_migrator" -f - <"$REPO/$1"
  local r want
  r=$(pgx psql -X -q -t -A -U "$ADMIN" -d "$DB" -c "select json_build_object('journal', (select count(*) from drizzle.__drizzle_migrations), 'head', (select max(created_at) from drizzle.__drizzle_migrations)::text)")
  want=$(python3 -I -c 'import json,sys;e=json.load(open(sys.argv[1]))["entries"];k=int(sys.argv[2]);print(len(e)-k, e[-k-1]["when"])' "$REPO/src/server/db/migrations/meta/_journal.json" "$2")
  python3 -I - "$r" "$want" <<'PY'
import json, sys
r = json.loads(sys.argv[1]); n, head = sys.argv[2].split()
ok = r["journal"] == int(n) and r["head"] == head
print(json.dumps({"ok": ok, "expectJournal": int(n), "expectHead": head, **r})); sys.exit(0 if ok else 1)
PY
}
# head_0029_0030_contract: when 0029 / 0030 objects exist, their reviewed least-privilege contract holds. 0029: the step-up
# trigger on edition_event, the teka_admin_* definers SECURITY DEFINER with a pinned search_path, none PUBLIC-executable.
# 0030: schema teka_superadmin owned by teka_migrator, USAGE for teka_app, no CREATE for teka_app / PUBLIC, no PUBLIC USAGE;
# no function PUBLIC-executable; teka_app holds no privilege on media_review_event; as teka_app session_ok() is false (no
# console session in this transaction). Without the objects (an earlier head) it reports and passes.
head_0029_0030_contract() {
  local r
  r=$(pgx psql -X -q -t -A -v ON_ERROR_STOP=1 -U "$ADMIN" -d "$DB" <<'SQL'
select json_build_object(
  'has0029', to_regprocedure('public.teka_admin_revoke_staff_grant(uuid,text,text)') is not null,
  'stepUpTrigger', (select count(*) from pg_trigger where not tgisinternal and tgname = 'edition_event_step_up' and tgrelid = 'teka_v2_pilot.edition_event'::regclass),
  'adminFns', (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'teka\_admin\_%'),
  'adminFnsDefinerPinned', (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'teka\_admin\_%' and p.proname <> 'teka_admin_actor'
       and p.prosecdef and array_to_string(p.proconfig, ',') like 'search_path=%'),
  'publicExecutable0029', (select count(*) from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
       where ((p.pronamespace = 'public'::regnamespace and p.proname like 'teka\_admin\_%') or p.oid = coalesce(to_regprocedure('teka_v2_pilot.edition_event_step_up()'), 0))
         and a.grantee = 0 and a.privilege_type = 'EXECUTE'),
  'has0030', to_regnamespace('teka_superadmin') is not null,
  'saOwner', (select pg_get_userbyid(nspowner) from pg_namespace where nspname = 'teka_superadmin'),
  'saAppUsage', case when to_regnamespace('teka_superadmin') is null then null else has_schema_privilege('teka_app', 'teka_superadmin', 'USAGE') end,
  'saAppCreate', case when to_regnamespace('teka_superadmin') is null then null else has_schema_privilege('teka_app', 'teka_superadmin', 'CREATE') end,
  'saPublic', (select count(*) from pg_namespace n, aclexplode(n.nspacl) a where n.nspname = 'teka_superadmin' and a.grantee = 0),
  'saPublicExecutable', (select count(*) from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
       where p.pronamespace = coalesce(to_regnamespace('teka_superadmin'), 0) and a.grantee = 0 and a.privilege_type = 'EXECUTE'),
  'appTablePrivs', case when to_regclass('teka_superadmin.media_review_event') is null then null else
       has_table_privilege('teka_app', 'teka_superadmin.media_review_event', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') end)::text
SQL
) || { echo "catalog query failed"; return 1; }
  echo "$r"
  local sess="n/a"
  case "$r" in *'"has0030" : true'*|*'"has0030":true'*)
    sess=$(pgx psql -X -q -t -A -v ON_ERROR_STOP=1 -U "$ADMIN" -d "$DB" -c "set role teka_app; select teka_superadmin.session_ok()::text" 2>&1) || { echo "teka_app could not execute session_ok: $sess"; return 1; };;
  esac
  echo "as teka_app: teka_superadmin.session_ok()=$sess"
  python3 -I - "$r" "$sess" <<'PY'
import json, sys
r = json.loads(sys.argv[1]); sess = sys.argv[2].strip()
ok = True
if r["has0029"]:
    ok &= r["stepUpTrigger"] == 1 and r["adminFns"] == 4 and r["adminFnsDefinerPinned"] == 3 and r["publicExecutable0029"] == 0
if r["has0030"]:
    ok &= (r["saOwner"] == "teka_migrator" and r["saAppUsage"] is True and r["saAppCreate"] is False and r["saPublic"] == 0
           and r["saPublicExecutable"] == 0 and r["appTablePrivs"] is False and sess == "false")
if not r["has0029"] and not r["has0030"]:
    print("no 0029/0030 objects in this tree: contract not applicable")
print(json.dumps({"ok": bool(ok)})); sys.exit(0 if ok else 1)
PY
}

# ---------------------------------------------------------------------------------------------- Phase 07-C additions

media_tool() { python3 -I "$REPO/scripts/v2/media-backup/teka_media_backup.py" "$@"; }
media_tool_ok() { local out rc=0; out=$(media_tool "$@") || rc=$?; echo "$out"; [ "$rc" = 0 ] && printf '%s' "$out" | grep -q '"ok": *true'; }
media_tool_refused() { # media_tool_refused CODE args...: non-zero exit and the refusal/problem code in the JSON
  local code=$1 out rc=0; shift
  out=$(media_tool "$@") || rc=$?; echo "$out"
  [ "$rc" != 0 ] && printf '%s' "$out" | grep -q "$code"
}
media_tool_backup() { # media_tool_backup DIGEST_A DIGEST_B

  printf '%s\n' "$AGE_RECIPIENT" >"$RUN/keys/media-recipients.txt"
  printf '%s\n%s\n' "$1" "$2" >"$RUN/mb-required.txt"
  local dump="$RUN/backups/mb-db.dump" out
  # The plaintext dump exists only inside the 0700 run directory for the duration of the backup (the tool streams it into age).
  pgx pg_dump -U "$ADMIN" -Fc -C -d "$DB" >"$dump"; chmod 600 "$dump"
  shasum -a 256 "$dump" | cut -d' ' -f1 >"$RUN/backups/mb-db.dump.sha256"
  out=$(media_tool backup --media-root "$RUN/media-store" --repo "$RUN/mbrepo" --encrypt-to "$RUN/keys/media-recipients.txt" \
        --db-dump "$dump" --required-digests "$RUN/mb-required.txt" --label rehearsal) || { echo "$out"; rm -f "$dump"; return 1; }
  rm -f "$dump"
  echo "$out" | tee "$RUN/evidence/media_tool_backup.json"
  python3 -I -c 'import json,sys;d=json.loads(sys.argv[1]);assert d["ok"] and d["encryption"]=="age" and d["db"] and d["requiredDigests"]==2;print(d["snapshotSha256"])' "$out" >"$RUN/mb-snapshot.sha256"
  # The off-site copy set (MEDIA-BACKUP.md § 3.1): config.json, objects/, index/, snapshots/, orphans/; never tmp/ or .lock.
  rm -rf "$RUN/mb-offsite"; mkdir -p "$RUN/mb-offsite"
  (cd "$RUN/mbrepo" && tar -cf - config.json objects index snapshots orphans) | tar -C "$RUN/mb-offsite" -xf -
  [ ! -e "$RUN/mb-offsite/tmp" ] && [ ! -e "$RUN/mb-offsite/.lock" ]
}
media_tool_restore() { # after the total loss: restore from the off-site-shaped copy, snapshot pinned by its out-of-band SHA-256
  rm -rf "$RUN/mb-restore"; mkdir -p "$RUN/mb-restore"
  media_tool_ok restore --repo "$RUN/mb-offsite" --snapshot latest --target "$RUN/mb-restore/store" --identity "$AGE_KEY" \
    --db-out "$RUN/mb-restore/db.dump" --expect-snapshot-sha256 "$(cat "$RUN/mb-snapshot.sha256")"
}
tools_ro_store() { # tools_ro_store DIR stage ...: like tools_ro with DIR mounted read-only as the media store
  local dir=$1; shift
  dk run --rm --pull never --label "$LABEL" --name "$RIGP-tools-$$-$RANDOM" --network "$NET" \
    --user "$(id -u):$(id -g)" --env-file "$RUN/tools.env" -e HOME=/tmp \
    -v "$RUN/src:/repo:ro" -v "$RUN/keys:/run/p05c/keys" -v "$RUN/certs:/run/p05c/certs:ro" -v "$dir:/run/p05c/media-store:ro" -w /repo "$TOOLS_IMAGE" \
    node_modules/.bin/tsx scripts/v2/phase05c-rehearsal/stages.ts "${@:2}"
}
# head_0028_contract: when the database has teka_v2_pilot.edition_resumable (migration 0028), its reviewed contract holds:
# owner teka_migrator, SECURITY DEFINER, pinned search_path, EXECUTE for teka_app only (not PUBLIC), the family history policy
# exists, and as teka_app (SET ROLE) edition_event stays unreadable and the function answers NULL while the family gate is closed
# (or a boolean when open), false/NULL for an unknown id. Without the function (an earlier tree) it reports and passes.
head_0028_contract() {
  local r
  r=$(pgx psql -X -q -t -A -v ON_ERROR_STOP=1 -U "$ADMIN" -d "$DB" <<'SQL'
select case when to_regprocedure('teka_v2_pilot.edition_resumable(uuid)') is null then '{"present":false}' else json_build_object(
  'present', true,
  'owner', (select pg_get_userbyid(proowner) from pg_proc where oid = 'teka_v2_pilot.edition_resumable(uuid)'::regprocedure),
  'secdef', (select prosecdef from pg_proc where oid = 'teka_v2_pilot.edition_resumable(uuid)'::regprocedure),
  'searchPath', (select array_to_string(proconfig, ',') from pg_proc where oid = 'teka_v2_pilot.edition_resumable(uuid)'::regprocedure),
  'appExecute', has_function_privilege('teka_app', 'teka_v2_pilot.edition_resumable(uuid)', 'EXECUTE'),
  'publicExecute', exists(select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = 'teka_v2_pilot.edition_resumable(uuid)'::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE'),
  'historyPolicy', (select count(*) from pg_policies where schemaname = 'teka_v2_pilot' and tablename = 'lesson_edition' and policyname = 'lesson_edition_family_history'),
  'appEventReadPrivilege', has_table_privilege('teka_app', 'teka_v2_pilot.edition_event', 'SELECT'))::text end
SQL
) || { echo "catalog query failed"; return 1; }
  echo "$r"
  case "$r" in *'"present":false'*|*'"present" : false'*) echo "no 0028 function in this tree: contract not applicable"; return 0;; esac
  # As teka_app: edition_event rows visible (RLS) must be 0; the function on a random id must not be true.
  local ev fn
  ev=$(pgx psql -X -q -t -A -v ON_ERROR_STOP=1 -U "$ADMIN" -d "$DB" -c "set role teka_app; select count(*) from teka_v2_pilot.edition_event" 2>&1) || ev="refused"
  fn=$(pgx psql -X -q -t -A -v ON_ERROR_STOP=1 -U "$ADMIN" -d "$DB" -c "set role teka_app; select coalesce(teka_v2_pilot.edition_resumable(gen_random_uuid())::text, 'null')" 2>&1) || { echo "teka_app could not execute: $fn"; return 1; }
  echo "as teka_app: edition_event visible rows=$ev; edition_resumable(random)=$fn"
  python3 -I - "$r" "$ev" "$fn" <<'PY'
import json, sys
r = json.loads(sys.argv[1]); ev, fn = sys.argv[2].strip(), sys.argv[3].strip()
ok = (r["owner"] == "teka_migrator" and r["secdef"] is True and (r["searchPath"] or "").startswith("search_path=") and r["appExecute"] is True
      and r["publicExecute"] is False and r["historyPolicy"] == 1 and ev in ("0", "refused") and fn in ("null", "false"))
print(json.dumps({"ok": ok, "eventRowsAsApp": ev, "unknownIdAnswer": fn}))
sys.exit(0 if ok else 1)
PY
}
head_down_refused_superuser() { # the down script refuses a superuser session (it must run as teka_migrator); nothing changes
  local out rc=0
  out=$(pgx psql -X -q -v ON_ERROR_STOP=1 -U "$ADMIN" -d "$DB" -f - <"$REPO/$TEKA_RH_DOWN_SCRIPT" 2>&1) || rc=$?
  echo "$out" | tail -2
  [ "$rc" != 0 ] && printf '%s' "$out" | grep -q 'non-superuser'
}
head_down() { # the reviewed emergency down script as teka_migrator, then the catalog: head = previous entry, 0028 objects gone
  pgx psql -X -q -v ON_ERROR_STOP=1 -U "$ADMIN" -d "$DB" -c "set role teka_migrator" -f - <"$REPO/$TEKA_RH_DOWN_SCRIPT"
  local r want
  r=$(pgx psql -X -q -t -A -U "$ADMIN" -d "$DB" -c "select json_build_object('journal', (select count(*) from drizzle.__drizzle_migrations), 'head', (select max(created_at) from drizzle.__drizzle_migrations)::text, 'fn', to_regprocedure('teka_v2_pilot.edition_resumable(uuid)') is not null, 'policy', (select count(*) from pg_policies where policyname = 'lesson_edition_family_history'), 'triggers0027', (select count(*) from pg_trigger where not tgisinternal and tgname in ('lesson_edition_learning_day', 'daily_assignment_learning_day')))")
  echo "$r" >"$RUN/evidence/head-down-catalog.json"
  want=$(python3 -I -c 'import json,sys;e=json.load(open(sys.argv[1]))["entries"];print(len(e)-1, e[-2]["when"])' "$REPO/src/server/db/migrations/meta/_journal.json")
  python3 -I - "$r" "$want" <<'PY'
import json, sys
r = json.loads(sys.argv[1]); n, head = sys.argv[2].split()
ok = r["journal"] == int(n) and r["head"] == head and r["fn"] is False and r["policy"] == 0 and r["triggers0027"] == 2
print(json.dumps({"ok": ok, **r})); sys.exit(0 if ok else 1)
PY
}
head_down_second_refused() { # a second run of the down script on the already-rolled-back database is refused (not at 0028)
  local out rc=0
  out=$(pgx psql -X -q -v ON_ERROR_STOP=1 -U "$ADMIN" -d "$DB" -c "set role teka_migrator" -f - <"$REPO/$TEKA_RH_DOWN_SCRIPT" 2>&1) || rc=$?
  echo "$out" | tail -2
  [ "$rc" != 0 ] && printf '%s' "$out" | grep -q 'not exactly at migration'
}
restore_point_a() {
  pgx psql -X -q -v ON_ERROR_STOP=1 -U "$ADMIN" -d postgres -c "create database teka_e2e_p05c_prerestore owner teka_migrator template template0 encoding 'UTF8'"
  age -d -i "$AGE_KEY" "$RUN/backups/a/db.dump.age" | pgx pg_restore -U "$ADMIN" -d teka_e2e_p05c_prerestore --exit-on-error --no-owner --role=teka_migrator
}

facts_check() { # facts_check FILE strict: everything ok (the rig-by-construction name / address deviations are already filtered by stages.ts)
  python3 -I - "$1" "$2" <<'PY'
import json, sys
f = json.load(open(sys.argv[1])); mode = sys.argv[2]
m, a = f["migrator"], f["app"]
core = (m["tls"] and m["tlsVersion"] == "TLSv1.3" and 170000 <= m["serverVersionNum"] < 180000 and m["publicConnect"] is False and m["owner"] == "teka_migrator"
        and a["tls"] and not a["superuser"] and not a["bypassrls"] and all(a["denied"].values()) and a["releaseTablesWritable"] == 0)
extra = [i for i in m["productionTargetIssuesUnexpected"]]
print(json.dumps({"core": core, "productionTargetIssues": extra}))
ok = core and not extra and mode == "strict"
sys.exit(0 if ok else 1)
PY
}

disaster_remove_cluster() { # the whole cluster (data volume) and the media store are gone; TLS material and backups survive
  dk rm -f "$PG" >/dev/null
  dk volume rm "$VOL_DATA" >/dev/null
  chmod -R u+w "$RUN/media-store"; rm -rf "$RUN/media-store"
}

tools_ro() { # same as `tools`, but the immutable media store and packages are mounted read-only (the verifier requires non-writable)
  dk run --rm --pull never --label "$LABEL" --name "$RIGP-tools-$$-$RANDOM" --network "$NET" \
    --user "$(id -u):$(id -g)" --env-file "$RUN/tools.env" -e HOME=/tmp \
    -v "$RUN/src:/repo:ro" -v "$RUN/keys:/run/p05c/keys" -v "$RUN/certs:/run/p05c/certs:ro" -v "$RUN/pkg:/run/p05c/pkg:ro" -v "$RUN/media-store:/run/p05c/media-store:ro" -w /repo "$TOOLS_IMAGE" \
    node_modules/.bin/tsx scripts/v2/phase05c-rehearsal/stages.ts "${@:2}"
}

install_store() {
  # <store>/<manifest sha>/{manifest.json, media files}: the immutable layout the app resolves; then made read-only.
  local p d sha
  mkdir -p "$RUN/media-store"
  for p in A B; do
    d="$RUN/pkg/package-$p"; sha=$(shasum -a 256 "$d/manifest.json" | cut -d' ' -f1)
    mkdir -p "$RUN/media-store/$sha"
    find "$d" -maxdepth 1 -type f ! -name package.json -exec cp {} "$RUN/media-store/$sha/" \;
    chmod -R a-w "$RUN/media-store/$sha"
  done
  chmod a-w "$RUN/media-store"
}

# ---------------------------------------------------------------------------------------------- exact-image rollback smoke
# `run.sh smoke`: the EXACT production V1 image (never another) against a production-shaped, fully isolated local rig. Everything it
# creates is named teka-p05c-rb-* and labelled teka.p05c.rb=1 (a different label key from the `run` rig, so neither command's cleanup
# can touch the other's resources); nothing is published to the host and both networks are --internal (no route out: the mail transport
# is blocked, not faked). What is production-shaped: PostgreSQL 17.11 at the PINNED 10.20.0.2:5432 inside an explicit local
# 10.20.0.0/24 network, TLS 1.3 only with an ephemeral CA and an IP-SAN certificate (10.20.0.2), the repository's own provisioning SQL
# (roles, privileges), the repository's own production migrator CLI (verify, migrate --fresh, curriculum, seal --execute: the real
# canonical_production seal), root:1000 0440 secret files mounted read-only at /run/secrets, and the web container flags of
# deploy/ovh/compose.production.yaml. What is not: see ROLLBACK-REHEARSAL.md.
RB_NET_DB=$RBP-db
RB_NET_EDGE=$RBP-edge
RB_PG=$RBP-pg
RB_WEB=$RBP-web
RB_VOL_TLS=$RBP-tls
RB_VOL_WEBSEC=$RBP-websecrets
RB_VOL_MIGSEC=$RBP-migsecrets
RB_LABEL="$RB_LABEL_KEY=1"
RB_DB=teka_production
RB_IP=10.20.0.2
V1_ID=""
rbpg() { dk exec -i "$RB_PG" "$@"; }
rbsql() { rbpg psql -X -q -t -A -v ON_ERROR_STOP=1 -U postgres -d "${RB_SQLDB:-$RB_DB}" "$@" </dev/null; }
rb_install_all() { rb_install_volume "$RB_VOL_WEBSEC" "$RUN/rbsec/web" && rb_install_volume "$RB_VOL_MIGSEC" "$RUN/rbsec/mig"; }
rb_seed() { dk exec -i "$RB_PG" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$RB_DB" <"$REPO/deploy/ovh/backup/tests/fixtures/recovery_source_data.sql"; }
rb_verify_email() { [ "$(rbsql -c "with u as (update public.auth_user set email_verified = true where email = 'p05c-rollback@example.invalid' returning 1) select count(*) from u")" = 1 ]; }
rb_identity_json() { local t; t=$(rb_web_identity) || return 1; python3 -I -c 'import json,sys;print(json.dumps({"identity":sys.argv[1]}))' "$t"; }
rb_logs_clean() { local n; n=$(dk logs "$RB_WEB" 2>&1 | grep -Eci 'unhandled|ECONNREFUSED|self.signed|certificate' || true); echo "suspect log lines: $n"; [ "$n" = 0 ]; }
# Copy of the repository (tracked + new files) for the one-shot containers; readable by uid 1000 (it holds no secret).
rb_prepare_src() {
  rm -rf "$RUN/src"; mkdir -p "$RUN/src"
  git -C "$REPO" ls-files -z --cached --others --exclude-standard | tar -C "$REPO" --null -T - -cf - | tar -C "$RUN/src" -xf -
  local wd; wd=$(dk image inspect --format '{{.Config.WorkingDir}}' "$TOOLS_IMAGE")
  [ -n "$wd" ] || die "tools image has no working directory"
  ln -s "$wd/node_modules" "$RUN/src/node_modules"
  chmod -R a+rX "$RUN/src"
  dk run --rm --pull never --network none --label "$RB_LABEL" --name "$RBP-srccheck-$$-$RANDOM" --entrypoint test -v "$RUN/src:/repo:ro" -w /repo "$TOOLS_IMAGE" -x node_modules/.bin/tsx
}

smoke_down() {
  local c
  for c in $(docker ps -aq --filter "label=$RB_LABEL" --filter "name=^$RBP-" 2>/dev/null); do docker rm -f "$c" >/dev/null 2>&1 || true; done
  local n; for n in "$RB_NET_EDGE" "$RB_NET_DB"; do docker network inspect "$n" >/dev/null 2>&1 && docker network rm "$n" >/dev/null 2>&1 || true; done
  local v; for v in "$RB_VOL_TLS" "$RB_VOL_WEBSEC" "$RB_VOL_MIGSEC"; do docker volume inspect "$v" >/dev/null 2>&1 && docker volume rm "$v" >/dev/null 2>&1 || true; done
}

# Ephemeral PKI: CA valid 2 days (a CA the app's validateCaBundle accepts), server certificate with IP SAN 10.20.0.2 ONLY, an unrelated CA.
rb_pki() {
  local d="$RUN/certs"; mkdir -p "$d"
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 2 -subj "/CN=teka-p05c rollback ephemeral CA" -keyout "$d/ca.key" -out "$d/ca.pem" -addext "basicConstraints=critical,CA:TRUE,pathlen:0" -addext "keyUsage=critical,keyCertSign,cRLSign" >/dev/null 2>&1
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 2 -subj "/CN=teka-p05c rollback unrelated CA" -keyout "$d/other-ca.key" -out "$d/other-ca.pem" -addext "basicConstraints=critical,CA:TRUE,pathlen:0" >/dev/null 2>&1
  openssl req -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -subj "/CN=teka-postgres-rollback" -keyout "$d/server.key" -out "$d/server.csr" >/dev/null 2>&1
  printf 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:%s\n' "$RB_IP" >"$d/ext.cnf"
  openssl x509 -req -in "$d/server.csr" -CA "$d/ca.pem" -CAkey "$d/ca.key" -CAcreateserial -days 2 -extfile "$d/ext.cnf" -out "$d/server.crt" >/dev/null 2>&1
  # Same rule shape as deploy/ovh/db/pg_hba.teka.conf; the source is the container range here (production: 10.20.0.1/32 after MASQUERADE).
  printf 'local all postgres trust\nhostnossl all all 0.0.0.0/0 reject\nhostssl %s teka_app 10.20.0.0/24 scram-sha-256\nhostssl %s teka_migrator 10.20.0.0/24 scram-sha-256\n' "$RB_DB" "$RB_DB" >"$d/pg_hba.conf"
  chmod 644 "$d/ca.pem" "$d/other-ca.pem"
}

# Secret FILES in the production shape: single-token files (auth secret >= 44 chars, edge proof >= 43 URL-safe chars, passwords >= 24).
# Generated here, fictional, never printed. Called directly (not through `step`) so the passwords stay in this shell for provisioning.
rb_secrets() {
  local s="$RUN/rbsec"; rm -rf "$s"; mkdir -p "$s/web" "$s/mig"
  RB_APP_PW=$(openssl rand -hex 24); RB_MIG_PW=$(openssl rand -hex 24)
  openssl rand -base64 33 >"$s/web/teka_auth_secret"
  openssl rand -base64 48 | tr '+/' '-_' | tr -d '=\n' >"$s/web/teka_edge_proof"; echo >>"$s/web/teka_edge_proof"
  printf 'postgresql://teka_app:%s@%s:5432/%s\n' "$RB_APP_PW" "$RB_IP" "$RB_DB" >"$s/web/teka_database_url"
  printf 'postgresql://teka_migrator:%s@%s:5432/%s\n' "$RB_MIG_PW" "$RB_IP" "$RB_DB" >"$s/mig/teka_migrator_database_url"
  cp "$RUN/certs/ca.pem" "$s/web/teka_db_ca.pem"; cp "$RUN/certs/ca.pem" "$s/mig/teka_db_ca.pem"
  printf 're_%s\n' "$(openssl rand -hex 16)" >"$s/web/teka_resend_api_key"   # fake key: the networks have no route out
}
# A volume owned root:1000, files 0440 (what the release root's secrets directory is); mounted READ-ONLY below.
rb_install_volume() { # rb_install_volume VOLUME DIR
  dk volume create --label "$RB_LABEL" "$1" >/dev/null
  COPYFILE_DISABLE=1 tar -C "$2" -cf - . | dk run --rm -i --pull never --label "$RB_LABEL" --name "$RBP-install-$$-$RANDOM" --user 0:0 --network none --entrypoint sh -v "$1:/out" "$PG_IMAGE" \
    -c 'tar -x -o -C /out && chown 0:1000 /out /out/* && chmod 0750 /out && chmod 0440 /out/*'
}

rb_up_db() {
  dk network create --internal --subnet 10.20.0.0/24 --label "$RB_LABEL" "$RB_NET_DB" >/dev/null
  dk network create --internal --label "$RB_LABEL" "$RB_NET_EDGE" >/dev/null
  dk volume create --label "$RB_LABEL" "$RB_VOL_TLS" >/dev/null
  tar -C "$RUN/certs" -cf - server.crt server.key pg_hba.conf | dk run --rm -i --pull never --label "$RB_LABEL" --name "$RBP-tlsload-$$" --user 0:0 --network none --entrypoint sh -v "$RB_VOL_TLS:/tls" "$PG_IMAGE" \
    -c 'tar -x -o -C /tls && chown 999:999 /tls/* && chmod 600 /tls/*'
  dk run -d --pull never --label "$RB_LABEL" --name "$RB_PG" --network "$RB_NET_DB" --ip "$RB_IP" --memory 1g --cpus 1 \
    -e POSTGRES_PASSWORD="$(openssl rand -hex 16)" -e POSTGRES_INITDB_ARGS="--auth-host=scram-sha-256 --encoding=UTF8" \
    --tmpfs /var/lib/postgresql/data:rw,size=1024m -v "$RB_VOL_TLS:/tls:ro" "$PG_IMAGE" \
    postgres -c ssl=on -c ssl_cert_file=/tls/server.crt -c ssl_key_file=/tls/server.key -c ssl_min_protocol_version=TLSv1.3 \
      -c hba_file=/tls/pg_hba.conf -c password_encryption=scram-sha-256 -c max_connections=30 >/dev/null
  local i
  for i in $(seq 1 90); do
    if rbpg pg_isready -q -U postgres && rbpg psql -X -q -U postgres -d postgres -c 'select 1' >/dev/null 2>&1; then sleep 2; rbpg psql -X -q -U postgres -d postgres -c 'select 1' >/dev/null 2>&1 && return 0; fi
    sleep 1
  done
  return 1
}
# The repository's provisioning SQL, unchanged; passwords through psql \password on stdin (as deploy/ovh/rehearsal/rehearse.sh does).
rb_provision() {
  rbpg sh -c 'cat >/tmp/provision.sql' <"$REPO/deploy/ovh/db/provision-teka-production.sql"
  printf '%s\n%s\n%s\n%s\n' "$RB_MIG_PW" "$RB_MIG_PW" "$RB_APP_PW" "$RB_APP_PW" | rbpg psql -X -U postgres -v ON_ERROR_STOP=1 -f /tmp/provision.sql
  # Re-running must refuse (the production file protects itself).
  if printf 'x\nx\nx\nx\n' | rbpg psql -X -U postgres -v ON_ERROR_STOP=1 -f /tmp/provision.sql >/dev/null 2>&1; then echo "second provisioning was not refused"; return 1; fi
}
# prodops ARGS...: the repository's production migrator CLI in the migrator shape (user 1000:1000, read-only repo, secrets read-only at
# /run/secrets, the internal DB network only, TEKA_ENV=production, pinned endpoint). tsx writes only to the tmpfs.
rb_sysid=""
# It runs the freshly built real production-migrator image (its own entrypoint, /app/scripts/db/production/run.ts, its own env and
# node_modules), addressed by its immutable local image ID; nothing from the tools image or the repo copy is mounted, and the
# production guards are untouched (no test environment is passed in).
OPERATOR_IMAGE=${TEKA_RH_OPERATOR_IMAGE:-teka-p05c-operator:local}   # Phase 06: the candidate-built migrator image may be named
OPERATOR_ID=""
operator_id() {
  [ -n "$OPERATOR_ID" ] && return 0
  OPERATOR_ID=$(dk image inspect --format '{{.Id}}' "$OPERATOR_IMAGE" 2>/dev/null) || { echo "operator image $OPERATOR_IMAGE missing locally (no pull is performed)"; return 1; }
  case "$OPERATOR_ID" in sha256:????????????????????????????????????????????????????????????????) ;; *) echo "operator image ID is not an immutable sha256 ID: $OPERATOR_ID"; return 1;; esac
  [ "$(dk image inspect --format '{{.Config.User}}' "$OPERATOR_ID")" = node ] || { echo "operator image does not run as the node user"; return 1; }
  [ "$(dk image inspect --format '{{json .Config.Entrypoint}}' "$OPERATOR_ID")" = '["node_modules/.bin/tsx","scripts/db/production/run.ts"]' ] || { echo "operator image entrypoint is not the production migrator CLI"; return 1; }
}
prodops() {
  operator_id || return 1
  dk run --rm --pull never --label "$RB_LABEL" --name "$RBP-ops-$$-$RANDOM" --network "$RB_NET_DB" --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges:true \
    --read-only --tmpfs /tmp:size=256m,mode=1777 -e HOME=/tmp -e TEKA_ENV=production -e "TEKA_CONFIRM_DATABASE=$RB_DB" -e "TEKA_EXPECTED_SYSTEM_IDENTIFIER=$rb_sysid" \
    -v "$RB_VOL_MIGSEC:/run/secrets:ro" "$OPERATOR_ID" "$@"
}
# Review R-02: `run.ts migrate` requires --expect-final-tag. The rehearsed release's last authorized migration is given by the
# operator (TEKA_RB_EXPECT_FINAL_TAG), never derived from the tree; a tree whose journal ends elsewhere is refused by the CLI
# before any change. For the Phase 06 candidate tree (journal ends at 0027) the value is
# TEKA_RB_EXPECT_FINAL_TAG=0027_v2_calendar_learning_days; 0026_v2_release only for a tree whose journal ends at 0026.
# Note: operator.sh's B2 step labels and comments ("already at 0026", b2_v1_serving_on_0026) assume a 0026 tree; on the
# 0027 candidate they describe the database at 0027 and must be read (or renamed) accordingly before the re-run.
expect_final_tag() {
  [[ "${TEKA_RB_EXPECT_FINAL_TAG:-}" =~ ^[0-9]{4}_[a-z0-9_]{1,60}$ ]] || { echo "set TEKA_RB_EXPECT_FINAL_TAG to the release's last authorized migration tag"; return 1; }
  printf '%s' "$TEKA_RB_EXPECT_FINAL_TAG"
}
prodops_migrate() { local t; t=$(expect_final_tag) || { echo "$t"; return 1; }; prodops migrate "$@" --expect-final-tag "$t"; }
# The cluster-level facts a production readiness probe depends on, as teka_app over verify-full TLS to the pinned IP (stock psql).
rb_app_facts() {
  local base=(dk run --rm --pull never --label "$RB_LABEL" --name "$RBP-probe-$$-$RANDOM" --network "$RB_NET_DB" -e "PGPASSWORD=$RB_APP_PW" -v "$RUN/certs:/ca:ro" --entrypoint psql "$PG_IMAGE" -X -q -t -A)
  local dsn="host=$RB_IP port=5432 dbname=$RB_DB user=teka_app connect_timeout=5"
  "${base[@]}" "$dsn sslmode=verify-full sslrootcert=/ca/ca.pem" -c "select (select s.ssl from pg_stat_ssl s where s.pid = pg_backend_pid())::text || '|' || (select s.version from pg_stat_ssl s where s.pid = pg_backend_pid()) || '|' || (select (r.rolsuper or r.rolbypassrls)::text from pg_roles r where r.rolname = current_user) || '|' || public.teka_database_purpose_class() || '|' || public.teka_schema_release()" | grep -qx 'true|TLSv1.3|false|canonical_production|0023_production_purpose' || { echo "teka_app: TLS 1.3 / unprivileged / sealed class / schema marker not as expected"; return 1; }
  if "${base[@]}" "$dsn sslmode=verify-full sslrootcert=/ca/other-ca.pem" -c 'select 1' >/dev/null 2>&1; then echo "unrelated CA accepted"; return 1; fi
  if "${base[@]}" "$dsn sslmode=disable" -c 'select 1' >/dev/null 2>&1; then echo "plaintext accepted"; return 1; fi
  if "${base[@]}" "$dsn sslmode=verify-full sslrootcert=/ca/ca.pem" -c 'create table public.p05c_rb_probe (x int)' >/dev/null 2>&1; then echo "teka_app could create a table"; return 1; fi
  echo "teka_app facts ok: verify-full against the IP SAN, TLS 1.3, unprivileged, class canonical_production, schema marker 0023_production_purpose; unrelated CA, plaintext and DDL refused"
}
# Per-relation row count + digest through SQL only (query_to_xml), so it needs no driver: {"schema.table": {"rows": n, "md5": h}}.
# Review R-3: every fingerprint / journal read records, beside its file, the database it actually read (same rbsql target).
rb_dbname() { rbsql -c "select current_database() || '|' || (select oid from pg_database where datname = current_database())::text" >"$1.db"; }
rb_fingerprint() { # rb_fingerprint OUTFILE
  rb_dbname "$1"
  rbsql -c "select coalesce(json_object_agg(k, json_build_object('rows', n, 'md5', h) order by k), '{}'::json) from (
    select t.schemaname || '.' || t.tablename as k,
      (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', t.schemaname, t.tablename), false, true, '')))[1]::text::bigint as n,
      (xpath('/row/h/text()', query_to_xml(format('select coalesce(md5(string_agg(md5(x::text), '''' order by md5(x::text))), '''') as h from %I.%I x', t.schemaname, t.tablename), false, true, '')))[1]::text as h
    from pg_catalog.pg_tables t where t.schemaname !~ '^pg_' and t.schemaname <> 'information_schema' and t.schemaname || '.' || t.tablename <> 'drizzle.__drizzle_migrations') z" >"$1"
}
rb_journal() { rb_dbname "$1"; rbsql -c "select coalesce(json_agg(json_build_object('hash', hash, 'createdAt', created_at) order by id), '[]'::json) from drizzle.__drizzle_migrations" >"$1"; }

# The V1 web container: flags of deploy/ovh/compose.production.yaml (user 1000:1000, read-only root, 64m noexec tmpfs, no capabilities,
# no-new-privileges, 512m / 0.75 CPU / 256 pids, its healthcheck, environment, secret files read-only), linux/amd64, no published ports.
rb_web_up() {
  dk rm -f "$RB_WEB" >/dev/null 2>&1 || true
  dk run -d --pull never --platform linux/amd64 --label "$RB_LABEL" --name "$RB_WEB" --network "$RB_NET_DB" \
    --user 1000:1000 --read-only --tmpfs /tmp:size=64m,mode=1777,noexec,nosuid,nodev --cap-drop ALL --security-opt no-new-privileges:true \
    --memory 512m --memory-swap 512m --cpus 0.75 --pids-limit 256 --stop-timeout 20 \
    -e TEKA_ENV=production -e NODE_ENV=production -e APP_ORIGIN=https://edu.tootiye.com -e MAIL_PROVIDER=resend \
    -e "MAIL_FROM=Teka Edu <notifications@notify.tootiye.com>" -e TEKA_EDITORIAL_FEATURE=canonical_production -e TEKA_EDITORIAL_CANONICAL_CONFIRM=production-canonical-teka_production \
    -v "$RB_VOL_WEBSEC:/run/secrets:ro" \
    --health-cmd "node -e \"fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\"" \
    --health-interval 15s --health-timeout 3s --health-start-period 30s --health-retries 4 "$V1_ID" >/dev/null
  dk network connect --alias tootiye-prod-web "$RB_NET_EDGE" "$RB_WEB"
  local i s
  for i in $(seq 1 120); do
    s=$(docker inspect -f '{{.State.Health.Status}}' "$RB_WEB" 2>/dev/null || echo gone)
    [ "$s" = healthy ] && return 0
    [ "$(docker inspect -f '{{.State.Running}}' "$RB_WEB" 2>/dev/null || echo false)" = true ] || { echo "web container stopped"; docker logs --tail 20 "$RB_WEB" 2>&1 | cut -c1-200; return 1; }
    sleep 2
  done
  echo "web container not healthy after 240 s"; return 1
}
# The attested identity of what is actually running: image ID, platform and hardening flags, read back from Docker.
rb_web_identity() {
  docker inspect -f 'image={{.Image}} platform={{.Platform}} user={{.Config.User}} ro={{.HostConfig.ReadonlyRootfs}} caps={{.HostConfig.CapDrop}} nnp={{.HostConfig.SecurityOpt}} mem={{.HostConfig.Memory}} pids={{.HostConfig.PidsLimit}} ports={{.NetworkSettings.Ports}} health={{.State.Health.Status}}' "$RB_WEB"
  docker inspect -f '{{.Image}}' "$RB_WEB" | grep -qx "$V1_ID" || { echo "the running container is not the exact V1 image"; return 1; }
  [ -z "$(docker port "$RB_WEB" 2>/dev/null)" ] || { echo "a port is published"; return 1; }
}
# Private readiness exactly as the release tool asks it: from INSIDE the container, loopback, no edge headers.
rb_ready_private() {
  dk exec "$RB_WEB" node -e "fetch('http://127.0.0.1:3000/api/health/ready').then(async r=>{const b=await r.json();console.log(r.status,JSON.stringify(b));process.exit(r.status===200&&b.status==='ready'?0:1)}).catch(()=>process.exit(2))"
}
# The edge prober: a one-shot container on the edge network only, holding the edge proof (as Traefik would) and replaying the Cloudflare chain.
rb_probe() { # rb_probe STAGE
  dk run --rm --pull never --label "$RB_LABEL" --name "$RBP-edgeprobe-$$-$RANDOM" --network "$RB_NET_EDGE" --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges:true \
    --tmpfs /tmp:size=16m,mode=1777 -e HOME=/tmp -e P05C_WEB=http://tootiye-prod-web:3000 -e P05C_EDGE_PROOF_FILE=/run/secrets/teka_edge_proof \
    --entrypoint node -v "$RUN/src:/repo:ro" -v "$RB_VOL_WEBSEC:/run/secrets:ro" -w /repo "$TOOLS_IMAGE" scripts/v2/phase05c-rehearsal/rollback-probe.mjs "$1"
}

smoke_finish() {
  local rc=$?
  set +e
  [ -f "$RUN/events.jsonl" ] && $EV summary "$RUN/events.jsonl" "$RUN/evidence/summary.json" "$RUN/evidence/v1.json" | tee -a "$RUN/log.txt"
  if [ "$KEEP" = 0 ]; then smoke_down; fi
  echo "evidence: $RUN/evidence/summary.json (run directory holds fictional secrets: mode 0700; delete when done)"
  exit $rc
}

smoke() {
  docker_endpoint_guard
  mkdir -p "$RUN" 2>/dev/null; chmod 700 "$RUN"; : >"$RUN/events.jsonl"; : >"$RUN/log.txt"; mkdir -p "$RUN/evidence"
  v1_gate "$RUN/evidence/v1.json"
  local v1status; v1status=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["status"])' "$RUN/evidence/v1.json")
  # Never substitute: without a verified exact image nothing is created at all.
  [ "$v1status" = EXACT_VERIFIED ] || { cat "$RUN/evidence/v1.json"; echo; die "exact V1 image not verified ($v1status): nothing was run and no other image is used"; }
  V1_ID=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["imageId"])' "$RUN/evidence/v1.json")
  echo "V1 image: EXACT_VERIFIED $V1_ID"
  command -v docker >/dev/null && command -v openssl >/dev/null || die "docker and openssl are required"
  dk image inspect "$PG_IMAGE" >/dev/null 2>&1 || die "pinned PostgreSQL image missing locally (no pull is performed)"
  dk image inspect "$TOOLS_IMAGE" >/dev/null 2>&1 || die "tools image missing locally (no pull is performed)"
  dk network inspect "$RB_NET_DB" >/dev/null 2>&1 && die "$RB_NET_DB already exists (run.sh smoke-down removes only the smoke rig)"
  trap 'smoke_finish' EXIT
  ev setup:start INFO; rb_pki; rb_secrets; ev setup:end PASS

  step smoke_rig_up rb_up_db
  step smoke_provision rb_provision
  rb_sysid=$(RB_SQLDB=postgres rbsql -c "select system_identifier from pg_control_system()")
  step smoke_install_secrets rb_install_all
  step prepare_src rb_prepare_src
  # The repository's own production migrator, in order: empty verify, fresh migrate, curriculum (twice: idempotent), dry-run seal, real seal.
  step prod_verify_empty prodops verify
  step prod_migrate_fresh prodops_migrate --fresh
  step prod_curriculum prodops curriculum
  step prod_curriculum_replay prodops curriculum
  step prod_seal_dry_run prodops seal
  step prod_seal prodops seal --execute
  step prod_verify_v2_final prodops verify
  # The repository's fictional V1 data, applied after the seal with every trigger live (as its own recovery test does).
  step seed_fictional_v1 rb_seed
  step smoke_app_facts rb_app_facts
  step fingerprint_before_v1 rb_fingerprint "$RUN/evidence/fp-before.json"
  step journal_before_v1 rb_journal "$RUN/evidence/j-before.json"

  # Rollback: the exact V1 image is started on the forward-migrated (V2-schema) database.
  step v1_exact_up rb_web_up
  stagejson v1_exact_identity rb_identity_json
  step v1_ready_private rb_ready_private
  stagejson v1_edge_unauthenticated rb_probe edge
  stagejson v1_edge_signup rb_probe signup
  # The synthetic adult is verified in SQL (no mail can leave: the networks have no route out), then signs in through the edge chain.
  step v1_verify_synthetic_email rb_verify_email
  stagejson v1_edge_session rb_probe session
  step v1_ready_private_after rb_ready_private

  # What V1 left behind: the V2 schemas and the migration journal are exactly as before; V1's own writes are only its own tables.
  step fingerprint_after_v1 rb_fingerprint "$RUN/evidence/fp-after.json"
  step journal_after_v1 rb_journal "$RUN/evidence/j-after.json"
  step v2_schemas_untouched_by_v1 $EV fp-equal "$RUN/evidence/fp-before.json" "$RUN/evidence/fp-after.json" teka_v2
  step journal_untouched_by_v1 $EV list-equal "$RUN/evidence/j-before.json" "$RUN/evidence/j-after.json"
  # V1 may ADD rows (its own account, household, child); no public relation may lose rows.
  step v1_fixture_rows_preserved $EV fp-no-row-loss "$RUN/evidence/fp-before.json" "$RUN/evidence/fp-after.json" public.
  skip v2_progress_replay NOT_EXECUTED "V1 has no V2 routes; this smoke exercises V1 only. V2 progress replay was not observed here."
  step v1_exact_logs_clean rb_logs_clean
}

finish() {
  local rc=$?
  set +e
  [ -f "$RUN/events.jsonl" ] && $EV summary "$RUN/events.jsonl" "$RUN/evidence/summary.json" "$RUN/evidence/v1.json" | tee -a "$RUN/log.txt"
  chmod -R u+w "$RUN/media-store" 2>/dev/null
  if [ "$KEEP" = 0 ]; then down_rig; fi
  echo "evidence: $RUN/evidence/summary.json (run directory holds fictional secrets: mode 0700; delete when done)"
  exit $rc
}

# ---------------------------------------------------------------------------------------------- entry
CMD=${1:-}; shift || true
while [ $# -gt 0 ]; do
  case "$1" in
    --v1-image) V1_IMAGE=${2:?}; shift 2;;
    --v1-proof) V1_PROOF=${2:?}; shift 2;;
    --attested) V1_ATTESTED=${2:?}; shift 2;;
    --archive-proof) V1_ARCHIVE=${2:?}; shift 2;;
    --assume-v1-tag) ASSUME_TAG=${2:?}; shift 2;;
    --tools-image) TOOLS_IMAGE=${2:?}; shift 2;;
    --run-dir) RUN=${2:?}; shift 2;;
    --keep) KEEP=1; shift;;
    *) die "unknown option: $1";;
  esac
done
case "$CMD" in
  v1check)
    RUN=${RUN:-$(mktemp -d "${TMPDIR:-/tmp}/teka-p05c-v1check.XXXXXX")}; mkdir -p "$RUN"
    v1_gate "$RUN/v1.json"; cat "$RUN/v1.json"; echo;;
  run)
    [ -z "$RUN" ] && RUN=$(mktemp -d "${TMPDIR:-/tmp}/teka-p05c-run.XXXXXX")
    [ ! -e "$RUN/events.jsonl" ] || die "run directory already holds a rehearsal"
    rehearse;;
  smoke)
    [ -z "$RUN" ] && RUN=$(mktemp -d "${TMPDIR:-/tmp}/teka-p05c-smoke.XXXXXX")
    [ ! -e "$RUN/events.jsonl" ] || die "run directory already holds a rehearsal"
    smoke;;
  down) docker_endpoint_guard; down_rig;;
  smoke-down) docker_endpoint_guard; smoke_down;;
  *) sed -n '2,30p' "${BASH_SOURCE[0]}"; exit 1;;
esac
