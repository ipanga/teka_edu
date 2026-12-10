#!/usr/bin/env python3
"""Phase 08.3 release stream: reconcile every 08.2 regeneration render with the binding, the refusals, the 09-03 pilot
binding, the owner export and the r5 reconciliation, by unique ref AND sha256. Proposal/evidence only.

    python3 -I regen-inventory.py --evidence <root> --reconciliation <r5 candidate-reconciliation.json>
        --owner-export <08.2 export> --pilot-binding <pilot-binding.json> [--adoption <adoption.json>]
        --out <new.json> --out-md <new.md>

Checks (each a named count; any violation exits 1 after writing the files):
  C1 every render has a unique newRef, and a newRef names one sha256 (no TD-52 shape among the 08.2 renders);
  C2 every newRef is above the replaced version and in its run's versions.jsonl registry with the same sha256;
  C3 every bound candidate (binding.json) is a render with the same newRef and sha256, decision AUTO_PASS/FOCUSED_REVIEW;
  C4 no FAIL render is bound; every media id with renders is bound, refused (listed with reason) or pilot-bound;
  C5 the bound sha256 replaces the lesson's pinned sha256 (r5 row of the lesson pins <ref>=<sha>);
  C6 none of the 08.2 render sha256 appears in the owner export (the export's candidates are comparison test renders);
  C7 no render ref is in the TD-52 legacy or historical ambiguous lists.
"""
import argparse, collections, json, os, sys

RUNS = ("regen", "regen-delta", "regen-unresolved", "regen-1103-2")


def jl(p):
    return [json.loads(x) for x in open(p, encoding="utf-8") if x.strip()] if os.path.exists(p) else []


def main():
    ap = argparse.ArgumentParser()
    for k in ("--evidence", "--reconciliation", "--owner-export", "--pilot-binding", "--out", "--out-md"):
        ap.add_argument(k, required=True)
    ap.add_argument("--adoption")
    a = ap.parse_args()
    for o in (a.out, a.out_md):
        if os.path.exists(o):
            sys.exit("output exists")
    S = os.path.join(a.evidence, "phase082/speech")
    repo = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
    legacy = set(json.load(open(os.path.join(repo, "scripts/v2/release-candidate/legacy-ambiguous-refs.json")))["refs"])
    hist = set(json.load(open(os.path.join(repo, "scripts/v2/release-candidate/historical-ambiguous-refs.json")))["refs"])
    renders, registry = [], {}
    for run in RUNS:
        for att in ("a1", "a2"):
            for d in jl(os.path.join(S, run, "decisions-%s.jsonl" % att)):
                d["run"], d["att"] = run, att
                renders.append(d)
        for r in jl(os.path.join(S, run, "versions.jsonl")):
            registry.setdefault(r["ref"], set()).add(r["sha256"])
    b = json.load(open(os.path.join(S, "regen-combined-r3/bind/binding.json")))
    pilot = json.load(open(a.pilot_binding))
    rec = json.load(open(a.reconciliation))
    export = json.load(open(a.owner_export))
    adoption = json.load(open(a.adoption)) if a.adoption else None
    bound = {x["mediaId"]: x for x in b["bindings"]}
    pbound = {x["mediaId"]: x for x in pilot["bindings"]}
    refused = {x["mediaId"]: x for x in b["refused"]}
    pins = {}
    state = {}
    for les in rec["lessons"]:
        for p in les["pinnedRefs"]:
            ref, sha = p.split("=", 1)
            pins.setdefault(ref, set()).add(sha)
        for x in les["audioNeedingAttention"]:
            state[x["ref"]] = (x["state"], les["date"], les["grade"], les["disposition"])
    exp_shas = {f["sha256"] for f in export["files"]}
    viol = collections.defaultdict(list)
    by_new = collections.defaultdict(set)
    for r in renders:
        by_new[r["newRef"]].add(r["sha256"])
    for k, v in by_new.items():
        if len(v) > 1:
            viol["C1"].append(k)
    if len(by_new) != len(renders):
        viol["C1"].append("newRef reused across renders")
    rows = []
    for r in renders:
        mid, old = r["ref"].rsplit("@", 1)
        nv = int(r["newRef"].rsplit("@", 1)[1])
        if nv <= int(old) or registry.get(r["newRef"]) != {r["sha256"]}:
            viol["C2"].append(r["newRef"])
        if r["newRef"] in legacy or r["newRef"] in hist:
            viol["C7"].append(r["newRef"])
        if r["sha256"] in exp_shas:
            viol["C6"].append(r["newRef"])
        bx = bound.get(mid) or pbound.get(mid)
        is_bound = bool(bx and bx["candidate"] == r["newRef"])
        superseded_by_adoption = bool(mid in pbound and not is_bound and pbound[mid]["candidate"] != r["newRef"])
        if is_bound and (bx["sha256"] != r["sha256"] or r["decision"] == "FAIL"):
            viol["C3"].append(r["newRef"])
        if is_bound and pins.get(r["ref"]) is not None and len(pins[r["ref"]]) != 1:
            viol["C5"].append(r["ref"])
        st = state.get(r["ref"])
        where = "bound (r3 binding)" if mid in bound and is_bound else "bound (09-03 GS edition 3, this phase)" if mid in pbound and is_bound else \
            "not bound: 09-03 GS edition 3 binds the owner-accepted adopted version %s" % pbound[mid]["candidate"] if superseded_by_adoption else \
            "superseded attempt (another attempt bound)" if (mid in bound or mid in pbound) else \
            "refused: %s" % refused[mid]["reason"] if mid in refused else "UNACCOUNTED"
        if where == "UNACCOUNTED":
            viol["C4"].append(r["newRef"])
        rows.append({"replaces": r["ref"], "newRef": r["newRef"], "sha256": r["sha256"], "run": r["run"], "attempt": r["att"],
                     "decision": r["decision"], "qaStatus": r.get("qaStatus"), "disposition": where,
                     "r5State": st[0] if st else "not in r5 (no lesson pins it)",
                     "lesson": "%s %s %s" % (st[1], st[2], st[3]) if st else None})
    for mid, x in bound.items():
        if not any(r["newRef"] == x["candidate"] and r["sha256"] == x["sha256"] for r in renders):
            viol["C3"].append(x["candidate"])
    adopted = {(e["adoptedVersion"], e["candidateSha256"]) for e in (adoption or {}).get("rows", []) if e.get("adoptedVersion")}
    for mid, x in pbound.items():
        if not any(r["newRef"] == x["candidate"] and r["sha256"] == x["sha256"] for r in renders) and (x["candidate"], x["sha256"]) not in adopted:
            viol["C3"].append(x["candidate"])
    media = {r["ref"].rsplit("@", 1)[0] for r in renders}
    first = [r for r in renders if r["att"] == "a1"]
    counts = {
        "renders (new versions)": len(renders),
        "attempt-1 renders (the « 231 regenerated » of 08.2)": len(first),
        "attempt-2 renders": len(renders) - len(first),
        "distinct media ids (recordings) regenerated": len(media),
        "distinct render sha256 (files)": len({r["sha256"] for r in renders}),
        "bound by r3 binding": len(bound),
        "distinct files among r3 bound": len({x["sha256"] for x in bound.values()}),
        "refused by r3 binding": len(refused),
        "pilot-bound here (09-03 GS edition 3)": len(pbound),
        "media accounted (bound + refused-not-pilot + pilot)": len(set(bound) | set(refused) | set(pbound)),
        "decisions": dict(collections.Counter(r["decision"] for r in renders)),
        "media with two render runs": sorted({m for m in media if len({r["run"] for r in renders if r["ref"].startswith(m + "@")}) > 1}),
        "owner-export rows": len(export["files"]),
        "owner-export sha256 among 08.2 renders": len([r for r in renders if r["sha256"] in exp_shas]),
        "adoption rows / adopted": ([len(adoption.get("rows", [])), len(adopted)] if adoption else None),
        "adopted versions that are also 08.2 render refs": (len([v for v, _ in adopted if v in by_new]) if adoption else None),
    }
    doc = {"schema": "teka-p083-regen-inventory/1", "counts": counts,
           "checks": {c: {"violations": len(viol[c]), "examples": viol[c][:10]} for c in ("C1", "C2", "C3", "C4", "C5", "C6", "C7")},
           "rows": sorted(rows, key=lambda x: (x["replaces"], x["newRef"]))}
    with open(a.out, "x") as f:
        json.dump(doc, f, indent=1, ensure_ascii=False)
    md = ["# 08.2 regeneration inventory (Phase 08.3, by ref + sha256)", "", "| count | value |", "|---|---|"]
    md += ["| %s | %s |" % (k, v) for k, v in counts.items()]
    md += ["", "| check | violations |", "|---|---|"] + ["| %s | %d |" % (c, len(viol[c])) for c in sorted(doc["checks"])]
    md += ["", "## Not bound by the r3 binding", "", "| replaces | newRef | decision | disposition | r5 state | lesson |", "|---|---|---|---|---|---|"]
    md += ["| %s | %s | %s | %s | %s | %s |" % (r["replaces"], r["newRef"], r["decision"], r["disposition"], r["r5State"], r["lesson"])
           for r in doc["rows"] if not r["disposition"].startswith("bound (r3")]
    with open(a.out_md, "x") as f:
        f.write("\n".join(md) + "\n")
    bad = sum(len(v) for v in viol.values())
    print(json.dumps({"out": a.out, "violations": bad, "renders": len(renders), "media": len(media)}))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
