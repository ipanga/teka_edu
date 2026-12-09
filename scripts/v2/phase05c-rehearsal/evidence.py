#!/usr/bin/env python3
"""Evidence helper of the Phase 05-C rehearsal (run as: python3 -I evidence.py <command> ...). Standard library only.

  ev      <events.jsonl> <name> <status> [detail]     append one event (epoch milliseconds, no secret)
  now                                                  print epoch milliseconds
  fp-subset <before.json> <after.json> [prefix]        exit 0 iff every relation of BEFORE exists in AFTER with identical rows + digest
  fp-equal  <a.json> <b.json> [prefix]                 exit 0 iff both fingerprints are identical (optionally only relations starting with prefix;
                                                       a prefix matching no relation fails)
  fp-nonempty <fp.json> <relation>...                  exit 0 iff every named relation is present with at least one row
  list-equal <a.json> <b.json>                         exit 0 iff both are JSON lists, equal in length, order and every element
  journal-append <pre.json> <migrated.json> <v1-tag>   exit 0 iff migrated journal = pre journal + repository entries after the V1 tag
  v1proof   <proof.json> <image-ref> <image-id> [--attested F] [--archive F] [--platform P]
                                                       validate the exact-V1 proof (repo@sha256 ref, or a bare sha256 image ID that must equal
                                                       the inspected ID and the attested manifest digest); print the migration tag
  summary   <events.jsonl> <summary.json> <v1.json>    durations, RTO / RPO, verdict

Events carry names, statuses and fixed codes only. Nothing in this file reads a credential.
"""
import json
import re
import sys
import time

DIGEST_REF = re.compile(r"^[a-z0-9][a-z0-9./_-]*@sha256:[0-9a-f]{64}$")
IMAGE_ID = re.compile(r"^sha256:[0-9a-f]{64}$")
TAG = re.compile(r"^[0-9]{4}_[a-z0-9_]+$")
# An image that is a development or earlier-phase build can never stand in for the production rollback target.
SUBSTITUTE = re.compile(r"phase05|phase3|teka-qa|candidate|rollback-unverified|dec-auth|nextsec|remed|secdeps|nov-integ|:latest|:local", re.I)


def now_ms() -> int:
    return int(time.time() * 1000)


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def main(argv):
    cmd = argv[1] if len(argv) > 1 else ""
    if cmd == "now":
        print(now_ms())
    elif cmd == "ev":
        _, _, path, name, status, *detail = argv
        with open(path, "a", encoding="utf-8") as f:
            f.write(json.dumps({"t": now_ms(), "name": name, "status": status, "detail": " ".join(detail)[:300]}) + "\n")
    elif cmd == "fp-no-row-loss":
        # fp-no-row-loss <before.json> <after.json> <prefix>: no relation under PREFIX may exist in BEFORE and have fewer rows (or vanish) in AFTER.
        a, b, prefix = load(argv[2]), load(argv[3]), argv[4]
        bad = sorted(k for k, v in a.items() if k.startswith(prefix) and b.get(k, {}).get("rows", -1) < v["rows"])
        print(json.dumps({"ok": not bad, "relationsLosingRows": bad[:20]}))
        sys.exit(0 if not bad else 1)
    elif cmd in ("fp-subset", "fp-equal"):
        a, b = load(argv[2]), load(argv[3])
        prefix = argv[4] if len(argv) > 4 else ""  # optional: only relations whose name starts with this prefix
        a = {k: v for k, v in a.items() if k.startswith(prefix)}
        b = {k: v for k, v in b.items() if k.startswith(prefix)}
        if prefix and not a and not b:
            # Review R-4: a prefix that matches no relation would compare {} == {} and pass vacuously; refuse it.
            print(json.dumps({"ok": False, "differing": [], "relationsBefore": 0, "relationsAfter": 0, "problem": "prefix_matches_no_relation"}))
            sys.exit(1)
        if cmd == "fp-equal":
            ok = a == b
            diff = sorted(k for k in set(a) | set(b) if a.get(k) != b.get(k))
        else:
            diff = sorted(k for k, v in a.items() if b.get(k) != v)
            ok = not diff
        print(json.dumps({"ok": ok, "differing": diff[:20], "relationsBefore": len(a), "relationsAfter": len(b)}))
        sys.exit(0 if ok else 1)
    elif cmd == "fp-equal-except":
        # Phase 07-D: fp-equal-except <before.json> <after.json> <dropped-prefix>: every relation OUTSIDE the prefix is identical;
        # relations under the prefix (a down script that drops them by design, e.g. rollback-0030 drops teka_superadmin)
        # must have held ZERO rows in BEFORE (else rows were lost: a failure), and must be absent in AFTER.
        # Phase 07-D.1: one or more prefixes (argv[4:]; a down chain removes the objects of several migrations).
        a, b, prefix = load(argv[2]), load(argv[3]), tuple(argv[4:])
        if not prefix or not all(prefix):
            print(json.dumps({"ok": False, "problem": "empty_prefix"})); sys.exit(1)
        dropped = sorted(k for k in a if k.startswith(prefix))
        lost = [k for k in dropped if a[k].get("rows", -1) != 0]
        still = sorted(k for k in b if k.startswith(prefix))
        ka = {k: v for k, v in a.items() if not k.startswith(prefix)}
        kb = {k: v for k, v in b.items() if not k.startswith(prefix)}
        diff = sorted(k for k in set(ka) | set(kb) if ka.get(k) != kb.get(k))
        ok = not diff and not lost and not still and bool(dropped)
        print(json.dumps({"ok": ok, "differing": diff[:20], "droppedEmpty": [k for k in dropped if k not in lost], "rowsLost": lost,
                          "stillPresent": still, "relationsBefore": len(ka), "relationsAfter": len(kb)}))
        sys.exit(0 if ok else 1)
    elif cmd == "fp-nonempty":
        # fp-nonempty <fp.json> <relation>...: every named relation exists in the fingerprint and holds at least one row
        # (Phase 06, review R-1: an "equal" fingerprint of an empty relation proves nothing).
        a = load(argv[2])
        bad = [r for r in argv[3:] if a.get(r, {}).get("rows", 0) < 1]
        print(json.dumps({"ok": not bad and len(argv) > 3, "empty": bad, "rows": {r: a.get(r, {}).get("rows") for r in argv[3:]}}))
        sys.exit(0 if not bad and len(argv) > 3 else 1)
    elif cmd == "list-equal":
        # list-equal <a.json> <b.json>: both documents must be JSON lists and equal element by element, in order (journal dumps).
        a, b = load(argv[2]), load(argv[3])
        problems = []
        if not isinstance(a, list) or not isinstance(b, list):
            problems.append("not_a_list")
        elif len(a) != len(b):
            problems.append("length_differs")
        else:
            first = next((i for i, (x, y) in enumerate(zip(a, b)) if x != y), None)
            if first is not None:
                problems.append("first_differing_index_%d" % first)
        print(json.dumps({"ok": not problems, "problems": problems, "before": len(a) if isinstance(a, list) else None, "after": len(b) if isinstance(b, list) else None}))
        sys.exit(0 if not problems else 1)
    elif cmd == "journal-append":
        # journal-append <pre.json> <migrated.json> <v1-tag>: the migrated journal is EXACTLY the pre-deployment journal followed by the
        # repository entries after <v1-tag> (hash and timestamp), nothing else added, removed or altered.
        pre, mig, v1tag = load(argv[2]), load(argv[3]), argv[4]
        tags = [e["tag"] for e in mig["repository"]]
        problems = []
        if v1tag not in tags:
            problems.append("v1_tag_not_in_repository_journal")
            expected = []
        else:
            expected = [{"hash": e["sha256"], "createdAt": e["when"]} for e in mig["repository"][tags.index(v1tag) + 1 :]]
        before, after = pre["applied"], mig["applied"]
        if after[: len(before)] != before:
            problems.append("prefix_not_preserved")
        if after[len(before) :] != expected:
            problems.append("appended_entries_differ_from_repository")
        print(json.dumps({"ok": not problems, "problems": problems, "before": len(before), "after": len(after), "appended": len(after) - len(before), "expectedAppended": [e["createdAt"] for e in expected]}))
        sys.exit(0 if not problems else 1)
    elif cmd == "v1proof":
        # v1proof <proof.json> <image-ref> <inspected-image-id> [--attested F] [--archive F] [--platform OS/ARCH]
        # Exit codes: 0 valid; 3 BLOCKED (no / unusable proof). Never a substitute image.
        # The reference is EITHER an immutable repo@sha256:<64 hex> (as before) OR a bare immutable image ID sha256:<64 hex>
        # (an OCI archive imported with no tag). A bare ID must equal the inspected ID, the proof's image and imageId, AND the
        # attested manifest digest (--attested is then mandatory); a supplied archive proof must name the same manifest.
        path, ref, image_id = argv[2], argv[3], argv[4]
        opts = {}
        rest = argv[5:]
        while rest:
            if rest[0] in ("--attested", "--archive", "--platform") and len(rest) >= 2:
                opts[rest[0][2:]] = rest[1]
                rest = rest[2:]
            else:
                sys.exit("usage")
        problems = []
        bare = bool(IMAGE_ID.match(ref))
        if bare:
            if ref != image_id:
                problems.append("bare_image_id_differs_from_inspected_id")
        elif not DIGEST_REF.match(ref) or SUBSTITUTE.search(ref):
            problems.append("image_ref_not_an_immutable_production_reference")
        try:
            p = load(path)
        except Exception:
            p = {}
            problems.append("proof_unreadable")
        if p.get("image") != ref:
            problems.append("proof_names_another_image")
        if not IMAGE_ID.match(str(p.get("imageId", ""))) or p.get("imageId") != image_id:
            problems.append("local_image_id_differs_from_proof")
        if not TAG.match(str(p.get("migrationTag", ""))):
            problems.append("proof_lacks_observed_migration_tag")
        if not p.get("observedFrom"):
            problems.append("proof_lacks_observation_source")
        attested = {}
        if bare and "attested" not in opts:
            problems.append("bare_image_id_requires_attested_proof")
        if "attested" in opts:
            try:
                a = load(opts["attested"])
                attested = {
                    "manifestDigest": a["image"]["manifestDigest"],
                    "webManifestDigest": a["provenance"]["webManifestDigest"],
                    "platform": a["image"]["platform"],
                    "revision": a["image"]["revision"],
                }
                if attested["manifestDigest"] != image_id or attested["webManifestDigest"] != image_id:
                    problems.append("attested_manifest_differs_from_inspected_id")
            except Exception:
                problems.append("attested_proof_unreadable")
        if "archive" in opts:
            try:
                z = load(opts["archive"])
                if z.get("manifest") != image_id:
                    problems.append("archive_manifest_differs_from_inspected_id")
                if attested and z.get("release") != attested.get("revision"):
                    problems.append("archive_release_differs_from_attested_revision")
            except Exception:
                problems.append("archive_proof_unreadable")
        if "platform" in opts:
            if opts["platform"] != "linux/amd64":
                problems.append("image_platform_is_not_linux_amd64")
            if attested and attested.get("platform") != opts["platform"]:
                problems.append("image_platform_differs_from_attested")
        print(json.dumps({"ok": not problems, "problems": problems, "migrationTag": p.get("migrationTag"), "form": "bare_image_id" if bare else "repo_digest", "attestedRevision": attested.get("revision")}))
        sys.exit(0 if not problems else 3)
    elif cmd == "summary":
        events = [json.loads(line) for line in open(argv[2], encoding="utf-8")]
        v1 = load(argv[4])
        start, end = {}, {}
        status = {}
        for e in events:
            n = e["name"]
            if n.endswith(":start"):
                start[n[:-6]] = e["t"]
            elif n.endswith(":end"):
                end[n[:-4]] = e["t"]
                status[n[:-4]] = e["status"]
            else:
                status[n] = e["status"]
        steps = {k: {"ms": end[k] - start[k], "status": status.get(k)} for k in start if k in end}
        marks = {e["name"]: e["t"] for e in events if e["status"] == "MARK"}
        rpo = (marks["disaster"] - marks["backup_b_snapshot"]) if "disaster" in marks and "backup_b_snapshot" in marks else None
        rto = (marks["restore_verified"] - marks["disaster"]) if "restore_verified" in marks and "disaster" in marks else None
        failed = sorted(k for k, v in status.items() if v == "FAIL")
        not_exec = sorted(k for k, v in status.items() if v in ("NOT_EXECUTED", "BLOCKED"))
        if failed:
            verdict = "FAIL"
        elif v1.get("status") != "EXACT_VERIFIED" or not_exec:
            verdict = "PASS_WITH_BLOCKERS"
        else:
            verdict = "PASS"
        s = {
            "verdict": verdict,
            "failed": failed,
            "notExecutedOrBlocked": not_exec,
            "v1": v1,
            "rtoMs": rto,
            "rpoMs": rpo,
            "steps": steps,
            "scope": "synthetic local Docker rig teka-p05c; timings are NOT a production recovery-time estimate",
        }
        with open(argv[3], "w", encoding="utf-8") as f:
            json.dump(s, f, indent=1)
        print(json.dumps({k: s[k] for k in ("verdict", "failed", "notExecutedOrBlocked", "rtoMs", "rpoMs")}))
    else:
        sys.exit("usage")


main(sys.argv)
