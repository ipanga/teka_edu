#!/usr/bin/env bash
# Phase 05-C: OPTIONAL one-shot signed OPERATOR rehearsal on the isolated exact-V1 smoke rig. AUTHORED, NOT YET RUN.
#
# It is a separate script on purpose: run.sh is not edited (a running `run.sh smoke` re-reads that file as it goes), and the base smoke is
# never altered. This script only REUSES run.sh's function definitions (everything above its "entry" marker is evaluated, nothing below),
# so the rig's names, labels, PKI, secrets, SQL provisioning and `dk` verb allow-list stay single-sourced.
#
# WHAT IT RUNS. The Phase 05-C production-migrator image (default teka-p05c-operator:local, local only, never pulled) executing the REAL
# `scripts/operator/v2-release.ts --production` CLI, in the shape of deploy/ovh/compose.migrator-v2.yaml: user 1000:1000, read-only root, 64m
# noexec tmpfs, no capabilities, no-new-privileges, 384m / 0.5 CPU / 128 pids, TEKA_ENV=production + the compose environment, secrets read-only
# at /run/secrets, ONE read-only input mount /v2in (envelopes, signatures, public key, package) and the release media store read-only at
# /srv/teka-v2-release-media. Target: the smoke rig's PostgreSQL at the pinned 10.20.0.2:5432, TLS 1.3, IP-SAN verified, database
# teka_production sealed canonical_production, on the pre-existing internal lab network teka-p05c-rb-db (hard-coded, no option; the tty driver
# refuses any other). Envelopes: fresh Ed25519 key per run, schema teka-v2-release-approval-production/1, the ephemeral cluster system
# identifier, backup receipt attested, 30 minute validity; the subject digests are read from the CLI's own dry run (never re-implemented).
# Confirmations and household ids are typed through a real pty (tty-drive.py); nothing is piped into the CLI.
#
# NOT claimed: production, the production host, real keys or secrets, the owner's envelope ceremony, the real image digest (the operator image is
# a local build), mail, or anything about V2 child/family routes. The `run` rig remains the broader publish/invite/on/off + backup/restore rehearsal.
#
# Usage:
#   operator.sh all   [run.sh smoke options] [--operator-image REF] [--scope full|calendar-off] [--run-dir DIR] [--keep]
#                     base smoke first (run.sh smoke --keep); only if it exits 0 does the operator stage start; the rig is removed afterwards
#   operator.sh stage --run-dir DIR [--operator-image REF] [--scope ...] [--keep]
#                     operator stage on a rig left by `run.sh smoke --keep --run-dir DIR` (refuses unless that smoke finished with no FAIL)
#   operator.sh down                       same as run.sh smoke-down (removes only teka-p05c-rb-*, label teka.p05c.rb=1)
# Stage names (events: $RUN/operator-events.jsonl; evidence: $RUN/evidence/op_*.{json,txt}; summary: evidence/operator-summary.json):
#   gate_*        op_gate_smoke  op_gate_lab  op_image_identity  op_image_has_cli  op_image_verify  op_baseline  op_materials
#   pre-connection refusals (net none, no secrets mounted; nothing can connect):  op_neg_non_tty  op_neg_expired  op_neg_no_backup_receipt
#                 op_neg_unpinned_key  op_neg_wrong_cluster_in_envelope  op_neg_wrong_database_arg  op_neg_wrong_phrase
#   op_neg_wrong_system_identifier (lab net, connects, refused production_target, state unchanged)
#   steps 1-2     op_exec_calendar   op_exec_off_immediate                  (the minimum, `--scope calendar-off`)
#   steps 3-7     op_exec_publish  op_neg_switch_skip_readonly  op_neg_no_household  op_exec_invite  op_exec_read_only  op_exec_on  op_exec_revoke  op_exec_off_final
#   closing       op_least_privilege  op_no_leftovers
set -euo pipefail
umask 077

SELF=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
RUNSH="$SELF/run.sh"
[ "$(grep -c '^# -* entry$' "$RUNSH")" = 1 ] || { echo "operator.sh: run.sh has no single entry marker; refusing" >&2; exit 1; }
eval "$(awk '/^# -+ entry$/ {exit} {print}' "$RUNSH")"
# The eval must not decide where things are: recompute from THIS file.
HERE=$SELF; REPO=$(cd "$SELF/../../.." && pwd); EV="python3 -I $HERE/evidence.py"

OP_IMAGE_REF="$OPERATOR_IMAGE"   # Phase 06: defaults to run.sh's (TEKA_RH_OPERATOR_IMAGE or teka-p05c-operator:local)
SCOPE=full
SMOKE_ARGS=()
OP_IMAGE_ID="" OP_PLATFORM="" OP_PIN="" OP_SYSID="" OP_SYSID_WRONG=""
OP_USER="p05c-lab-operator"
OP_DB=teka_production
OWNED=0   # set only once the rig is proven to be this run directory's own: only then may this script remove it
# The event stream of this stage is its own file; step / stagejson / skip (from run.sh) call ev().
ev() { $EV ev "$RUN/operator-events.jsonl" "$@"; }

# ------------------------------------------------------------------------------------------------ container construction
# One construction point for every operator container. MODE lab = the lab database network + secrets; none = no network, no secrets.
# ENVSET v2 = the compose.migrator-v2.yaml environment; ops = the plain production-ops environment (image verify only).
op_args() { # op_args MODE NAME TTY(0|1) ENVSET  -> OPA
  local mode=$1 name=$2 tty=$3 envset=$4
  OPA=(docker run --rm)
  [ "$tty" = 1 ] && OPA+=(-it)
  OPA+=(--pull never --platform "$OP_PLATFORM" --label "$RB_LABEL" --name "$name")
  case "$mode" in
    lab) OPA+=(--network "$RB_NET_DB" -v "$RB_VOL_MIGSEC:/run/secrets:ro");;
    none) OPA+=(--network none);;
    *) die "operator container mode not allowed: $mode";;
  esac
  OPA+=(--user 1000:1000 --read-only --tmpfs /tmp:size=64m,mode=1777,noexec,nosuid,nodev --cap-drop ALL --security-opt no-new-privileges:true
        --memory 384m --memory-swap 384m --cpus 0.5 --pids-limit 128
        -e TEKA_ENV=production -e "TEKA_CONFIRM_DATABASE=$OP_DB" -e "TEKA_EXPECTED_SYSTEM_IDENTIFIER=${OPSYS:-$OP_SYSID}")
  if [ "$envset" = v2 ]; then
    OPA+=(-e TEKA_V2_RELEASE_PRODUCTION=canonical_production_owner_signed -e "TEKA_V2_PRODUCTION_APPROVER_KEY_SHA256=$OP_PIN"
          -v "$RUN/opwork/v2in:/v2in:ro" -v "$RUN/opwork/opmedia:/srv/teka-v2-release-media:ro")
  fi
}
op_cli_args() { # appended after op_args: the compose entrypoint, then the CLI arguments
  OPA+=(--entrypoint node_modules/.bin/tsx "$OP_IMAGE_ID" scripts/operator/v2-release.ts --production "$@")
}
# op_plain NAME MODE cli...: no terminal (stdin closed). Always records the exit code; the caller's check decides.
op_plain() {
  local name=$1 mode=$2 rc=0; shift 2
  op_args "$mode" "$RBP-op-$name-$$" 0 v2; op_cli_args "$@"
  dk "${OPA[@]:1}" >"$RUN/evidence/$name.txt" 2>&1 </dev/null || rc=$?
  printf '{"exit":%s,"answersMatched":0,"answersTotal":0,"timedOut":false}\n' "$rc" >"$RUN/evidence/$name.result.json"
}
# op_tty NAME MODE ANSWERS cli...: a real pty; the answers are typed by tty-drive.py after their prompts appear.
op_tty() {
  local name=$1 mode=$2 answers=$3; shift 3
  op_args "$mode" "$RBP-op-$name-$$" 1 v2; op_cli_args "$@"
  python3 -I "$HERE/tty-drive.py" --lab-network "$RB_NET_DB" --answers "$answers" --transcript "$RUN/evidence/$name.txt" --result "$RUN/evidence/$name.result.json" --idle 180 -- "${OPA[@]}" >/dev/null
  dk rm -f "$RBP-op-$name-$$" >/dev/null 2>&1 || true
}
op_answers() { # op_answers NAME (EXPECT SEND HIDDEN)...  -> path of the answers file
  local f="$RUN/opwork/$1.answers.json"; shift
  python3 -I -c 'import json,sys; a=sys.argv[2:]; json.dump([{"expect":a[i],"send":a[i+1],"hidden":a[i+2]=="1"} for i in range(0,len(a),3)], open(sys.argv[1],"w"))' "$f" "$@"
  echo "$f"
}
# op_check NAME EXIT REGEX MATCHED(n|-): exit code, transcript pattern, number of prompts answered; no timeout.
op_check() {
  python3 -I - "$RUN/evidence/$1" "$2" "$3" "$4" <<'PY'
import json, re, sys
base, exp, rx, matched = sys.argv[1:5]
r = json.load(open(base + ".result.json"))
t = open(base + ".txt", encoding="utf-8", errors="replace").read()
hit = re.search(rx, t) is not None
ok = r["exit"] == int(exp) and not r["timedOut"] and hit and (matched == "-" or r["answersMatched"] == int(matched))
print(json.dumps({"ok": ok, "exit": r["exit"], "answersMatched": r["answersMatched"], "patternFound": hit}))
sys.exit(0 if ok else 1)
PY
}
# op_subject NAME FIELD: a field of the CLI's own dry-run preview (which must be production-shaped), from evidence/NAME.txt.
op_subject() {
  python3 -I -c '
import json, re, sys
t = open(sys.argv[1], encoding="utf-8", errors="replace").read()
m = re.search(r"\[v2-release\] (\{.*\})", t)
d = json.loads(m.group(1))
assert d.get("dryRun") is True and d.get("production") is True and d.get("databaseName") == "teka_production" and d.get("purpose") == "canonical_production"
v = d[sys.argv[2]]
assert isinstance(v, str) and len(v) == 64
print(v)' "$RUN/evidence/$1.txt" "$2"
}

# ------------------------------------------------------------------------------------------------ materials (offline tools container)
op_mat() {
  dk run --rm --pull never --label "$RB_LABEL" --name "$RBP-opmat-$$-$RANDOM" --network none --user "$(id -u):$(id -g)" --cap-drop ALL --security-opt no-new-privileges:true \
    -e HOME=/tmp -v "$RUN/src:/repo:ro" -v "$RUN/opwork:/work" -w /repo --entrypoint /repo/node_modules/.bin/tsx "$TOOLS_IMAGE" scripts/v2/phase05c-rehearsal/operator-materials.ts "$@"
}
op_materials() {
  mkdir -p "$RUN/opwork/v2in/approval" "$RUN/opwork/opmedia"
  op_mat keys /work/keys >"$RUN/evidence/op_key_approver.json"
  op_mat keys /work/keys-other >"$RUN/evidence/op_key_other.json"
  cp "$RUN/opwork/keys/approver.pem" "$RUN/opwork/v2in/approver.pem"
  cp "$RUN/opwork/keys-other/approver.pem" "$RUN/opwork/v2in/approver-other.pem"
  op_mat package /work/v2in/package-A /work/opmedia >"$RUN/evidence/op_package_a.json"
  python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["keySha256"])' "$RUN/evidence/op_key_approver.json" >"$RUN/opwork/pin.txt"
  python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["manifestSha256"])' "$RUN/evidence/op_package_a.json" >"$RUN/opwork/manifest-a.txt"
  # Inputs readable by uid 1000, nothing writable; the private keys live outside the two mounted directories.
  chmod -R a+rX,a-w "$RUN/opwork/v2in" "$RUN/opwork/opmedia"
}
# op_env NAME ACTION SUBJECT MANIFESTS_JSON BACKUP NOFICTION ACTOR OFFSET_SEC VALID_SEC KEYDIR SYSID  -> evidence/op_env_NAME.json
op_env() {
  local spec
  spec=$(python3 -I -c '
import json, sys
n, action, subject, manifests, backup, nofic, actor, off, valid, keydir, sysid = sys.argv[1:12]
print(json.dumps({"keyDir": "/work/" + keydir, "outDir": "/work/v2in/approval", "name": n, "action": action, "subjectSha256": subject, "operator": sys.argv[12],
  "clusterSystemIdentifier": sysid, "manifestDigests": json.loads(manifests), "attestsBackupReceipt": backup == "1", "attestsNoFictionalContent": nofic == "1",
  "withActor": actor == "1", "approvedOffsetSec": int(off), "validForSec": int(valid)}))' "$@" "$OP_USER")
  chmod u+w "$RUN/opwork/v2in" "$RUN/opwork/v2in/approval"
  op_mat envelope "$spec" >"$RUN/evidence/op_env_$1.json"
  chmod a+rX,a-w "$RUN/opwork/v2in/approval" "$RUN/opwork/v2in"; chmod -R a+rX "$RUN/opwork/v2in/approval"
}
# The common valid envelope: backup receipt attested, signed 60 s ago, valid 30 minutes, the real cluster identifier and key.
op_env_ok() { # op_env_ok NAME ACTION SUBJECTFILE MANIFESTS_JSON NOFICTION ACTOR
  op_env "$1" "$2" "$(cat "$RUN/opwork/$3")" "$4" 1 "$5" "$6" -60 1800 keys "$OP_SYSID"
}
op_approval_args() { # NAME [KEYFILE]
  echo "--approval /v2in/approval/$1.json --signature /v2in/approval/$1.sig --approver-key /v2in/${2:-approver.pem}"
}

# ------------------------------------------------------------------------------------------------ database facts (postgres in the lab container, local trust)
OP_TOG='from teka_v2.runtime_toggle a, teka_v2_release.runtime_toggle b where a.id = 1 and b.id = 1'
op_toggles_are() { # closed | read-only | on
  local c
  case "$1" in
    closed) c='not a.published_read and not a.family_enrollment_write and not b.family_read and not b.family_progress';;
    read-only) c='a.published_read and not a.family_enrollment_write and b.family_read and not b.family_progress';;
    on) c='a.published_read and a.family_enrollment_write and b.family_read and b.family_progress';;
    *) return 2;;
  esac
  [ "$(rbsql -c "select $c $OP_TOG")" = t ] || { echo "toggles are not $1"; return 1; }
}
op_state() {
  rbsql -c "select json_build_object('toggles', (select json_build_array(a.published_read, a.family_enrollment_write, b.family_read, b.family_progress) $OP_TOG),
    'households', (select count(*) from teka_v2_release.pilot_household), 'active', (select count(*) from teka_v2_release.pilot_household where revoked_at is null),
    'approvals', (select count(*) from teka_v2_release.edition_approval), 'editions', (select count(*) from teka_v2_pilot.lesson_edition),
    'events', (select count(*) from teka_v2_pilot.edition_event), 'published', (select count(*) from teka_v2.curriculum_release where status = 'published'))"
}
op_sql_true() { [ "$(rbsql -c "$1")" = t ] || { echo "assertion false: $2"; return 1; }; }

# ------------------------------------------------------------------------------------------------ gates
op_gate_smoke() { # the base smoke finished, exactly V1, and nothing failed
  [ -f "$RUN/evidence/summary.json" ] || { echo "the base smoke has not finished (no evidence/summary.json)"; return 1; }
  python3 -I - "$RUN/evidence/summary.json" "$RUN/evidence/v1.json" <<'PY'
import json, sys
s = json.load(open(sys.argv[1])); v = json.load(open(sys.argv[2])); st = s["steps"]
need = ("prod_seal", "prod_verify_v2_final", "v1_exact_up", "v1_exact_logs_clean")
ok = s["failed"] == [] and v["status"] == "EXACT_VERIFIED" and all(st.get(k, {}).get("status") == "PASS" for k in need)
print(json.dumps({"ok": ok, "baseVerdict": s["verdict"], "failed": s["failed"]}))
sys.exit(0 if ok else 1)
PY
}
op_gate_lab() { # the pre-existing lab: internal networks, the labelled database at the pinned address
  [ "$(dk network inspect -f "{{.Internal}}|{{index .Labels \"$RB_LABEL_KEY\"}}|{{(index .IPAM.Config 0).Subnet}}" "$RB_NET_DB")" = "true|1|10.20.0.0/24" ] || { echo "lab database network is not the internal 10.20.0.0/24 smoke network"; return 1; }
  [ "$(dk network inspect -f "{{.Internal}}|{{index .Labels \"$RB_LABEL_KEY\"}}" "$RB_NET_EDGE")" = "true|1" ] || { echo "lab edge network is not the internal smoke network"; return 1; }
  [ "$(dk inspect -f "{{index .Config.Labels \"$RB_LABEL_KEY\"}}|{{.State.Running}}|{{(index .NetworkSettings.Networks \"$RB_NET_DB\").IPAddress}}" "$RB_PG")" = "1|true|10.20.0.2" ] || { echo "lab database is not the labelled running container at 10.20.0.2"; return 1; }
  dk volume inspect "$RB_VOL_MIGSEC" >/dev/null
  # The rig must be the one THIS run directory created: its server certificate must verify against this run's ephemeral CA.
  dk run --rm --pull never --label "$RB_LABEL" --name "$RBP-opbind-$$-$RANDOM" --network none --entrypoint cat -v "$RB_VOL_TLS:/tls:ro" "$PG_IMAGE" /tls/server.crt | openssl verify -CAfile "$RUN/certs/ca.pem" >/dev/null
  [ -d "$RUN/src" ] && [ -f "$RUN/rbsec/mig/teka_migrator_database_url" ]
}
op_image_identity() { # local build, linux, the production-migrator image
  dk inspect -f '{"id":"{{.Id}}","os":"{{.Os}}","arch":"{{.Architecture}}","title":"{{index .Config.Labels "org.opencontainers.image.title"}}","revision":"{{index .Config.Labels "org.opencontainers.image.revision"}}","user":"{{.Config.User}}","entrypoint":"{{join .Config.Entrypoint " "}}"}' "$OP_IMAGE_ID" >"$RUN/evidence/op_image.json"
  python3 -I -c 'import json,sys;d=json.load(open(sys.argv[1]));sys.exit(0 if d["os"]=="linux" and d["title"]=="teka-edu-production-migrator" and d["entrypoint"]=="node_modules/.bin/tsx scripts/db/production/run.ts" else 1)' "$RUN/evidence/op_image.json"
}
op_image_has_cli() {
  op_args none "$RBP-opimg-$$-$RANDOM" 0 ops
  OPA+=(--entrypoint test "$OP_IMAGE_ID" -f scripts/operator/v2-release.ts -a -f scripts/v2/release-lib.ts -a -f content/v2/foundations/curriculum-release.json)
  dk "${OPA[@]:1}"
}
op_image_verify() { # the image's own read-only audit against the lab database over the pinned TLS path, before anything is signed
  op_args lab "$RBP-opverify-$$-$RANDOM" 0 ops
  OPA+=("$OP_IMAGE_ID" verify)
  dk "${OPA[@]:1}"
}
op_baseline() { # nothing from the operator exists yet and everything is closed
  op_toggles_are closed
  op_sql_true "select (select count(*) from teka_v2_release.pilot_household) = 0 and (select count(*) from teka_v2_release.edition_approval) = 0 and (select count(*) from teka_v2_pilot.lesson_edition) = 0" "operator tables empty at baseline"
  op_state >"$RUN/evidence/op_state_baseline.json"
}

# ------------------------------------------------------------------------------------------------ refusals
# A refusal that happens before any secret is read or connection is made is run with NO network and NO secret mounted: it cannot connect.
op_dry() { # op_dry NAME MODE cli...  (preview only; no --execute): exit 0 and a production-shaped preview
  local name=$1; op_plain "$@"; op_check "$name" 0 '\[v2-release\] \{"dryRun":true,"production":true' -
}
op_neg_plain() { # op_neg_plain NAME CODE cli...  : exit 2 and `refused (CODE)`, before any connection, DB unchanged
  local name=$1 code=$2; shift 2
  op_state >"$RUN/opwork/state.$name"
  op_plain "$name" none "$@"
  op_check "$name" 2 "refused \\($code\\)" -
  [ "$(op_state)" = "$(cat "$RUN/opwork/state.$name")" ]
}
op_cal_args() { echo "calendar --operator $OP_USER --database $OP_DB $(op_approval_args "${1:-calendar}" "${2:-approver.pem}") --execute"; }

op_neg_non_tty() { op_neg_plain op_neg_non_tty tty_required $(op_cal_args calendar); }
op_neg_expired() {
  op_env x-expired calendar "$(cat "$RUN/opwork/calendar.subject")" null 1 0 0 -7200 3600 keys "$OP_SYSID"
  op_neg_plain op_neg_expired approval_expired $(op_cal_args x-expired)
}
op_neg_no_backup_receipt() {
  op_env x-nobackup calendar "$(cat "$RUN/opwork/calendar.subject")" null 0 0 0 -60 1800 keys "$OP_SYSID"
  op_neg_plain op_neg_no_backup_receipt approval_mismatch $(op_cal_args x-nobackup)
}
op_neg_unpinned_key() {
  op_env x-otherkey calendar "$(cat "$RUN/opwork/calendar.subject")" null 1 0 0 -60 1800 keys-other "$OP_SYSID"
  op_neg_plain op_neg_unpinned_key approver_key_unpinned $(op_cal_args x-otherkey approver-other.pem)
}
op_neg_wrong_cluster_in_envelope() {
  op_env x-wrongsys calendar "$(cat "$RUN/opwork/calendar.subject")" null 1 0 0 -60 1800 keys "$OP_SYSID_WRONG"
  op_neg_plain op_neg_wrong_cluster_in_envelope approval_mismatch $(op_cal_args x-wrongsys)
}
op_neg_wrong_database_arg() {
  op_state >"$RUN/opwork/state.wdb"
  op_plain op_neg_wrong_database_arg none calendar --operator "$OP_USER" --database teka_rehearsal $(op_approval_args calendar) --execute
  op_check op_neg_wrong_database_arg 2 'refused \(confirmation_mismatch\)' -
  [ "$(op_state)" = "$(cat "$RUN/opwork/state.wdb")" ]
}
op_neg_wrong_phrase() { # a real terminal; the wrong phrase is typed; refused before any secret is read
  op_state >"$RUN/opwork/state.wp"
  op_tty op_neg_wrong_phrase none "$(op_answers op_neg_wrong_phrase "PRODUCTION. Type \"calendar $OP_DB\" to continue" "calendar teka_rehearsal" 0)" $(op_cal_args calendar)
  op_check op_neg_wrong_phrase 2 'refused \(confirmation_mismatch\)' 1
  [ "$(op_state)" = "$(cat "$RUN/opwork/state.wp")" ]
}
op_neg_wrong_system_identifier() { # connects over the lab net with a WRONG owner-recorded cluster identifier (envelope and environment agree): the target proof refuses
  op_env x-wrongenv calendar "$(cat "$RUN/opwork/calendar.subject")" null 1 0 0 -60 1800 keys "$OP_SYSID_WRONG"
  op_state >"$RUN/opwork/state.ws"
  OPSYS=$OP_SYSID_WRONG op_tty op_neg_wrong_system_identifier lab "$(op_answers op_neg_wrong_system_identifier "PRODUCTION. Type \"calendar $OP_DB\" to continue" "calendar $OP_DB" 0)" \
    calendar --operator "$OP_USER" --database "$OP_DB" --approval /v2in/approval/x-wrongenv.json --signature /v2in/approval/x-wrongenv.sig --approver-key /v2in/approver.pem --execute
  op_check op_neg_wrong_system_identifier 2 'refused \(production_target\)' 1
  [ "$(op_state)" = "$(cat "$RUN/opwork/state.ws")" ]
}

# ------------------------------------------------------------------------------------------------ the production-shaped steps
# Each executes for real: signed envelope (where the CLI requires one), typed confirmation through the pty, the production transaction.
op_confirm() { echo "PRODUCTION. Type \"$1 $OP_DB\" to continue"; }
op_exec_calendar() {
  op_tty op_exec_calendar lab "$(op_answers op_exec_calendar "$(op_confirm calendar)" "calendar $OP_DB" 0)" $(op_cal_args calendar)
  op_check op_exec_calendar 0 '"action":"calendar","production":true' 1
  op_toggles_are closed
  op_sql_true "select (select count(*) from teka_v2.curriculum_release where status = 'published') = $(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["published"]+1)' "$RUN/evidence/op_state_baseline.json")" "exactly one calendar release published by the step"
}
op_exec_off() { # op_exec_off NAME: closing needs no envelope (and none is passed), only the typed confirmation
  op_tty "$1" lab "$(op_answers "$1" "$(op_confirm switches)" "switches $OP_DB" 0)" switches --state off --operator "$OP_USER" --database "$OP_DB" --execute
  op_check "$1" 0 '"action":"switches","production":true,"state":"off"' 1
  op_toggles_are closed
}
op_exec_publish() {
  local m; m=$(cat "$RUN/opwork/manifest-a.txt")
  op_plain op_dry_publish none publish --operator "$OP_USER" --package /v2in/package-A --media-store /srv/teka-v2-release-media
  op_check op_dry_publish 0 '"dryRun":true,"production":true' -
  op_subject op_dry_publish subjectSha256 >"$RUN/opwork/publish.subject"
  [ "$(op_subject op_dry_publish newManifestSha256)" = "$m" ]
  op_env_ok publish publish publish.subject "[\"$m\"]" 1 1
  op_tty op_exec_publish lab "$(op_answers op_exec_publish "$(op_confirm publish)" "publish $OP_DB" 0)" \
    publish --operator "$OP_USER" --database "$OP_DB" --package /v2in/package-A --media-store /srv/teka-v2-release-media $(op_approval_args publish) --execute
  op_check op_exec_publish 0 '"action":"publish","production":true' 1
  op_sql_true "select (select count(*) from teka_v2_pilot.lesson_edition) = 2 and (select count(*) from teka_v2_release.edition_approval where media_manifest_sha256 = '$m') = 2 and (select count(distinct media_manifest_sha256) from teka_v2_release.edition_approval) = 1" "two approved editions bound to the package manifest"
  op_toggles_are closed
}
op_activate_dry() { # op_activate_dry STATE : preview of switches on|read-only (offline: no network, no secret) -> opwork/activate-STATE.subject
  op_plain "op_dry_activate_$1" none switches --state "$1" --operator "$OP_USER" --media-store /srv/teka-v2-release-media
  op_check "op_dry_activate_$1" 0 '"dryRun":true,"production":true' -
  op_subject "op_dry_activate_$1" subjectSha256 >"$RUN/opwork/activate-$1.subject"
}
op_activate_args() { echo "switches --state $1 --operator $OP_USER --database $OP_DB --media-store /srv/teka-v2-release-media $(op_approval_args "activate-$1") --execute"; }
op_neg_switch_skip_readonly() { # `on` from off skips read-only: refused inside the transaction, nothing changes
  local m; m=$(cat "$RUN/opwork/manifest-a.txt")
  op_activate_dry on
  op_env_ok activate-on-early activate activate-on.subject "[\"$m\"]" 0 0
  op_state >"$RUN/opwork/state.skip"
  op_tty op_neg_switch_skip_readonly lab "$(op_answers op_neg_switch_skip_readonly "$(op_confirm switches)" "switches $OP_DB" 0)" \
    switches --state on --operator "$OP_USER" --database "$OP_DB" --media-store /srv/teka-v2-release-media $(op_approval_args activate-on-early) --execute
  op_check op_neg_switch_skip_readonly 2 'refused \(switch_state\)' 1
  [ "$(op_state)" = "$(cat "$RUN/opwork/state.skip")" ]
}
op_neg_no_household() { # read-only with no admitted household: refused
  local m; m=$(cat "$RUN/opwork/manifest-a.txt")
  op_activate_dry read-only
  op_env_ok activate-read-only-early activate activate-read-only.subject "[\"$m\"]" 0 0
  op_state >"$RUN/opwork/state.nohh"
  op_tty op_neg_no_household lab "$(op_answers op_neg_no_household "$(op_confirm switches)" "switches $OP_DB" 0)" \
    switches --state read-only --operator "$OP_USER" --database "$OP_DB" --media-store /srv/teka-v2-release-media $(op_approval_args activate-read-only-early) --execute
  op_check op_neg_no_household 2 'refused \(household_limit\)' 1
  [ "$(op_state)" = "$(cat "$RUN/opwork/state.nohh")" ]
}
OP_H1=d0000000-0000-4000-8000-000000000001   # a household of the repository's own fictional V1 fixture, seeded by the base smoke
op_exec_invite() {
  op_tty op_dry_invite none "$(op_answers op_dry_invite "Household id (hidden)" "$OP_H1" 1)" invite --operator "$OP_USER" --time-zone Africa/Kinshasa
  op_check op_dry_invite 0 '"dryRun":true,"production":true' 1
  ! grep -q "$OP_H1" "$RUN/evidence/op_dry_invite.txt"
  op_subject op_dry_invite subjectSha256 >"$RUN/opwork/invite.subject"
  op_env_ok invite invite invite.subject null 0 0
  op_tty op_exec_invite lab "$(op_answers op_exec_invite "Household id (hidden)" "$OP_H1" 1 "$(op_confirm invite)" "invite $OP_DB" 0)" \
    invite --operator "$OP_USER" --time-zone Africa/Kinshasa --database "$OP_DB" $(op_approval_args invite) --execute
  op_check op_exec_invite 0 '"action":"invite","production":true,"status":"invited"' 2
  op_sql_true "select (select count(*) from teka_v2_release.pilot_household where household_id = '$OP_H1' and revoked_at is null) = 1" "household admitted"
  op_toggles_are closed
}
op_exec_switch() { # op_exec_switch STATE NAME : read-only, then on; each with its own signed envelope naming the exact recorded manifest set
  local state=$1 m; m=$(cat "$RUN/opwork/manifest-a.txt")
  op_activate_dry "$state"
  op_env_ok "activate-$state" activate "activate-$state.subject" "[\"$m\"]" 0 0
  op_tty "op_exec_$2" lab "$(op_answers "op_exec_$2" "$(op_confirm switches)" "switches $OP_DB" 0)" $(op_activate_args "$state")
  op_check "op_exec_$2" 0 "\"action\":\"switches\",\"production\":true,\"state\":\"$state\".*\"changed\":true" 1
  op_toggles_are "$state"
}
op_exec_read_only() { op_exec_switch read-only read_only; }
op_exec_on() { op_exec_switch on on; }
op_exec_revoke() { # no envelope (revocation only removes access); typed id (hidden) and typed confirmation
  op_tty op_exec_revoke lab "$(op_answers op_exec_revoke "Household id (hidden)" "$OP_H1" 1 "$(op_confirm revoke)" "revoke $OP_DB" 0)" revoke --operator "$OP_USER" --database "$OP_DB" --execute
  op_check op_exec_revoke 0 '"action":"revoke","production":true,"status":"revoked"' 2
  op_sql_true "select (select count(*) from teka_v2_release.pilot_household where household_id = '$OP_H1' and revoked_at is not null) = 1 and (select count(*) from teka_v2_release.pilot_household where revoked_at is null) = 0" "household revoked"
  op_toggles_are on
}
op_exec_off_immediate() { op_exec_off op_exec_off_immediate; }
op_exec_off_final() {
  op_exec_off op_exec_off_final
  # History survives closing: approvals, editions and events are all still stored.
  op_sql_true "select (select count(*) from teka_v2_pilot.lesson_edition) = 2 and (select count(*) from teka_v2_release.edition_approval) = 2 and (select count(*) from teka_v2_release.pilot_household) = 1" "history retained after closing"
}

# ------------------------------------------------------------------------------------------------ closing checks
op_least_privilege() { # the runtime role can neither write the release tables nor become the migrator; plus the standing TLS / sealed-class facts
  op_sql_true "select not pg_has_role('teka_app', 'teka_migrator', 'member') and (select count(*) from pg_class k join pg_namespace n on n.oid = k.relnamespace where n.nspname = 'teka_v2_release' and k.relkind = 'r'
    and (has_any_column_privilege('teka_app', k.oid, 'INSERT') or has_any_column_privilege('teka_app', k.oid, 'UPDATE') or has_table_privilege('teka_app', k.oid, 'DELETE') or has_table_privilege('teka_app', k.oid, 'TRUNCATE'))) = 0" "teka_app has no write path to the release tables"
  rb_app_facts
}
op_no_leftovers() { [ "$(docker ps -aq --filter "label=$RB_LABEL" --filter "name=^$RBP-op" | wc -l | tr -d ' ')" = 0 ]; }

# ------------------------------------------------------------------------------------------------ B2: operational rollback
# Closure 2026-12-06. State on entry: the web is the exact V1 image (the smoke's rollback), the database is at 0026 with the
# operator's V2 rows, V2 switched off. Database tooling keeps the NEWER, schema-compatible production migrator (the exact
# V1 migrator refuses the extra V2 schemas; that image is not in the archive, so its refusal is not re-executed here).
B2_CAND_REF="${TEKA_RH_CANDIDATE_WEB_IMAGE:-teka-p05c-web:local}"   # Phase 06: the candidate-built web image may be named
b2_v1_serving() { docker inspect -f '{{.Image}}' "$RB_WEB" | grep -qx "$V1_ID" && rb_ready_private; }
b2_backup() { # encrypted custom-format dump of the rolled-back database, ciphertext digest recorded (no plaintext file)
  local b="$RUN/backups/b2"; mkdir -p "$b" "$RUN/keys"; chmod 700 "$RUN/keys"
  rm -f "$RUN/keys/b2.agekey"; age-keygen -o "$RUN/keys/b2.agekey" 2>/dev/null; chmod 600 "$RUN/keys/b2.agekey"
  rbpg pg_dump -U postgres -Fc -C -d "$RB_DB" | age -r "$(age-keygen -y "$RUN/keys/b2.agekey")" -o "$b/db.dump.age"
  [ -s "$b/db.dump.age" ] && shasum -a 256 "$b/db.dump.age" | cut -d' ' -f1 >"$b/db.dump.age.sha256"
}
b2_verify_backup() { # digest unchanged, decrypts, lists, holds both the V1 and the V2 schemas and the journal; a wrong key fails
  local b="$RUN/backups/b2"
  [ "$(shasum -a 256 "$b/db.dump.age" | cut -d' ' -f1)" = "$(cat "$b/db.dump.age.sha256")" ]
  age -d -i "$RUN/keys/b2.agekey" "$b/db.dump.age" | rbpg pg_restore --list >"$b/db.list"
  grep -q ' SCHEMA - teka_v2 ' "$b/db.list" && grep -q ' SCHEMA - public ' "$b/db.list" && grep -q 'TABLE DATA drizzle __drizzle_migrations ' "$b/db.list"
  rm -f "$RUN/keys/b2-wrong.agekey"; age-keygen -o "$RUN/keys/b2-wrong.agekey" 2>/dev/null
  if age -d -i "$RUN/keys/b2-wrong.agekey" "$b/db.dump.age" >/dev/null 2>&1; then echo "a wrong key decrypted the backup"; return 1; fi
  echo "backup ok: $(wc -l <"$b/db.list" | tr -d ' ') archive entries, teka_v2 + public + journal present, wrong key refused"
}
b2_migrate_noop() { # the newer migrator with the recorded backup reference applies nothing (forward-only, already at the pinned TEKA_RB_EXPECT_FINAL_TAG; the "0026" labels of B2 assume a 0026 tree, see run.sh expect_final_tag)
  local out; out=$(prodops_migrate --backup-sha256="$(cat "$RUN/backups/b2/db.dump.age.sha256")" 2>&1) || { echo "$out" | tail -3; return 1; }
  echo "$out" | tail -1; echo "$out" | grep -q 'migrate ok: applied 0,'
}
b2_forward_deploy() { # forward again: the candidate web image on the same database, closed V2 default, readiness 200
  local cand; cand=$(dk image inspect --format '{{.Id}}' "$B2_CAND_REF") || { echo "candidate web image $B2_CAND_REF missing locally"; return 1; }
  V1_ID=$cand rb_web_up || return 1
  docker inspect -f '{{.Image}}' "$RB_WEB" | grep -qx "$cand" || { echo "the running container is not the candidate"; return 1; }
  rb_ready_private || return 1
  if docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$RB_WEB" | grep -q '^TEKA_V2_RELEASE'; then echo "V2 settings present after forward deploy"; return 1; fi
  echo "forward deploy ok: candidate $cand ready, no V2 settings"
}
# ---- Phase 06 additions (rehearsal at 0027). Each is a deterministic check on the same rig, recorded as its own step.
# b2_head_is_expected: the database head (journal) is exactly TEKA_RB_EXPECT_FINAL_TAG of THIS tree (its `when` and the sha256 of its file).
b2_head_is_expected() { # b2_head_is_expected JOURNAL_JSON
  local t; t=$(expect_final_tag) || { echo "$t"; return 1; }
  python3 -I - "$REPO/src/server/db/migrations" "$1" "$t" <<'PY2'
import hashlib, json, os, sys
folder, jpath, tag = sys.argv[1:4]
entries = json.load(open(os.path.join(folder, "meta", "_journal.json")))["entries"]
applied = json.load(open(jpath))
want = [e for e in entries if e["tag"] == tag]
assert len(want) == 1 and entries[-1]["tag"] == tag, "tree journal does not end at the expected tag"
h = hashlib.sha256(open(os.path.join(folder, tag + ".sql"), "rb").read()).hexdigest()
head = max(applied, key=lambda r: int(r["createdAt"]))
ok = int(head["createdAt"]) == int(want[0]["when"]) and head["hash"] == h and len(applied) == len(entries)
print(json.dumps({"ok": ok, "expectedTag": tag, "fileSha256": h, "headCreatedAt": head["createdAt"], "applied": len(applied), "treeEntries": len(entries)}))
sys.exit(0 if ok else 1)
PY2
}
# b2_refused NAME EXPECT_REGEX cli...: the migrator must exit non-zero with the expected refusal, and change nothing (journal identical).
b2_refused() {
  local name=$1 rx=$2 out rc=0; shift 2
  rb_journal "$RUN/opwork/j.$name.before"
  out=$("$@" 2>&1) || rc=$?
  printf '%s\n' "$out" >"$RUN/evidence/$name.txt"
  rb_journal "$RUN/opwork/j.$name.after"
  [ "$rc" != 0 ] || { echo "not refused (exit 0)"; return 1; }
  printf '%s\n' "$out" | grep -Eq "$rx" || { echo "refusal text not found: $rx"; printf '%s\n' "$out" | tail -3; return 1; }
  $EV list-equal "$RUN/opwork/j.$name.before" "$RUN/opwork/j.$name.after"
  echo "refused as expected (exit $rc): $(printf '%s\n' "$out" | grep -E "$rx" | head -1 | cut -c1-200)"
}
b2_wrong_tag() { # a migrate pinned to an earlier tag than the tree's journal end is refused before any change
  local t; t=$(expect_final_tag) || return 1
  [ "$t" != 0026_v2_release ] || { echo "the expected tag is 0026_v2_release: wrong-tag probe needs another tag"; return 1; }
  b2_refused b2_migrate_wrong_tag 'refused: target_mismatch' prodops migrate --backup-sha256="$(cat "$RUN/backups/b2/db.dump.age.sha256")" --expect-final-tag 0026_v2_release
}
b2_wrong_tag_later() { # a pin to a LATER (non-existent) tag than the tree's journal end is refused too
  b2_refused b2_migrate_later_tag 'refused: target_mismatch' prodops migrate --backup-sha256="$(cat "$RUN/backups/b2/db.dump.age.sha256")" --expect-final-tag 9999_not_in_this_tree
}
# The owner-reviewed escape hatch: with the digest of the most recent NON-pinned applied row changed (0029 at a 0031 head),
# --accept-changed-applied must list EXACTLY that tag. A wrong list is refused (digest_mismatch naming that tag); the exact list
# is accepted (nothing pending: applied 0). The original digest is put back afterwards (always).
# Phase 07-D.1: journal rows the production DB tools PIN by identity (scripts/db/production/production-db.ts): created_at ->
# the target issue a changed hash raises. A changed pinned row is refused by the TARGET check (before any digest
# comparison) and can never be accepted by --accept-changed-applied. A later pinned migration adds its line here.
declare -A B2_PINNED=(
  [1797400000000]="migration journal records 0030 with an unreviewed hash; teka_superadmin is present but the journal does not record the reviewed 0030"
  [1797500000000]="migration journal records 0031 with an unreviewed hash; teka_v2_pilot.attempt_not_assessed is present but the journal does not record the reviewed 0031"
  # Phase 09-A: 0032_v2_pilot_programme (APP stream, V2_PILOT_PROGRAMME_MIGRATION); used only when this tree records it.
  [1797600000000]="migration journal records 0032 with an unreviewed hash; teka_v2_release.pilot_programme is present but the journal does not record the reviewed 0032"
)
# Extra issue when a pinned row is changed while a LATER pinned migration is recorded on top of it (0031 needs the reviewed 0030).
declare -A B2_PINNED_ABOVE=( [1797400000000]="the journal records 0031 without the reviewed 0030"
                              [1797500000000]="the journal records 0032 without the reviewed 0031" )
# b2_digest_rx TAG: the migrator's full refusal line for exactly one changed applied row TAG.
b2_digest_rx() { printf '^\\[production-db\\] refused: digest_mismatch: applied file\\(s\\) changed since they were applied: %s; review the change, then list exactly these tags in --accept-changed-applied; nothing was changed$' "$1"; }
# b2_tag_at CREATED_AT: the tag of that journal entry in this tree.
b2_tag_at() { python3 -I -c 'import json,sys;print([e["tag"] for e in json.load(open(sys.argv[1]))["entries"] if e["when"] == int(sys.argv[2])][0])' "$REPO/src/server/db/migrations/meta/_journal.json" "$1"; }
# b2_back_of_unpinned: how many rows back (1 = head) the most recent NON-pinned applied row is.
b2_back_of_unpinned() {
  python3 -I -c 'import json,sys
e=json.load(open(sys.argv[1]))["entries"]; pins={int(x) for x in sys.argv[2].split()}
print([len(e) - k for k in range(len(e) - 1, 0, -1) if e[k]["when"] not in pins][0])' "$REPO/src/server/db/migrations/meta/_journal.json" "$(printf '%s ' "${!B2_PINNED[@]}")"
}
b2_head_created_at() { rbsql -c "select max(created_at) from drizzle.__drizzle_migrations"; }
b2_accept_changed() {
  local id orig rc=0 out bk; bk=$(cat "$RUN/backups/b2/db.dump.age.sha256")
  # The most recent applied migration that is NOT pinned (07-D.1: at a 0031 head the second-to-last row, 0030, is pinned).
  local pins; pins=$(printf '%s ' "${!B2_PINNED[@]}")
  local pick; pick=$(python3 -I -c 'import json,sys
e=json.load(open(sys.argv[1]))["entries"]; pins={int(x) for x in sys.argv[2].split()}
i=[k for k in range(len(e) - 2, 0, -1) if e[k]["when"] not in pins][0]
print(e[i]["when"], e[i]["tag"], e[i - 1]["tag"])' "$REPO/src/server/db/migrations/meta/_journal.json" "$pins") || return 1
  local at tag wrong; read -r at tag wrong <<<"$pick"
  id=$(rbsql -c "select id from drizzle.__drizzle_migrations where created_at = $at")
  orig=$(rbsql -c "select hash from drizzle.__drizzle_migrations where id = $id")
  echo "changed applied row: $tag (created_at $at); wrong accept list: $wrong"
  rb_journal "$RUN/opwork/j.accept.orig"
  rbsql -c "update drizzle.__drizzle_migrations set hash = repeat('0', 64) where id = $id" >/dev/null
  { b2_refused b2_accept_wrong_list "$(b2_digest_rx "$tag")" prodops_migrate --backup-sha256="$bk" "--accept-changed-applied=$wrong" &&
    out=$(prodops_migrate --backup-sha256="$bk" "--accept-changed-applied=$tag" 2>&1) &&
    printf '%s\n' "$out" >"$RUN/evidence/b2_accept_exact_list.txt" &&
    printf '%s\n' "$out" | grep -q "accepted by --accept-changed-applied: $tag" &&
    printf '%s\n' "$out" | grep -q 'migrate ok: applied 0,'; } || rc=1
  rbsql -c "update drizzle.__drizzle_migrations set hash = '$orig' where id = $id" >/dev/null
  rb_journal "$RUN/opwork/j.accept.restored"
  $EV list-equal "$RUN/opwork/j.accept.orig" "$RUN/opwork/j.accept.restored" || { echo "journal not restored"; return 1; }
  [ "$rc" = 0 ] && echo "wrong list ($wrong) refused; exact list ($tag) accepted, applied 0; digest restored"
}
# b2_tamper INDEX NAME: replace the recorded digest of one applied migration (journal row by application order, 1-based from the end), run
# the pinned migrate, expect digest_mismatch, then put the digest back (always) and require the journal to be identical to before.
b2_tamper() { # b2_tamper BACK NAME [extra migrate args...]
  local back=$1 name=$2 id orig at rx rc=0; shift 2
  id=$(rbsql -c "select id from drizzle.__drizzle_migrations order by id desc offset $((back - 1)) limit 1")
  orig=$(rbsql -c "select hash from drizzle.__drizzle_migrations where id = $id")
  at=$(rbsql -c "select created_at from drizzle.__drizzle_migrations where id = $id")
  [[ "$orig" =~ ^[0-9a-f]{64}$ ]] || { echo "no journal row $back"; return 1; }
  # Phase 07-D (r4, review MINOR-1): a changed 0030 row is refused EARLIER, by the target check (teka_superadmin is tied
  # to the reviewed 0030 journal row), before the migrator compares applied digests. Its refusal is matched as the whole
  # line, issues and order exact; any other changed row must still give the migrator's digest_mismatch.
  if [ -n "${B2_PINNED[$at]:-}" ]; then
    # Phase 07-D.1: the pinned rows' issues (B2_PINNED), plus the issue of a later pinned row recorded on top of it.
    local msg="${B2_PINNED[$at]}"
    [ -n "${B2_PINNED_ABOVE[$at]:-}" ] && [ "$(b2_head_created_at)" != "$at" ] && msg="$msg; ${B2_PINNED_ABOVE[$at]}"
    rx="^\\[production-db\\] refused: target_refused: $(printf '%s' "$msg" | sed 's/[.[\*^$()+?{|]/\\&/g')\$"
  else
    rx=$(b2_digest_rx "$(b2_tag_at "$at")")
  fi
  rb_journal "$RUN/opwork/j.$name.orig"
  rbsql -c "update drizzle.__drizzle_migrations set hash = repeat('0', 64) where id = $id" >/dev/null
  echo "changed row: $(b2_tag_at "$at") (back $back); extra args: $*"
  b2_refused "$name" "$rx" prodops_migrate --backup-sha256="$(cat "$RUN/backups/b2/db.dump.age.sha256")" "$@" || rc=$?
  rbsql -c "update drizzle.__drizzle_migrations set hash = '$orig' where id = $id" >/dev/null
  rb_journal "$RUN/opwork/j.$name.restored"
  $EV list-equal "$RUN/opwork/j.$name.orig" "$RUN/opwork/j.$name.restored" || { echo "journal not restored"; return 1; }
  return $rc
}
B2_RESTORE_DB=teka_p06c_restore
b2_on_copy() { RB_SQLDB=$B2_RESTORE_DB "$@"; b2_read_db_is "$2" "$B2_RESTORE_DB"; }   # b2_on_copy rb_fingerprint|rb_journal FILE: the same reader on the restored copy
# Review R-3: the sidecar FILE.db written by rb_fingerprint / rb_journal names the database actually read; it must be the expected one.
b2_read_db_is() { local d; d=$(cut -d'|' -f1 "$1.db"); [ "$d" = "$2" ] || { echo "$1 was read from '$d', not $2"; return 1; }; echo "$(basename "$1") read from $(cat "$1.db")"; }
b2_on_prod() { "$@"; b2_read_db_is "$2" "$RB_DB"; }
# Phase 07-D (r1 finding): the copy database is OWNED BY teka_migrator, as the owner's restore tool creates it
# (deploy/ovh/backup/teka_restore_rehearsal.py: CREATE DATABASE … OWNER teka_migrator) and as production is provisioned.
# Owned by postgres, the public schema (owner pg_database_owner) gave teka_migrator no access there, and the 0029 down
# script (which names public.* objects) failed with an error instead of its own guard message.
b2_restore_fresh() { # the encrypted B2 dump restored into a NEW database of the same cluster (owners kept); a wrong key was already refused
  rbpg psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres -c "create database $B2_RESTORE_DB owner teka_migrator template template0 encoding 'UTF8'" </dev/null
  age -d -i "$RUN/keys/b2.agekey" "$RUN/backups/b2/db.dump.age" | rbpg pg_restore -U postgres -d "$B2_RESTORE_DB" --exit-on-error
}
# The reviewed emergency down script of 0027, on the RESTORED COPY only (never on the rig's teka_production), as teka_migrator:
# it must apply in one transaction, leave the 0026 constraint and a 27-entry journal, and change no row.
b2_down_0027_copy() {
  rbpg sh -c 'cat >/tmp/rollback-0027.sql' <"$REPO/docs/v2-phase06/rollback-0027.sql"
  rbpg psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$B2_RESTORE_DB" -c "set role teka_migrator" -f /tmp/rollback-0027.sql </dev/null
  # Review R-9: every object 0027 adds is gone (both triggers, all three functions), the 0026 constraint and table comment are
  # back, the journal is one shorter and its head is 0026; rows are compared separately (b2_down_0027_kept_all_rows).
  local r want
  r=$(RB_SQLDB=$B2_RESTORE_DB rbsql -c "select json_build_object(
      'db', current_database(),
      'journal', (select count(*) from drizzle.__drizzle_migrations),
      'headCreatedAt', (select max(created_at) from drizzle.__drizzle_migrations)::text,
      'constraint0026', (select count(*) from pg_constraint where conrelid = 'teka_v2_pilot.lesson_edition'::regclass and conname = 'lesson_edition_pilot_window'),
      'triggers0027', (select count(*) from pg_trigger where not tgisinternal and tgname in ('lesson_edition_learning_day', 'daily_assignment_learning_day')),
      'functions0027', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where (n.nspname, p.proname) in (('teka_v2', 'calendar_day_refusal'), ('teka_v2', 'assignment_learning_day'), ('teka_v2_pilot', 'edition_learning_day'))),
      'tableComment', obj_description('teka_v2_pilot.lesson_edition'::regclass, 'pg_class'))")
  echo "$r" >"$RUN/evidence/b2-down-0027-catalog.json"
  want=$(python3 -I -c 'import json,sys;e=json.load(open(sys.argv[1]))["entries"];print(len(e)-1, e[-2]["when"])' "$REPO/src/server/db/migrations/meta/_journal.json")
  python3 -I - "$r" "$want" "$B2_RESTORE_DB" <<'PY2'
import json, sys
r = json.loads(sys.argv[1]); n, head = sys.argv[2].split(); db = sys.argv[3]
ok = (r["db"] == db and r["journal"] == int(n) and r["headCreatedAt"] == head and r["constraint0026"] == 1 and r["triggers0027"] == 0 and r["functions0027"] == 0
      and isinstance(r["tableComment"], str) and "September date" in r["tableComment"])
print(json.dumps({"ok": ok, **r}))
sys.exit(0 if ok else 1)
PY2
}
# Phase 07-C: the reviewed emergency down script of 0028 (docs/v2-phase07b1/enrollment/rollback-0028.sql) on the RESTORED COPY
# only, as teka_migrator: one transaction; edition_resumable and the fixture history policy gone; 0027 objects kept; journal one
# shorter with head = 0027; no row changed (compared separately).
b2_down_0028_copy() {
  rbpg sh -c 'cat >/tmp/rollback-0028.sql' <"$REPO/docs/v2-phase07b1/enrollment/rollback-0028.sql"
  rbpg psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$B2_RESTORE_DB" -c "set role teka_migrator" -f /tmp/rollback-0028.sql </dev/null
  local r want
  r=$(RB_SQLDB=$B2_RESTORE_DB rbsql -c "select json_build_object(
      'db', current_database(),
      'journal', (select count(*) from drizzle.__drizzle_migrations),
      'headCreatedAt', (select max(created_at) from drizzle.__drizzle_migrations)::text,
      'function0028', to_regprocedure('teka_v2_pilot.edition_resumable(uuid)') is not null,
      'policy0028', (select count(*) from pg_policies where schemaname = 'teka_v2_pilot' and policyname = 'lesson_edition_family_history'),
      'triggers0027', (select count(*) from pg_trigger where not tgisinternal and tgname in ('lesson_edition_learning_day', 'daily_assignment_learning_day')),
      'functions0027', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where (n.nspname, p.proname) in (('teka_v2', 'calendar_day_refusal'), ('teka_v2', 'assignment_learning_day'), ('teka_v2_pilot', 'edition_learning_day'))))")
  echo "$r" >"$RUN/evidence/b2-down-0028-catalog.json"
  want=$(python3 -I -c 'import json,sys;e=json.load(open(sys.argv[1]))["entries"];print(len(e)-1, e[-2]["when"])' "$REPO/src/server/db/migrations/meta/_journal.json")
  python3 -I - "$r" "$want" "$B2_RESTORE_DB" <<'PY2'
import json, sys
r = json.loads(sys.argv[1]); n, head = sys.argv[2].split(); db = sys.argv[3]
ok = (r["db"] == db and r["journal"] == int(n) and r["headCreatedAt"] == head and r["function0028"] is False and r["policy0028"] == 0
      and r["triggers0027"] == 2 and r["functions0027"] == 3)
print(json.dumps({"ok": ok, **r}))
sys.exit(0 if ok else 1)
PY2
}
# Phase 07-D: the down CHAIN of a 0030 head on the RESTORED COPY only (never on the rig's teka_production), as teka_migrator.
# b2_copy_down_refused SCRIPT: refused because the copy is not exactly at the script's tag (out of order, or a second run).
b2_copy_down_refused() {
  local out rc=0 f; f=/tmp/p07d-$(basename "$1")
  rbpg sh -c "cat >$f" <"$REPO/$1"
  out=$(rbpg psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$B2_RESTORE_DB" -c "set role teka_migrator" -f "$f" </dev/null 2>&1) || rc=$?
  echo "exit $rc"; printf '%s\n' "$out" | grep -E '^(ERROR|FATAL|psql)' | head -3
  [ "$rc" != 0 ] && printf '%s' "$out" | grep -q 'not exactly at migration'
}
# b2_copy_down SCRIPT K: the script; then the journal holds the first N-K entries (head = the (K+1)-th from the end), and the
# objects of the removed tag are gone while those of the earlier tags stay (0030: schema + its teka_v2 policy; 0029: the step-up
# trigger + function and the four teka_admin_* functions; 0028: edition_resumable + the history policy; 0027 objects kept).
b2_copy_down() {
  local f; f=/tmp/p07d-$(basename "$1")
  rbpg sh -c "cat >$f" <"$REPO/$1"
  rbpg psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$B2_RESTORE_DB" -c "set role teka_migrator" -f "$f" </dev/null
  local r want
  r=$(RB_SQLDB=$B2_RESTORE_DB rbsql -c "select json_build_object(
      'db', current_database(),
      'journal', (select count(*) from drizzle.__drizzle_migrations),
      'headCreatedAt', (select max(created_at) from drizzle.__drizzle_migrations)::text,
      'schema0030', to_regnamespace('teka_superadmin') is not null,
      'policy0030', (select count(*) from pg_policies where schemaname = 'teka_v2' and policyname = 'child_grade_enrollment_superadmin_aggregate'),
      'trigger0029', (select count(*) from pg_trigger where not tgisinternal and tgname = 'edition_event_step_up'),
      'function0029', to_regprocedure('teka_v2_pilot.edition_event_step_up()') is not null,
      'admin0029', (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'teka\\_admin\\_%'),
      'function0028', to_regprocedure('teka_v2_pilot.edition_resumable(uuid)') is not null,
      'policy0028', (select count(*) from pg_policies where schemaname = 'teka_v2_pilot' and policyname = 'lesson_edition_family_history'),
      'triggers0027', (select count(*) from pg_trigger where not tgisinternal and tgname in ('lesson_edition_learning_day', 'daily_assignment_learning_day')),
      'table0031', to_regclass('teka_v2_pilot.attempt_not_assessed') is not null,
      'function0031', to_regprocedure('teka_v2_pilot.rollback_compat_counts()') is not null,
      'table0032', to_regclass('teka_v2_release.pilot_programme') is not null)")
  echo "$r" >"$RUN/evidence/b2-down-$(basename "$1" .sql)-catalog.json"
  want=$(python3 -I -c 'import json,sys;e=json.load(open(sys.argv[1]))["entries"];k=int(sys.argv[2]);print(len(e)-k, e[-k-1]["when"], e[-k]["tag"][:4])' "$REPO/src/server/db/migrations/meta/_journal.json" "$2")
  python3 -I - "$r" "$want" "$B2_RESTORE_DB" "$REPO/src/server/db/migrations/meta/_journal.json" <<'PY2'
import json, sys
r = json.loads(sys.argv[1]); n, head, removed = sys.argv[2].split(); db = sys.argv[3]; removed = int(removed)
# Present iff the object's migration is still recorded (its number is below the removed one).
has0032 = any(e["tag"].startswith("0032_") for e in json.load(open(sys.argv[4]))["entries"])
want = {"table0032": has0032 and removed > 32, "table0031": removed > 31, "function0031": removed > 31, "schema0030": removed > 30, "policy0030": int(removed > 30), "trigger0029": int(removed > 29), "function0029": removed > 29,
        "admin0029": 4 if removed > 29 else 0, "function0028": removed > 28, "policy0028": int(removed > 28), "triggers0027": 2 if removed > 27 else 0}
bad = {k: [r[k], v] for k, v in want.items() if r[k] != v}
ok = r["db"] == db and r["journal"] == int(n) and r["headCreatedAt"] == head and not bad
print(json.dumps({"ok": ok, "removed": removed, "mismatch": bad, **r}))
sys.exit(0 if ok else 1)
PY2
}
# Phase 07-D (backup-tool continuity after the application rollback): the DB-backup format of the production job (plain
# pg_dump of teka_production as postgres, zstd, age) of the database at the new head, restored by the owner's
# deploy/ovh/backup/teka_restore_rehearsal.py (REAL age + zstd, its own disposable offline container): the restored copy must
# read the seal `closed`, hold the canonical_production binding of this rig's cluster, and the plain-dump scanner must accept
# every line of a dump that holds the 0029 / 0030 objects. Throw-away identity (the B2 key); no secret in the evidence.
b2_owner_restore_tool() {
  local d="$RUN/backups/b2-plain" ts key sysid sha
  mkdir -p "$d"; chmod 700 "$d"
  ts=$(date -u +%Y%m%dT%H%M%SZ); key="postgresql/teka_production/teka_production_$ts.sql.zst.age"
  rbpg pg_dump -U postgres --no-password --lock-wait-timeout=30s --dbname="$RB_DB" --format=plain </dev/null | zstd -q -c | age -r "$(age-keygen -y "$RUN/keys/b2.agekey")" -o "$d/plain.sql.zst.age"
  sha=$(shasum -a 256 "$d/plain.sql.zst.age" | cut -d' ' -f1)
  sysid=$(RB_SQLDB=postgres rbsql -c "select system_identifier from pg_control_system()")
  rm -f "$RUN/evidence/b2-owner-restore.json"
  local rc=0
  env -u DOCKER_HOST -u DOCKER_CONTEXT python3 -I "$REPO/deploy/ovh/backup/teka_restore_rehearsal.py" --encrypted "$d/plain.sql.zst.age" --key "$key" \
    --expected-sha256 "$sha" --expected-system-identifier "$sysid" --identity "$RUN/keys/b2.agekey" --target-db teka_restore_check_p07d \
    --evidence-out "$RUN/evidence/b2-owner-restore.json" >/dev/null || rc=$?
  python3 -I -c 'import json,sys;e=json.load(open(sys.argv[1]));print(json.dumps({k:e.get(k) for k in ("result","dump_format","decryption","decompression","restore","problems","refused","cleanup","rehearsal_server_version_num")}));r=e.get("restored") or {};print(json.dumps({"purpose_class":r.get("purpose_class"),"migrations":r.get("migrations"),"latest_migration":r.get("latest_migration")}))' "$RUN/evidence/b2-owner-restore.json" || return 1
  [ "$rc" = 0 ] && grep -q '"result": "PASS"' "$RUN/evidence/b2-owner-restore.json"
}
# ---- Phase 07-D.1 (TD-33): the full catalog (catalog.sql / catalog.py, as run.sh) on the B2 rig.
# b2_catalog FILE DB: the catalog of DB on this rig (the copy or the rig's own database), read as postgres.
b2_catalog() {
  rbpg psql -X -q -t -A -v ON_ERROR_STOP=1 -U postgres -d "$2" <"$HERE/catalog.sql" >"$1" || { echo "catalog query failed on $2"; return 1; }
  python3 -I "$HERE/catalog.py" counts "$1"
}
# b2_ref_step NAME REF ACTUAL: ACTUAL equal to the `run` rig's catalog REF (cat-migrated, cat-step-NNNN) of the SAME candidate
# tree (TEKA_RH_CATALOG_REF_DIR = that rig's evidence directory; candidate.sh sets it). Without it: NOT_EXECUTED, never a pass.
b2_ref_step() {
  local ref="${TEKA_RH_CATALOG_REF_DIR:-}/$2.json"
  if [ -n "${TEKA_RH_CATALOG_REF_DIR:-}" ] && [ -f "$ref" ]; then step "$1" catalog_equal "$ref" "$3"
  else skip "$1" NOT_EXECUTED "no run-rig catalog reference $2 (TEKA_RH_CATALOG_REF_DIR unset or file missing)"; fi
}
# b2_down_chain: the reviewed down scripts, head first: TEKA_RH_DOWN_CHAIN when set (a later migration adds its script there),
# else the 07-D default chain for a 0030 head.
b2_down_chain() {
  if [ -n "${TEKA_RH_DOWN_CHAIN:-}" ]; then echo "$TEKA_RH_DOWN_CHAIN"
  else echo "docs/v2-phase07c/superadmin/rollback-0030.sql docs/v2-phase07c/security/rollback-0029.sql docs/v2-phase07b1/enrollment/rollback-0028.sql"; fi
}
# Down scripts that DROP data by design, with the fictional seed row that proves the rehearsal flags it: "TAG PREFIX SEED_SQL".
# rollback-0030.sql drops schema teka_superadmin with its review records (its header: export them first); it does not refuse.
B2_DROPS_BY_DESIGN=(
  "0030|teka_superadmin.|insert into teka_superadmin.media_review_event (recorded_at, media_id, media_version, sha256, review_decision, rights_status, note, actor_user_id, step_up_id, request_id) values (now(), 'MED2-P07D1-SEED', 1, repeat('a', 64), 'in_review', 'unknown', 'rehearsal seed (fictional)', gen_random_uuid(), gen_random_uuid(), 'p07d1-seed')"
)
B2_SEEDED_DB=teka_p07d1_seeded
# b2_nonempty_drop SCRIPT_INDEX TAG PREFIX SEED: on ANOTHER restored copy of the B2 dump, the chain's scripts before SCRIPT_INDEX
# (to reach TAG), one seeded row under PREFIX, then the TAG script. Expected (documented): the script completes (exit 0) and
# drops the row with its schema; the rehearsal's dropped-relations check (evidence.py fp-equal-except) must FAIL and name the
# seeded relation as rowsLost, with no other relation changed. A pass of that check here would mean the guard misses data loss.
b2_nonempty_drop() {
  local idx=$1 tag=$2 prefix=$3 seed=$4 j f out rc=0 ev="$RUN/evidence/b2-seeded-$2"
  local -a chain; read -r -a chain <<<"$(b2_down_chain)"
  rbpg psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres -c "drop database if exists $B2_SEEDED_DB" -c "create database $B2_SEEDED_DB owner teka_migrator template template0 encoding 'UTF8'" </dev/null || return 1
  age -d -i "$RUN/keys/b2.agekey" "$RUN/backups/b2/db.dump.age" | rbpg pg_restore -U postgres -d "$B2_SEEDED_DB" --exit-on-error || return 1
  for ((j = 0; j < idx; j++)); do
    f=/tmp/p07d1-seed-$(basename "${chain[$j]}"); rbpg sh -c "cat >$f" <"$REPO/${chain[$j]}"
    rbpg psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$B2_SEEDED_DB" -c "set role teka_migrator" -f "$f" </dev/null || { echo "chain script ${chain[$j]} failed"; return 1; }
  done
  rbpg psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$B2_SEEDED_DB" -c "$seed" </dev/null || { echo "seed failed"; return 1; }
  RB_SQLDB=$B2_SEEDED_DB rb_fingerprint "$ev-before.json"; b2_read_db_is "$ev-before.json" "$B2_SEEDED_DB" || return 1
  python3 -I -c 'import json,sys;d=json.load(open(sys.argv[1]));r={k:v["rows"] for k,v in d.items() if k.startswith(sys.argv[2])};print("seeded:",r);sys.exit(0 if any(r.values()) else 1)' "$ev-before.json" "$prefix" || return 1
  f=/tmp/p07d1-seed-$(basename "${chain[$idx]}"); rbpg sh -c "cat >$f" <"$REPO/${chain[$idx]}"
  out=$(rbpg psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$B2_SEEDED_DB" -c "set role teka_migrator" -f "$f" </dev/null 2>&1) || rc=$?
  echo "down script ${chain[$idx]} on the seeded copy: exit $rc (documented: completes, drops the records)"; [ "$rc" = 0 ] || { printf '%s\n' "$out" | tail -3; return 1; }
  RB_SQLDB=$B2_SEEDED_DB rb_fingerprint "$ev-after.json"; b2_read_db_is "$ev-after.json" "$B2_SEEDED_DB" || return 1
  rc=0; out=$($EV fp-equal-except "$ev-before.json" "$ev-after.json" "$prefix") || rc=$?
  echo "$out"
  [ "$rc" != 0 ] || { echo "the dropped-relations check PASSED although a seeded row was dropped"; return 1; }
  python3 -I -c 'import json,sys;d=json.loads(sys.argv[1]);p=sys.argv[2];lost=d["rowsLost"];ok=bool(lost) and all(k.startswith(p) for k in lost) and not d["differing"] and not d["stillPresent"];print("flagged rowsLost", lost, "ok", ok);sys.exit(0 if ok else 1)' "$out" "$prefix"
}
# Down scripts that must REFUSE while records exist: "TAG|EXPECTED_MESSAGE|SEED_SQL". The 0031 seed is inserted as postgres
# with session_replication_role = replica (no user or foreign-key triggers fire, in this session only, on a disposable copy):
# it does NOT exercise 0031's insert guard (covered by the integration tests), only the down script's refusal.
B2_REFUSES_WITH_ROWS=(
  "0031|not-assessed learning records exist|set session_replication_role = replica; insert into teka_v2_pilot.attempt_not_assessed (attempt_id, household_id, child_id, activity_index, activity_key, sequence, revision, reason, recorded_by_user_id) values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 0, 'p07d1-seed', 1, 2, 'audio_unavailable', gen_random_uuid())"
)
# b2_refuses_with_rows SCRIPT_INDEX TAG MESSAGE SEED: another restored copy, the chain before SCRIPT_INDEX, the seed, then the TAG
# script must exit non-zero with MESSAGE, and change nothing (journal and fingerprint identical, the seeded row kept).
b2_refuses_with_rows() {
  local idx=$1 tag=$2 msg=$3 seed=$4 j f out rc=0 ev="$RUN/evidence/b2-refuse-$2"
  local -a chain; read -r -a chain <<<"$(b2_down_chain)"
  rbpg psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres -c "drop database if exists $B2_SEEDED_DB" -c "create database $B2_SEEDED_DB owner teka_migrator template template0 encoding 'UTF8'" </dev/null || return 1
  age -d -i "$RUN/keys/b2.agekey" "$RUN/backups/b2/db.dump.age" | rbpg pg_restore -U postgres -d "$B2_SEEDED_DB" --exit-on-error || return 1
  for ((j = 0; j < idx; j++)); do
    f=/tmp/p07d1-ref-$(basename "${chain[$j]}"); rbpg sh -c "cat >$f" <"$REPO/${chain[$j]}"
    rbpg psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$B2_SEEDED_DB" -c "set role teka_migrator" -f "$f" </dev/null || { echo "chain script ${chain[$j]} failed"; return 1; }
  done
  rbpg psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$B2_SEEDED_DB" <<<"$seed" || { echo "seed failed"; return 1; }
  RB_SQLDB=$B2_SEEDED_DB rb_fingerprint "$ev-before.json"; b2_read_db_is "$ev-before.json" "$B2_SEEDED_DB" || return 1
  RB_SQLDB=$B2_SEEDED_DB rb_journal "$ev-j-before.json"
  f=/tmp/p07d1-ref-$(basename "${chain[$idx]}"); rbpg sh -c "cat >$f" <"$REPO/${chain[$idx]}"
  out=$(rbpg psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$B2_SEEDED_DB" -c "set role teka_migrator" -f "$f" </dev/null 2>&1) || rc=$?
  echo "down script ${chain[$idx]} on the seeded copy: exit $rc"; printf '%s\n' "$out" | grep -E '^(ERROR|psql)' | head -3
  [ "$rc" != 0 ] && printf '%s' "$out" | grep -q "$msg" || { echo "expected a refusal with: $msg"; return 1; }
  RB_SQLDB=$B2_SEEDED_DB rb_fingerprint "$ev-after.json"; RB_SQLDB=$B2_SEEDED_DB rb_journal "$ev-j-after.json"
  $EV fp-equal "$ev-before.json" "$ev-after.json" && $EV list-equal "$ev-j-before.json" "$ev-j-after.json"
}
b2_seeded_cleanup() { rbpg psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres -c "drop database if exists $B2_SEEDED_DB" </dev/null && echo "$B2_SEEDED_DB dropped"; }
# b2_prior_prodops ARGS: prodops with the PREVIOUS release's operator image. Its revision label must differ from the candidate
# operator image's, and equal TEKA_RH_PRIOR_OPERATOR_REVISION when pinned (review MINOR-4: never the candidate's own tools).
b2_prior_prodops() {
  local prev cand
  prev=$(dk image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$TEKA_RH_PRIOR_OPERATOR_IMAGE") || return 1
  cand=$(dk image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$OPERATOR_IMAGE") || return 1
  echo "prior operator image $TEKA_RH_PRIOR_OPERATOR_IMAGE revision $prev; candidate $OPERATOR_IMAGE revision $cand"
  [[ "$prev" =~ ^[0-9a-f]{40}$ ]] && [ "$prev" != "$cand" ] || { echo "prior image revision missing or equal to the candidate's"; return 1; }
  [ -z "${TEKA_RH_PRIOR_OPERATOR_REVISION:-}" ] || [ "$prev" = "$TEKA_RH_PRIOR_OPERATOR_REVISION" ] || { echo "prior revision is not the pinned $TEKA_RH_PRIOR_OPERATOR_REVISION"; return 1; }
  OPERATOR_IMAGE=$TEKA_RH_PRIOR_OPERATOR_IMAGE; OPERATOR_ID=""; prodops "$@"
}
b2_stages() {
  V1_ID=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["imageId"])' "$RUN/evidence/v1.json")
  # Phase 06: the step name no longer says 0026; the database is at TEKA_RB_EXPECT_FINAL_TAG (checked by b2_db_head_is_expected_tag).
  step b2_v1_serving_on_migrated_db b2_v1_serving
  step b2_fingerprint_operator_end b2_on_prod rb_fingerprint "$RUN/evidence/b2-fp-operator-end.json"
  # The operator stage wrote nothing into the household / child relations (compared with the end of the base smoke).
  step b2_household_rows_unchanged_by_operator b2_household_equal "$RUN/evidence/fp-after.json" "$RUN/evidence/b2-fp-operator-end.json"
  # Review R-13: V1 still signs in and serves profile / household / child / history through the edge after the operator's V2 rows.
  stagejson b2_v1_edge_revisit_after_operator rb_probe revisit
  step b2_fingerprint_entry b2_on_prod rb_fingerprint "$RUN/evidence/b2-fp-entry.json"
  step b2_journal_before b2_on_prod rb_journal "$RUN/evidence/b2-j-before.json"
  stagejson b2_db_head_is_expected_tag b2_head_is_expected "$RUN/evidence/b2-j-before.json"
  step b2_newer_migrator_verify_after_rollback prodops verify
  # Phase 07-D.1: the PREVIOUS release's production DB tools (TEKA_RH_PRIOR_OPERATOR_IMAGE, e.g. the 07-D operator image) on
  # this database at the new head: `verify` must accept it (an app + tools rollback must not lose the DB tools).
  if [ -n "${TEKA_RH_PRIOR_OPERATOR_IMAGE:-}" ]; then step b2_prior_release_tools_verify_accepts_head b2_prior_prodops verify
  else skip b2_prior_release_tools_verify_accepts_head NOT_EXECUTED "TEKA_RH_PRIOR_OPERATOR_IMAGE unset"; fi
  step b2_backup_encrypted b2_backup
  step b2_backup_verified b2_verify_backup
  # Phase 07-D: the production DB-backup format restored by the owner's restore tool, with V1 serving on the new head.
  step b2_owner_restore_tool_plain_dump b2_owner_restore_tool
  step b2_newer_migrator_migrate_is_noop b2_migrate_noop
  step b2_newer_migrator_migrate_repeat_is_noop b2_migrate_noop
  step b2_migrate_wrong_tag_refused b2_wrong_tag
  step b2_migrate_later_tag_refused b2_wrong_tag_later
  step b2_accept_changed_applied_exact_only b2_accept_changed
  step b2_changed_applied_digest_refused b2_tamper 2 b2_tamper_applied
  step b2_changed_head_digest_refused b2_tamper 1 b2_tamper_head
  # Phase 07-D.1 (review MINOR-3): the digest_mismatch branch on the most recent NON-pinned row (0029 at a 0031 head), full line
  # with its tag; and a PINNED changed row (0030 at a 0031 head) is refused by the target check even when listed in
  # --accept-changed-applied (a pinned row can never be accepted).
  step b2_changed_unpinned_applied_digest_refused b2_tamper "$(b2_back_of_unpinned)" b2_tamper_unpinned
  step b2_accept_changed_pinned_row_refused b2_tamper 2 b2_accept_pinned "--accept-changed-applied=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["entries"][-2]["tag"])' "$REPO/src/server/db/migrations/meta/_journal.json")"
  step b2_journal_after_tools b2_on_prod rb_journal "$RUN/evidence/b2-j-tools.json"
  step b2_journal_unchanged_by_tools $EV list-equal "$RUN/evidence/b2-j-before.json" "$RUN/evidence/b2-j-tools.json"
  step b2_fingerprint_after_tools b2_on_prod rb_fingerprint "$RUN/evidence/b2-fp-tools.json"
  step b2_data_unchanged_by_tools $EV fp-equal "$RUN/evidence/b2-fp-entry.json" "$RUN/evidence/b2-fp-tools.json"
  step b2_restore_fresh_db b2_restore_fresh
  step b2_fingerprint_restored b2_on_copy rb_fingerprint "$RUN/evidence/b2-fp-restored.json"
  step b2_restored_equals_backup_source $EV fp-equal "$RUN/evidence/b2-fp-tools.json" "$RUN/evidence/b2-fp-restored.json"
  step b2_journal_restored b2_on_copy rb_journal "$RUN/evidence/b2-j-restored.json"
  step b2_restored_journal_equal $EV list-equal "$RUN/evidence/b2-j-tools.json" "$RUN/evidence/b2-j-restored.json"
  # Phase 07-D.1 (TD-33): full catalog of the rig's database and of the restored copy; both against the `run` rig's head.
  step b2_catalog_source b2_catalog "$RUN/evidence/b2-cat-source.json" "$RB_DB"
  step b2_catalog_restored b2_catalog "$RUN/evidence/b2-cat-restored.json" "$B2_RESTORE_DB"
  step b2_restored_catalog_equals_source catalog_equal "$RUN/evidence/b2-cat-source.json" "$RUN/evidence/b2-cat-restored.json"
  b2_ref_step b2_source_catalog_equals_run_rig_head cat-migrated "$RUN/evidence/b2-cat-source.json"
  # Phase 07-C: the down script of the tree's HEAD migration (0027 or 0028; 07-D: the 0030 chain), on the restored copy only.
  local head_tag; head_tag=$(expect_final_tag) || return 1
  case "$head_tag" in
    0027_*) step b2_down_0027_on_restored_copy b2_down_0027_copy
            step b2_fingerprint_copy_after_down b2_on_copy rb_fingerprint "$RUN/evidence/b2-fp-copy-down.json"
            step b2_down_0027_kept_all_rows $EV fp-equal "$RUN/evidence/b2-fp-restored.json" "$RUN/evidence/b2-fp-copy-down.json";;
    0028_*) step b2_down_0028_on_restored_copy b2_down_0028_copy
            step b2_fingerprint_copy_after_down b2_on_copy rb_fingerprint "$RUN/evidence/b2-fp-copy-down.json"
            step b2_down_0028_kept_all_rows $EV fp-equal "$RUN/evidence/b2-fp-restored.json" "$RUN/evidence/b2-fp-copy-down.json";;
    0029_*|0030_*|0031_*|0032_*|0033_*|0034_*|0035_*)
            # Phase 07-D: the guarded chain (0030 -> 0029 -> 0028) on the restored copy; each next script refused out of order first.
            # Phase 07-D.1: the chain is b2_down_chain (TEKA_RH_DOWN_CHAIN, else the 07-D default); after each script the FULL
            # catalog of the copy must equal the `run` rig's forward catalog at the tag it went back to (TD-33).
            if [ -z "${TEKA_RH_DOWN_CHAIN:-}" ] && [[ "$head_tag" != 0030_* ]]; then
              skip b2_down_head_on_restored_copy NOT_EXECUTED "head $head_tag: set TEKA_RH_DOWN_CHAIN (the default chain starts at 0030)"
            else
            local -a chain; read -r -a chain <<<"$(b2_down_chain)"
            local i t p n=${#chain[@]} d
            for ((i = 0; i < n; i++)); do
              t=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["entries"][-int(sys.argv[2])]["tag"][:4])' "$REPO/src/server/db/migrations/meta/_journal.json" "$((i + 1))")
              p=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["entries"][-int(sys.argv[2])]["tag"][:4])' "$REPO/src/server/db/migrations/meta/_journal.json" "$((i + 2))")
              [ "$i" -lt "$((n - 1))" ] && step "b2_down_${t}_next_script_refused_out_of_order" b2_copy_down_refused "${chain[$((i + 1))]}"
              step "b2_down_${t}_on_restored_copy" b2_copy_down "${chain[$i]}" "$((i + 1))"
              step "b2_fingerprint_copy_after_down_${t}" b2_on_copy rb_fingerprint "$RUN/evidence/b2-fp-copy-down-${t}.json"
              # Down scripts drop relations by design (DOWN_DROPS in run.sh): every other relation identical, the dropped ones were EMPTY.
              local -a dropped; mapfile -t dropped < <(down_dropped_prefixes "$t")
              step "b2_down_${t}_kept_all_rows_outside_dropped_empty_schema" $EV fp-equal-except "$RUN/evidence/b2-fp-restored.json" "$RUN/evidence/b2-fp-copy-down-${t}.json" "${dropped[@]}"
              step "b2_catalog_copy_after_down_${t}" b2_catalog "$RUN/evidence/b2-cat-copy-down-${t}.json" "$B2_RESTORE_DB"
              b2_ref_step "b2_down_${t}_catalog_equals_run_rig_forward_${p}" "cat-step-${p}" "$RUN/evidence/b2-cat-copy-down-${t}.json"
              step "b2_down_${t}_second_run_refused" b2_copy_down_refused "${chain[$i]}"
            done
            # Phase 07-D.1: a down script that drops data by design, on ANOTHER copy with one seeded row: flagged as rows lost.
            for ((i = 0; i < n; i++)); do
              t=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["entries"][-int(sys.argv[2])]["tag"][:4])' "$REPO/src/server/db/migrations/meta/_journal.json" "$((i + 1))")
              for d in "${B2_DROPS_BY_DESIGN[@]}"; do
                [ "${d%%|*}" = "$t" ] || continue
                local rest=${d#*|}
                step "b2_down_${t}_nonempty_drop_flagged_on_seeded_copy" b2_nonempty_drop "$i" "$t" "${rest%%|*}" "${rest#*|}"
              done
            done
            # Phase 07-D.1: a down script that REFUSES while records exist, on another seeded copy (B2_REFUSES_WITH_ROWS).
            for ((i = 0; i < n; i++)); do
              t=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["entries"][-int(sys.argv[2])]["tag"][:4])' "$REPO/src/server/db/migrations/meta/_journal.json" "$((i + 1))")
              for d in "${B2_REFUSES_WITH_ROWS[@]}"; do
                [ "${d%%|*}" = "$t" ] || continue
                local r2=${d#*|}
                step "b2_down_${t}_refused_with_records_on_seeded_copy" b2_refuses_with_rows "$i" "$t" "${r2%%|*}" "${r2#*|}"
              done
            done
            step b2_seeded_copy_dropped b2_seeded_cleanup
            fi;;
    *) skip b2_down_head_on_restored_copy NOT_EXECUTED "no reviewed down-script check for $head_tag";;
  esac
  step b2_forward_deploy b2_forward_deploy
  step b2_journal_after_forward b2_on_prod rb_journal "$RUN/evidence/b2-j-forward.json"
  step b2_journal_unchanged_by_forward $EV list-equal "$RUN/evidence/b2-j-before.json" "$RUN/evidence/b2-j-forward.json"
  step b2_forward_verify prodops verify
  step b2_fingerprint_after_forward b2_on_prod rb_fingerprint "$RUN/evidence/b2-fp-forward.json"
  step b2_v2_rows_unchanged_by_forward $EV fp-equal "$RUN/evidence/b2-fp-entry.json" "$RUN/evidence/b2-fp-forward.json" teka_v2
  step b2_v1_rows_not_lost_by_forward $EV fp-no-row-loss "$RUN/evidence/b2-fp-entry.json" "$RUN/evidence/b2-fp-forward.json" public.
  step b2_household_rows_unchanged_by_b2 b2_household_equal "$RUN/evidence/b2-fp-entry.json" "$RUN/evidence/b2-fp-forward.json"
  step b2_forward_toggles_closed op_toggles_are closed
  # Phase 09-A review #15 MAJOR-1: the pilot programme row through the production path (the candidate production-migrator
  # image, its secret file and verify-full TLS, exactly what `teka-dbops.sh migrator … -- pilot-programme …` runs).
  if python3 -I -c 'import json,sys;sys.exit(0 if any(e["tag"].startswith("0032_") for e in json.load(open(sys.argv[1]))["entries"]) else 1)' "$REPO/src/server/db/migrations/meta/_journal.json"; then
    step b2_programme_via_production_migrator b2_programme
  else skip b2_programme_via_production_migrator NOT_EXECUTED "this tree has no 0032"; fi
  skip b2_exact_v1_migrator_refusal NOT_EXECUTED "the exact V1 migrator image is not in the archived release evidence; its refusal of the V2 schemas is a code finding (run.ts v1 rule), not re-observed"
}
# dry run (nothing written) -> record --execute -> verify -> remove --execute -> verify (switches are closed at this point).
b2_programme() {
  local o
  o=$(prodops pilot-programme record --starts-on 2026-12-15 --recorded-by "rehearsal operator" --reference "fictional rig decision" 2>&1) || { printf '%s\n' "$o" | tail -3; return 1; }
  printf '%s\n' "$o" | grep -q '"status":"dry_run".*"programme":null' || { echo "dry run: $o" | tail -2; return 1; }
  o=$(prodops pilot-programme record --starts-on 2026-12-15 --recorded-by "rehearsal operator" --reference "fictional rig decision" --execute 2>&1) || { printf '%s\n' "$o" | tail -3; return 1; }
  printf '%s\n' "$o" | grep -q '"status":"recorded".*"starts_on":"2026-12-15".*"switchesOn":0' || { echo "record: $o" | tail -2; return 1; }
  o=$(prodops pilot-programme verify 2>&1) || { printf '%s\n' "$o" | tail -3; return 1; }
  printf '%s\n' "$o" | grep -q '"status":"read".*"first_lesson_date":"2026-09-01","last_lesson_date":"2026-09-11","starts_on":"2026-12-15"' || { echo "verify: $o" | tail -2; return 1; }
  o=$(prodops pilot-programme remove --execute 2>&1) || { printf '%s\n' "$o" | tail -3; return 1; }
  printf '%s\n' "$o" | grep -q '"status":"removed".*"programme":null' || { echo "remove: $o" | tail -2; return 1; }
  echo "pilot-programme via the production migrator: dry run, record, verify, remove ok"
}
# Household / child / enrolment / invitation / membership relations (the fictional V1 fixture plus the smoke's own V1 adult): identical
# rows and digests between the two fingerprints (the operator and every B2 step must not have changed any of them).
b2_household_equal() {
  local r; for r in public.household public.household_membership public.household_invitation public.child_profile public.child_enrollment public.child_grant public.invitation_child_grant; do
    $EV fp-equal "$1" "$2" "$r" >/dev/null || { echo "changed: $r"; return 1; }
  done
  echo "household/child relations identical"
}

# ------------------------------------------------------------------------------------------------ driver
operator_finish() {
  local rc=$?
  set +e
  [ -f "$RUN/operator-events.jsonl" ] && $EV summary "$RUN/operator-events.jsonl" "$RUN/evidence/operator-summary.json" "$RUN/evidence/v1.json" | tee -a "$RUN/log.txt"
  # The private signing keys are synthetic and per run; they are removed with the rig unless --keep.
  if [ "$KEEP" = 0 ] && [ "$OWNED" = 1 ]; then smoke_down; fi
  if [ "$KEEP" = 0 ]; then chmod -R u+w "$RUN/opwork" 2>/dev/null; rm -rf "$RUN/opwork/keys" "$RUN/opwork/keys-other"; fi
  rmdir "$RUN/.operator.lock" 2>/dev/null
  echo "evidence: $RUN/evidence/operator-summary.json (run directory holds fictional secrets: mode 0700; delete when done)"
  exit $rc
}

operator_stage() {
  [ -n "$RUN" ] && [ -d "$RUN/evidence" ] || die "--run-dir must be the directory of a finished 'run.sh smoke --keep' (no evidence found)"
  [ ! -e "$RUN/operator-events.jsonl" ] || die "this run directory already holds an operator rehearsal (the database state is one-shot): run a fresh smoke"
  command -v docker >/dev/null && command -v python3 >/dev/null || die "docker and python3 are required"
  [[ "$OP_IMAGE_REF" =~ ^teka-p[0-9]{2}c(-rh)?-operator(:[A-Za-z0-9._-]+)?$ ]] || die "operator image must be a local teka-pNNc[-rh]-operator image (it is never pulled)"
  case "$SCOPE" in full|calendar-off) ;; *) die "--scope is full or calendar-off";; esac
  dk image inspect "$OP_IMAGE_REF" >/dev/null 2>&1 || die "operator image $OP_IMAGE_REF is not present locally (no pull is performed)"
  OP_IMAGE_ID=$(dk image inspect --format '{{.Id}}' "$OP_IMAGE_REF")
  OP_PLATFORM=$(dk image inspect --format '{{.Os}}/{{.Architecture}}' "$OP_IMAGE_REF")
  mkdir "$RUN/.operator.lock" 2>/dev/null || die "another operator stage holds $RUN/.operator.lock"
  : >"$RUN/operator-events.jsonl"; mkdir -p "$RUN/opwork"; chmod 700 "$RUN/opwork"
  trap 'operator_finish' EXIT
  echo "operator image: $OP_IMAGE_ID ($OP_PLATFORM); scope: $SCOPE"
  docker_endpoint_guard

  step op_gate_smoke op_gate_smoke
  step op_gate_lab op_gate_lab
  OWNED=1
  RB_APP_PW=$(sed -E 's#^postgresql://teka_app:([^@]+)@.*#\1#' "$RUN/rbsec/web/teka_database_url")   # for rb_app_facts (the smoke's shell is gone)
  OP_SYSID=$(RB_SQLDB=postgres rbsql -c "select system_identifier from pg_control_system()")
  OP_SYSID_WRONG=$(python3 -I -c 'import sys;print((int(sys.argv[1]) + 1) % 10**19)' "$OP_SYSID")
  [[ "$OP_SYSID" =~ ^[0-9]{1,20}$ ]] || die "no cluster system identifier from the lab database"
  step op_image_identity op_image_identity
  step op_image_has_cli op_image_has_cli
  step op_image_verify op_image_verify
  step op_baseline op_baseline
  step op_materials op_materials
  OP_PIN=$(cat "$RUN/opwork/pin.txt")

  # Refusals first, all on the calendar envelope's subject as the CLI itself reports it (offline preview: no network, no secret mounted).
  step op_dry_calendar op_dry op_dry_calendar none calendar --operator "$OP_USER"
  op_subject op_dry_calendar subjectSha256 >"$RUN/opwork/calendar.subject"
  step op_env_calendar op_env_ok calendar calendar calendar.subject null 0 0
  step op_neg_non_tty op_neg_non_tty
  step op_neg_expired op_neg_expired
  step op_neg_no_backup_receipt op_neg_no_backup_receipt
  step op_neg_unpinned_key op_neg_unpinned_key
  step op_neg_wrong_cluster_in_envelope op_neg_wrong_cluster_in_envelope
  step op_neg_wrong_database_arg op_neg_wrong_database_arg
  step op_neg_wrong_phrase op_neg_wrong_phrase
  step op_neg_wrong_system_identifier op_neg_wrong_system_identifier

  # The minimum: a genuine signed calendar execution, then the immediate stop.
  step op_exec_calendar op_exec_calendar
  step op_exec_off_immediate op_exec_off_immediate
  if [ "$SCOPE" = full ]; then
    step op_exec_publish op_exec_publish
    step op_neg_switch_skip_readonly op_neg_switch_skip_readonly
    step op_neg_no_household op_neg_no_household
    step op_exec_invite op_exec_invite
    step op_exec_read_only op_exec_read_only
    step op_exec_on op_exec_on
    step op_exec_revoke op_exec_revoke
    step op_exec_off_final op_exec_off_final
  else
    skip op_full_sequence NOT_EXECUTED "scope calendar-off: publish, invite, read-only, on, revoke were not run here (the ordinary run rig covers them)"
  fi
  step op_least_privilege op_least_privilege
  step op_no_leftovers op_no_leftovers
  b2_stages
}

# ------------------------------------------------------------------------------------------------ entry
CMD=${1:-}; shift || true
while [ $# -gt 0 ]; do
  case "$1" in
    --v1-image|--v1-proof|--attested|--archive-proof|--assume-v1-tag|--tools-image) SMOKE_ARGS+=("$1" "${2:?}"); [ "$1" != --tools-image ] || TOOLS_IMAGE=$2; shift 2;;
    --run-dir) RUN=${2:?}; shift 2;;
    --operator-image) OP_IMAGE_REF=${2:?}; shift 2;;
    --scope) SCOPE=${2:?}; shift 2;;
    --keep) KEEP=1; shift;;
    *) die "unknown option: $1";;
  esac
done
case "$CMD" in
  all)
    [ -n "$RUN" ] || RUN=$(mktemp -d "${TMPDIR:-/tmp}/teka-p05c-operator.XXXXXX")
    # A smoke rig that already exists belongs to someone else (a running smoke): refuse BEFORE doing anything, remove nothing.
    docker network inspect "$RB_NET_DB" >/dev/null 2>&1 && die "$RB_NET_DB exists (a smoke rig is up): not touching it; use 'stage --run-dir' for a finished --keep smoke"
    docker_endpoint_guard   # review Q-3: the cleanup below must not reach a non-local daemon either
    # The base smoke is the unmodified run.sh.
    rc=0; bash "$RUNSH" smoke --keep --run-dir "$RUN" ${SMOKE_ARGS[@]+"${SMOKE_ARGS[@]}"} || rc=$?
    if [ "$rc" != 0 ]; then
      [ "$KEEP" = 1 ] || smoke_down   # the rig did not exist before this command, so it is ours
      die "base smoke did not pass (exit $rc): the operator stage was not started"
    fi
    operator_stage;;
  stage) operator_stage;;
  down) docker_endpoint_guard; smoke_down;;
  *) sed -n '2,45p' "${BASH_SOURCE[0]}"; exit 1;;
esac
