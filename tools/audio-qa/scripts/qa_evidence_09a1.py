"""Phase 09-A.1 audio stream: per-finding 08.1-pipeline evidence for files that only had a summary qaStatus.

Reuses the Phase 08.1 re-decided batch pipeline UNCHANGED (expect_batch.py in the toolbox -> teka_audio_qa.batch ->
scripts/summarize.py -> results.json teka-audioqa-08-results/1; « plus »: plus_cases.py -> plus_verify.py run ->
plus_batch.py --policy). This script only builds the inputs and compares outputs; it decides nothing itself.

    python3 scripts/qa_evidence_09a1.py prep <needed.jsonl> <ref-batch-dir> <work> [--sanity 20] [--text-source GLOB]...
    python3 scripts/qa_evidence_09a1.py plus-cases <work> <plus-dir>
    python3 scripts/qa_evidence_09a1.py compare <work> <ref-batch-dir> <out.json>
    python3 scripts/qa_evidence_09a1.py plus-compare <plus-out-dir> <ref-plus-out-dir> <work> <out.json>
    python3 scripts/qa_evidence_09a1.py split <work> <plus-out-dir>   # requested files vs sanity controls

prep:
  * every input file is re-hashed; a file whose bytes differ from its declared sha256 is REFUSED (never analysed);
  * the text must equal the text of the render record of the same sha256 when one is found in --text-source files
    (renders-*.jsonl lines or adoption provenance JSON); a differing text is REFUSED; none found = recorded, kept;
  * sanity control: N items of the reference batch (stratified month x role, random.Random(SEED)), copied verbatim
    from <ref-batch-dir>/items.jsonl (same id, text, metadata) so their decisions are comparable.
New items: id = first ref; month from the date; grade/role from the input, else from the ref name (recorded as
inferred); priority with make_batch_items' owner-class rule (no assessment class or lingref suspicion is known for
these renders: priority 5 September / 6 other months otherwise).
"""
from collections import Counter, defaultdict
from hashlib import sha256
import glob
import json
import os
import random
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE))

SEED = 20261211
MONTHS = {"09": "september", "10": "october", "11": "november", "12": "december", "01": "january"}
ROLE = {"INTRO": "intro", "POS": "positive", "RETRY": "retry", "HELP": "help", "PROMPT": "prompt"}
OWNER_CLASSES = re.compile(r"\b(plus|cinq|six|dix|huit|phrase|moins)\b|sais utiliser|essaie encore|le son «|la lettre",
                           re.I)  # = make_batch_items.OWNER_CLASSES (kept literal: that module imports the inventory)


def file_sha(p):
    h = sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def infer(ref):
    """MED2-...-(PS|MS|GS)-...-<ROLE>@v -> (grade, role) or (None, None)."""
    base = ref.rsplit("@", 1)[0]
    g = re.search(r"-(PS|MS|GS)-", base)
    r = base.rsplit("-", 1)[-1]
    return (g.group(1) if g else None), ROLE.get(r)


def month_of(date):
    return MONTHS.get((date or "")[5:7])


def priority(text, month):
    return 1 if OWNER_CLASSES.search(text or "") else 5 if month == "september" else 6


def load_text_sources(globs):
    """sha256 -> [(source file, text, lessons)] from render records (jsonl lines or single JSON objects)."""
    out = defaultdict(list)
    for g in globs:
        for f in sorted(glob.glob(g)):
            if f.endswith(".jsonl"):
                recs = [json.loads(l) for l in open(f, encoding="utf-8") if l.strip()]
            else:
                recs = [json.load(open(f, encoding="utf-8"))]
            for r in recs:
                if isinstance(r, dict) and r.get("sha256") and r.get("text") is not None:
                    out[r["sha256"]].append((f, r["text"], r.get("lessons") or []))
    return out


def new_item(row, texts):
    ref = row["refs"][0]
    gi, ri = infer(ref)
    grade, role = row.get("grade") or gi, row.get("role") or ri
    month = month_of(row.get("date"))
    lessons = sorted({x for _, _, ls in texts.get(row["sha256"], []) for x in ls})
    it = {"id": ref, "refs": row["refs"], "sha256": row["sha256"], "file": row["file"], "canonicalText": row["text"],
          "grade": grade, "track": "narration", "month": month, "date": row.get("date"), "role": role,
          "assessmentClass": None, "priority": priority(row["text"], month), "lessons": lessons, "activities": [],
          "source": row["source"], "lingrefSuspected": []}
    inferred = [k for k, a, b in (("grade", row.get("grade"), gi), ("role", row.get("role"), ri)) if not a and b]
    if inferred:
        it["inferredFromRef"] = inferred
    return it


SANITY_QUOTAS = [("AUTO_FAIL", None)] * 3 + [("HUMAN_REVIEW_REQUIRED", True)] * 4 + [("AUTO_PASS", None)] * 6 + \
    [("HUMAN_REVIEW_REQUIRED", False)] * 7


def pick_sanity(ref_items, ref_results, n, rng):
    """Deterministic: quotas by status (3 AUTO_FAIL, 4 « plus » texts, 6 AUTO_PASS, 7 other HUMAN_REVIEW_REQUIRED),
    months cycled, a role not yet used in that month preferred."""
    status = {o["id"]: o["status"] for o in ref_results["items"]}
    pool = sorted([it for it in ref_items if it["id"] in status and it.get("source") == "library"],
                  key=lambda x: x["id"])
    has_plus = lambda it: bool(re.search(r"\bplus\b", it["canonicalText"].lower()))
    months = ["september", "october", "november", "december", "january"]
    chosen, used = [], set()
    for j, (st, plus) in enumerate((SANITY_QUOTAS * (n // len(SANITY_QUOTAS) + 1))[:n]):
        m = months[j % len(months)]
        ok = [it for it in pool if it["id"] not in {c["id"] for c in chosen} and status[it["id"]] == st and
              (plus is None or has_plus(it) == plus)]
        cands = [it for it in ok if it["month"] == m and (m, it["role"]) not in used] or \
            [it for it in ok if it["month"] == m] or ok
        c = rng.choice(cands)
        chosen.append(c)
        used.add((c["month"], c["role"]))
    return chosen


def prep(needed, ref_dir, work, n_sanity=20, text_globs=()):
    os.makedirs(work, exist_ok=True)
    rows = [json.loads(l) for l in open(needed, encoding="utf-8") if l.strip()]
    texts = load_text_sources(text_globs)
    items, refused, report = [], [], Counter()
    for r in rows:
        if not os.path.isfile(r["file"]):
            refused.append({"sha256": r["sha256"], "refs": r["refs"], "why": "file missing"})
            continue
        h = file_sha(r["file"])
        if h != r["sha256"]:
            refused.append({"sha256": r["sha256"], "refs": r["refs"], "why": "sha256 mismatch", "actual": h})
            continue
        src = texts.get(r["sha256"], [])
        bad = [f for f, t, _ in src if t != r["text"]]
        if bad:
            refused.append({"sha256": r["sha256"], "refs": r["refs"], "why": "text differs from render record",
                            "records": bad})
            continue
        report["textConfirmed" if src else "textNoRenderRecord"] += 1
        items.append(new_item(r, texts))
    ref_items = [json.loads(l) for l in open(os.path.join(ref_dir, "items.jsonl"), encoding="utf-8")]
    ref_res = json.load(open(os.path.join(ref_dir, "results.json"), encoding="utf-8"))
    sanity = pick_sanity(ref_items, ref_res, n_sanity, random.Random(SEED)) if n_sanity else []
    have = {it["sha256"] for it in items}
    for it in sanity:
        h = file_sha(it["file"])
        if h != it["sha256"]:
            refused.append({"sha256": it["sha256"], "refs": [it["id"]], "why": "sanity sha256 mismatch", "actual": h})
            continue
        if it["sha256"] in have:
            report["sanityOverlapSkipped"] += 1
            continue
        items.append(dict(it, sanityControl=True))
    with open(os.path.join(work, "items.jsonl"), "w", encoding="utf-8") as f:
        for it in items:
            f.write(json.dumps(it, ensure_ascii=False) + "\n")
    from teka_audio_qa.batch import expect_key
    keys = {}
    for it in items:
        k = expect_key(it["canonicalText"], it["grade"])
        keys[k] = {"key": k, "text": it["canonicalText"], "grade": it["grade"]}
    with open(os.path.join(work, "expect-in.jsonl"), "w", encoding="utf-8") as f:
        for x in keys.values():
            f.write(json.dumps(x, ensure_ascii=False) + "\n")
    rep = {"inputs": len(rows), "analysable": len(items) - sum(1 for i in items if i.get("sanityControl")),
           "sanity": [i["id"] for i in items if i.get("sanityControl")], "refused": refused, "texts": len(keys),
           "counts": dict(report), "inferredFromRef": {i["id"]: i["inferredFromRef"] for i in items
                                                      if i.get("inferredFromRef")},
           "sanitySeed": SEED, "textSources": list(text_globs)}
    Path(work, "prep-report.json").write_text(json.dumps(rep, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps({k: (v if k != "sanity" else len(v)) for k, v in rep.items()}, ensure_ascii=False))
    return 1 if refused else 0


def plus_cases(work, out):
    """plus_cases.py, unchanged, pointed at this work dir only (its WORKS table is the one input that differs)."""
    import plus_cases as PC
    PC.WORKS = {"batch": (work, os.path.join(work, "expect-out-lingref.jsonl"))}
    PC.main(out)


CMP_FIELDS = ("status", "expected", "asrText", "evidenceKey", "decisionKey", "rateMsPerPhone", "soundSensitive",
              "optionalVariation", "text", "sha256")


def strip_finding(f):
    return {k: v for k, v in f.items() if k != "categoryFr"}


def compare(work, ref_dir, out):
    full = os.path.join(work, "results-with-sanity.json")  # after split, results.json no longer holds the controls
    full = full if os.path.isfile(full) else os.path.join(work, "results.json")
    new = {o["id"]: o for o in json.load(open(full, encoding="utf-8"))["items"]}
    ref = {o["id"]: o for o in json.load(open(os.path.join(ref_dir, "results.json"), encoding="utf-8"))["items"]}
    sids = [json.loads(l)["id"] for l in open(os.path.join(work, "items.jsonl"), encoding="utf-8")
            if json.loads(l).get("sanityControl")]
    rows, tally = [], Counter()
    for i in sids:
        a, b = new.get(i), ref.get(i)
        if a is None or b is None:
            rows.append({"id": i, "missing": "new" if a is None else "ref"})
            tally["missing"] += 1
            continue
        diff = {k: [b.get(k), a.get(k)] for k in CMP_FIELDS if a.get(k) != b.get(k)}
        fa, fb = [strip_finding(f) for f in a["findings"]], [strip_finding(f) for f in b["findings"]]
        if fa != fb:
            diff["findings"] = {"ref": fb, "new": fa}
        rows.append({"id": i, "status": [b["status"], a["status"]], "identical": not diff, "diff": diff})
        tally["identical" if not diff else "statusSame" if a["status"] == b["status"] else "statusDiffers"] += 1
    res = {"sanityItems": len(sids), "tally": dict(tally), "fieldsCompared": list(CMP_FIELDS) + ["findings"],
           "rows": rows}
    Path(out).write_text(json.dumps(res, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(res["tally"]))
    return 0 if tally.get("identical", 0) == len(sids) else 3


def plus_compare(plus_out, ref_out, work, out):
    sids = {json.loads(l)["sha256"] for l in open(os.path.join(work, "items.jsonl"), encoding="utf-8")
            if json.loads(l).get("sanityControl")}
    load = lambda d: {r["sha256"]: r for r in map(json.loads, open(os.path.join(d, "plus-batch-decisions.jsonl"),
                                                                   encoding="utf-8"))}
    a, b = load(plus_out), load(ref_out)
    rows, tally = [], Counter()
    for s in sorted(sids):
        if s not in b and s not in a:
            continue
        if s not in a or s not in b:
            rows.append({"sha256": s, "missing": "new" if s not in a else "ref"})
            tally["missing"] += 1
            continue
        key = lambda r: [[o["ordinal"], o["decided"], o["verdict"], o["confidence"], o["fricMs"], o["expected"]]
                         for o in r["occurrences"]]
        same = key(a[s]) == key(b[s]) and a[s]["state"]["acousticPlus"] == b[s]["state"]["acousticPlus"] and \
            a[s].get("whatIfStatus") == b[s].get("whatIfStatus")
        rows.append({"sha256": s, "ref": b[s]["ref"], "identical": same,
                     "refOcc": key(b[s]), "newOcc": key(a[s]),
                     "acousticPlus": [b[s]["state"]["acousticPlus"], a[s]["state"]["acousticPlus"]],
                     "whatIf": [b[s].get("whatIfStatus"), a[s].get("whatIfStatus")]})
        tally["identical" if same else "differs"] += 1
    res = {"tally": dict(tally), "rows": rows}
    Path(out).write_text(json.dumps(res, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(res["tally"]))
    return 0 if not tally.get("differs") and not tally.get("missing") else 3


def split(work, plus_out):
    """summarize.py wrote <work>/results.json for every item (incl. sanity controls). Keep that file as
    results-with-sanity.json; results.json = the requested files only (totals recounted, refs and source added, items
    otherwise unchanged); sanity-results.json = the controls. Same split for plus-batch-decisions.jsonl."""
    items = [json.loads(l) for l in open(os.path.join(work, "items.jsonl"), encoding="utf-8")]
    san = {i["id"] for i in items if i.get("sanityControl")}
    refs = {i["id"]: i.get("refs") or [i["id"]] for i in items}
    full_p = os.path.join(work, "results-with-sanity.json")
    if not os.path.isfile(full_p):
        os.replace(os.path.join(work, "results.json"), full_p)
    full = json.load(open(full_p, encoding="utf-8"))
    for part, keep in (("results.json", lambda o: o["id"] not in san), ("sanity-results.json", lambda o: o["id"] in san)):
        out = [dict(o, refs=refs.get(o["id"], [o["id"]])) for o in full["items"] if keep(o)]
        tot = Counter(o["status"] for o in out)
        res = dict(full, items=out, totals={"analysed": len(out), **{k: tot[k] for k in (
            "AUTO_PASS", "AUTO_FAIL", "HUMAN_REVIEW_REQUIRED", "UNVERIFIED")}, "correctedCandidates": 0,
            "notAnalysed": sum(1 for i in items if keep(i)) - len(out)},
            note09a1="Phase 08.1 pipeline (c395a31 lingref/synthesis config, thresholds unchanged) run in Phase 09-A.1 "
                     "for files that had only a summary qaStatus; 'sampled' comes from summarize.py over all items "
                     "incl. sanity controls and is not a listening plan; AUTO_PASS is never a human approval.")
        Path(work, part).write_text(json.dumps(res, ensure_ascii=False) + "\n", encoding="utf-8")
        print(part, dict(res["totals"]))
    shas = {i["sha256"] for i in items if i.get("sanityControl")}
    src = os.path.join(plus_out, "plus-batch-decisions.jsonl")
    if os.path.isfile(src):
        rows = [json.loads(l) for l in open(src, encoding="utf-8")]
        for name, keep in (("plus-decisions.jsonl", lambda r: r["sha256"] not in shas),
                           ("sanity-plus-decisions.jsonl", lambda r: r["sha256"] in shas)):
            with open(os.path.join(work, name), "w", encoding="utf-8") as f:
                for r in rows:
                    if keep(r):
                        f.write(json.dumps(r, ensure_ascii=False) + "\n")
        print("plus rows", Counter("sanity" if r["sha256"] in shas else "requested" for r in rows))


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[0] == "split":
        split(a[1], a[2])
        sys.exit(0)
    if a[0] == "prep":
        tg = [a[i + 1] for i, x in enumerate(a) if x == "--text-source"]
        n = int(a[a.index("--sanity") + 1]) if "--sanity" in a else 20
        sys.exit(prep(a[1], a[2], a[3], n, tg))
    if a[0] == "plus-cases":
        plus_cases(a[1], a[2])
    elif a[0] == "compare":
        sys.exit(compare(a[1], a[2], a[3]))
    elif a[0] == "plus-compare":
        sys.exit(plus_compare(a[1], a[2], a[3], a[4]))
    else:
        raise SystemExit(__doc__)
