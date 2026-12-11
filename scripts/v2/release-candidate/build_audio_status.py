#!/usr/bin/env python3
"""Phase 08.3: build the teka-v2-p082-audio-status/1 input of reconcile_candidate.py (automated statuses only).

    python3 -I build_audio_status.py --whatif <plus-batch-decisions.jsonl> --binding <binding.json> [--binding ...]
        --lessons <lessons-318.json> [--adoption <adoption.json> --owner-export <owner export.json>
        [--owner-export-sha256 <sha256>]] --out <new file>

The committed form of the coordinator's r4 one-off (phase082/readiness/reconciliation/p082-results-r4/build-status.py):
with the same inputs it writes byte-identical output (proved in LESSON-RECONCILIATION.md). Rows:
  * every verifier « plus » what-if row: {sha256, ref, status: whatIfStatus} (a proposal; the most cautious status wins
    in the reconciliation);
  * every bound regeneration candidate of every --binding (schema teka-p082-regen-binding/1, or
    teka-p083-pilot-binding/1 for a new 2026-09-03 baseline edition): {sha256, ref: the REPLACED id@version, newRef,
    replacesSha256: the replaced file's pinned sha256, status: AUTO_PASS | HUMAN_REVIEW_REQUIRED (FOCUSED_REVIEW)};
  * optional --adoption (speech stream, Phase 08.3: owner-accepted 08.2 comparison renders registered, byte-identical,
    as NEW release versions): {sha256, ref: replaced, newRef, replacesSha256, status: UNVERIFIED}. The human acceptance
    itself is NOT taken from this file: the reconciliation reads it from the owner export, on the same sha256. Review #6
    MINOR-3: every adopted row is ALSO checked here against the owner export file itself, whose sha256 must equal the
    pinned OWNER_EXPORT_SHA256 (or --owner-export-sha256): role owner, decision « accepter » on exactly the adopted
    candidate sha256, and no « refuser » on it. A mismatch refuses the run (exit 2): fail closed. Review #8 MAJOR-2
    (Phase 09-A): an acceptance row without recorded playback (plays + passagePlays = 0) is an unplayed decision: the
    adopted version stays a registered candidate, marked « ownerAcceptance: unplayed_decision », pending listening.
Nothing here is a human decision. Refuses (exit 2) on any inconsistency; never overwrites.
"""
import argparse
import hashlib
import json
import os
import sys


def _load_shared_playback():
    """THE shared « played » definition (tools/audio-prep/teka_audio/playback.py, review #9 MINOR-5)."""
    import importlib.util as _u
    from pathlib import Path as _P
    _p = _P(__file__).resolve().parents[3] / "tools" / "audio-prep" / "teka_audio" / "playback.py"
    _s = _u.spec_from_file_location("teka_shared_playback", _p)
    _m = _u.module_from_spec(_s)
    _s.loader.exec_module(_m)
    return _m


PB = _load_shared_playback()

STATUS = {"FOCUSED_REVIEW": "HUMAN_REVIEW_REQUIRED", "AUTO_PASS": "AUTO_PASS"}
BINDING_SCHEMAS = ("teka-p082-regen-binding/1", "teka-p083-pilot-binding/1")
# The owner's 12:04 listening export of 2026-12-10 (phase083/owner-export/teka-verif-082-003c3bb8c3d1f432-...json).
OWNER_EXPORT_SHA256 = "0823dbc067ff5cf11e9d7a833f82f7305148c6b81a7f9fa5d3d0429330c026ff"


class Refused(Exception):
    pass


def need(cond, msg):
    if not cond:
        raise Refused(msg)


def is_sha(v):
    return isinstance(v, str) and len(v) == 64 and all(c in "0123456789abcdef" for c in v)


def is_ref(v):
    return isinstance(v, str) and "@" in v and v.rsplit("@", 1)[1].isdigit() and bool(v.rsplit("@", 1)[0])


def pins_of(lessons_doc):
    pin = {}

    def walk(o):
        if isinstance(o, dict):
            if "id" in o and "version" in o and "sha256" in o:
                pin["%s@%s" % (o["id"], o["version"])] = o["sha256"]
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
    walk(lessons_doc)
    return pin


def binding_rows(b, label, pin):
    need(isinstance(b, dict) and b.get("schema") in BINDING_SCHEMAS, "%s: binding schema not in %s" % (label, BINDING_SCHEMAS))
    frm = {}
    for les in b.get("lessons") or []:
        for c in les.get("changes") or []:
            need(frm.get(c["mediaId"], c["from"]) == c["from"], "%s: %s replaces two versions" % (label, c["mediaId"]))
            frm[c["mediaId"]] = c["from"]
    rows = []
    for x in b.get("bindings") or []:
        mid = x["mediaId"]
        need(mid in frm, "%s: bound %s has no lesson change" % (label, mid))
        need(x.get("status") in STATUS, "%s: %s status %r is never bound" % (label, mid, x.get("status")))
        need(is_sha(x.get("sha256")) and is_ref(x.get("candidate")) and x["candidate"].rsplit("@", 1)[0] == mid,
             "%s: %s candidate/sha256 malformed" % (label, mid))
        o = "%s@%s" % (mid, frm[mid])
        need(o in pin, "%s: replaced %s is not pinned in --lessons" % (label, o))
        rows.append({"sha256": x["sha256"], "ref": o, "status": STATUS[x["status"]], "replacesSha256": pin[o],
                     "newRef": x["candidate"],
                     "source": "speech p082 regeneration candidate (built_unapproved): " + label})
    return rows


def played(f, exported_at=None, schema=None):
    """Playback evidence of one export row: THE shared definition (tools/audio-prep/teka_audio/playback.py)."""
    return PB.played(f, exported_at, schema=schema)[0]


def owner_acceptances(path, expected_sha256=OWNER_EXPORT_SHA256, with_unplayed=False):
    """sha256 set of every file the owner accepted in the export WITH recorded playback (and refused by nobody in it).
    with_unplayed=True returns (played, unplayed): unplayed = accepted without any recorded playback (review #8
    MAJOR-2: owner intent kept, NOT listening evidence). Fail closed."""
    raw = open(path, "rb").read()
    digest = hashlib.sha256(raw).hexdigest()
    need(digest == expected_sha256, "%s: owner export sha256 %s is not the pinned %s" % (path, digest, expected_sha256))
    doc = json.loads(raw)
    need(isinstance(doc, dict) and doc.get("schema") == "teka-v2-listening-082-decisions/1" and doc.get("role") == "owner"
         and isinstance(doc.get("files"), list), "%s: not an owner teka-v2-listening-082-decisions/1 export" % path)
    accepted, unplayed, refused = set(), set(), set()
    for f in doc["files"]:
        if f.get("decision") == "accepter":
            (accepted if played(f, doc.get("exportedAt"), doc.get("schema")) else unplayed).add(f.get("sha256"))
        elif f.get("decision") == "refuser":
            refused.add(f.get("sha256"))
    unplayed -= accepted
    if with_unplayed:
        return accepted - refused, unplayed - refused
    return accepted - refused


def adoption_rows(doc, label, pin, accepted=None, unplayed=frozenset()):
    """Accepted shapes (refused otherwise, with the expected fields named):
    {schema: <contains "adoption">, adopted|adoptions|files: [{sha256, newRef, replacesRef|originalRef|itemRef|testRef}]}
    or the speech stream's teka-v2-p083-adoption/1 (and --routing-fixes teka-v2-p083-routing-fixes/1: statusFixes
    AUTO_PASS -> FOCUSED_REVIEW applied to the bound row with the same newRef and sha256; never toward less caution): rows[{ref, candidateSha256, adoptedVersion|null, ownerDecision}]
    testRef is the 08.2 comparison name « <id>-at-<v>__<variant> » (replaced ref <id>@<v>)."""
    need(isinstance(doc, dict) and "adoption" in str(doc.get("schema", "")), "%s: not an adoption document" % label)
    items = next((doc[k] for k in ("adopted", "adoptions", "files", "rows") if isinstance(doc.get(k), list)), None)
    need(items is not None, "%s: expected a list under adopted|adoptions|files|rows" % label)
    rows = []
    for e in items:
        if doc.get("schema") == "teka-v2-p083-adoption/1":
            # speech stream form: rows[{ref (replaced), candidateSha256, adoptedVersion|null, ownerDecision}]
            if not e.get("adoptedVersion"):
                continue  # not adopted (refused, undecided or a condition failed): never a replacement
            need(e.get("ownerDecision") == "accepter", "%s: %s adopted without an owner acceptance" % (label, e.get("adoptedVersion")))
            e = {"sha256": e.get("candidateSha256"), "newRef": e.get("adoptedVersion"), "replacesRef": e.get("ref")}
        sha, new = e.get("sha256"), e.get("newRef")
        old = e.get("replacesRef") or e.get("originalRef") or e.get("itemRef")
        if old is None and isinstance(e.get("testRef"), str) and "-at-" in e["testRef"]:
            mid, ver = e["testRef"].split("__", 1)[0].rsplit("-at-", 1)
            old = "%s@%s" % (mid, ver)
        need(is_sha(sha) and is_ref(new) and is_ref(old),
             "%s: each adoption needs sha256, newRef (id@version) and replacesRef|originalRef|itemRef|testRef" % label)
        need(new.rsplit("@", 1)[0] == old.rsplit("@", 1)[0], "%s: %s does not replace %s" % (label, new, old))
        need(accepted is not None and (sha in accepted or sha in unplayed),
             "%s: %s: the owner export does not accept sha256 %s" % (label, new, sha[:12]))
        need(old in pin, "%s: replaced %s is not pinned in --lessons" % (label, old))
        row = {"sha256": sha, "ref": old, "status": "UNVERIFIED", "replacesSha256": pin[old], "newRef": new,
               "source": "speech p083 adoption (owner-accepted bytes registered as a new version): " + label}
        if sha not in accepted:
            # review #8 MAJOR-2: accepted WITHOUT recorded playback -> a registered candidate pending listening
            row["ownerAcceptance"] = "unplayed_decision (not listening evidence; pending listening)"
        rows.append(row)
    return rows


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--whatif", required=True)
    p.add_argument("--binding", action="append", required=True)
    p.add_argument("--lessons", required=True)
    p.add_argument("--adoption", action="append", default=[])
    p.add_argument("--routing-fixes", action="append", default=[])
    p.add_argument("--owner-export")
    p.add_argument("--owner-export-sha256", default=OWNER_EXPORT_SHA256)
    p.add_argument("--out", required=True)
    a = p.parse_args(argv)
    try:
        need(not os.path.exists(a.out), "output exists (never overwritten)")
        rows = [json.loads(line) for line in open(a.whatif) if line.strip()]
        pin = pins_of(json.load(open(a.lessons)))
        files = [{"sha256": r["sha256"], "ref": r["ref"], "status": r["whatIfStatus"],
                  "source": "verifier plus-batch-policy whatIf (proposal)"} for r in rows]
        for path in a.binding:
            files += binding_rows(json.load(open(path)), path, pin)
        accepted = None
        if a.adoption:
            need(a.owner_export is not None, "--adoption needs --owner-export (adoptions are checked against the owner export)")
            accepted, unplayed = owner_acceptances(a.owner_export, a.owner_export_sha256, with_unplayed=True)
        for path in a.adoption:
            files += adoption_rows(json.load(open(path)), path, pin, accepted, unplayed)
        for path in a.routing_fixes:
            doc = json.load(open(path))
            need(doc.get("schema") == "teka-v2-p083-routing-fixes/1", "%s: not a routing-fixes document" % path)
            for fx in doc.get("statusFixes") or []:
                # only toward MORE caution (AUTO_PASS -> FOCUSED_REVIEW); the row must exist with the same newRef AND sha256
                need(fx.get("from") == "AUTO_PASS" and fx.get("to") in STATUS and STATUS[fx["to"]] != "AUTO_PASS",
                     "%s: %s is not a fix toward more caution" % (path, fx.get("newRef")))
                hit = [f for f in files if f.get("newRef") == fx.get("newRef") and f["sha256"] == fx.get("sha256")]
                need(len(hit) >= 1, "%s: %s@%s is in no binding row" % (path, fx.get("newRef"), str(fx.get("sha256"))[:12]))
                for f in hit:
                    need(f["status"] == "AUTO_PASS", "%s: %s is not AUTO_PASS in the binding" % (path, fx["newRef"]))
                    f["status"] = STATUS[fx["to"]]
                    f["source"] = f.get("source", "binding") + " + routing fix (speech stream)"
        seen = {}
        for f in files:
            if "newRef" in f:
                need(seen.setdefault(f["newRef"], f["sha256"]) == f["sha256"],
                     "%s names two byte sets across the inputs (TD-52 shape)" % f["newRef"])
        fd = os.open(a.out, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644)
        with os.fdopen(fd, "w") as handle:
            json.dump({"schema": "teka-v2-p082-audio-status/1", "files": files}, handle, indent=1)
    except Refused as e:
        print("REFUSED: %s" % e, file=sys.stderr)
        return 2
    with open(a.out, "rb") as handle:
        digest = hashlib.sha256(handle.read()).hexdigest()
    print(json.dumps({"out": a.out, "files": len(files), "sha256": digest}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
