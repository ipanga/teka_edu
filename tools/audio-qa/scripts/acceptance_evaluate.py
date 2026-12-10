#!/usr/bin/env python3
"""Evaluate an acceptance-sampling draw against listening decisions (deterministic; per listener; c = 0; escalation).
Version 2 (independent review #3: MAJOR-A, MAJOR-B, MINOR-B).

    python3 tools/audio-qa/scripts/acceptance_evaluate.py --manifest <EV>/phase083/review/sampling-v3/sample-definitive.json \
        --export <teka-ecoute-083-….json> [--export …] (--ledger <decisions-ledger.json> | --no-ledger) \
        [--adjudication <adj.json> … --qualified-reviewer "<name>" [--owner-may-adjudicate]] \
        [--frame-set sept-jan] [--stage 1] [--qualified-role francophone] [--require-qualified-accept] \
        [--cause <sha256>=B.liaison_obligatory,B.number] [--out result.json]

Before evaluating it REDRAWS the sample from the frozen frames, plan and the manifest's phrase and refuses any mismatch
(mode, phrase, seed, rows, n1/n2, freeze commit; for a definitive manifest also the committed draw registry). Every
decision record is kept per listener (listener + role + export sha256); any non-accept is a defect unless a qualified
reviewer's adjudication record resolves it. Any heard defect on any file of a group's frame (from any export, the
ledger, another frame set or C/D listening) blocks and escalates that group.

Adjudication file: {"schema": "teka-p083-adjudication/1", "adjudications": [{"sha256", "decision", "reviewer",
"role", "reason", "at"}]}; only roles given by --qualified-role count.
"""
import argparse
import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "audio-qa"))
from teka_audio_qa import sample_eval as S  # noqa: E402

REGISTRY = ROOT / "docs" / "v2-phase08.3" / "sampling" / "definitive-draws.json"


def h(b):
    return hashlib.sha256(b).hexdigest()


def git(*a):
    return subprocess.run(["git", "-C", str(ROOT)] + list(a), capture_output=True, text=True)


def check_freeze_commit(man, record_path):
    rel = str(Path(record_path).resolve().relative_to(ROOT))
    if git("diff", "--quiet", "HEAD", "--", rel).returncode:
        return "freeze record differs from HEAD"
    last = git("log", "-1", "--format=%H", "--", rel).stdout.strip()
    got = (man.get("freezeCommit") or "").split(" ")[0]
    if not last or got != last:
        return "manifest freezeCommit %r is not the commit of the freeze record (%s)" % (got[:12], last[:12])
    return None


def registry_draws():
    rel = str(REGISTRY.relative_to(ROOT))
    show = git("show", "HEAD:" + rel)
    return (json.loads(show.stdout).get("draws", []) if show.returncode == 0 else None), rel


def check_registry(man, manifest_bytes, content_digest):
    """Review #3 MINOR-A, review #4 MINOR-4/5: the definitive manifest must have exactly one committed registry entry
    for its frame content, with matching seed, phraseSha256 and manifestSha256, unchanged since the commit that first
    added it; the working-tree registry must equal HEAD."""
    draws, rel = registry_draws()
    if draws is None:
        return "no committed definitive-draw registry"
    if git("diff", "--quiet", "HEAD", "--", rel).returncode:
        return "definitive-draw registry differs from HEAD (working tree modified)"
    hits = [e for e in draws if e.get("framesContentDigest") == content_digest]
    if len(hits) != 1:
        return "%d registry entries for this frame content (exactly 1 required)" % len(hits)
    e = hits[0]
    if e.get("seed") != man.get("seed"):
        return "registry seed differs from the manifest seed"
    if e.get("phraseSha256") != h((man.get("phrase") or "").encode()):
        return "registry phraseSha256 differs from the manifest phrase"
    if e.get("manifestSha256") != h(manifest_bytes):
        return "registry manifestSha256 differs from the manifest bytes"
    first = git("log", "--all", "--reverse", "--format=%H", "-S", content_digest, "--", rel).stdout.split()
    if not first:
        return "no commit adds the registry entry"
    then = git("show", first[0] + ":" + rel)
    orig = [x for x in json.loads(then.stdout).get("draws", []) if x.get("framesContentDigest") == content_digest] if then.returncode == 0 else []
    if orig != [e]:
        return "registry entry changed since the commit that first added it (%s)" % first[0][:12]
    return None


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--export", action="append", required=True)
    lg = ap.add_mutually_exclusive_group(required=True)
    lg.add_argument("--ledger", action="append", help="owner decisions ledger(s) (review #4 MINOR-6: required, or --no-ledger)")
    lg.add_argument("--no-ledger", action="store_true", help="evaluate without any ledger (stated in the result)")
    ap.add_argument("--adjudication", action="append", default=[])
    ap.add_argument("--frame-set", default="sept-jan")
    ap.add_argument("--stage", type=int, default=1, choices=[1, 2])
    ap.add_argument("--qualified-role", action="append", help="role(s) allowed to adjudicate (default: francophone)")
    ap.add_argument("--qualified-reviewer", action="append", default=[],
                    help="exact name(s) of the qualified reviewer(s); an adjudication by anyone else is ignored")
    ap.add_argument("--owner-may-adjudicate", action="store_true",
                    help="explicitly allow role « owner » to adjudicate (refused by default)")
    ap.add_argument("--require-qualified-accept", action="store_true",
                    help="an acceptance counts only if a qualified role gave it")
    ap.add_argument("--cause", action="append", default=[])
    ap.add_argument("--skip-git-checks", action="store_true", help="tests only: result is marked UNVERIFIED")
    ap.add_argument("--out")
    a = ap.parse_args(argv)
    qroles = tuple(r for r in (a.qualified_role or S.DEFAULT_QUALIFIED_ROLES) if r != "owner" or a.owner_may_adjudicate)
    mb = Path(a.manifest).read_bytes()
    man = json.loads(mb)
    rec = json.load(open(man["freezeRecord"], encoding="utf-8"))
    fb = Path(rec["framesFile"]).read_bytes()
    if h(fb) != rec["framesSha256"]:
        raise SystemExit("REFUSED: frames changed since the freeze")
    popf = Path(rec["framesFile"]).parent.parent / "population" / "population.jsonl"
    if h(popf.read_bytes()) != rec["populationSha256"] or man.get("populationSha256") != rec["populationSha256"]:
        raise SystemExit("REFUSED: population changed since the freeze, or the manifest names another population")
    if rec.get("schema") != "teka-p083-acceptance-freeze/3":
        raise SystemExit("REFUSED: freeze record is not v3")
    frames_all = json.loads(fb)
    bad = S.verify_manifest(man, frames_all, rec["framesSha256"], rec["plans"])
    if not a.skip_git_checks:
        e = check_freeze_commit(man, man["freezeRecord"])
        if e:
            bad.append(e)
        if man.get("mode") == "definitive":
            e = check_registry(man, mb, S.frames_content_digest(frames_all))
            if e:
                bad.append(e)
    if bad:
        raise SystemExit("REFUSED: manifest is not the recomputed draw:\n  " + "\n  ".join(bad))
    reasons = {}
    for line in open(popf, encoding="utf-8"):
        it = json.loads(line)
        reasons.setdefault(it["sha256"], set()).update(it["reasons"])
    reasons = {k: sorted(v) for k, v in reasons.items()}
    frames = frames_all["frameSets"][a.frame_set]["groups"]
    records, meta = [], []
    for p in a.export:
        b = Path(p).read_bytes()
        e = json.loads(b)
        if e.get("schema") != "teka-v2-listening-083-decisions/1":
            raise SystemExit("REFUSED: not an 08.3 export: %s" % e.get("schema"))
        records += S.records_from_export(e, h(b))
        meta.append({"exportSha256": h(b), "listener": e.get("listener"), "role": e.get("role"),
                     "device": e.get("device"), "pageBuild": e.get("pageBuild"), "exportedAt": e.get("exportedAt")})
    known = set((rec.get("ledgerAtFreeze") or {}).get("imports") or [])
    frame_shas = {x for b in frames_all["frameSets"].values() for v in b["groups"].values() for x in v}
    ledgers, dropped = [], []
    for p in (a.ledger or []):
        lb = Path(p).read_bytes()
        kept, dr = S.ledger_split(S.records_from_ledger(json.loads(lb)), known, frame_shas)
        records += kept
        dropped += dr
        ledgers.append({"path": str(Path(p).resolve()), "sha256": h(lb), "kept": len(kept), "droppedKnownAtFreeze": len(dr)})
    heard = {r["sha256"] for r in records}
    adj_docs, adj_files = [], []
    for p in a.adjudication:
        b = Path(p).read_bytes()
        adj_docs.append(json.loads(b))
        adj_files.append({"path": str(Path(p).resolve()), "sha256": h(b)})
    adj, rejected = S.adjudications_merge(adj_docs, heard, set(a.qualified_reviewer), qroles, a.owner_may_adjudicate)
    status = S.file_status(records, adj, qroles, a.require_qualified_accept)
    causes = {}
    for c in a.cause:
        sha, codes = c.split("=", 1)
        causes[sha] = [x for x in codes.split(",") if x]
    r = S.evaluate(man, a.frame_set, a.stage, status, reasons, frames, causes)
    draws, _ = registry_draws()
    r.update({"exports": meta, "ledgers": ledgers if not a.no_ledger else "NONE (--no-ledger)",
              "ledgerRecordsDroppedKnownAtFreeze": [{"sha256": d["sha256"], "decision": d["decision"], "source": d["source"]} for d in dropped],
              "adjudicationFiles": adj_files, "qualifiedReviewers": a.qualified_reviewer,
              "ownerMayAdjudicate": a.owner_may_adjudicate,
              "definitiveDrawsInRegistry": draws or [],
              "adjudicationsRejected": rejected, "qualifiedRoles": list(qroles),
              "requireQualifiedAccept": a.require_qualified_accept, "manifestSha256": h(mb),
              "gitChecks": "SKIPPED (test run: UNVERIFIED)" if a.skip_git_checks else "passed"})
    print("%s, stage %d, %s%s" % (a.frame_set, a.stage, r["drawKind"],
                                  "  [UNVERIFIED: git checks skipped]" if a.skip_git_checks else ""))
    for g, v in r["groups"].items():
        print("  %-11s drawn %3d  accepted %3d  defects %d (+%d elsewhere in frame)  undecided %d  -> %s" % (
            g, v["drawn"], v["accepted"], len(v["defectsHeardInSample"]), len(v["defectsHeardElsewhereInFrame"]),
            v["undecided"], v["status"]))
    for g, why in r["escalations"].items():
        print("  ESCALATE %s: %s" % (g, "; ".join(why[:4]) + (" …" if len(why) > 4 else "")))
    print("  ledger: %s" % ("NONE (--no-ledger)" if a.no_ledger else "; ".join("%s sha256 %s (kept %d, dropped %d known at freeze)" % (
        l["path"], l["sha256"][:16], l["kept"], l["droppedKnownAtFreeze"]) for l in ledgers)))
    if dropped:
        print("  dropped %d ledger record(s) known at the freeze (imports %s):" % (len(dropped), sorted(known)))
        for d in dropped:
            print("    %s %s (%s)" % (d["sha256"], d["decision"], d["source"]))
    print("  definitive draws in the committed registry: %d%s" % (len(draws or []), "".join(
        "\n    %s frames-content %s seed %s… drawn %s" % (e.get("manifest"), str(e.get("framesContentDigest"))[:16],
                                                          str(e.get("seed"))[:12], e.get("drawnAt")) for e in (draws or []))))
    for f in adj_files:
        print("  adjudication file %s sha256 %s" % (f["path"], f["sha256"]))
    for x in rejected:
        print("  adjudication ignored: %s %s (%s)" % (x.get("sha256"), x.get("decision"), x["rejectedBecause"]))
    if a.out:
        Path(a.out).write_text(json.dumps(r, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    sys.exit(main())
