"""Phase 08.3 (speech): selective-regeneration plan for an EXPLICIT list of media (same format as selective.make_plan,
rendered by the unchanged `teka_audio.selective render`).

    run-module.sh <OUT> teka_audio.selective_p083 plan --ids /out/ids.json

ids.json: {"why": "...", "items": [{"id": "<media>@<version of the batch item>", "reason": "..."}]}.

Used for owner-directed candidates only: the five COMPARE owner questions (policy-correct candidate shown next to the
accepted original; the accepted original is never touched) and owner comments « ply, s muet » (plyː, anti-hiss).
Same planner as the 08.2 regeneration (rules p082.3, antihiss_ply=True), same request key, same « plus » guard; every
render gets a NEW version (selective.render_plan + teka_audio.versions); nothing is bound or approved here.
"""
import argparse
import json
from pathlib import Path

from .selective import changed_words, plus_guard_violations, request_key


def make_plan(ids_file, out, ev="/ev", content="/content/v2"):
    from .lingref.corpus import markup_overrides
    from .markup import auto_markup, strip, versions
    from .plan import Planner
    from .profiles import load_profile, make_provider
    spec = json.loads(Path(ids_file).read_text(encoding="utf-8"))
    items = {x["id"]: x for x in json.loads((Path(ev) / "phase08/audioqa/batch/results.json").read_text(encoding="utf-8"))["items"]}
    prof = load_profile("siwis-07b-poc")
    pl = Planner(make_provider(prof), antihiss_ply=True)
    over, set07d, cands = markup_overrides(content, ev)
    rows, groups, errors = [], {}, []
    for s in spec["items"]:
        it = items.get(s["id"])
        if it is None:
            errors.append({"id": s["id"], "error": "not a Phase 08 batch item"})
            continue
        mid = it["id"].split("@")[0]
        mk = over.get(mid, (None,))[0]
        if mk is None or strip(mk) != it["text"]:
            mk = auto_markup(it["text"])
        plan = pl.build_markup(it["id"], mk, it["grade"], {"mediaRef": it["id"]})
        if plan["needsRecording"]:
            errors.append({"id": it["id"], "error": "needs a recording slot (human track)"})
            continue
        bad = plus_guard_violations(plan, it["text"])
        if bad:
            errors.append({"id": it["id"], "error": "plus guard: %s" % bad})
            continue
        key = request_key(plan, prof)
        g = groups.setdefault(key, {"key": key, "planSha256": plan["planSha256"], "grade": it["grade"], "markup": mk,
                                    "text": it["text"], "items": [], "tier": "P0-plus"})
        g["items"].append(it["id"])
        rows.append({"id": it["id"], "mediaId": mid, "sha256": it["sha256"], "text": it["text"], "grade": it["grade"],
                     "role": it["role"], "month": it["month"], "lessons": it.get("lessons"), "batchStatus": it["status"],
                     "ownerRegenerate": False, "explicitReason": s["reason"], "changedWords": changed_words(plan),
                     "requestKey": key, "tier": "P0-plus", "in07dSet": mid in set07d, "in07d1Candidates": mid in cands,
                     "requestedPhonemes": [x["phonemes"] for x in plan["segments"] if x["type"] == "speech"]})
    doc = {"schema": "teka-v2-selective-plan/1", "variant": "p083-explicit", "why": spec["why"], "versions": versions(),
           "profile": "siwis-07b-poc", "dryRun": True, "itemsScanned": len(spec["items"]), "affectedItems": len(rows),
           "requestGroups": len(groups), "antihissPly": True, "errors": errors, "items": rows,
           "groups": list(groups.values())}
    Path(out).mkdir(parents=True, exist_ok=True)
    (Path(out) / "selective-plan.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return doc


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["plan"])
    ap.add_argument("--ids", required=True)
    ap.add_argument("--out", default="/out")
    a = ap.parse_args(argv)
    d = make_plan(a.ids, a.out)
    print("items %d groups %d errors %s" % (d["affectedItems"], d["requestGroups"], d["errors"]))
    for r in d["items"]:
        print(r["id"], r["requestedPhonemes"])


if __name__ == "__main__":
    main()
