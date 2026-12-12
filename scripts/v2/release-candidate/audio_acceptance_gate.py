#!/usr/bin/env python3
"""Release audio gate (owner directive 2026-12-11; policy teka-audio-acceptance/1.x). stdlib only, read-only.

    python3 -I audio_acceptance_gate.py --state <acceptance-state.json> --sums <SHA256SUMS of the state>
        (--manifest <pilot-manifest-09a1.json> | --lessons <lessons-318.json>) [--only <slot> ...] [--out <file>]

A lesson is audio-eligible only when EVERY audio file it ships (by sha256) is HUMAN_ACCEPTED or AUTO_ACCEPTED in the
frozen acceptance state. Unknown sha256 (changed bytes, a new version never evaluated) = not eligible. The state file
must match its SHA256SUMS line (frozen). Exit codes: 0 every selected lesson eligible; 1 at least one lesson not
eligible (listed with the files and reasons: exclude it from the release); 2 refused input (stale/unfrozen state,
unknown schema). Audio eligibility is NOT pedagogical approval, rights clearance, owner acceptance or authorization.
"""
import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

STATE_SCHEMA = "teka-v2-audio-acceptance/1"
# OWNER_POLICY_ACCEPTED (policy 2.x): covered by the owner's general approval of 2026-12-11 after the applicable automated
# checks, with no credible evidence of a consequential defect; never a listening event
ELIGIBLE = {"HUMAN_ACCEPTED", "AUTO_ACCEPTED", "OWNER_POLICY_ACCEPTED"}


def refuse(msg):
    print(json.dumps({"refused": msg}, ensure_ascii=False))
    raise SystemExit(2)


def load_state(state, sums):
    b = Path(state).read_bytes()
    want = None
    for line in Path(sums).read_text().splitlines():
        parts = line.split()
        if len(parts) == 2 and parts[1] == Path(state).name:
            want = parts[0]
    if not want or hashlib.sha256(b).hexdigest() != want:
        refuse("acceptance state does not match its SHA256SUMS (not frozen or modified)")
    d = json.loads(b)
    if d.get("schema") != STATE_SCHEMA:
        refuse("unknown acceptance-state schema %r" % d.get("schema"))
    # final review 09A2 MAJOR-1: release floor on EVERY state, not only states holding OWNER_POLICY_ACCEPTED. Policies
    # 1.x and 2.0-2.2 are historical (reviewed defects); their evidence stays readable, never releasable.
    mp = re.match(r"teka-audio-acceptance/(\d+)\.(\d+)\.", str(d.get("policy", "")))
    if not mp or (int(mp.group(1)), int(mp.group(2))) < (2, 3) or int(mp.group(1)) > 2:
        refuse("policy %r below the release floor teka-audio-acceptance/2.3" % d.get("policy"))
    # p09a2 review minor: OWNER_POLICY_ACCEPTED exists only under policy 2.x built with the owner decision record
    if any(f.get("state") == "OWNER_POLICY_ACCEPTED" for f in d.get("files") or []):
        op = ((((d.get("inputs") or {}).get("corrections") or {}).get("buildInputs") or {}).get("ownerPolicy")) or {}
        m = re.match(r"teka-audio-acceptance/2\.(\d+)\.", str(d.get("policy", "")))
        # fix-check 2 NEW-3: OWNER_POLICY_ACCEPTED only from policy >= 2.3 (2.0-2.2 had review defects)
        if not m or int(m.group(1)) < 3 or \
                op.get("id") != "OWNER-GENERAL-AUDIO-APPROVAL-2026-12-11" or \
                op.get("sha256") != "ee9395f9d89851c81836d374c5657e8592f976fe17679608211cdb14fa7c181b":
            refuse("OWNER_POLICY_ACCEPTED without policy 2.x and the owner decision record in buildInputs")
    return d, want


def lessons_from(manifest=None, lessons=None):
    out = []
    if manifest:
        m = json.loads(Path(manifest).read_text())
        for s in m["slots"]:
            out.append({"lesson": s["slot"], "lessonKey": s.get("lessonKey"),
                        "audio": [{"ref": a["ref"], "sha256": a["sha256"]} for a in s["audio"]]})
    else:
        m = json.loads(Path(lessons).read_text())
        for L in m["lessons"]:
            out.append({"lesson": "%s-%s" % (L["date"], L["grade"]), "lessonKey": L.get("lessonKey"),
                        "audio": [{"ref": "%s@%d" % (x["id"], x["version"]), "sha256": x["sha256"]}
                                  for x in L["media"] if x["kind"] == "audio"]})
    return out


def gate(state_doc, lessons, only=None):
    by = {f["sha256"]: f for f in state_doc["files"]}
    res = []
    if only:
        unknown = sorted(set(only) - {L["lesson"] for L in lessons})
        if unknown:   # review M1: a mistyped slot must never pass as « nothing to check »
            refuse("--only names lessons absent from the manifest: %s" % ", ".join(unknown))
    for L in lessons:
        if only and L["lesson"] not in only:
            continue
        bad = []
        if not L["audio"]:
            bad.append({"ref": None, "sha256": None, "state": "NO_AUDIO",
                        "reasons": ["the manifest lists no audio for this lesson: unexpected, check the manifest"]})
        for a in L["audio"]:
            f = by.get(a["sha256"])
            if f is None:
                bad.append({"ref": a["ref"], "sha256": a["sha256"], "state": "UNKNOWN",
                            "reasons": ["not in the acceptance state: changed or never evaluated bytes"]})
            elif f["state"] not in ELIGIBLE:
                bad.append({"ref": a["ref"], "sha256": a["sha256"], "state": f["state"], "reasons": f.get("reasonsFr") or f["reasons"]})
        res.append({"lesson": L["lesson"], "lessonKey": L["lessonKey"], "audioFiles": len(L["audio"]),
                    "audioEligible": not bad, "blocking": bad,
                    # the exact audio bytes this verdict covers (the operator binds a package to this list)
                    "audio": [{"ref": a["ref"], "sha256": a["sha256"],
                               "state": (by.get(a["sha256"]) or {}).get("state", "UNKNOWN")} for a in L["audio"]]})
    return res


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--state", required=True)
    ap.add_argument("--sums", required=True)
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--manifest")
    g.add_argument("--lessons")
    ap.add_argument("--only", action="append")
    ap.add_argument("--out")
    # 2.6 (TD-86, Phase 10-A): a package built after TD-86 names --min-policy 2.6, so a state from a policy that
    # cannot see credible transcriber substitutions is refused (the release floor for older states stays 2.3)
    ap.add_argument("--min-policy", help="MAJOR.MINOR floor above the 2.3 release floor, e.g. 2.6")
    a = ap.parse_args(argv)
    doc, sha = load_state(a.state, a.sums)
    if a.min_policy:
        mm = re.fullmatch(r"(\d+)\.(\d+)", a.min_policy)
        mp = re.match(r"teka-audio-acceptance/(\d+)\.(\d+)\.", str(doc.get("policy", "")))
        if not mm:
            refuse("--min-policy must be MAJOR.MINOR")
        if not mp or (int(mp.group(1)), int(mp.group(2))) < (int(mm.group(1)), int(mm.group(2))):
            refuse("policy %r below --min-policy %s" % (doc.get("policy"), a.min_policy))
    src = a.manifest or a.lessons
    src_sha = hashlib.sha256(Path(src).read_bytes()).hexdigest()
    if a.manifest:
        # review m3: the state must have been built from THIS manifest
        bound = (doc.get("inputs") or {}).get("pilotManifestSha256")
        if bound != src_sha:
            refuse("manifest sha256 %s is not the one the acceptance state was built from (%s)" % (src_sha, bound))
    res = gate(doc, lessons_from(a.manifest, a.lessons), set(a.only) if a.only else None)
    if not res:
        refuse("no lesson selected")
    out = {"schema": "teka-v2-audio-gate/1", "policy": doc["policy"], "acceptanceStateSha256": sha,
           "lessonSourceSha256": src_sha, "correctionsLedger": (doc.get("inputs") or {}).get("corrections"),
           "lessons": len(res), "audioEligible": sum(r["audioEligible"] for r in res),
           "excluded": [r["lesson"] for r in res if not r["audioEligible"]], "results": res,
           "notice": "Audio eligibility only; educator, rights, owner acceptance and each production authorization remain."}
    if a.min_policy:
        out["minPolicy"] = a.min_policy
    txt = json.dumps(out, ensure_ascii=False, indent=1) + "\n"
    if a.out:
        Path(a.out).write_text(txt, encoding="utf-8")
    print(json.dumps({k: out[k] for k in ("lessons", "audioEligible", "excluded", "acceptanceStateSha256")}, ensure_ascii=False))
    return 0 if all(r["audioEligible"] for r in res) else 1


if __name__ == "__main__":
    sys.exit(main())
