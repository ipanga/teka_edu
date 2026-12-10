#!/usr/bin/env bash
# Phase 08 (gates R03, R10, R05): the production UPGRADE path 0023 -> 0031 with the repository's production DB tool, and the exact V1
# image on the upgraded database while it holds V2 learner rows. Local, isolated, fictional; nothing touches production.
#
# Like operator.sh it REUSES run.sh's function definitions (everything above its "entry" marker), so the production-shaped smoke rig
# (pinned 10.20.0.2, TLS 1.3 IP SAN, the repository provisioning SQL, root:1000 0440 secret files, the web flags of
# compose.production.yaml, `--pull never`, the docker verb allow-list) stays single-sourced. Its own prefix and label key (defaults
# teka-p08c-up / teka.p08c.up) keep it apart from every other rig.
#
# What it proves, in order (step names in $RUN/events.jsonl, summary in $RUN/evidence/summary.json):
#   A. production's recorded state, rebuilt: empty verify; `migrate --fresh --expect-final-tag 0023_production_purpose` by the
#      candidate production-migrator image with ONLY the 0000-0023 journal prefix mounted over its migrations folder (byte-identical
#      to the V1 release commit 17d3b785, checked); curriculum; seal --execute; verify. The fictional V1 fixture; the exact V1 image
#      serving it (readiness, edge, sign-up, session: the synthetic family creates its household and child through V1).
#   B. R05: the candidate web image on that 0023 database: liveness up, readiness 503 (the V2 objects are missing); V1 back.
#   C. R03: refusals that change nothing (no backup reference, --fresh on a used database, an earlier final tag); then
#      `migrate --backup-sha256=<dump digest> --expect-final-tag 0031_v2_not_assessed` applies exactly 8 while V1 keeps serving;
#      a replay applies 0; verify accepts the head; the journal is the 0023 journal followed by exactly the tree's 0024-0031.
#   D. R10: fictional V2 learner rows for the synthetic V1 family (v2-learner-seed.sql: invitation, enrollment, a completed and an
#      in-progress run, a not-assessed side row), FK-checked; the exact V1 image restarted on that database: readiness, edge,
#      revisit, V1 pages of that family; V2 relations and the journal unchanged, no public row lost.
#   E. R05: the candidate web image on the 0031 database: readiness 200 (no V2 setting); V2 relations unchanged.
# Usage (images are never pulled):
#   TEKA_RH_OPERATOR_IMAGE=<candidate production-migrator> TEKA_RH_CANDIDATE_WEB_IMAGE=<candidate web> \
#   TEKA_RB_EXPECT_FINAL_TAG=0031_v2_not_assessed bash upgrade.sh run --v1-image ... --v1-proof ... [--attested ...] [--archive-proof ...]
#     --tools-image IMG --run-dir DIR [--keep]
#   bash upgrade.sh down        removes only this rig (prefix + label key)
set -euo pipefail
umask 077

SELF=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
RUNSH="$SELF/run.sh"
export TEKA_RH_SMOKE_PREFIX=${TEKA_RH_SMOKE_PREFIX:-teka-p08c-up} TEKA_RH_SMOKE_LABEL_KEY=${TEKA_RH_SMOKE_LABEL_KEY:-teka.p08c.up}
export TEKA_RH_RUN_PREFIX=${TEKA_RH_RUN_PREFIX:-teka-p08c-upx} TEKA_RH_RUN_LABEL_KEY=${TEKA_RH_RUN_LABEL_KEY:-teka.p08c.upx}
[ "$(grep -c '^# -* entry$' "$RUNSH")" = 1 ] || { echo "upgrade.sh: run.sh has no single entry marker; refusing" >&2; exit 1; }
eval "$(awk '/^# -+ entry$/ {exit} {print}' "$RUNSH")"
HERE=$SELF; REPO=$(cd "$SELF/../../.." && pwd); EV="python3 -I $HERE/evidence.py"

V1_RELEASE_COMMIT=17d3b785   # DR decision 2026-11-21: the V1 release live in production (docs/PHASE_STATUS.md)
V1_TAG=0023_production_purpose
CAND_REF=${TEKA_RH_CANDIDATE_WEB_IMAGE:-}
MIG="$REPO/src/server/db/migrations"
# Phase 09-A: the V2 tail is DERIVED from this tree's journal (0024-0031, or 0024-0032 once the APP stream's 0032 is
# merged): TREE_FINAL (last tag), TREE_TOTAL (journal entries), V2_N (entries after 0023), V2_LIST (their tags, comma-space).
read -r TREE_FINAL TREE_TOTAL V2_N V2_LIST < <(python3 -I - "$MIG" <<'PY'
import json, os, sys
e = [x["tag"] for x in json.load(open(os.path.join(sys.argv[1], "meta", "_journal.json")))["entries"]]
k = e.index("0023_production_purpose") + 1
print(e[-1], len(e), len(e) - k, ",".join(e[k:]))
PY
)
V2_LIST=${V2_LIST//,/, }
# One characteristic readiness object per V2 migration (src/server/health.ts V2_REQUIRED_OBJECTS); 0032 adds its table.
V2_OBJ_TABLES="('teka_v2','child_grade_enrollment'),('teka_v2_pilot','lesson_attempt'),('teka_v2_release','pilot_household'),('teka_superadmin','media_review_event'),('teka_v2_pilot','attempt_not_assessed')"
case ",$V2_LIST," in *0032_v2_pilot_programme*) V2_OBJ_TABLES="$V2_OBJ_TABLES,('teka_v2_release','pilot_programme')";; esac

# The 0000-0023 prefix of THIS tree's journal (files copied, journal truncated), compared byte for byte with the V1 release commit.
up_v1_prefix() {
  local d="$RUN/v1mig"; rm -rf "$d"; mkdir -p "$d/meta"
  python3 -I - "$MIG" "$d" "$V1_TAG" "$REPO" "$V1_RELEASE_COMMIT" "$RUN/evidence/v1-prefix.json" <<'PY'
import hashlib, json, os, shutil, subprocess, sys
mig, out, tag, repo, commit, ev = sys.argv[1:7]
j = json.load(open(os.path.join(mig, "meta", "_journal.json")))
tags = [e["tag"] for e in j["entries"]]
entries = j["entries"][: tags.index(tag) + 1]
rel = "src/server/db/migrations"
v1j = json.loads(subprocess.check_output(["git", "-C", repo, "show", f"{commit}:{rel}/meta/_journal.json"]))
rows, same = [], v1j["entries"] == entries
for e in entries:
    src = os.path.join(mig, e["tag"] + ".sql")
    b = open(src, "rb").read()
    v1 = subprocess.check_output(["git", "-C", repo, "show", f"{commit}:{rel}/{e['tag']}.sql"])
    same = same and b == v1
    rows.append({"tag": e["tag"], "when": e["when"], "sha256": hashlib.sha256(b).hexdigest(), "equalToV1Release": b == v1})
    shutil.copyfile(src, os.path.join(out, e["tag"] + ".sql"))
json.dump({**j, "entries": entries}, open(os.path.join(out, "meta", "_journal.json"), "w"))
json.dump({"v1ReleaseCommit": commit, "entries": len(entries), "lastTag": entries[-1]["tag"], "journalAndFilesEqualToV1Release": same, "migrations": rows}, open(ev, "w"), indent=2)
print(json.dumps({"entries": len(entries), "equalToV1Release": same}))
sys.exit(0 if same and len(entries) == 24 else 1)
PY
  chmod -R a+rX "$d"
}
# prodops with the 0000-0023 prefix mounted (read-only) over the image's migrations folder: the candidate CLI acting on the V1 journal.
prodops_v1prefix() {
  operator_id || return 1
  local wd; wd=$(dk image inspect --format '{{.Config.WorkingDir}}' "$OPERATOR_ID")
  [ "$wd" = /app ] || { echo "operator image working directory is $wd, not /app"; return 1; }
  dk run --rm --pull never --label "$RB_LABEL" --name "$RBP-ops-$$-$RANDOM" --network "$RB_NET_DB" --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges:true \
    --read-only --tmpfs /tmp:size=256m,mode=1777 -e HOME=/tmp -e TEKA_ENV=production -e "TEKA_CONFIRM_DATABASE=$RB_DB" -e "TEKA_EXPECTED_SYSTEM_IDENTIFIER=$rb_sysid" \
    -v "$RB_VOL_MIGSEC:/run/secrets:ro" -v "$RUN/v1mig:/app/src/server/db/migrations:ro" "$OPERATOR_ID" "$@"
}
# expect_out NAME REGEX cmd...: runs cmd, keeps its output in evidence/NAME.txt, requires exit 0 and the REGEX.
expect_out() {
  local name=$1 rx=$2 out rc=0; shift 2
  out=$("$@" 2>&1) || rc=$?
  printf '%s\n' "$out" >"$RUN/evidence/$name.txt"; printf '%s\n' "$out" | tail -3
  [ "$rc" = 0 ] || { echo "exit $rc"; return 1; }
  grep -Eq "$rx" <<<"$out" || { echo "expected output /$rx/ not found"; return 1; }
}
# expect_refused NAME REGEX cmd...: cmd must exit non-zero with REGEX in its output (kept in evidence/NAME.txt).
expect_refused() {
  local name=$1 rx=$2 out rc=0; shift 2
  out=$("$@" 2>&1) || rc=$?
  printf '%s\n' "$out" >"$RUN/evidence/$name.txt"; printf '%s\n' "$out" | tail -2
  [ "$rc" != 0 ] || { echo "was NOT refused"; return 1; }
  grep -Eq "$rx" <<<"$out" || { echo "refusal /$rx/ not found"; return 1; }
}
backup_digest() { cat "$RUN/backups/pre-0031.dump.sha256"; }
up_backup() { # the pre-migration dump (custom format) and its digest: the "owner-recorded" backup reference the migrate step names
  mkdir -p "$RUN/backups"
  rbpg pg_dump -U postgres -Fc -d "$RB_DB" >"$RUN/backups/pre-0031.dump"
  [ -s "$RUN/backups/pre-0031.dump" ] && shasum -a 256 "$RUN/backups/pre-0031.dump" | cut -d' ' -f1 >"$RUN/backups/pre-0031.dump.sha256"
  local list; list=$(rbpg pg_restore --list <"$RUN/backups/pre-0031.dump") || return 1
  grep -q 'TABLE DATA drizzle __drizzle_migrations ' <<<"$list" && echo "dump ok: $(backup_digest)"
}
# The upgraded journal = the 0023 journal unchanged, followed by EXACTLY this tree's entries after 0023 (createdAt = when, hash = file sha256).
up_journal_append() { # PRE POST
  python3 -I - "$MIG" "$1" "$2" "$V1_TAG" <<'PY'
import hashlib, json, os, sys
mig, pre_p, post_p, tag = sys.argv[1:5]
entries = json.load(open(os.path.join(mig, "meta", "_journal.json")))["entries"]
tree = [{"hash": hashlib.sha256(open(os.path.join(mig, e["tag"] + ".sql"), "rb").read()).hexdigest(), "createdAt": e["when"], "tag": e["tag"]} for e in entries]
pre, post = json.load(open(pre_p)), json.load(open(post_p))
norm = lambda rows: [{"hash": r["hash"], "createdAt": int(r["createdAt"])} for r in rows]
k = [t["tag"] for t in tree].index(tag) + 1
want_pre = norm(tree[:k]); want_add = norm(tree[k:])
ok = norm(pre) == want_pre and norm(post)[: len(pre)] == norm(pre) and norm(post)[len(pre):] == want_add
print(json.dumps({"ok": ok, "pre": len(pre), "post": len(post), "appended": [t["tag"] for t in tree[k:]] if ok else None}))
sys.exit(0 if ok else 1)
PY
}
# The synthetic V1 family (created through V1 by rollback-probe.mjs `session`): household, child, adult ids, by its fictional email.
up_family_ids() {
  local r; r=$(rbsql -c "select h.id || '|' || c.id || '|' || u.id from public.auth_user u join public.household h on h.created_by_user_id = u.id join public.child_profile c on c.household_id = h.id where u.email = 'p05c-rollback@example.invalid'")
  [[ "$r" =~ ^[0-9a-f-]{36}\|[0-9a-f-]{36}\|[0-9a-f-]{36}$ ]] || { echo "synthetic family not found exactly once"; return 1; }
  printf '%s' "$r"
}
up_seed_v2() {
  local ids; ids=$(up_family_ids) || { echo "$ids"; return 1; }
  rbpg sh -c 'cat >/tmp/v2seed.sql' <"$HERE/v2-learner-seed.sql"
  rbpg psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$RB_DB" -v "hid=${ids%%|*}" -v "cid=$(echo "$ids" | cut -d'|' -f2)" -v "uid=${ids##*|}" -f /tmp/v2seed.sql </dev/null
  echo "seeded V2 learner rows for the synthetic V1 family (ids not printed)"
}
up_fk_check() { rbpg sh -c 'cat >/tmp/fkcheck.sql' <"$HERE/fk-check.sql"; rbpg psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$RB_DB" -f /tmp/fkcheck.sql </dev/null 2>&1 | tail -2; }
up_v2_rows() { # the seeded V2 learner relations are non-empty: enrollment, runs, events, not-assessed side row, invitation
  $EV fp-nonempty "$1" teka_v2.child_grade_enrollment teka_v2_pilot.lesson_attempt teka_v2_pilot.attempt_event teka_v2_pilot.attempt_not_assessed teka_v2_release.pilot_household
}
# Catalog facts from the database itself (superuser, catalog only): how many of the 8 characteristic V2 objects that
# readiness counts (src/server/health.ts V2_REQUIRED_OBJECTS, one per migration 0024-0031) exist, and how many of the
# V2 schemas (teka_v2, teka_v2_pilot, teka_v2_release, teka_superadmin) exist.
UP_V2_OBJECTS_SQL="select (select count(*) from (values $V2_OBJ_TABLES) t(s,n) join pg_namespace ns on ns.nspname=t.s join pg_class c on c.relnamespace=ns.oid and c.relname=t.n and c.relkind in ('r','p')) + (select count(*) from (values ('teka_v2_pilot','edition_learning_day'),('teka_v2_pilot','edition_resumable'),('teka_v2_pilot','edition_event_step_up')) t(s,n) where exists (select 1 from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace where ns.nspname=t.s and p.proname=t.n))"
up_v2_absent() { # no V2 schema and none of the 8 readiness objects
  local o n; o=$(rbsql -c "$UP_V2_OBJECTS_SQL") || return 1
  n=$(rbsql -c "select count(*) from pg_namespace where nspname in ('teka_v2','teka_v2_pilot','teka_v2_release','teka_superadmin')") || return 1
  echo "V2 readiness objects: $o of $V2_N; V2 schemas: $n"; [ "$o" = 0 ] && [ "$n" = 0 ]
}
up_v2_complete() { local o; o=$(rbsql -c "$UP_V2_OBJECTS_SQL") || return 1; echo "V2 readiness objects: $o of $V2_N"; [ "$o" = "$V2_N" ]; }
# Readiness must be REFUSED (503, not ready) from inside the container: the candidate on a database without the V2 migrations.
up_ready_refused() {
  local out rc=0
  out=$(dk exec "$RB_WEB" node -e "fetch('http://127.0.0.1:3000/api/health/ready').then(async r=>{const b=await r.json().catch(()=>({}));console.log(r.status,b.status);process.exit(r.status===503&&b.status!=='ready'?0:1)}).catch(()=>process.exit(2))" 2>&1) || rc=$?
  echo "readiness: $out"; [ "$rc" = 0 ] || return 1
  # the 503 must be the V2-objects refusal: the database still answers and holds none of the 8 objects
  up_v2_absent
}
# Every public relation identical (rows + digest) except public.mail_outbox, which the LIVE V1 image keeps updating (its mail
# worker retries the synthetic sign-up mail: the rig has no route out); for that one relation, no row may be lost.
# (r1 of this rig compared it too and failed on the V1 mail worker's retry bookkeeping, not on the migration.)
up_public_equal_but_outbox() { # A B
  python3 -I - "$1" "$2" <<'PY'
import json, sys
a, b = (json.load(open(p)) for p in sys.argv[1:3])
ka = {k: v for k, v in a.items() if k.startswith("public.") and k != "public.mail_outbox"}
kb = {k: v for k, v in b.items() if k.startswith("public.") and k != "public.mail_outbox"}
diff = sorted(k for k in set(ka) | set(kb) if ka.get(k) != kb.get(k))
lost = b.get("public.mail_outbox", {}).get("rows", -1) < a.get("public.mail_outbox", {}).get("rows", 0)
print(json.dumps({"ok": not diff and not lost, "differing": diff, "outboxRowsLost": lost, "relations": len(ka)}))
sys.exit(0 if not diff and not lost else 1)
PY
}
up_web_is() { local img; img=$(dk inspect -f '{{.Image}}' "$RB_WEB") || return 1; grep -qx "$1" <<<"$img" || { echo "the running container is not $1"; return 1; }; echo "running: $1"; }
up_no_v2_env() { local env; env=$(dk inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$RB_WEB") || return 1; if grep -q '^TEKA_V2_' <<<"$env"; then echo "V2 settings present"; return 1; fi; echo "no TEKA_V2_* setting"; }

up_finish() {
  local rc=$?
  set +e
  [ -f "$RUN/events.jsonl" ] && $EV summary "$RUN/events.jsonl" "$RUN/evidence/summary.json" "$RUN/evidence/v1.json" | tee -a "$RUN/log.txt"
  rm -f "$RUN/backups/pre-0031.dump"   # fictional data only, but no dump is left in the evidence (its digest stays)
  if [ "$KEEP" = 0 ]; then smoke_down; fi
  echo "evidence: $RUN/evidence/summary.json"
  exit $rc
}

upgrade() {
  docker_endpoint_guard
  mkdir -p "$RUN" 2>/dev/null; chmod 700 "$RUN"; : >"$RUN/events.jsonl"; : >"$RUN/log.txt"; mkdir -p "$RUN/evidence"
  v1_gate "$RUN/evidence/v1.json"
  local v1status; v1status=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["status"])' "$RUN/evidence/v1.json")
  [ "$v1status" = EXACT_VERIFIED ] || { cat "$RUN/evidence/v1.json"; echo; die "exact V1 image not verified ($v1status): nothing was run"; }
  local V1_EXACT; V1_EXACT=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["imageId"])' "$RUN/evidence/v1.json")
  V1_ID=$V1_EXACT
  [ "${TEKA_RB_EXPECT_FINAL_TAG:-}" = "$TREE_FINAL" ] || die "set TEKA_RB_EXPECT_FINAL_TAG=$TREE_FINAL (this tree's last migration)"
  [ -n "$CAND_REF" ] || die "set TEKA_RH_CANDIDATE_WEB_IMAGE"
  local CAND; CAND=$(dk image inspect --format '{{.Id}}' "$CAND_REF") || die "candidate web image missing locally (no pull)"
  operator_id || die "operator image"
  dk image inspect "$PG_IMAGE" >/dev/null 2>&1 || die "pinned PostgreSQL image missing locally (no pull is performed)"
  dk image inspect "$TOOLS_IMAGE" >/dev/null 2>&1 || die "tools image missing locally (no pull is performed)"
  dk network inspect "$RB_NET_DB" >/dev/null 2>&1 && die "$RB_NET_DB already exists (upgrade.sh down removes only this rig)"
  python3 -I -c 'import json,sys;json.dump({"v1":sys.argv[1],"candidateWeb":{"ref":sys.argv[2],"id":sys.argv[3]},"operator":{"ref":sys.argv[4],"id":sys.argv[5]},"tools":sys.argv[6],"expectFinalTag":sys.argv[7]},open(sys.argv[8],"w"),indent=2)' \
    "$V1_EXACT" "$CAND_REF" "$CAND" "$OPERATOR_IMAGE" "$OPERATOR_ID" "$TOOLS_IMAGE" "$TEKA_RB_EXPECT_FINAL_TAG" "$RUN/evidence/images.json"
  trap 'up_finish' EXIT
  ev setup:start INFO; rb_pki; rb_secrets; ev setup:end PASS

  # ---- A. production's recorded state: 0023, sealed, V1 serving
  step up_rig_up rb_up_db
  step up_provision rb_provision
  rb_sysid=$(RB_SQLDB=postgres rbsql -c "select system_identifier from pg_control_system()")
  step up_install_secrets rb_install_all
  step prepare_src rb_prepare_src
  step up_v1_prefix_equal_to_v1_release up_v1_prefix
  step up_verify_empty prodops verify
  step up_migrate_fresh_to_0023 expect_out up_migrate_fresh_to_0023 'migrate ok: applied 24, 24 recorded' prodops_v1prefix migrate --fresh --expect-final-tag "$V1_TAG"
  step up_curriculum prodops curriculum
  step up_seal_dry_run prodops seal
  step up_seal prodops seal --execute
  step up_verify_at_0023 expect_out up_verify_at_0023 'verify ok: 24 migration' prodops verify
  step up_seed_fictional_v1 rb_seed
  step up_app_facts_0023 rb_app_facts
  step up_journal_0023 rb_journal "$RUN/evidence/j-0023.json"
  step up_v1_up_at_0023 rb_web_up
  stagejson up_v1_identity_0023 rb_identity_json
  step up_v1_ready_at_0023 rb_ready_private
  stagejson up_v1_edge_0023 rb_probe edge
  stagejson up_v1_signup_0023 rb_probe signup
  step up_v1_verify_synthetic_email rb_verify_email
  stagejson up_v1_session_0023 rb_probe session
  step up_fingerprint_0023 rb_fingerprint "$RUN/evidence/fp-0023.json"

  # ---- B. R05: the candidate is NOT ready on a database without 0024-0031 (deploy-before-migrate is refused by readiness)
  V1_ID=$CAND; step up_candidate_started_at_0023 rb_web_up; V1_ID=$V1_EXACT
  step up_candidate_is_running up_web_is "$CAND"
  step up_candidate_not_ready_at_0023 up_ready_refused
  step up_v1_back_at_0023 rb_web_up
  step up_v1_ready_again_at_0023 rb_ready_private
  step up_journal_0023_after_candidate rb_journal "$RUN/evidence/j-0023-b.json"
  step up_journal_unchanged_by_candidate $EV list-equal "$RUN/evidence/j-0023.json" "$RUN/evidence/j-0023-b.json"

  # ---- C. R03: the production migrate 0023 -> 0031 (V1 keeps serving)
  step up_backup_pre_migration up_backup
  step up_refused_without_backup_reference expect_refused up_refused_without_backup_reference 'refused: usage' prodops migrate --expect-final-tag "$TREE_FINAL"
  step up_refused_fresh_on_used_db expect_refused up_refused_fresh_on_used_db 'refused: not_fresh' prodops migrate --fresh --expect-final-tag "$TREE_FINAL"
  step up_refused_earlier_final_tag expect_refused up_refused_earlier_final_tag 'refused: target_mismatch' prodops migrate --backup-sha256="$(backup_digest)" --expect-final-tag 0030_v2_superadmin_console  # an earlier tag than the tree's: refused
  step up_refused_v1_tree_with_0031_tag expect_refused up_refused_v1_tree_with_0031_tag 'refused: target_mismatch' prodops_v1prefix migrate --backup-sha256="$(backup_digest)" --expect-final-tag "$TREE_FINAL"
  step up_journal_after_refusals rb_journal "$RUN/evidence/j-0023-c.json"
  step up_journal_unchanged_by_refusals $EV list-equal "$RUN/evidence/j-0023.json" "$RUN/evidence/j-0023-c.json"
  step up_v2_absent_after_refusals up_v2_absent
  step up_fingerprint_pre_migrate rb_fingerprint "$RUN/evidence/fp-pre-migrate.json"
  step up_migrate_0024_0031 expect_out up_migrate_0024_0031 "migrate ok: applied $V2_N, $TREE_TOTAL recorded" prodops_migrate --backup-sha256="$(backup_digest)"
  step up_migrate_pending_list grep -qF "target $TREE_FINAL: $V2_N pending ($V2_LIST)" "$RUN/evidence/up_migrate_0024_0031.txt"
  step up_migrate_replay_noop expect_out up_migrate_replay_noop "migrate ok: applied 0, $TREE_TOTAL recorded" prodops_migrate --backup-sha256="$(backup_digest)"
  step up_verify_at_0031 expect_out up_verify_at_0031 "verify ok: $TREE_TOTAL migration" prodops verify
  step up_v2_objects_complete_at_0031 up_v2_complete
  step up_journal_0031 rb_journal "$RUN/evidence/j-0031.json"
  stagejson up_journal_is_0023_plus_tree_0024_0031 up_journal_append "$RUN/evidence/j-0023.json" "$RUN/evidence/j-0031.json"
  step up_v1_still_serving_after_migrate up_web_is "$V1_EXACT"
  step up_v1_ready_on_0031 rb_ready_private
  step up_app_facts_0031_marker_still_0023 rb_app_facts
  step up_fingerprint_0031 rb_fingerprint "$RUN/evidence/fp-0031.json"
  step up_public_rows_identical_by_migrate up_public_equal_but_outbox "$RUN/evidence/fp-pre-migrate.json" "$RUN/evidence/fp-0031.json"
  step up_public_rows_not_lost_since_0023 $EV fp-no-row-loss "$RUN/evidence/fp-0023.json" "$RUN/evidence/fp-0031.json" public.

  # ---- D. R10: V2 learner rows, then the exact V1 image restarted on that database
  step up_seed_v2_learner_rows up_seed_v2
  step up_v2_fk_consistent up_fk_check
  step up_fingerprint_seeded rb_fingerprint "$RUN/evidence/fp-seeded.json"
  step up_v2_learner_rows_present up_v2_rows "$RUN/evidence/fp-seeded.json"
  step up_journal_seeded rb_journal "$RUN/evidence/j-seeded.json"
  step up_v1_restart_on_0031_with_learner_rows rb_web_up
  stagejson up_v1_identity_0031 rb_identity_json
  step up_v1_ready_with_learner_rows rb_ready_private
  stagejson up_v1_edge_0031 rb_probe edge
  stagejson up_v1_revisit_family_with_v2_rows rb_probe revisit
  stagejson up_v1_pages_family_with_v2_rows rb_probe pages
  step up_fingerprint_after_v1 rb_fingerprint "$RUN/evidence/fp-after-v1.json"
  step up_journal_after_v1 rb_journal "$RUN/evidence/j-after-v1.json"
  step up_v2_untouched_by_v1 $EV fp-equal "$RUN/evidence/fp-seeded.json" "$RUN/evidence/fp-after-v1.json" teka_
  step up_journal_untouched_by_v1 $EV list-equal "$RUN/evidence/j-seeded.json" "$RUN/evidence/j-after-v1.json"
  step up_v1_no_public_row_lost $EV fp-no-row-loss "$RUN/evidence/fp-seeded.json" "$RUN/evidence/fp-after-v1.json" public.
  step up_v1_logs_clean rb_logs_clean

  # ---- E. R05: the candidate (V2 off) on the migrated database is ready; it changes no V2 row
  V1_ID=$CAND; step up_candidate_up_at_0031 rb_web_up; V1_ID=$V1_EXACT
  step up_candidate_is_running_0031 up_web_is "$CAND"
  step up_candidate_no_v2_settings up_no_v2_env
  step up_candidate_ready_at_0031 rb_ready_private
  step up_fingerprint_after_candidate rb_fingerprint "$RUN/evidence/fp-after-candidate.json"
  step up_v2_untouched_by_candidate $EV fp-equal "$RUN/evidence/fp-after-v1.json" "$RUN/evidence/fp-after-candidate.json" teka_
}

# ---------------------------------------------------------------------------------------------- entry (this file)
CMD=${1:-}; shift || true
while [ $# -gt 0 ]; do
  case "$1" in
    --v1-image) V1_IMAGE=${2:?}; shift 2;;
    --v1-proof) V1_PROOF=${2:?}; shift 2;;
    --attested) V1_ATTESTED=${2:?}; shift 2;;
    --archive-proof) V1_ARCHIVE=${2:?}; shift 2;;
    --tools-image) TOOLS_IMAGE=${2:?}; shift 2;;
    --run-dir) RUN=${2:?}; shift 2;;
    --keep) KEEP=1; shift;;
    *) die "unknown option: $1";;
  esac
done
case "$CMD" in
  run)
    [ -n "$RUN" ] || die "--run-dir is required"
    [ ! -e "$RUN/events.jsonl" ] || die "run directory already holds a rehearsal"
    upgrade;;
  down) docker_endpoint_guard; smoke_down;;
  *) sed -n '2,32p' "${BASH_SOURCE[0]}"; exit 1;;
esac
