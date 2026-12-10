#!/usr/bin/env python3
"""Phase 08.3 (speech), task 8: identical-bytes groups over the 4,726 batch items + every 08.2 / 08.3 regenerated
version + the adopted versions, and the human decisions that cover each byte set. Host, stdlib, read-only inputs.

    python3 -I dedupe_p083.py <ledger /5> <out.json>

A human decision covers the bytes (sha256). It applies to another USE of the same bytes only when the context is the
same (speech_state.reuse_check: text, role, request). This report lists, per byte set, its uses, whether their contexts
agree on text and role (the request of stored library files is not recorded at render time: it is reported as
unknown, so reuse_check refuses to transfer a decision between such uses until the request is proven equal).
"""
import glob
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")


def jl(p):
    return [json.loads(x) for x in Path(p).read_text(encoding="utf-8").splitlines() if x.strip()]


def main(ledger, out):
    led = json.loads(Path(ledger).read_text(encoding="utf-8"))
    items = json.loads((EV / "phase08/audioqa/batch/results.json").read_text(encoding="utf-8"))["items"]
    role = {x["id"].split("@")[0]: x["role"] for x in items}
    uses = defaultdict(list)
    for it in items:
        uses[it["sha256"]].append({"ref": it["id"], "kind": "batch", "text": it["text"], "role": it["role"]})
    seen = set()
    for f in sorted(glob.glob(str(EV / "phase08[23]/speech/*/decisions-a[12].jsonl"))):
        for d in jl(f):
            k = (d["newRef"], d["sha256"])
            if k in seen:
                continue
            seen.add(k)
            uses[d["sha256"]].append({"ref": d["newRef"], "kind": "regen:" + Path(f).parent.name, "text": d["text"],
                                      "role": d.get("role") or role.get(d["newRef"].split("@")[0]),
                                      "decision": d["decision"]})
    ad = json.loads((EV / "phase083/speech/adoption/adoption.json").read_text(encoding="utf-8"))
    cmp_ = {r["sha256"]: r for r in json.loads((EV / "phase083/speech/adoption/compare.json").read_text())["rows"]}
    for r in ad["rows"]:
        if r["adoptedVersion"]:
            uses[r["candidateSha256"]].append({"ref": r["adoptedVersion"], "kind": "adopted",
                                               "text": cmp_[r["candidateSha256"]]["text"],
                                               "role": role.get(r["mediaId"])})
    dec = defaultdict(list)
    for d in led["decisions"]:
        if d.get("sha256") and d.get("decision"):
            dec[d["sha256"]].append({"import": d.get("import"), "decision": d["decision"], "where": d.get("where")})
    groups = []
    for sha, us in uses.items():
        texts = {u["text"] for u in us}
        roles = {u["role"] for u in us}
        ds = dec.get(sha, [])
        groups.append({"sha256": sha, "uses": us, "nUses": len(us), "texts": len(texts), "roles": sorted(roles, key=str),
                       "contextAgrees": len(texts) == 1 and len(roles) == 1, "decisions": ds,
                       "decisionKinds": sorted({d["decision"] for d in ds}),
                       "conflictingDecisions": len({d["decision"] for d in ds}) > 1})
    multi = [g for g in groups if g["nUses"] > 1]
    summary = {
        "byteSets": len(groups), "uses": sum(g["nUses"] for g in groups),
        "batchItems": len(items), "batchByteSets": len({it["sha256"] for it in items}),
        "byteSetsWithSeveralUses": len(multi),
        "severalUsesSameTextAndRole": sum(g["contextAgrees"] for g in multi),
        "severalUsesDifferentTextOrRole": sum(not g["contextAgrees"] for g in multi),
        "byteSetsWithHumanDecision": sum(bool(g["decisions"]) for g in groups),
        "decisionsPerByteSet": dict(Counter(len(g["decisions"]) for g in groups if g["decisions"])),
        "byteSetsWithConflictingDecisions": sum(g["conflictingDecisions"] for g in groups),
        "decidedByteSetsWithSeveralUses": sum(bool(g["decisions"]) and g["nUses"] > 1 for g in groups),
        "usesCoveredByADecisionOnTheirBytes": sum(g["nUses"] for g in groups if g["decisions"]),
        "rule": "a decision transfers to another use only through speech_state.reuse_check (same bytes AND text, role, "
                "request); stored library files have no recorded request, so no transfer is made automatically"}
    doc = {"schema": "teka-v2-p083-dedupe/1", "summary": summary,
           "multiUseGroups": sorted(multi, key=lambda g: -g["nUses"]),
           "conflicts": [g for g in groups if g["conflictingDecisions"]],
           "decidedGroups": [{k: g[k] for k in ("sha256", "nUses", "decisionKinds", "contextAgrees")}
                             for g in groups if g["decisions"]]}
    Path(out).write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
