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
from teka_audio_qa import draw_registry as DR  # noqa: E402

REGISTRY = ROOT / "docs" / "v2-phase08.3" / "sampling" / "definitive-draws.json"


def h(b):
    return hashlib.sha256(b).hexdigest()


def git(*a):
    return subprocess.run(["git", "-C", str(ROOT)] + list(a), capture_output=True, text=True)


def repo_path(p):
    """Review #5 item 6: repo paths in manifests are repo-relative; resolve them against ROOT. Any path error -> None."""
    try:
        q = Path(p)
        q = (ROOT / q) if not q.is_absolute() else q
        q.resolve().relative_to(ROOT.resolve())
        return q
    except (TypeError, ValueError, OSError):
        return None


def check_freeze_commit(man, record_path):
    q = repo_path(record_path)
    if q is None:
        return "freeze record path %r is not inside this repository" % (record_path,)
    rel = str(q.resolve().relative_to(ROOT.resolve()))
    if git("ls-files", "--error-unmatch", rel).returncode:
        return "freeze record not tracked by git"
    if git("diff", "--quiet", "HEAD", "--", rel).returncode:
        return "freeze record differs from HEAD"
    last = git("log", "-1", "--format=%H", "--", rel).stdout.strip()
    got = (man.get("freezeCommit") or "").split(" ")[0]
    if not last or got != last:
        return "manifest freezeCommit %r is not the commit of the freeze record (%s)" % (got[:12], last[:12])
    return None


def registry_draws():
    show = git("show", "HEAD:" + DR.REL)
    return (json.loads(show.stdout).get("draws", []) if show.returncode == 0 else None), DR.REL


def check_anchor(anchor, first, manifest_bytes):
    """Review #7 M1: the owner-held anchor « <draw commit>:<manifest sha256> », recorded outside the repository before
    listening, must name the commit that first added the draw entry and the manifest bytes being evaluated. A local
    repository cannot prove that no re-roll happened by history rewriting or in another clone; the anchor can."""
    if not anchor or ":" not in anchor:
        return "a definitive evaluation needs --draw-anchor <draw commit>:<manifest sha256> (the owner's anchor)"
    c, m = anchor.strip().split(":", 1)
    if len(c) < 12 or not first.startswith(c.lower()):
        return "draw anchor commit %s is not the commit that first added the registry entry (%s)" % (c[:12], first[:12])
    if m.lower() != h(manifest_bytes):
        return "draw anchor manifest sha256 differs from the manifest bytes"
    return None


def check_registry(man, manifest_bytes, content_digest, anchor=None):
    """Review #3 MINOR-A, review #4 MINOR-4/5, review #5 MINOR-R5-1: exactly one committed draw entry for the frame
    content, matching seed / phraseSha256 / manifestSha256, unchanged since the commit that first added it, registry
    clean; and if a phrase was pre-registered (first committed pre-registration, history included), the phrase hashes
    to it."""
    draws, rel = registry_draws()
    if draws is None:
        return "no committed definitive-draw registry"
    why = DR.clean_state(ROOT)
    if why:
        return why
    key = "drawn:" + content_digest
    hits = [e for e in draws if e.get("drawKey") == key]
    if len(hits) != 1:
        return "%d registry draw entries for this frame content (exactly 1 required)" % len(hits)
    e = hits[0]
    if e.get("seed") != man.get("seed"):
        return "registry seed differs from the manifest seed"
    ph = h((man.get("phrase") or "").encode())
    if e.get("phraseSha256") != ph:
        return "registry phraseSha256 differs from the manifest phrase"
    pre = DR.preregistered(ROOT, content_digest)
    if pre and pre != ph:
        return "manifest phrase does not hash to the pre-registered phrase sha256"
    if e.get("manifestSha256") != h(manifest_bytes):
        return "registry manifestSha256 differs from the manifest bytes"
    first = DR.first_commit_with(ROOT, key)
    if not first:
        return "no commit adds the registry entry"
    orig = [x for x in (DR.at_commit(ROOT, first) or {}).get("draws", []) if x.get("drawKey") == key]
    if orig != [e]:
        return "registry entry changed since the commit that first added it (%s)" % first[:12]
    return check_anchor(anchor, first, manifest_bytes)


LEDGER_REL = "docs/v2-phase08.3/audio/decisions-ledger.json"


def _from_history(top, rel, sha):
    for c in subprocess.run(["git", "-C", str(top), "log", "--all", "--format=%H", "--", rel], capture_output=True, text=True).stdout.split():
        b = subprocess.run(["git", "-C", str(top), "show", c + ":" + rel], capture_output=True).stdout
        if b and h(b) == sha:
            return b
    return None


def freeze_ledger_bytes(info):
    """Review #5 MINOR-R5-2, review #7 m2: the ledger bytes as they were at the freeze (sha256 recorded in freeze v3).
    Looked up, in order: the recorded path (file, then its git history); the repo-relative ledger of THIS repository
    (file, then its git history). None if nothing matches the recorded sha256."""
    sha = info.get("sha256")
    lp = Path(info.get("path") or "/nonexistent")
    if lp.is_file() and h(lp.read_bytes()) == sha:
        return lp.read_bytes()
    if lp.parent.is_dir():
        top = subprocess.run(["git", "-C", str(lp.parent), "rev-parse", "--show-toplevel"], capture_output=True, text=True).stdout.strip()
        if top:
            b = _from_history(top, str(lp.resolve().relative_to(Path(top).resolve())), sha)
            if b:
                return b
    local = ROOT / LEDGER_REL
    if local.is_file() and h(local.read_bytes()) == sha:
        return local.read_bytes()
    return _from_history(ROOT, LEDGER_REL, sha)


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
    ap.add_argument("--draw-anchor", help="definitive evaluation: the owner's anchor <draw commit>:<manifest sha256>, "
                                          "recorded outside the repository before listening (required)")
    ap.add_argument("--skip-git-checks", action="store_true", help="tests only: result is marked UNVERIFIED")
    ap.add_argument("--out")
    a = ap.parse_args(argv)
    qroles = tuple(r for r in (a.qualified_role or S.DEFAULT_QUALIFIED_ROLES) if r != "owner" or a.owner_may_adjudicate)
    mb = Path(a.manifest).read_bytes()
    man = json.loads(mb)
    rq = repo_path(man.get("freezeRecord"))
    if rq is None or not rq.exists():
        raise SystemExit("REFUSED: manifest freezeRecord %r does not resolve inside this repository" % (man.get("freezeRecord"),))
    rec = json.load(open(rq, encoding="utf-8"))
    if not Path(rec["framesFile"]).is_file():
        raise SystemExit("REFUSED: frozen frames file missing: %s" % rec["framesFile"])
    fb = Path(rec["framesFile"]).read_bytes()
    if h(fb) != rec["framesSha256"]:
        raise SystemExit("REFUSED: frames changed since the freeze")
    popf = Path(rec["framesFile"]).parent.parent / "population" / "population.jsonl"
    if not popf.is_file():
        raise SystemExit("REFUSED: frozen population file missing: %s" % popf)
    if h(popf.read_bytes()) != rec["populationSha256"] or man.get("populationSha256") != rec["populationSha256"]:
        raise SystemExit("REFUSED: population changed since the freeze, or the manifest names another population")
    if rec.get("schema") != "teka-p083-acceptance-freeze/3":
        raise SystemExit("REFUSED: freeze record is not v3")
    frames_all = json.loads(fb)
    anchor_check = "not checked (preview draw or git checks skipped)"
    bad = S.verify_manifest(man, frames_all, rec["framesSha256"], rec["plans"])
    if not a.skip_git_checks:
        e = check_freeze_commit(man, man["freezeRecord"])
        if e:
            bad.append(e)
        if man.get("mode") == "definitive":
            e = check_registry(man, mb, S.frames_content_digest(frames_all), a.draw_anchor)
            anchor_check = e or "passed"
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
        if e.get("schema") not in ("teka-v2-listening-083-decisions/1", "teka-v2-listening-09a-decisions/1"):
            raise SystemExit("REFUSED: not an 08.3 / 09-A export: %s" % e.get("schema"))
        records += S.records_from_export(e, h(b))
        meta.append({"exportSha256": h(b), "listener": e.get("listener"), "role": e.get("role"),
                     "device": e.get("device"), "pageBuild": e.get("pageBuild"), "exportedAt": e.get("exportedAt")})
    if a.require_qualified_accept and not a.qualified_reviewer:
        raise SystemExit("REFUSED: --require-qualified-accept needs --qualified-reviewer <exact name>")
    lat = rec.get("ledgerAtFreeze") or {}
    known = set(lat.get("imports") or [])
    frame_shas = {x for b in frames_all["frameSets"].values() for v in b["groups"].values() for x in v}
    ledgers, dropped = [], []
    if a.ledger:
        fb0 = freeze_ledger_bytes(lat) if lat.get("sha256") else None
        if fb0 is None:
            raise SystemExit("REFUSED: the freeze-time ledger (sha256 %s) cannot be found (file or git history)" % lat.get("sha256"))
        frz = S.records_from_ledger(json.loads(fb0))
        frz_droppable = sum(1 for r in frz if r["sha256"] not in frame_shas)
    for p in (a.ledger or []):
        lb = Path(p).read_bytes()
        kept, dr = S.ledger_split(S.records_from_ledger(json.loads(lb)), frz, frame_shas)
        if h(lb) != lat.get("sha256") and len(dr) != frz_droppable:
            raise SystemExit("REFUSED: ledger %s (sha256 %s) differs from the freeze-time ledger and does not contain every "
                             "freeze-time record unchanged (%d of %d matched)" % (p, h(lb)[:16], len(dr), frz_droppable))
        records += kept
        dropped += dr
        ledgers.append({"path": str(Path(p).resolve()), "sha256": h(lb), "freezeTimeSha256": lat.get("sha256"),
                        "sameAsFreeze": h(lb) == lat.get("sha256"), "kept": len(kept), "droppedKnownAtFreeze": len(dr)})
    # review #8 BLOCKER-1: « heard » means a decision record WITH recorded playback evidence
    heard = {r["sha256"] for r in records if r.get("played")}
    # review #12 NOTE-B: adjudication admission needs listening by the adjudicator's own role (roles never pooled)
    heard_by_role = {}
    for r in records:
        if r.get("played"):
            heard_by_role.setdefault(r.get("role") or "", set()).add(r["sha256"])
    unplayed_accepts = sorted({r["sha256"] for r in records if r["decision"] in S.ACCEPT and not r.get("played")})
    adj_docs, adj_files = [], []
    for p in a.adjudication:
        b = Path(p).read_bytes()
        adj_docs.append(json.loads(b))
        adj_files.append({"path": str(Path(p).resolve()), "sha256": h(b)})
    adj, rejected = S.adjudications_merge(adj_docs, heard_by_role, set(a.qualified_reviewer), qroles, a.owner_may_adjudicate)
    status = S.file_status(records, adj, qroles, a.require_qualified_accept, set(a.qualified_reviewer))
    causes = {}
    for c in a.cause:
        sha, codes = c.split("=", 1)
        causes[sha] = [x for x in codes.split(",") if x]
    r = S.evaluate(man, a.frame_set, a.stage, status, reasons, frames, causes)
    if a.skip_git_checks:
        # review #5 N1: without git checks nothing is accepted, whatever the listening says
        for v in r["groups"].values():
            v["statusIfVerified"] = v["status"]
            v["status"] = "UNVERIFIED (git checks skipped)"
        r["acceptedGroups"] = []
    draws, _ = registry_draws()
    r.update({"exports": meta, "ledgers": ledgers if not a.no_ledger else "NONE (--no-ledger)",
              "ledgerRecordsDroppedKnownAtFreeze": [{"sha256": d["sha256"], "decision": d["decision"], "source": d["source"]} for d in dropped],
              "adjudicationFiles": adj_files, "qualifiedReviewers": a.qualified_reviewer,
              "ownerMayAdjudicate": a.owner_may_adjudicate,
              "definitiveDrawsInRegistry": draws or [],
              "adjudicationsRejected": rejected, "qualifiedRoles": list(qroles),
              "requireQualifiedAccept": a.require_qualified_accept, "manifestSha256": h(mb),
              "drawAnchor": {"given": a.draw_anchor, "check": anchor_check},
              "unplayedAcceptances": {"count": len(unplayed_accepts), "rule": "not listening evidence; never counted",
                                      "sha256": unplayed_accepts},
              "gitChecks": "SKIPPED (test run: UNVERIFIED)" if a.skip_git_checks else "passed"})
    print("%s, stage %d, %s%s" % (a.frame_set, a.stage, r["drawKind"],
                                  "  [UNVERIFIED: git checks skipped]" if a.skip_git_checks else ""))
    for g, v in r["groups"].items():
        print("  %-11s drawn %3d  accepted %3d  defects %d (+%d elsewhere in frame)  undecided %d  -> %s" % (
            g, v["drawn"], v["accepted"], len(v["defectsHeardInSample"]), len(v["defectsHeardElsewhereInFrame"]),
            v["undecided"], v["status"]))
    for g, why in r["escalations"].items():
        print("  ESCALATE %s: %s" % (g, "; ".join(why[:4]) + (" …" if len(why) > 4 else "")))
    print("  draw anchor: %s (check: %s)" % (a.draw_anchor or "none", anchor_check))
    print("  unplayed acceptances (not counted, review #8): %d" % len(unplayed_accepts))
    print("  ledger: %s" % ("NONE (--no-ledger)" if a.no_ledger else "; ".join("%s sha256 %s (kept %d, dropped %d known at freeze)" % (
        l["path"], l["sha256"][:16], l["kept"], l["droppedKnownAtFreeze"]) for l in ledgers)))
    if dropped:
        print("  dropped %d ledger record(s) identical to freeze-time records (ledger %s…, imports %s):" % (
            len(dropped), str(lat.get("sha256"))[:16], sorted(known)))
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
