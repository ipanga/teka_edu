#!/usr/bin/env bash
# Teka Edu database-operations launcher for the OVH WEB VPS, OWNER-OPERATED (PREPARED; exercised only against a fake
# Docker adapter in a disposable offline container and against a local disposable rig). Phase 05-C blocker B1/B2.
# It is the ONLY supported way to start the one-shot production-migrator containers; the manual
# `TEKA_MIGRATOR_IMAGE=<id> docker compose …` form is retired because it accepted any image reference.
#
#   teka-dbops.sh --root DIR status
#   teka-dbops.sh --root DIR migrator    RELEASE_SHA            --confirm=db-<first 12 hex of the migrator image ID> [--dry-run] -- <run.ts arguments>
#   teka-dbops.sh --root DIR v2-operator RELEASE_SHA INPUT_NAME --confirm=op-<first 12 hex of the migrator image ID> [--dry-run] -- <v2-release.ts arguments>
#
# Image: never an argument. It is MIGRATOR_IMAGE_ID from releases/approved/<RELEASE_SHA>.env, which only a verified,
# approved `teka-release.sh load` writes (bundle, SBOM and provenance verified, approval kind checked). The local tag
# teka-edu-production-migrator:<sha> must still resolve to exactly that ID, and its arch/os/user/revision/title must match.
# Any release whose evidence exists may be named: after an application rollback to V1, database operations keep using the
# newer, schema-compatible migrator (B2; docs/v2-phase05c/ROLLBACK-REHEARSAL.md § Operational rollback).
#
# Pins (root-owned teka-release-target.conf, never the environment): MIGRATOR_COMPOSE_SHA256 (compose.migrator.yaml),
# V2_OPERATOR_COMPOSE_SHA256 (compose.migrator-v2.yaml), DBOPS_EXPECTED_SYSTEM_IDENTIFIER, V2_APPROVER_KEY_SHA256, and the
# V2 media root (V2_MEDIA_ROOT, the same validated store the web overlay mounts).
#
# Inputs (v2-operator): exactly $ROOT/operator-input/INPUT_NAME, a real directory (no symlink anywhere on the path or
# inside), operator-owned, nothing group/world writable, only regular files and directories. It is mounted read-only.
#
# Locking: releases/.dbops-lock serialises database operations (owner record PID + start). It is separate from the
# application lock releases/.lock so an operator session never blocks the emergency `teka-release.sh v2-disable` or
# `rollback`; a run is refused while releases/.lock is held (a web release operation in progress, or a stale lock to
# resolve first). Order: .dbops-lock is taken FIRST, then .lock is checked (deploy/v2-enable do the mirror image), so
# interleaved operations never both proceed. Locks are published complete (owner record in .dbops-lock.new.<pid>, then
# mv -n -T; shared lock_publish), so no lock ever exists without its owner record.
#
# Exit codes: the container's own exit code after a launch; 1 refused before anything ran.
set -euo pipefail
umask 077

SAFE_PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
for _var in $(compgen -e); do
  case "$_var" in
    COMPOSE_*|DOCKER_*|BUILDX_*|BUILDKIT_*|TEKA_*|PYTHON*|LD_*|BASH_ENV|ENV|CDPATH|GLOBIGNORE|RELEASE_*) unset "$_var" ;;
  esac
done
unset _var
TERM_IN=${TERM:-dumb}
export PATH=$SAFE_PATH LC_ALL=C
RUN_HOME=${HOME:-/root}
# Linux (the host): Docker reads its config, contexts and CLI plugins from $HOME/.docker, so an inherited HOME (sudo -E)
# could choose the daemon or a compose plugin. Root's own HOME only; the context is checked once the tool is trusted.
[ "$(uname -s)" != Linux ] || RUN_HOME=/root

PROJECT=teka-prod-dbops
MIGRATOR_TITLE=teka-edu-production-migrator
IMAGE_USER=node
OFFLINE_KIND=owner_offline_signed
GITHUB_KIND=github_environment

die() { printf 'teka-dbops: REFUSED: %s\n' "$*" >&2; exit 1; }
log() { printf 'teka-dbops: %s\n' "$*"; }
clean() { env -i PATH="$SAFE_PATH" HOME="$RUN_HOME" LC_ALL=C "$@"; }
dk() { clean docker "$@"; }

[ "${1:-}" = "--root" ] && [ -n "${2:-}" ] || die "usage: --root DIR <status|migrator|v2-operator> ..."
ROOT=$2; shift 2
[ -d "$ROOT" ] && [ ! -L "$ROOT" ] || die "root directory missing"
ROOT=$(cd "$ROOT" && pwd -P)
CMD=${1:-}; [ $# -gt 0 ] && shift

OS=$(uname -s)
EUID_NOW=$(id -u)
if [ "$OS" = Linux ]; then [ "$EUID_NOW" = 0 ] || die "run as root on the WEB host"; fi
# --- shared with teka-release.sh (kept byte-identical; test_v2_tooling.py DbopsSharedHelpers) -------------------------
trusted() { [ -e "$1" ] && [ ! -L "$1" ] && [ -n "$(find "$1" -maxdepth 0 -user "$EUID_NOW" ! -perm -020 ! -perm -002 2>/dev/null)" ]; }
SELF_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
for _path in "$SELF_DIR/$(basename "${BASH_SOURCE[0]}")" "$SELF_DIR" "$ROOT"; do
  trusted "$_path" || die "untrusted installation path (owner/permissions): $_path"
done
CONF="$ROOT/teka-release-target.conf"
[ -f "$CONF" ] || die "not a Teka release root (teka-release-target.conf missing)"
trusted "$CONF" || die "teka-release-target.conf must be owned by the operator and not group/world writable"
conf_get() {
  local key=$1 lines
  lines=$(grep -E "^${key}=[A-Za-z0-9_./:-]+$" "$CONF" || true)
  [ -n "$lines" ] && [ "$(printf '%s\n' "$lines" | wc -l | tr -d ' ')" = 1 ] || die "target configuration: ${key} missing or invalid"
  # a second, malformed line for the same key is refused too (never "first valid line wins")
  [ "$(grep -cE "^${key}=" "$CONF")" = 1 ] || die "target configuration: ${key} appears more than once"
  printf '%s' "${lines#*=}"
}
conf_opt() { # key default (a present but invalid value is refused, never defaulted)
  if grep -qE "^$1=" "$CONF"; then conf_get "$1"; else printf '%s' "$2"; fi
}
is_image_id() { [[ "$1" =~ ^sha256:[0-9a-f]{64}$ ]]; }
is_sha() { [[ "$1" =~ ^[0-9a-f]{40}$ ]]; }
is_hex64() { [[ "$1" =~ ^[0-9a-f]{64}$ ]]; }
kv_get() { # file key
  local lines
  lines=$(grep -E "^$2=[A-Za-z0-9:._/@-]+$" "$1" 2>/dev/null || true)
  [ -n "$lines" ] && [ "$(printf '%s\n' "$lines" | wc -l | tr -d ' ')" = 1 ] || return 1
  printf '%s' "${lines#*=}"
}
kv_has() { grep -qE "^$2=" "$1" 2>/dev/null; } # file key: the key is present at all (valid or not)
proc_start() { # pid -> a stable start stamp ("" if no such process): kernel start time on Linux, ps elsewhere
  if [ -d /proc/self ]; then
    [ -r "/proc/$1/stat" ] || return 0
    sed 's/^.*) //' "/proc/$1/stat" 2>/dev/null | cut -d' ' -f20   # field 22 counted after "pid (comm)"
  else
    ps -o lstart= -p "$1" 2>/dev/null | tr -s ' ' | sed 's/^ //; s/ $//' | tr ' ' '_'
  fi
}
image_local_id() { dk image inspect -f '{{.Id}}' "$1" 2>/dev/null; }
image_meta() { dk image inspect -f '{{.Architecture}} {{.Os}} {{.Config.User}} {{index .Config.Labels "org.opencontainers.image.revision"}} {{index .Config.Labels "org.opencontainers.image.title"}}' "$1"; }
lock_owner_bytes() { # lock-dir -> its owner record's bytes ("" when absent, a symlink or unreadable)
  [ -f "$1/owner" ] && [ ! -L "$1/owner" ] || return 0
  cat "$1/owner" 2>/dev/null || true
}
# Publish ONLY a complete lock (post-closure review 2026-12-06): the owner record is written into a private temp
# directory <lock>.new.<pid>, which is then renamed onto the lock name without clobbering (mv -n -T). A lock directory
# therefore never exists without its owner record, however long a process pauses. Success = the temp is gone AND the
# lock's owner record is exactly ours (coreutils 9.1 mv -n exits 0 when it skips). A temp left by a crash blocks nothing
# (`status` reports it); a temp of this very PID can only be ours or a dead process's, so it is replaced.
lock_publish() { # lock-dir -> 0 published, held by this process | 1 held by another | 2 owner record not writable
  local tmp="$1.new.$$" rec
  rm -rf -- "$tmp" 2>/dev/null || true
  mkdir -- "$tmp" 2>/dev/null || return 2
  rec=$(printf 'PID=%s\nSTART=%s\nCMD=%s' "$$" "$(proc_start "$$")" "$CMD")
  if ! printf '%s\n' "$rec" 2>/dev/null > "$tmp/owner"; then rm -rf -- "$tmp" 2>/dev/null || true; return 2; fi
  mv -n -T -- "$tmp" "$1" 2>/dev/null || true
  if [ ! -e "$tmp" ] && [ "$(lock_owner_bytes "$1")" = "$rec" ]; then return 0; fi
  rm -rf -- "$tmp" 2>/dev/null || true
  return 1
}
# --- end of shared helpers ---------------------------------------------------------------------------------------------

[ "$(conf_get TARGET_NAME)" = "teka-edu-production" ] || die "target name mismatch"
TARGET_HOSTNAME=$(conf_get TARGET_HOSTNAME)
TARGET_ARCH=$(conf_get TARGET_ARCH)
[[ "$TARGET_ARCH" =~ ^(amd64|arm64)$ ]] || die "TARGET_ARCH invalid"
[ "$(hostname -s 2>/dev/null || hostname)" = "$TARGET_HOSTNAME" ] || die "this host is not the recorded target"
if [ "$OS" = Linux ]; then [ "$(dk context show 2>/dev/null || true)" = default ] || die "docker context is not 'default' (the local daemon)"; fi

STATE="$ROOT/releases"
SECRETS="$ROOT/secrets"
AUDIT="$STATE/audit.log"
LOCK="$STATE/.dbops-lock"
INPUT_BASE="$ROOT/operator-input"
audit() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >> "$AUDIT"; }

approval_mode() {
  local m
  m=$(conf_get RELEASE_APPROVAL_MODE) || exit 1   # conf_get's refusal ends this capture only: end the caller's too
  case "$m" in
    "$OFFLINE_KIND"|"$GITHUB_KIND") printf '%s' "$m" ;;
    *) die "RELEASE_APPROVAL_MODE must be exactly $OFFLINE_KIND or $GITHUB_KIND" ;;
  esac
}
evidence_kind_ok() { # evidence-file mode (same rule as teka-release.sh: explicit kind, no fall-through)
  local ev=$1 mode=$2 kind
  if kv_has "$ev" APPROVAL_KIND; then kind=$(kv_get "$ev" APPROVAL_KIND) || die "evidence APPROVAL_KIND invalid"; else kind=""; fi
  case "$mode" in
    "$OFFLINE_KIND")
      [ "$kind" = "$OFFLINE_KIND" ] || die "evidence for this release is not marked $OFFLINE_KIND (configured mode)"
      ! kv_has "$ev" APPROVAL_RECORD_SHA256 || die "evidence also names a GitHub approval record (ambiguous kind)" ;;
    "$GITHUB_KIND")
      [ -z "$kind" ] || [ "$kind" = "$GITHUB_KIND" ] || die "evidence for this release is $kind, not $GITHUB_KIND (configured mode)"
      ! kv_has "$ev" OFFLINE_APPROVAL_SHA256 || die "evidence also names an offline approval (ambiguous kind)" ;;
    *) die "approval mode invalid" ;;
  esac
}

pinned_file() { # path conf-key: trusted regular file whose bytes are the pinned ones
  local pin
  [ -f "$1" ] && trusted "$1" || die "${1##*/} missing, or not operator-owned / group- or world-writable"
  pin=$(conf_get "$2"); is_hex64 "$pin" || die "$2 must be 64 lowercase hex"
  [ "$(sha256sum < "$1" | cut -d' ' -f1)" = "$pin" ] || die "${1##*/} does not match $2"
}

migrator_image() { # sha confirm-prefix confirm -> prints the verified migrator image ID
  local sha=$1 ev mig mode
  ev="$STATE/approved/$sha.env"
  [ -f "$ev" ] && trusted "$ev" || die "release $sha was not loaded through a verified, approved bundle (no evidence)"
  mode=$(approval_mode) || exit 1
  evidence_kind_ok "$ev" "$mode"
  [ "$(kv_get "$ev" RELEASE || true)" = "$sha" ] || die "evidence for $sha names another release"
  mig=$(kv_get "$ev" MIGRATOR_IMAGE_ID) || die "evidence for $sha lacks MIGRATOR_IMAGE_ID"
  is_image_id "$mig" || die "evidence MIGRATOR_IMAGE_ID is not an immutable image ID"
  [ "$3" = "--confirm=$2-${mig:7:12}" ] || die "confirmation does not match the verified migrator image of $sha"
  [ "$(image_local_id "$mig" || true)" = "$mig" ] || die "migrator image $mig is not present locally"
  [ "$(image_local_id "$MIGRATOR_TITLE:$sha" || true)" = "$mig" ] || die "$MIGRATOR_TITLE:$sha no longer resolves to $mig (retagged)"
  [ "$(image_meta "$mig" || true)" = "$TARGET_ARCH linux $IMAGE_USER $sha $MIGRATOR_TITLE" ] || die "migrator image metadata does not match (arch/os/user/revision/title)"
  printf '%s' "$mig"
}

# R45 review MINOR-1: an offline approval may SIGN the last migration its release may apply (EXPECTED_FINAL_TAG in the
# load evidence; required for the subsequent scope). `migrate` then needs exactly one operator-typed --expect-final-tag
# equal to it. Evidence without the key (GitHub mode, or the first-scope records that predate it) keeps run.ts's own
# required --expect-final-tag as the only check. Every other run.ts command is unaffected.
final_tag_gate() { # evidence-file (uses PASS)
  local ev=$1 want a got="" n=0 i
  if kv_has "$ev" EXPECTED_FINAL_TAG; then
    want=$(kv_get "$ev" EXPECTED_FINAL_TAG) || die "evidence EXPECTED_FINAL_TAG invalid"
    [ "$want" = none ] || [[ "$want" =~ ^[0-9]{4}_[a-z0-9_]{1,64}$ ]] || die "evidence EXPECTED_FINAL_TAG invalid"
  else
    [ "$(kv_get "$ev" RELEASE_SCOPE || true)" != subsequent-ovh-production ] \
      || die "subsequent-release evidence lacks the signed EXPECTED_FINAL_TAG"
    want=none
  fi
  [ "$want" != none ] && [ "${PASS[0]}" = migrate ] || return 0
  for ((i = 1; i < ${#PASS[@]}; i++)); do
    a=${PASS[$i]}
    case "$a" in
      --expect-final-tag) n=$((n + 1)); got=${PASS[$((i + 1))]:-}; i=$((i + 1)) ;;
      --expect-final-tag=*) n=$((n + 1)); got=${a#--expect-final-tag=} ;;
    esac
  done
  [ "$n" = 1 ] || die "migrate needs exactly one --expect-final-tag (the approval signs $want)"
  [ "$got" = "$want" ] || die "--expect-final-tag $got differs from the tag the owner signed for this release ($want): nothing ran"
}

secrets_ok() {
  local n f
  trusted "$SECRETS" || die "secrets/ must be operator-owned and not group/world writable"
  for n in teka_migrator_database_url teka_db_ca.pem; do
    f="$SECRETS/$n"
    [ -f "$f" ] && [ ! -L "$f" ] && trusted "$f" || die "secret file $n missing, or not operator-owned / group- or world-writable"
    if [ "$OS" = Linux ] && [ -n "$(find "$f" -maxdepth 0 -perm -004)" ]; then die "secret file $n is world-readable"; fi
  done
}

input_dir() { # name -> prints the verified absolute input directory
  local name=$1 d real
  [[ "$name" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ ]] && [[ "$name" != *..* ]] || die "input name must be a plain name under operator-input/"
  [ -d "$INPUT_BASE" ] && [ ! -L "$INPUT_BASE" ] && trusted "$INPUT_BASE" || die "operator-input/ missing, a symlink, or not operator-owned / group- or world-writable"
  d="$INPUT_BASE/$name"
  [ -d "$d" ] && [ ! -L "$d" ] || die "input directory operator-input/$name missing or a symlink"
  real=$(cd "$d" && pwd -P) || die "cannot resolve the input directory"
  [ "$real" = "$INPUT_BASE/$name" ] || die "input directory resolves elsewhere ($real)"
  trusted "$d" || die "input directory must be operator-owned and not group/world writable"
  [ -z "$(find "$d" -mindepth 1 \( -type l -o ! \( -type f -o -type d \) \))" ] || die "input directory holds a symlink or special file"
  [ -z "$(find "$d" \( -perm -020 -o -perm -002 \))" ] || die "input directory has a group- or world-writable entry"
  [ -z "$(find "$d" ! -user "$EUID_NOW")" ] || die "input directory has an entry not owned by the operator"
  [ -n "$(find "$d" -mindepth 1 -type f -print -quit)" ] || die "input directory is empty"
  printf '%s' "$real"
}

media_root_ok() { # the same rules as teka-release.sh v2_media_ok (validated, digest-addressed, read-only store)
  local root d n common
  # (this runs inside $(...), where errexit is off: every capture that can refuse ends the capture explicitly)
  root=$(conf_get V2_MEDIA_ROOT) || exit 1
  [[ "$root" =~ ^/[A-Za-z0-9_./-]+$ ]] && [[ "$root" != *..* ]] && [[ "$root" != */ ]] || die "V2_MEDIA_ROOT must be a clean absolute path"
  [ -d "$root" ] && [ ! -L "$root" ] && trusted "$root" || die "V2 media root missing, a symlink, or not operator-owned / group- or world-writable"
  [ -z "$(find "$root" -mindepth 1 -maxdepth 1 | sed 's|.*/||' | grep -vE '^[0-9a-f]{64}$' || true)" ] || die "V2 media root holds an entry that is not named by a 64-hex manifest digest"
  [ -z "$(find "$root" -mindepth 1 -maxdepth 1 \( ! -type d -o -type l \))" ] || die "V2 media root holds an entry that is not a plain directory"
  [ -z "$(find "$root" -mindepth 1 \( -type l -o ! \( -type f -o -type d \) \))" ] || die "V2 media store holds a symlink or special file"
  [ -z "$(find "$root" \( -perm -020 -o -perm -002 \))" ] || die "V2 media store has a group- or world-writable entry"
  [ -z "$(find "$root" ! -user "$EUID_NOW")" ] || die "V2 media store has an entry not owned by the operator"
  for d in "$root"/*; do
    [ -e "$d" ] || die "V2 media root holds no approved manifest directory"
    n=${d##*/}
    [ -f "$d/manifest.json" ] && [ ! -L "$d/manifest.json" ] || die "V2 media $n lacks a regular manifest.json"
    [ "$(sha256sum < "$d/manifest.json" 2>/dev/null | cut -d' ' -f1)" = "$n" ] || die "V2 media $n: manifest.json does not hash to its directory name"
  done
  common=$(conf_opt V2_COMMON_MANIFEST_SHA256 "") || exit 1   # malformed or duplicated: refused, never "unset"
  [ -z "$common" ] || { is_hex64 "$common" && [ -f "$root/$common/manifest.json" ]; } || die "the configured common manifest is not in the V2 media root"
  printf '%s' "$root"
}

LOCKED=0
release_lock() { [ "$LOCKED" = 1 ] && [ "$(kv_get "$LOCK/owner" PID 2>/dev/null || true)" = "$$" ] || return 0; rm -f "$LOCK/owner"; rmdir "$LOCK" 2>/dev/null || true; }
take_lock() { # acquire OUR lock first, then check the web lock (teka-release.sh: .lock first, then .dbops-lock): two
  # interleaved operations can never both proceed. A refusal after acquiring releases our lock (EXIT trap).
  local rc=0
  [ -d "$STATE" ] && trusted "$STATE" || die "releases/ missing, or not operator-owned / group- or world-writable"
  lock_publish "$LOCK" || rc=$?
  [ "$rc" != 2 ] || die "cannot write the releases/.dbops-lock owner record (disk full or read-only?): nothing ran, no lock left"
  [ "$rc" = 0 ] || die "another database operation holds releases/.dbops-lock (or an interrupted one left it: check the PID in its owner file, then remove it manually)"
  LOCKED=1
  trap release_lock EXIT
  [ ! -e "$STATE/.lock" ] || die "a web release operation holds releases/.lock (or left it): resolve it with teka-release.sh status first"
}

render_check() { # file service env-assignments... : Compose renders exactly SERVICE on exactly the pinned image
  local file=$1 svc=$2 out; shift 2
  out=$(clean "$@" docker compose -p "$PROJECT" --env-file /dev/null -f "$file" config --services) || die "compose configuration ${file##*/} invalid"
  [ "$out" = "$svc" ] || die "${file##*/} must define exactly the service $svc"
  out=$(clean "$@" docker compose -p "$PROJECT" --env-file /dev/null -f "$file" config --images) || die "compose configuration ${file##*/} invalid"
  [ "$out" = "$MIG" ] || die "${file##*/} does not run the pinned migrator image"
}

parse() { # fills POS (before --), PASS (after --), DRY_RUN
  POS=(); PASS=(); DRY_RUN=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --) shift; PASS=("$@"); return 0 ;;
      --dry-run) DRY_RUN=1; shift ;;
      *) POS+=("$1"); shift ;;
    esac
  done
}

case "$CMD" in
  status)
    [ $# -eq 0 ] || die "usage: status"
    if [ -d "$LOCK" ]; then log "WARNING: releases/.dbops-lock held: $(tr '\n' ' ' < "$LOCK/owner" 2>/dev/null || echo 'no owner record')"; else log "no database operation running"; fi
    for _t in "$LOCK".new.*; do   # unpublished lock temps (a crash between writing and publishing): they block nothing
      [ -e "$_t" ] || [ -L "$_t" ] || continue
      _p=${_t##*.}
      if [[ "$_p" =~ ^[0-9]+$ ]] && [ -n "$(proc_start "$_p")" ]; then
        log "note: unpublished lock temp ${_t##*/} (process $_p is running: an operation is taking its lock right now)"
      else
        log "WARNING: unpublished lock temp ${_t##*/} left by a process that no longer runs: it blocks nothing; remove it by hand"
      fi
    done
    for k in MIGRATOR_COMPOSE_SHA256 V2_OPERATOR_COMPOSE_SHA256 DBOPS_EXPECTED_SYSTEM_IDENTIFIER V2_APPROVER_KEY_SHA256; do
      log "$k: $(grep -qE "^$k=" "$CONF" && echo configured || echo 'NOT configured')"
    done
    grep -E ' dbops ' "$AUDIT" 2>/dev/null | tail -n 5 || true
    exit 0
    ;;

  migrator|v2-operator)
    parse "$@"
    if [ "$CMD" = migrator ]; then
      [ "${#POS[@]}" = 2 ] || die "usage: migrator RELEASE_SHA --confirm=db-<12 hex> [--dry-run] -- <run.ts arguments>"
      sha=${POS[0]} confirm=${POS[1]} prefix=db file="$ROOT/kit-teka/compose.migrator.yaml" svc=migrator pinkey=MIGRATOR_COMPOSE_SHA256
    else
      [ "${#POS[@]}" = 3 ] || die "usage: v2-operator RELEASE_SHA INPUT_NAME --confirm=op-<12 hex> [--dry-run] -- <v2-release.ts arguments>"
      sha=${POS[0]} input=${POS[1]} confirm=${POS[2]} prefix=op file="$ROOT/kit-teka/compose.migrator-v2.yaml" svc=v2operator pinkey=V2_OPERATOR_COMPOSE_SHA256
    fi
    is_sha "$sha" || die "invalid release SHA"
    [ "${#PASS[@]}" -gt 0 ] || die "no tool arguments after --"
    sysid=$(conf_get DBOPS_EXPECTED_SYSTEM_IDENTIFIER)
    [[ "$sysid" =~ ^[0-9]{10,20}$ ]] || die "DBOPS_EXPECTED_SYSTEM_IDENTIFIER must be the numeric cluster system identifier"
    pinned_file "$file" "$pinkey"
    secrets_ok
    [ "$DRY_RUN" = 1 ] || take_lock   # before reading the authoritative evidence
    MIG=$(migrator_image "$sha" "$prefix" "$confirm")
    [ "$CMD" != migrator ] || final_tag_gate "$STATE/approved/$sha.env"
    vars=(TEKA_MIGRATOR_IMAGE="$MIG" TEKA_SECRETS_DIR="$SECRETS" TEKA_EXPECTED_SYSTEM_IDENTIFIER="$sysid")
    if [ "$CMD" = v2-operator ]; then
      keypin=$(conf_get V2_APPROVER_KEY_SHA256); is_hex64 "$keypin" || die "V2_APPROVER_KEY_SHA256 must be 64 lowercase hex"
      indir=$(input_dir "$input")
      media=$(media_root_ok)
      vars+=(TEKA_V2_PRODUCTION_APPROVER_KEY_SHA256="$keypin" TEKA_V2_OPERATOR_INPUT_DIR="$indir" TEKA_V2_MEDIA_HOST_ROOT="$media")
    fi
    render_check "$file" "$svc" "${vars[@]}"
    argsum=$(printf '%s\0' "${PASS[@]}" | sha256sum | cut -d' ' -f1)
    if [ "$DRY_RUN" = 1 ]; then
      log "DRY RUN: would run $svc on $MIG (release $sha)${input:+ with input operator-input/$input}; arguments sha256 $argsum"
      exit 0
    fi
    [ "$LOCKED" = 1 ] || die "internal: launch without the lock"
    audit "dbops start kind=$CMD release=$sha image=$MIG${input:+ input=$input} args_sha256=$argsum"
    # Interactive only where a tool prompts (masked address, typed confirmations): the signed operator and provision-role.
    tty=(-T); { [ "$CMD" = v2-operator ] || [ "${PASS[0]}" = provision-role ]; } && tty=()
    rc=0
    clean TERM="$TERM_IN" "${vars[@]}" docker compose -p "$PROJECT" --env-file /dev/null -f "$file" run --rm "${tty[@]}" "$svc" "${PASS[@]}" || rc=$?
    audit "dbops end kind=$CMD release=$sha image=$MIG exit=$rc"
    exit "$rc"
    ;;

  *) die "unknown command (status | migrator | v2-operator)" ;;
esac
