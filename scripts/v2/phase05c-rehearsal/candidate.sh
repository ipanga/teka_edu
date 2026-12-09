#!/usr/bin/env bash
# Phase 06: the Phase 05-C release + rollback rehearsal, parametric on a CANDIDATE COMMIT (exact release tree).
# Documentation: docs/v2-phase06/evidence/rehearsal-0027/REHEARSAL.md.
#
#   TEKA_RB_EXPECT_FINAL_TAG=0027_v2_calendar_learning_days \
#     bash scripts/v2/phase05c-rehearsal/candidate.sh <commit> --out <evidence dir> [--ref <v1 proof dir>] [--keep-work]
#
# What it does, in order (local Docker only; nothing touches production, a remote host, a registry login or a real key):
#   1. resolves <commit>, refuses unless that tree's migration journal ends at TEKA_RB_EXPECT_FINAL_TAG;
#   2. `git archive <commit>` -> the exact release tree (hash recorded) -> work tree = that tree + THIS kit directory overlaid
#      (the kit is never part of an image; its file hashes and whether they differ from the commit's are recorded);
#   3. builds the candidate images from that archive (linux/amd64, the production platform): web `runtime` and
#      `production-migrator`, tagged teka-p06c-rh-{web,operator}:<sha12>, TEKA_RELEASE_SHA=<commit>; records image IDs;
#   4. records sha256 of every migration file, the journal, the 0027 down script, the provisioning SQL and the fixture;
#   5. re-hashes the exact V1 OCI archive and runs the exact-V1 gate (never substitutes another image);
#   6. run.sh run   (rig teka-p06c-rh-run-*): encrypted backup A, migrate to the tree's head, signed release ops, emergency off,
#      total loss + restore B, restore A into a scratch DB, fingerprints/journals compared at every stage;
#   7. operator.sh all (rig teka-p06c-rh-sm-*): production-shaped smoke with the exact V1 image on a DB at the pinned tag, the
#      signed operator sequence with local rehearsal keys, then B2 (rollback tooling, backup/restore, refusals, forward recovery);
#   8. copies evidence (no secrets: checked) to --out, writes candidate.json, SHA256SUMS and exit-receipt.json.
# Resource names: teka-p06c-rh-*; labels teka.p06c.rh.run / teka.p06c.rh.sm. Nothing is published to a host port.
set -euo pipefail
umask 077

KIT=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO=$(cd "$KIT/../../.." && pwd)
COMMIT="" OUT="" KEEP_WORK=0 ALLOW_DIRTY_KIT=0
REF=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase05c-2026-12-06/ref
V1_ARCHIVE_TAR=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase05c-2026-12-06/v1-production-linux-amd64.tar
V1_IMAGE=sha256:f3000c6b62248f6090bfaf71556ee7b2b0d0552455d01ed8e9ca4be82d09ec7d
die() { echo "candidate: $*" >&2; exit 1; }
note() { echo "[$(date -u +%H:%M:%SZ)] $*"; }

COMMIT=${1:-}; shift || true
while [ $# -gt 0 ]; do
  case "$1" in
    --out) OUT=${2:?}; shift 2;;
    --ref) REF=${2:?}; shift 2;;
    --v1-archive) V1_ARCHIVE_TAR=${2:?}; shift 2;;
    --keep-work) KEEP_WORK=1; shift;;
    --allow-dirty-kit) ALLOW_DIRTY_KIT=1; shift;;
    *) die "unknown option: $1";;
  esac
done
[ -n "$COMMIT" ] && [ -n "$OUT" ] || { sed -n '2,22p' "${BASH_SOURCE[0]}"; exit 1; }
TAG=${TEKA_RB_EXPECT_FINAL_TAG:-}
[[ "$TAG" =~ ^[0-9]{4}_[a-z0-9_]{1,60}$ ]] || die "set TEKA_RB_EXPECT_FINAL_TAG (e.g. 0027_v2_calendar_learning_days)"
SHA=$(git -C "$REPO" rev-parse --verify "$COMMIT^{commit}") || die "unknown commit $COMMIT"
S12=${SHA:0:12}
LAST=$(git -C "$REPO" show "$SHA:src/server/db/migrations/meta/_journal.json" | python3 -I -c 'import json,sys;print(json.load(sys.stdin)["entries"][-1]["tag"])')
[ "$LAST" = "$TAG" ] || die "the journal of $S12 ends at $LAST, not $TAG"

# Review R-7: local Docker only (same guard as run.sh; recorded below).
case "${DOCKER_HOST:-}" in ""|unix:///var/run/docker.sock|unix://"$HOME"/.docker/run/docker.sock) ;; *) die "DOCKER_HOST is set to a non-local endpoint: refusing";; esac
DCTX=$(docker context show) || die "docker context unavailable"
[[ "$DCTX" =~ ^(desktop-linux|default)$ ]] || die "active docker context '$DCTX' is not local: refusing"
DEP=$(docker context inspect "$DCTX" --format '{{.Endpoints.docker.Host}}') || die "docker context endpoint unavailable"
case "$DEP" in unix:///var/run/docker.sock|unix://"$HOME"/.docker/run/docker.sock) ;; *) die "docker context '$DCTX' points at '$DEP', not a local socket: refusing";; esac
export DOCKER_HOST="$DEP"; unset DOCKER_CONTEXT   # review Q-4: pinned for the whole run, child scripts included
DNAME=$(docker info --format '{{.Name}}') || die "docker daemon unavailable"
[[ "$DNAME" =~ ^(docker-desktop|colima|orbstack|$(hostname -s))$ ]] || die "docker daemon '$DNAME' is not the local Docker Desktop: refusing"
# Review R-6: the kit must be committed (its commit is recorded), unless --allow-dirty-kit (then status + diff are recorded).
KIT_HEAD=$(git -C "$REPO" rev-parse HEAD)
KIT_DIRTY=$(git -C "$REPO" status --porcelain -- scripts/v2/phase05c-rehearsal)
[ -z "$KIT_DIRTY" ] || [ "$ALLOW_DIRTY_KIT" = 1 ] || die "the kit has uncommitted changes (commit them, or pass --allow-dirty-kit to record and run them)"
# No duplicate: refuse if any rig of this rehearsal exists already.
for n in teka-p06c-rh-run-net teka-p06c-rh-sm-db teka-p06c-rh-sm-edge; do docker network inspect "$n" >/dev/null 2>&1 && die "$n exists: another rehearsal is running (or left over)"; done
[ -z "$(docker ps -aq --filter name=^teka-p06c-rh-)" ] || die "teka-p06c-rh-* containers exist: another rehearsal is running (or left over)"

# Review R-5: a fresh evidence directory only (stale files would be hashed into the new SHA256SUMS).
[ ! -e "$OUT" ] || [ -z "$(ls -A "$OUT")" ] || die "$OUT is not empty: use a new evidence directory"
mkdir -p "$OUT"; chmod 700 "$OUT"
mkdir "$OUT/.lock" 2>/dev/null || die "$OUT/.lock exists: a rehearsal holds this evidence directory"
python3 -I - "$OUT/docker-endpoint.json" "$DCTX" "$(docker info --format '{{json .Name}}|{{json .OperatingSystem}}|{{json .Architecture}}|{{json .ServerVersion}}')" "$KIT_HEAD" "$KIT_DIRTY" <<'PYDOCK'
import json, sys
out, ctx, info, head, dirty = sys.argv[1:6]
name, os_, arch, ver = (json.loads(x) for x in info.split("|"))
json.dump({"dockerContext": ctx, "dockerHostEnv": None, "daemon": {"name": name, "os": os_, "arch": arch, "version": ver},
           "kitCheckoutHead": head, "kitDirty": dirty.splitlines()}, open(out, "w"), indent=2)
PYDOCK
[ -z "$KIT_DIRTY" ] || git -C "$REPO" diff -- scripts/v2/phase05c-rehearsal >"$OUT/kit-dirty.diff"
WORK=$(mktemp -d "${TMPDIR:-/tmp}/teka-p06c-rh-$S12.XXXXXX"); chmod 700 "$WORK"
RC=0
finish() {
  local rc=$?; [ "$RC" != 0 ] || RC=$rc
  set +e
  python3 -I - "$OUT" "$RC" "$SHA" <<'PY'
import json, os, sys, time
out, rc, sha = sys.argv[1], int(sys.argv[2]), sys.argv[3]
r = {"commit": sha, "exit": rc, "finishedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
for k, p in (("run", "run/evidence/summary.json"), ("smoke", "smoke/evidence/summary.json"), ("operator", "smoke/evidence/operator-summary.json")):
    f = os.path.join(out, p)
    if os.path.exists(f):
        s = json.load(open(f)); r[k] = {"verdict": s.get("verdict"), "failed": s.get("failed")}
    else:
        r[k] = "NOT_RUN"
json.dump(r, open(os.path.join(out, "exit-receipt.json"), "w"), indent=2)
PY
  (cd "$OUT" && find . -type f ! -name SHA256SUMS ! -path './.lock/*' | LC_ALL=C sort | xargs shasum -a 256 > SHA256SUMS)
  if [ "$KEEP_WORK" = 0 ]; then chmod -R u+w "$WORK" 2>/dev/null; rm -rf "$WORK"; else echo "work directory kept (holds fictional secrets): $WORK"; fi
  rmdir "$OUT/.lock" 2>/dev/null
  note "exit $RC; receipt $OUT/exit-receipt.json"
  exit "$RC"
}
trap finish EXIT

note "candidate $SHA, expected final tag $TAG, work $WORK"
# ---------------------------------------------------------------- 2. exact release tree + kit overlay
git -C "$REPO" archive --format=tar -o "$WORK/ctx.tar" "$SHA"
mkdir -p "$WORK/tree"; tar -C "$WORK/tree" -xf "$WORK/ctx.tar"
KITREL=scripts/v2/phase05c-rehearsal
python3 -I - "$KIT" "$WORK/tree/$KITREL" "$OUT/kit-overlay.json" <<'PY'
import hashlib, json, os, sys
kit, tree, out = sys.argv[1:4]
rows = []
for name in sorted(os.listdir(kit)):
    p = os.path.join(kit, name)
    if not os.path.isfile(p) or name.startswith("."): continue
    k = hashlib.sha256(open(p, "rb").read()).hexdigest()
    t = os.path.join(tree, name)
    c = hashlib.sha256(open(t, "rb").read()).hexdigest() if os.path.exists(t) else None
    rows.append({"file": name, "kitSha256": k, "commitSha256": c, "differsFromCommit": k != c})
json.dump(rows, open(out, "w"), indent=2)
PY
rm -rf "$WORK/tree/$KITREL"; mkdir -p "$WORK/tree/$KITREL"
find "$KIT" -maxdepth 1 -type f ! -name '.*' -exec cp {} "$WORK/tree/$KITREL/" \;
# run.sh copies `git ls-files` of its repository: a throw-away index (no commit) lists exactly the tree.
git -C "$WORK/tree" init -q && git -C "$WORK/tree" add -A >/dev/null

# ---------------------------------------------------------------- 4. artifact hashes
KIT_HEAD=$KIT_HEAD python3 -I - "$WORK/tree" "$OUT/artifacts.json" "$SHA" "$(shasum -a 256 "$WORK/ctx.tar" | cut -d' ' -f1)" "$TAG" <<'PY'
import hashlib, json, os, sys
tree, out, sha, ctx, tag = sys.argv[1:6]
h = lambda p: hashlib.sha256(open(os.path.join(tree, p), "rb").read()).hexdigest()
mig = "src/server/db/migrations"
j = json.load(open(os.path.join(tree, mig, "meta/_journal.json")))
r = {"commit": sha, "gitArchiveSha256": ctx, "expectFinalTag": tag, "kitCheckoutHead": os.environ.get("KIT_HEAD"),
     "migrateSteps": os.environ.get("TEKA_RH_MIGRATE_STEPS"), "downScript": os.environ.get("TEKA_RH_DOWN_SCRIPT"), "downChain": os.environ.get("TEKA_RH_DOWN_CHAIN"),
     "journal": {"path": mig + "/meta/_journal.json", "sha256": h(mig + "/meta/_journal.json"), "entries": len(j["entries"]), "lastTag": j["entries"][-1]["tag"]},
     "migrations": [{"tag": e["tag"], "when": e["when"], "sha256": h(f"{mig}/{e['tag']}.sql")} for e in j["entries"]],
     "files": {p: h(p) for p in ("docs/v2-phase06/rollback-0027.sql", "docs/v2-phase07b1/enrollment/rollback-0028.sql", "docs/v2-phase07c/security/rollback-0029.sql", "docs/v2-phase07c/superadmin/rollback-0030.sql",
               "scripts/v2/media-backup/teka_media_backup.py", "scripts/v2/media-backup/teka_media_offsite.py", "deploy/ovh/backup/teka_restore_rehearsal.py",
               "scripts/db/production/production-db.ts", "deploy/ovh/db/provision-teka-production.sql",
               "deploy/ovh/backup/tests/fixtures/recovery_source_data.sql", "Dockerfile", "package-lock.json",
               "tools/production-migrator/package-lock.json", "deploy/ovh/compose.production.yaml", "deploy/ovh/compose.migrator-v2.yaml",
               "scripts/db/production/run.ts", "scripts/db/production/run-lib.ts") if os.path.exists(os.path.join(tree, p))}}
json.dump(r, open(out, "w"), indent=2)
print(json.dumps({"journalEntries": r["journal"]["entries"], "last": r["journal"]["lastTag"], "head": r["migrations"][-1]}))
PY

# ---------------------------------------------------------------- 3. candidate images (exact archive, production platform)
WEB_REF=teka-p06c-rh-web:$S12; OP_REF=teka-p06c-rh-operator:$S12
note "building $WEB_REF and $OP_REF (linux/amd64) from the archive"
docker build -q --platform linux/amd64 --target runtime --build-arg "TEKA_RELEASE_SHA=$SHA" -t "$WEB_REF" - <"$WORK/ctx.tar" >"$OUT/build-web.id" 2>"$OUT/build-web.log" || { RC=10; die "web build failed (build-web.log)"; }
docker build -q --platform linux/amd64 --target production-migrator --build-arg "TEKA_RELEASE_SHA=$SHA" -t "$OP_REF" - <"$WORK/ctx.tar" >"$OUT/build-operator.id" 2>"$OUT/build-operator.log" || { RC=11; die "operator build failed (build-operator.log)"; }
# Review R-8: the rehearsal tools image from the SAME archive (native platform; it only runs the harness): the Dockerfile `deps`
# stage (root lockfile) plus tools/test-runner (vitest, its own lockfile) for the learner stage.
TOOLS_DEPS_REF=teka-p06c-rh-tools-deps:$S12; TOOLS_REF=teka-p06c-rh-tools:$S12
docker build -q --target deps -t "$TOOLS_DEPS_REF" - <"$WORK/ctx.tar" >"$OUT/build-tools-deps.id" 2>"$OUT/build-tools-deps.log" || { RC=15; die "tools deps build failed"; }
mkdir -p "$WORK/toolsctx/tools/test-runner"
cp "$WORK/tree/tools/test-runner/package.json" "$WORK/tree/tools/test-runner/package-lock.json" "$WORK/toolsctx/tools/test-runner/"
printf 'FROM %s\nCOPY tools/test-runner/package.json tools/test-runner/package-lock.json ./tools/test-runner/\nRUN npm ci --prefix tools/test-runner --engine-strict\n' "$TOOLS_DEPS_REF" >"$WORK/toolsctx/Dockerfile"
docker build -q -t "$TOOLS_REF" "$WORK/toolsctx" >"$OUT/build-tools.id" 2>"$OUT/build-tools.log" || { RC=16; die "tools build failed"; }
docker image inspect -f '{"ref":"'"$TOOLS_REF"'","id":"{{.Id}}","platform":"{{.Os}}/{{.Architecture}}","workdir":"{{.Config.WorkingDir}}"}' "$TOOLS_REF" >"$OUT/tools-image.json"
for r in "$WEB_REF" "$OP_REF"; do
  docker image inspect -f '{"ref":"'"$r"'","id":"{{.Id}}","platform":"{{.Os}}/{{.Architecture}}","revision":"{{index .Config.Labels "org.opencontainers.image.revision"}}","title":"{{index .Config.Labels "org.opencontainers.image.title"}}","user":"{{.Config.User}}","layers":{{json .RootFS.Layers}}}' "$r"
done | python3 -I -c 'import json,sys;rows=[json.loads(l) for l in sys.stdin if l.strip()];json.dump(rows,open(sys.argv[1],"w"),indent=2);[print(r["ref"],r["id"],r["platform"],r["revision"]) for r in rows];sys.exit(0 if all(r["revision"]==sys.argv[2] and r["platform"]=="linux/amd64" for r in rows) else 1)' "$OUT/images.json" "$SHA" || { RC=12; die "image identity mismatch"; }

# ---------------------------------------------------------------- 5. exact V1 image
note "re-hashing the exact V1 archive"
python3 -I - "$V1_ARCHIVE_TAR" "$REF/image-archive-proof.json" "$OUT/v1-archive.json" "$V1_IMAGE" <<'PY' || { RC=13; die "V1 archive hash mismatch"; }
import hashlib, json, sys
tar, proof, out, img = sys.argv[1:5]
h = hashlib.sha256()
with open(tar, "rb") as f:
    for b in iter(lambda: f.read(1 << 20), b""): h.update(b)
p = json.load(open(proof))
r = {"archive": tar, "archiveSha256": h.hexdigest(), "proofArchiveSha256": p["archiveSha256"], "manifest": p["manifest"], "release": p["release"], "image": img}
r["ok"] = r["archiveSha256"] == r["proofArchiveSha256"] and p["manifest"] == img
json.dump(r, open(out, "w"), indent=2); print(json.dumps(r))
sys.exit(0 if r["ok"] else 1)
PY
V1ARGS=(--v1-image "$V1_IMAGE" --v1-proof "$REF/v1-exact-proof.json" --attested "$REF/attested-v1.json" --archive-proof "$REF/image-archive-proof.json")
bash "$WORK/tree/$KITREL/run.sh" v1check "${V1ARGS[@]}" --run-dir "$WORK/v1check" | tee "$OUT/v1-gate.json"
grep -q '"status":"EXACT_VERIFIED"' "$OUT/v1-gate.json" || { RC=14; die "exact V1 gate not verified"; }

export TEKA_RH_RUN_PREFIX=teka-p06c-rh-run TEKA_RH_RUN_LABEL_KEY=teka.p06c.rh.run
export TEKA_RH_SMOKE_PREFIX=teka-p06c-rh-sm TEKA_RH_SMOKE_LABEL_KEY=teka.p06c.rh.sm
export TEKA_RH_OPERATOR_IMAGE=$OP_REF TEKA_RH_CANDIDATE_WEB_IMAGE=$WEB_REF TEKA_RB_EXPECT_FINAL_TAG=$TAG

# ---------------------------------------------------------------- 6. `run` rehearsal
note "run.sh run"
rc_run=0; bash "$WORK/tree/$KITREL/run.sh" run "${V1ARGS[@]}" --tools-image "$TOOLS_REF" --run-dir "$WORK/run" >"$OUT/run.txt" 2>&1 || rc_run=$?
note "run.sh run exit $rc_run"
# ---------------------------------------------------------------- 7. smoke + operator + B2
note "operator.sh all"
# Phase 07-D.1 (TD-33): the `run` rig's catalogs of the same tree are the B2 copy's forward references.
export TEKA_RH_CATALOG_REF_DIR="$WORK/run/evidence"
rc_op=0; bash "$WORK/tree/$KITREL/operator.sh" all "${V1ARGS[@]}" --tools-image "$TOOLS_REF" --operator-image "$OP_REF" --scope full --run-dir "$WORK/smoke" >"$OUT/operator-all.txt" 2>&1 || rc_op=$?
note "operator.sh all exit $rc_op"

# ---------------------------------------------------------------- 8. evidence (no secret may leave the work directory)
for d in run smoke; do
  [ -d "$WORK/$d" ] || continue
  mkdir -p "$OUT/$d"
  for f in events.jsonl operator-events.jsonl log.txt; do [ -f "$WORK/$d/$f" ] && cp "$WORK/$d/$f" "$OUT/$d/"; done
  [ -d "$WORK/$d/evidence" ] && cp -R "$WORK/$d/evidence" "$OUT/$d/"
  [ -f "$WORK/$d/backups/b2/db.dump.age.sha256" ] && cp "$WORK/$d/backups/b2/db.dump.age.sha256" "$OUT/$d/b2-backup-ciphertext.sha256"
  for b in a b; do [ -d "$WORK/$d/backups/$b" ] && for f in db.dump globals.sql media.tar; do [ -f "$WORK/$d/backups/$b/$f.age.sha256" ] && cp "$WORK/$d/backups/$b/$f.age.sha256" "$OUT/$d/backup-$b-$f.age.sha256"; done; done
done
# Secret scan: every generated password / token / private key of the work directory must be absent from the evidence.
# Exit 3 = a secret was found; any other non-zero exit = the scan itself failed. Both quarantine the copy (fail closed), with
# distinct markers and messages.
scan_rc=0
python3 -I - "$WORK" "$OUT" <<'PY' || scan_rc=$?
import json, os, re, sys
work, out = sys.argv[1:3]
secrets = set()
for root, _, files in os.walk(work):
    parts = os.path.relpath(root, work).split(os.sep)
    if parts[0] == "tree" or "src" in parts: continue  # review F-4: compare path components below WORK, not substrings
    for f in files:
        p = os.path.join(root, f)
        if f in ("tools.env",):
            for l in open(p, errors="replace"):
                if "=" in l and ("PASSWORD" in l or "_URL" in l): secrets.add(l.split("=", 1)[1].strip())
        elif "/rbsec/" in p or f.endswith((".key", ".agekey", ".admin-pw")) or f.startswith("approver") and f.endswith(".key.pem"):
            try: t = open(p, errors="replace").read()
            except Exception: continue
            for tok in re.findall(r"[A-Za-z0-9+/=_-]{20,}", t): secrets.add(tok)
secrets = {s for s in secrets if len(s) >= 20}
if not secrets: sys.exit(4)  # review F-4: a scan that collected nothing is a failed scan, never a pass
pw = set()
for s in secrets:
    m = re.match(r"postgres(?:ql)?://[^:]+:([^@]+)@", s)
    pw.add(m.group(1) if m else s)
hits = []
for root, _, files in os.walk(out):
    for f in files:
        if f == "secret-scan.json": continue
        t = open(os.path.join(root, f), errors="replace").read()
        if any(s in t for s in pw if len(s) >= 20): hits.append(os.path.relpath(os.path.join(root, f), out))
json.dump({"secretsChecked": len(pw), "hits": hits, "scope": "every generated password, DSN password, token and private key of the work directory"}, open(os.path.join(out, "secret-scan.json"), "w"), indent=2)
print({"secretsChecked": len(pw), "hits": hits})
sys.exit(3 if hits else 0)
PY
if [ "$scan_rc" = 3 ]; then RC=20; chmod -R go-rwx "$OUT"; touch "$OUT/QUARANTINED-SECRET-FOUND"; die "a secret was found in the evidence copy: $OUT is quarantined (owner only) and must not be shared"; fi
if [ "$scan_rc" != 0 ]; then RC=21; chmod -R go-rwx "$OUT"; touch "$OUT/QUARANTINED-SCAN-FAILED"; die "the secret scan itself failed (exit $scan_rc): $OUT is quarantined (owner only) until it is scanned"; fi
chmod -R a+rX,go-w "$OUT"
python3 -I - "$OUT" <<'PY'
import json, os, sys
out = sys.argv[1]
a = json.load(open(os.path.join(out, "artifacts.json")))
a["images"] = json.load(open(os.path.join(out, "images.json")))
a["v1"] = json.load(open(os.path.join(out, "v1-archive.json")))
a["kitOverlay"] = json.load(open(os.path.join(out, "kit-overlay.json")))
for k, p in (("run", "run/evidence/summary.json"), ("smoke", "smoke/evidence/summary.json"), ("operator", "smoke/evidence/operator-summary.json")):
    f = os.path.join(out, p)
    a[k] = json.load(open(f)) if os.path.exists(f) else "NOT_RUN"
json.dump(a, open(os.path.join(out, "candidate.json"), "w"), indent=2)
PY
[ "$rc_run" = 0 ] && [ "$rc_op" = 0 ] || RC=30
