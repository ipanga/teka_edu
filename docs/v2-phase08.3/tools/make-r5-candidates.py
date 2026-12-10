#!/usr/bin/env python3
"""Phase 08.3 release stream: r5 candidate lesson sources = the 08.2 r3 binding, with every slot that has an
OWNER-ACCEPTED adopted version (speech stream adoption.json) moved to that version (coordinator: prefer human-accepted
bytes). Proposal/evidence only: output goes to a new directory outside the repository, never into content/.

    python3 -I make-r5-candidates.py --bind <r3 bind dir> --adoption <adoption.json> --lessons <lessons-318.json>
        --owner-export <owner export.json> --out <new dir>

Review #6 MINOR-3: the adoption file's ownerDecision is not trusted alone. Every adopted row must be accepted
(« accepter », not also refused) on exactly its candidate sha256 in the owner export FILE. That file's sha256 must equal
the pinned build_audio_status.OWNER_EXPORT_SHA256 (0823dbc0…). Any mismatch exits non-zero before anything is written.

For each adopted row (adoptedVersion set; the 2026-09-03 pilot refs are left to the edition-3 source):
  * every lesson of lessons-318 that pins <mediaId>@<from> is taken from the r3 binding when it is bound there, else from
    the repository source; ONLY the version of that mediaId's refs changes (from, or the r3 regeneration version, to the
    adopted version); the parsed documents are checked to differ in nothing else;
  * media-add.json per month = the r3 entries still referenced + the adopted files (sha256 re-verified, transcript of
    the replaced version from the base month root, duration from the WAV header);
  * binding.json records each lesson change and binding (status HUMAN_ACCEPTED_ADOPTED or the r3 status).
"""
import argparse, hashlib, json, os, re, shutil, sys, wave

E = "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence"
ROOTS = {"september": E + "/v2-september-2026/media-root", "october": E + "/v2-october-2026/media-root-v1",
         "november": E + "/v2-november-2026/media-root-v5", "december": E + "/phase07c/content/dec-media-root-r4",
         "january": E + "/v2-january-2027/media-root-v2"}
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
REF = re.compile(r'("mediaId": "([A-Za-z0-9._:-]+)",\s*"version": )(\d+)')


def sha(p):
    return hashlib.sha256(open(p, "rb").read()).hexdigest()


def main():
    ap = argparse.ArgumentParser()
    for k in ("--bind", "--adoption", "--lessons", "--owner-export", "--out"):
        ap.add_argument(k, required=True)
    a = ap.parse_args()
    if os.path.exists(a.out):
        sys.exit("out exists")
    adoption = json.load(open(a.adoption))
    assert adoption.get("schema") == "teka-v2-p083-adoption/1"
    adir = os.path.dirname(os.path.abspath(a.adoption))
    lessons = json.load(open(a.lessons))["lessons"]
    rows = [r for r in adoption["rows"] if r.get("adoptedVersion") and not r["mediaId"].startswith("MED2-PILOT-")]
    sys.path.insert(0, os.path.join(REPO, "scripts", "v2", "release-candidate"))
    import build_audio_status as BAS
    try:
        accepted = BAS.owner_acceptances(a.owner_export)
    except BAS.Refused as e:
        sys.exit("REFUSED: %s" % e)
    for r in rows:
        if r.get("ownerDecision") != "accepter":
            sys.exit("adopted without owner acceptance: %s" % r["adoptedVersion"])
        if r.get("candidateSha256") not in accepted:
            sys.exit("REFUSED: the owner export does not accept %s (%s)" % (r["adoptedVersion"], str(r.get("candidateSha256"))[:12]))
    man = {m: {(x["mediaId"], x["version"]): x for x in json.load(open(os.path.join(p, "manifest.json")))["assets"]} for m, p in ROOTS.items()}
    files, adds, changes, binds = {}, {}, [], []
    # start from the r3 binding
    for m in ROOTS:
        for dp, _, fs in os.walk(os.path.join(a.bind, m, "content")):
            for f in fs:
                rel = os.path.relpath(os.path.join(dp, f), os.path.join(a.bind, m))
                files[(m, rel)] = open(os.path.join(dp, f), encoding="utf-8").read()
        adds[m] = {(x["mediaId"], x["version"]): x for x in json.load(open(os.path.join(a.bind, m, "media-add.json")))}
    r3 = json.load(open(os.path.join(a.bind, "binding.json"))) if os.path.exists(os.path.join(a.bind, "binding.json")) else None
    moved = {}
    for r in rows:
        mid, frm = r["ref"].rsplit("@", 1)
        frm = int(frm)
        new = int(r["adoptedVersion"].rsplit("@", 1)[1])
        src = os.path.join(adir, "audio", r["candidateSha256"] + ".wav")
        if sha(src) != r["candidateSha256"]:
            sys.exit("adopted bytes differ: %s" % r["adoptedVersion"])
        hit = [l for l in lessons if any(x.get("id") == mid and x.get("version") == frm for x in l.get("media") or [])]
        if not hit:
            sys.exit("no lesson pins %s" % r["ref"])
        for l in hit:
            m, rel = l["month"], l["source"]["path"]
            if (m, rel) not in files:
                files[(m, rel)] = open(os.path.join(REPO, rel), encoding="utf-8").read()
            text = files[(m, rel)]
            seen = set()

            def sub(mt):
                if mt.group(2) != mid:
                    return mt.group(0)
                seen.add(int(mt.group(3)))
                return mt.group(1) + str(new)
            text2 = REF.sub(sub, text)
            if not seen or not seen <= {frm} | {v for (i, v) in adds[m] if i == mid}:
                sys.exit("%s: unexpected versions %s of %s" % (rel, sorted(seen), mid))

            def strip(o):
                if isinstance(o, dict):
                    return {k: (None if k == "version" and o.get("mediaId") == mid else strip(v)) for k, v in o.items()}
                if isinstance(o, list):
                    return [strip(v) for v in o]
                return o
            if strip(json.loads(text)) != strip(json.loads(text2)):
                sys.exit("%s: unexpected difference" % rel)
            files[(m, rel)] = text2
            changes.append({"month": m, "file": rel, "date": l["date"], "grade": l["grade"], "mediaId": mid, "from": frm,
                            "replacedInR3": sorted(seen - {frm}), "to": new})
            base = man[m].get((mid, frm))
            if base is None:
                sys.exit("%s@%d not in the %s root" % (mid, frm, m))
            if (mid, new) in man[m]:
                sys.exit("%s@%d already in the %s root" % (mid, new, m))
            w = wave.open(src)
            adds[m][(mid, new)] = {"mediaId": mid, "version": new, "kind": "audio", "mime": "audio/wav", "sha256": r["candidateSha256"],
                                   "bytes": os.path.getsize(src), "releaseEligibility": "isolated_evaluation_only",
                                   "transcriptFr": base["transcriptFr"], "durationMs": round(w.getnframes() / w.getframerate() * 1000), "source": src}
            moved[(m, mid)] = new
        binds.append({"mediaId": mid, "candidate": r["adoptedVersion"], "sha256": r["candidateSha256"], "status": "HUMAN_ACCEPTED_ADOPTED",
                      "loop": "p083 adoption: owner-accepted 08.2 comparison render, byte-identical", "replaces": r["ref"]})
    # keep only add entries still referenced by some candidate file of the month
    os.makedirs(a.out)
    counts = {}
    for m in ROOTS:
        refd = set()
        for (mm, rel), text in files.items():
            if mm == m:
                refd |= {(x.group(2), int(x.group(3))) for x in REF.finditer(text)}
                p = os.path.join(a.out, m, rel)
                os.makedirs(os.path.dirname(p), exist_ok=True)
                with open(p, "x", encoding="utf-8") as fh:
                    fh.write(text)
        keep = [v for k, v in sorted(adds[m].items()) if k in refd]
        dropped = sorted("%s@%d" % k for k in adds[m] if k not in refd)
        with open(os.path.join(a.out, m, "media-add.json"), "x") as fh:
            json.dump(keep, fh, indent=1, ensure_ascii=False)
        counts[m] = {"lessonFiles": sum(1 for (mm, _) in files if mm == m), "mediaAdd": len(keep), "droppedR3Unreferenced": dropped}
    doc = {"schema": "teka-p083-r5-binding/1", "status": "built_unapproved (local candidates; adopted versions are owner-accepted test renders, productionApproved false)",
           "base": os.path.abspath(a.bind), "adoption": {"file": os.path.abspath(a.adoption), "sha256": sha(a.adoption)},
           "counts": counts, "adoptedRowsUsed": len(rows), "lessonChanges": changes, "adoptedBindings": binds}
    with open(os.path.join(a.out, "binding-r5.json"), "x") as fh:
        json.dump(doc, fh, indent=1, ensure_ascii=False)
    print(json.dumps({"out": a.out, "lessonFiles": len(files), "adopted": len(rows), "lessonChanges": len(changes),
                      "perMonth": {m: [c["lessonFiles"], c["mediaAdd"], len(c["droppedR3Unreferenced"])] for m, c in counts.items()}}))


if __name__ == "__main__":
    main()
