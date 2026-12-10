#!/usr/bin/env python3
"""Evaluate an acceptance-sampling draw against listening decisions (deterministic; per listener; c = 0; escalation).
Version 2 (independent review #3: MAJOR-A, MAJOR-B, MINOR-B).

    python3 tools/audio-qa/scripts/acceptance_evaluate.py --manifest <EV>/phase083/review/sampling-v2/sample-definitive.json \
        --export <teka-ecoute-083-….json> [--export …] [--ledger <decisions-ledger.json>] [--adjudication <adj.json>] \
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


def check_registry(man):
    rel = str(REGISTRY.relative_to(ROOT))
    show = git("show", "HEAD:" + rel)
    if show.returncode:
        return "no committed definitive-draw registry"
    reg = json.loads(show.stdout)
    hits = [e for e in reg.get("draws", []) if e.get("framesSha256") == man.get("framesSha256")]
    if len(hits) != 1 or hits[0].get("seed") != man.get("seed"):
        return "definitive draw not (uniquely) recorded in the committed registry for these frames and seed"
    return None


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--export", action="append", required=True)
    ap.add_argument("--ledger", action="append", default=[], help="owner decisions ledger(s); non-accepts count as defects")
    ap.add_argument("--adjudication", action="append", default=[])
    ap.add_argument("--frame-set", default="sept-jan")
    ap.add_argument("--stage", type=int, default=1, choices=[1, 2])
    ap.add_argument("--qualified-role", action="append", help="role(s) allowed to adjudicate (default: francophone)")
    ap.add_argument("--require-qualified-accept", action="store_true",
                    help="an acceptance counts only if a qualified role gave it")
    ap.add_argument("--cause", action="append", default=[])
    ap.add_argument("--skip-git-checks", action="store_true", help="tests only: result is marked UNVERIFIED")
    ap.add_argument("--out")
    a = ap.parse_args(argv)
    qroles = tuple(a.qualified_role or S.DEFAULT_QUALIFIED_ROLES)
    mb = Path(a.manifest).read_bytes()
    man = json.loads(mb)
    rec = json.load(open(man["freezeRecord"], encoding="utf-8"))
    fb = Path(rec["framesFile"]).read_bytes()
    if h(fb) != rec["framesSha256"]:
        raise SystemExit("REFUSED: frames changed since the freeze")
    popf = Path(rec["framesFile"]).parent.parent / "population" / "population.jsonl"
    if h(popf.read_bytes()) != rec["populationSha256"] or man.get("populationSha256") != rec["populationSha256"]:
        raise SystemExit("REFUSED: population changed since the freeze, or the manifest names another population")
    frames_all = json.loads(fb)
    bad = S.verify_manifest(man, frames_all, rec["framesSha256"], rec["plans"])
    if not a.skip_git_checks:
        e = check_freeze_commit(man, man["freezeRecord"])
        if e:
            bad.append(e)
        if man.get("mode") == "definitive":
            e = check_registry(man)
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
    for p in a.ledger:
        records += S.ledger_new_defects_only(S.records_from_ledger(json.load(open(p, encoding="utf-8"))), reasons)
    adj, rejected = {}, []
    for p in a.adjudication:
        ok, rj = S.adjudications_valid(json.load(open(p, encoding="utf-8")), qroles)
        adj.update(ok)
        rejected += rj
    status = S.file_status(records, adj, qroles, a.require_qualified_accept)
    causes = {}
    for c in a.cause:
        sha, codes = c.split("=", 1)
        causes[sha] = [x for x in codes.split(",") if x]
    r = S.evaluate(man, a.frame_set, a.stage, status, reasons, frames, causes)
    r.update({"exports": meta, "ledgers": a.ledger, "adjudicationsRejected": rejected, "qualifiedRoles": list(qroles),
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
    if rejected:
        print("  %d adjudication record(s) ignored (role not qualified or incomplete)" % len(rejected))
    if a.out:
        Path(a.out).write_text(json.dumps(r, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    sys.exit(main())
