"""Build the « plus » verifier case list (Phase 08.2): real owner labels, synthetic swaps, library and candidates.

    python3 scripts/plus_cases.py <out-dir>

Writes <out>/cases.jsonl (one row per AUDIO FILE, deduplicated by sha256; every sha256 is recomputed from the stored
file and must match) and <out>/plus-split-p082.json (written ONCE; never regenerated if present).
Label sources are kept apart (field labelSource): real (owner exports, by sha256) vs synthetic (requested-form renders,
NOT FOR PRODUCTION) vs none (library / candidates: unlabelled, used only for the batch decision).
Per-occurrence real labels (field occLabels) and their tier:
  rejected-explicit   the owner's comment on THIS file states the form (« se prononce plys », « le s n'est pas muet »)
  accepted-stated     accepted file; the occurrence's context class has a written owner statement (pluscontext)
  accepted-unstated   accepted file; class without an owner statement (reported separately, never headline)
Split: by normalised text. Texts already in calibration split v2 keep their side (calibration -> dev, heldout ->
heldout); other texts: groups shuffled with random.Random(20261216), greedy balance on occurrences.
"""
from hashlib import sha256
import json
import os
import random
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import pluscontext, plusverify as PV  # noqa: E402
from teka_audio_qa.batch import expect_key, load_expect  # noqa: E402
from teka_audio_qa.ledger import ntext  # noqa: E402

EV = "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence"
A8 = EV + "/phase08/audioqa"
NEW_EXPECT = EV + "/phase082/verifier/batch-redecide/expect-out-lingref.jsonl"
EXPORT_08 = EV + "/phase082/owner-export/teka-controle-08-2c0955fa8f60c0b5-2026-12-10T07-12-38-033Z.json"
WORKS = {"batch": (A8 + "/batch", NEW_EXPECT), "corr-a1": (A8 + "/corrections/eval-a1", NEW_EXPECT),
         "corr-a2": (A8 + "/corrections/eval-a2", NEW_EXPECT), "lf-a1": (A8 + "/liaison-forbidden/eval-a1", NEW_EXPECT),
         "lf-a2": (A8 + "/liaison-forbidden/eval-a2", NEW_EXPECT),
         "calibration": (A8 + "/calibration/work", A8 + "/calibration/work/expect-out-lingref.jsonl")}
SEED = 20261216
REJ = {"a_regenerer", "refuser", "a_corriger"}
ACC = {"accepter", "correct"}


def file_sha(p):
    h = sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def comment_form(c):
    """Owner comment -> (statedExpected, heard, appliesToAll) or None."""
    c = (c or "").replace("’", "'")
    if re.search(r"\"?s\"? n'est pas muet", c):
        return "ply", "plys", True
    m = re.search(r"\[?\"?(plys|ply)\"?\]?\s*(dans|$|\s)", c + " ")
    if "plus" in c.lower() and m:
        return m.group(1), None, bool(re.search(r"toutes|occurences|occurrences", c))
    return None


def index_works():
    idx = {}
    for name, (w, ef) in WORKS.items():
        if not os.path.isfile(os.path.join(w, "evidence-index.json")):
            continue
        ev_idx = {r["id"]: r for r in json.load(open(os.path.join(w, "evidence-index.json")))}
        for l in open(os.path.join(w, "items.jsonl"), encoding="utf-8"):
            it = json.loads(l)
            r = ev_idx.get(it["id"])
            if r and it.get("track", "narration") == "narration":
                idx.setdefault(it["sha256"], []).append({"work": name, "workDir": w, "expectFile": ef, "item": it,
                                                         "evidence": r["evidence"]})
    return idx


def main(out):
    os.makedirs(out, exist_ok=True)
    idx = index_works()
    exps = {}

    def expect_for(loc):
        ef = loc["expectFile"]
        if ef not in exps:
            exps[ef] = load_expect(ef)
        return exps[ef].get(expect_key(loc["item"]["canonicalText"], loc["item"].get("grade") or "GS"))
    rows = {}

    def add(sha, source, labelSource, decision=None, comment="", meta=None, prefer=None):
        locs = idx.get(sha) or []
        if prefer:
            locs = sorted(locs, key=lambda l: l["work"] != prefer)
        if not locs:
            rows.setdefault(sha, {"sha256": sha, "missing": True, "sources": [source]})
            return None
        loc = locs[0]
        r = rows.get(sha)
        if r is None:
            exp = expect_for(loc)
            r = {"sha256": sha, "file": loc["item"]["file"], "work": loc["work"], "workDir": loc["workDir"],
                 "evidence": loc["evidence"], "expectFile": loc["expectFile"], "itemId": loc["item"]["id"],
                 "text": loc["item"]["canonicalText"], "grade": loc["item"].get("grade"),
                 "plusCount": len(PV.occurrences(exp)) if exp else None, "hasExpect": exp is not None,
                 "sources": [], "decisions": [], "labelSource": "none", "meta": {}}
            rows[sha] = r
        r["sources"].append(source)
        if decision:
            r["decisions"].append({"decision": decision, "comment": comment, "source": source})
        if labelSource != "none" and r["labelSource"] == "none":
            r["labelSource"] = labelSource
        r["meta"].update(meta or {})
        return r
    # ---- real: 08 export (every decided file, deduplicated by sha256)
    ex = json.load(open(EXPORT_08, encoding="utf-8"))
    for f in ex["files"]:
        if f.get("decision"):
            add(f["sha256"], "owner-08", "real", f["decision"], f.get("comment", ""),
                {"where": f["where"], "ref": f["ref"], "autoStatus08": f["autoStatus"]})
    # ---- real: earlier owner exports (07-B, 07-B.1, 07-C), as labelled in calibration/human
    for l in open(A8 + "/calibration/human/labels.jsonl", encoding="utf-8"):
        h = json.loads(l)
        if h["track"] == "narration" and h.get("sha256"):
            add(h["sha256"], "owner-07:" + os.path.basename(h["export"])[:18], "real", h["decision"], h.get("comment", ""),
                {"sampleId": h["sampleId"]}, prefer="calibration")
    # ---- synthetic: risk set 1 plus swaps and their clean renders (requested form = synthetic label)
    cal = [json.loads(l) for l in open(A8 + "/calibration/work/items.jsonl", encoding="utf-8")]
    swaps = {i["id"].split(":")[1]: i for i in cal if i.get("kind") == "plus_swap"}
    for i in cal:
        g = i["id"].split(":")[1] if i["id"].startswith("K:") else None
        if g in swaps and i.get("kind") in ("plus_swap", "clean"):
            d = swaps[g]["detail"]
            form = PV.variant_class(d["after"] if i["kind"] == "plus_swap" else d["before"])
            add(i["sha256"], "synthetic-risk1:" + i["kind"], "synthetic",
                meta={"synthTarget": d["target"], "synthRequested": form, "synthKind": i["kind"]}, prefer="calibration")
    # ---- library (batch) and corrected candidates: every narration with « plus »
    for sha, locs in idx.items():
        for loc in locs:
            if loc["work"] == "calibration":
                continue
            if re.search(r"\bplus\b", (loc["item"].get("canonicalText") or "").lower()):
                add(sha, "library" if loc["work"] == "batch" else "candidate:" + loc["work"], "none")
                break
    # ---- verify stored media against the sha256 (by recomputation)
    for r in rows.values():
        if r.get("missing"):
            continue
        r["shaVerified"] = file_sha(r["file"]) == r["sha256"]
    # ---- per-occurrence labels
    for r in rows.values():
        if r.get("missing") or not r["hasExpect"]:
            continue
        exp = expect_for({"expectFile": r["expectFile"], "item": {"canonicalText": r["text"], "grade": r["grade"]}})
        occ = PV.occurrences(exp)
        r["occ"] = []
        for n, wi in enumerate(occ):
            ctx = PV.context(exp, wi)
            cl = pluscontext.classify(exp, wi, ctx["kind"])
            r["occ"].append({"ordinal": n, "word": wi, "context": ctx, "ownerClass": cl,
                             "lingref": sorted({c for c in (PV.variant_class(v) for v in exp["words"][wi]["variants"]) if c}),
                             "lrIndex": exp["words"][wi].get("lrIndex")})
        labels = []
        if r["labelSource"] == "synthetic":
            t = r["meta"]["synthTarget"]
            hit = [o for o in r["occ"] if o["lrIndex"] == t["index"]] or \
                  [o for o in r["occ"] if o["ordinal"] == sum(1 for w in re.findall(r"\w+", r["text"].lower())[:t["index"]] if w == "plus")]
            if hit:
                labels.append({"ordinal": hit[0]["ordinal"], "heard": r["meta"]["synthRequested"], "tier": "synthetic-requested",
                               "expected": None})
        elif r["labelSource"] == "real":
            for d in r["decisions"]:
                cf = comment_form(d["comment"])
                if d["decision"] in REJ and cf:
                    stated, heard, all_ = cf
                    tgt = r["occ"] if (all_ or len(r["occ"]) == 1) else \
                        [o for o in r["occ"] if stated in o["ownerClass"]["form"]]
                    for o in tgt:
                        alt = None if o["context"]["kind"] == "vowel" else ({"ply": "plys", "plys": "ply"}[stated])
                        labels.append({"ordinal": o["ordinal"], "expected": [stated], "heard": heard,
                                       "notHeard": stated, "heardIfNoZ": heard or alt, "tier": "rejected-explicit",
                                       "decisionSource": d["source"]})
                elif d["decision"] in ACC:
                    for o in r["occ"]:
                        cl = o["ownerClass"]
                        if cl["form"]:
                            labels.append({"ordinal": o["ordinal"], "expected": cl["form"], "heard": cl["form"][0],
                                           "tier": "accepted-stated" if cl["stated"] else "accepted-unstated",
                                           "decisionSource": d["source"]})
        # one label per occurrence: explicit beats accepted; conflicting labels are dropped and recorded
        by = {}
        for lb in labels:
            by.setdefault(lb["ordinal"], []).append(lb)
        r["occLabels"], r["labelConflicts"] = [], []
        for o, ls in sorted(by.items()):
            ex_ = [x for x in ls if x["tier"] == "rejected-explicit"]
            pick = ex_ or ls
            if len({json.dumps([x.get("expected"), x.get("heard"), x.get("notHeard")]) for x in pick}) > 1:
                r["labelConflicts"].append(pick)
                continue
            r["occLabels"].append(pick[0])
    # ---- split by normalised text (written once)
    sp_path = os.path.join(out, "plus-split-p082.json")
    labelled = [r for r in rows.values() if r.get("occLabels")]
    if os.path.isfile(sp_path):
        sp = json.load(open(sp_path))
    else:
        v2 = json.load(open(A8 + "/calibration/split-v2.json"))["assign"]
        v2text = {}
        for i in cal:
            if i["id"] in v2:
                v2text.setdefault(ntext(i["canonicalText"]), v2[i["id"]])
        groups = {}
        for r in labelled:
            groups.setdefault(ntext(r["text"]), 0)
            groups[ntext(r["text"])] += len(r["occLabels"])
        assign, n = {}, {"dev": 0, "heldout": 0}
        for t in sorted(groups):
            if t in v2text:
                assign[t] = "dev" if v2text[t] == "calibration" else "heldout"
                n[assign[t]] += groups[t]
        rest = sorted(t for t in groups if t not in assign)
        random.Random(SEED).shuffle(rest)
        for t in rest:
            s = "dev" if n["dev"] <= n["heldout"] else "heldout"
            assign[t] = s
            n[s] += groups[t]
        sp = {"seed": SEED, "method": "normalised text; split-v2 side kept for its texts; others shuffled + greedy "
                                      "balance on labelled occurrences", "assign": assign, "occurrences": n}
        sp["splitSha256"] = sha256(json.dumps(assign, sort_keys=True).encode()).hexdigest()
        json.dump(sp, open(sp_path, "w"), indent=1, ensure_ascii=False)
    for r in rows.values():
        if r.get("occLabels"):
            r["split"] = sp["assign"].get(ntext(r["text"]), "unassigned")
    with open(os.path.join(out, "cases.jsonl"), "w", encoding="utf-8") as f:
        for r in rows.values():
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    from collections import Counter
    rs = list(rows.values())
    print("files", len(rs), "missing", sum(1 for r in rs if r.get("missing")),
          "shaMismatch", sum(1 for r in rs if r.get("shaVerified") is False))
    print(Counter((r["labelSource"], r.get("split")) for r in rs if r.get("occLabels")))
    print(Counter((r["labelSource"], lb["tier"], r.get("split")) for r in rs for lb in r.get("occLabels", [])))
    print("conflicts", sum(len(r.get("labelConflicts", [])) for r in rs), "split", sp["splitSha256"][:16], sp["occurrences"])


if __name__ == "__main__":
    main(sys.argv[1])
