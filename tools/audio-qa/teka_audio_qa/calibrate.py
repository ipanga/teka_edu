"""Calibration (owner §6): benchmark set -> evidence -> derived ranges -> decisions -> metrics, split held fixed.

    python3 -m teka_audio_qa.calibrate prepare  <work>            items.jsonl + expect-in.jsonl
    (toolbox) expect_batch.py; (venv) python -m teka_audio_qa.batch <work>/items.jsonl <work>/expect-out.jsonl <work>
    python  -m teka_audio_qa.calibrate derive   <work> [--write]  ranges from HUMAN-ACCEPTED calibration-split files
    python  -m teka_audio_qa.calibrate evaluate <work> <split>    metrics for calibration | heldout | all

Labels: positives = human_accepted (owner exports) + positive_clean (clean renders: known to say the text, NOT
human-accepted); negatives = human_rejected + negative_controlled + negative_old_rule. "Flagged" = any status other
than AUTO_PASS. Recall = flagged negatives / negatives; false acceptance = AUTO_PASS negatives / negatives;
precision = negatives among flagged; false rejection = AUTO_FAIL among positives; human share = HUMAN_REVIEW among
all. Model agreement or confidence is never used as ground truth: ground truth = the human decision or the known,
deliberate construction of the file.
"""
from collections import Counter, defaultdict
from hashlib import sha256
import json
import os
import sys
from pathlib import Path

from . import decide as D
from .batch import expect_key

EV = "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/audioqa"
NEG = {"human_rejected", "negative_controlled", "negative_old_rule"}
POS = {"human_accepted", "positive_clean"}


SPLIT_V2_SEED = 20261213


def _ntext(t):
    import re
    return re.sub(r"[^\w]+", " ", (t or "").lower()).strip()


def split_v2(items, path):
    """Split BY NORMALISED TEXT (review 2026-12-09: v1 leaked 6 texts across splits). Every item sharing a text
    (owner label, clean, corruptions, risk set) lands in the same split; items without text are their own group.
    Groups shuffled with random.Random(20261213), then assigned greedily to the smaller split. Written once."""
    import random
    from hashlib import sha256 as _sha
    if os.path.isfile(path):
        return json.load(open(path))
    groups = {}
    for it in items:
        groups.setdefault(_ntext(it["canonicalText"]) or ("id:" + it["id"]), []).append(it["id"])
    keys = sorted(groups)
    random.Random(SPLIT_V2_SEED).shuffle(keys)
    n = {"calibration": 0, "heldout": 0}
    assign = {}
    for k in keys:
        sp = "calibration" if n["calibration"] <= n["heldout"] else "heldout"
        n[sp] += len(groups[k])
        for i in groups[k]:
            assign[i] = sp
    body = json.dumps(assign, sort_keys=True)
    rec = {"version": 2, "seed": SPLIT_V2_SEED, "method": "normalised-text groups, shuffled, greedy balance",
           "itemsSha256": _sha("\n".join(sorted(assign)).encode()).hexdigest(), "counts": n, "assign": assign,
           "supersedes": "calibration/controlled/split.json + human/split.json (v1, leaked texts)"}
    rec["splitSha256"] = _sha(body.encode()).hexdigest()
    with open(path, "w") as f:
        json.dump(rec, f, indent=1)
    return rec


def prepare(work):
    os.makedirs(work, exist_ok=True)
    items, seen = [], set()
    for l in open(EV + "/calibration/human/labels.jsonl", encoding="utf-8"):
        r = json.loads(l)
        if (r["sha256"], r["label"]) in seen:
            continue
        seen.add((r["sha256"], r["label"]))
        items.append({"id": "H:" + r["sampleId"], "sha256": r["sha256"], "file": r["file"],
                      "canonicalText": r["text"] or "", "grade": r["grade"] or "GS", "track": r["track"],
                      "label": r["label"], "kind": "human", "splitV1": r["split"], "comment": r["comment"],
                      "decision": r["decision"], "origin": "owner", "set": "owner"})
    csplit = json.load(open(EV + "/calibration/controlled/split.json"))
    for sub in ("controlled", "controlled-risk"):
        lp = EV + "/calibration/%s/labels.jsonl" % sub
        if not os.path.isfile(lp):
            continue
        for l in open(lp, encoding="utf-8"):
            r = json.loads(l)
            items.append({"id": "K:" + r["id"], "sha256": r["sha256"], "file": EV + "/calibration/%s/" % sub + r["file"],
                          "canonicalText": r["text"], "grade": r["grade"], "track": "narration", "label": r["label"],
                          "kind": r["kind"], "critical": r["critical"], "detail": r["detail"], "origin": "synthetic",
                          "set": "risk1" if sub == "controlled-risk" else "controlled",
                          "splitV1": ("calibration" if r["group"] in csplit["calibration"] else "heldout")
                          if sub == "controlled" else None})
    sp = split_v2(items, EV + "/calibration/split-v2.json")
    for it in items:
        it["split"] = sp["assign"][it["id"]]
    # risk set 2 (re-review 2026-12-09): new texts, UNSEEN by any tuning or rule change; outside split v2 on purpose
    lp = EV + "/calibration/controlled-risk2/labels.jsonl"
    if os.path.isfile(lp):
        for l in open(lp, encoding="utf-8"):
            r = json.loads(l)
            items.append({"id": "K:" + r["id"], "sha256": r["sha256"], "file": EV + "/calibration/controlled-risk2/" + r["file"],
                          "canonicalText": r["text"], "grade": r["grade"], "track": "narration", "label": r["label"],
                          "kind": r["kind"], "critical": r["critical"], "detail": r["detail"], "origin": "synthetic",
                          "set": "risk2", "splitV1": None, "split": "unseen-risk2"})
    with open(os.path.join(work, "items.jsonl"), "w", encoding="utf-8") as f:
        for it in items:
            f.write(json.dumps(it, ensure_ascii=False) + "\n")
    texts = {(it["canonicalText"], it["grade"]) for it in items if it["canonicalText"]}
    with open(os.path.join(work, "expect-in.jsonl"), "w", encoding="utf-8") as f:
        for t, g in sorted(texts):
            f.write(json.dumps({"key": expect_key(t, g), "text": t, "grade": g}, ensure_ascii=False) + "\n")
    print(len(items), "items;", len(texts), "texts; split v2", sp["splitSha256"][:16], sp["counts"],
          Counter((i["split"], i["label"]) for i in items))


EXPECT_FILE = "expect-out-lingref.jsonl"  # expect-out-planner.jsonl = the pre-lingref adapter (comparison)


def load_rows(work, expect_file=None, T=None):
    from .evaluate import iter_decisions
    rows = []
    for it, ev, d in iter_decisions(work, os.path.join(work, expect_file or EXPECT_FILE), T):
        if ev is not None:
            relabel(it, ev)
        rows.append((it, d, ev or {"item": it}))
    return rows


def load_evidence(work, expect_file=None):
    return [ev for _, _, ev in load_rows(work, expect_file)]


def derive(work, write=False):
    """Ranges from human-accepted narration of the CALIBRATION split (+ documented margins)."""
    rows = load_rows(work)
    evs = [e for it, d, e in rows if it["label"] == "human_accepted"
           and it["track"] == "narration" and it["split"] == "calibration"]
    conf = Counter()
    for it, d, e in rows:
        if it["split"] == "calibration" and it["label"] in POS and e.get("phoneDiff"):
            for o in e["phoneDiff"]["ops"]:
                if o["op"] == "sub":
                    conf[(o["expected"], o["observed"])] += 1
    T = D.load_thresholds()
    lufs, tp, tails, leads, gaps, rates = [], [], [], [], [], defaultdict(list)
    for e in evs:
        a = e.get("acoustic") or {}
        if a.get("loudness"):
            lufs.append(a["loudness"]["integratedLufs"])
            tp.append(a["loudness"]["truePeakDbtp"])
        s = a.get("silence")
        if s:
            tails.append(s["tailMs"])
            leads.append(s["leadMs"])
            gaps += [g["ms"] for g in s["internalGaps"]]
            n = e.get("expectedPhones") or 0
            sp = s["speechEnd"] - s["speechStart"] - sum(g["ms"] for g in s["internalGaps"]) / 1000
            if n >= 8:
                rates[e["item"]["grade"]].append(sp * 1000 / n)
    der = {"n": len(evs), "lufs": [min(lufs), max(lufs)], "truePeak": max(tp), "tailMs": [min(tails), max(tails)],
           "leadMs": [min(leads), max(leads)], "maxGapMs": max(gaps) if gaps else None,
           "rateMsPerPhone": {g: [round(min(v), 1), round(max(v), 1), len(v)] for g, v in rates.items()}}
    print(json.dumps(der, indent=1))
    if write:
        # margins are documented, not tuned on held-out data: loudness +/-2 LU, peak +0.5 dB, rate +/-12 %,
        # gaps: longest accepted gap x 1.5 for review, x 2.2 for fail; tail: half the shortest accepted tail
        T2 = {k: v for k, v in T.items() if not k.startswith("_")}
        T2["status"] = "DERIVED by calibrate.py derive --write from %d human-accepted calibration-split files" % len(evs)
        T2["derivedFrom"] = der
        T2["loudness"]["lufsRange"] = [round(der["lufs"][0] - 2, 1), round(der["lufs"][1] + 2, 1)]
        T2["loudness"]["truePeakReviewDbtp"] = round(der["truePeak"] + 0.5, 1)
        T2["edges"]["minTailMs"] = int(der["tailMs"][0] / 2)
        T2["edges"]["minLeadMs"] = int(der["leadMs"][0] / 2)
        if der["maxGapMs"]:
            T2["pauses"]["maxGapReviewMs"] = int(der["maxGapMs"] * 1.5)
            T2["pauses"]["maxGapFailMs"] = int(der["maxGapMs"] * 2.2)
        # recogniser confusion counts are recorded for information ONLY (never used to downgrade an edit)
        T2["derivedFrom"]["confusionCountsInfoOnly"] = {"%s>%s" % k: v for k, v in conf.most_common() if v >= 3}
        for g, (lo, hi, n) in der["rateMsPerPhone"].items():
            T2["rate"]["msPerPhone"][g] = [round(lo * 0.88, 1), round(hi * 1.12, 1)]
        Path(D.CONFIG).write_text(json.dumps(T2, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return der


ERROR_RULES = {"LEX-WORD", "IMPERATIVE-CLITIC", "PLUS-PROPER-NOUN", "PLUS-PAS-COMPARATIVE", "PLUS-NEG", "PLUS-ADD",
               "PLUS-NON-NI", "PLUS-LE-DE", "PLUS-DE-QUANTITY", "PLUS-QUE", "PLUS-OU-MOINS", "PLUS-PAUSE", "PLUS-V",
               "PLUS-C", "NUM-CINQ-SIX-DIX-HUIT", "OU-FINAL-VOWEL", "LIAISON-TU-VERB"}
# legitimate variation or duration-only rules: an old (espeak default) rendering there is NOT an error
VARIANT_RULES = {"LIAISON-OPTIONAL-OMIT", "PLUS-LOCUTION-VAR", "STOP-HOLD", "FRIC-HOLD-Z", "HIATUS-NASAL-JOIN"}


def _toks(segs):
    out = []
    for s in segs:
        out += ["".join(c for c in t if c not in "ˈˌː-.,!?;:") for t in s.split(" ")]
    return [t for t in out if t]


def old_rule_class(it, exp):
    """Which rules does the pre-fix rendering actually contradict? -> ('error'|'variant', [rules])."""
    old, new = _toks(it["detail"]["oldPhonemes"]), _toks(it["detail"]["newPhonemes"])
    words = (exp or {}).get("words", [])
    rules = set()
    if len(old) == len(new) == len(words):
        for k, (a, b) in enumerate(zip(old, new)):
            if a != b:
                rules.add(words[k].get("rule") or "ESPEAK-CONTEXT")
    else:
        rules = set(it["detail"].get("rulesClean", [])) or {"UNATTRIBUTED"}
    return ("error" if rules & ERROR_RULES else "variant"), sorted(rules)


def relabel(it, ev):
    if it["label"] == "positive_clean" and any(not w.get("requestOk", True) for w in (ev.get("expect") or {}).get("words", [])):
        # the clean render faithfully says what was REQUESTED, but lingref judges that request wrong: not a positive
        it["label"] = "clean_request_conflict"
    if it.get("kind") == "old_rules" and it["label"] == "negative_old_rule":
        cls, rules = old_rule_class(it, ev.get("expect"))
        it["oldRuleClass"], it["oldRuleRules"] = cls, rules
        if cls == "variant":
            it["label"] = "variant_old_rule"


def evaluate(work, split, T=None, quiet=False, expect_file=None):
    rows = [r for r in load_rows(work, expect_file, T) if split == "all" or r[0]["split"] == split]
    return metrics(rows, quiet)


def metrics(rows, quiet=False):
    narr = [(it, d, e) for it, d, e in rows if it["track"] == "narration"]
    neg = [r for r in narr if r[0]["label"] in NEG]
    pos = [r for r in narr if r[0]["label"] in POS]
    flagged = [r for r in narr if r[1]["status"] != "AUTO_PASS"]
    m = {"n": len(narr), "negatives": len(neg), "positives": len(pos),
         "recall": round(sum(1 for r in neg if r[1]["status"] != "AUTO_PASS") / max(1, len(neg)), 3),
         "falseAcceptance": round(sum(1 for r in neg if r[1]["status"] == "AUTO_PASS") / max(1, len(neg)), 3),
         "precision": round(sum(1 for r in flagged if r[0]["label"] in NEG) / max(1, len(flagged)), 3),
         "falseRejection": round(sum(1 for r in pos if r[1]["status"] == "AUTO_FAIL") / max(1, len(pos)), 3),
         "positivesFlagged": round(sum(1 for r in pos if r[1]["status"] != "AUTO_PASS") / max(1, len(pos)), 3),
         "humanShare": round(sum(1 for r in narr if r[1]["status"] == "HUMAN_REVIEW_REQUIRED") / max(1, len(narr)), 3),
         "autoFailPrecision": round(sum(1 for r in narr if r[1]["status"] == "AUTO_FAIL" and r[0]["label"] in NEG)
                                    / max(1, sum(1 for r in narr if r[1]["status"] == "AUTO_FAIL")), 3),
         "statusByLabel": {}, "byKind": {}, "missed": [], "positiveFindings": Counter()}
    for it, d, e in narr:
        m["statusByLabel"].setdefault(it["label"], Counter())[d["status"]] += 1
        k = it["kind"] if it["kind"] != "human" else "human:" + it["label"]
        b = m["byKind"].setdefault(k, {"n": 0, "flagged": 0, "autoFail": 0, "categories": Counter()})
        b["n"] += 1
        b["flagged"] += d["status"] != "AUTO_PASS"
        b["autoFail"] += d["status"] == "AUTO_FAIL"
        for f in d["findings"]:
            b["categories"][f["category"]] += 1
        if it["label"] in NEG and d["status"] == "AUTO_PASS":
            m["missed"].append({"id": it["id"], "kind": it["kind"], "detail": it.get("detail"),
                                "comment": it.get("comment")})
        if it["label"] in POS:
            for f in d["findings"]:
                m["positiveFindings"][f["category"] + ":" + f["severity"]] += 1
    other = [(it, d) for it, d, e in rows if it["track"] != "narration"]
    m["separateTracks"] = Counter((it["track"], d["status"]) for it, d in other)
    m["separateTracks"] = {"%s/%s" % k: v for k, v in m["separateTracks"].items()}
    m["timing"] = {"meanAnalyseS": round(sum(e.get("timing", {}).get("analyseS", 0) for _, _, e in rows) / max(1, len(rows)), 3),
                   "meanAsrS": round(sum(e.get("timing", {}).get("asrPerFileS", 0) for _, _, e in rows) / max(1, len(rows)), 3)}
    if not quiet:
        print(json.dumps(m, indent=1, ensure_ascii=False, default=dict))
    return m


if __name__ == "__main__":
    cmd, work = sys.argv[1], sys.argv[2]
    if cmd == "prepare":
        prepare(work)
    elif cmd == "derive":
        derive(work, "--write" in sys.argv)
    elif cmd == "evaluate":
        evaluate(work, sys.argv[3] if len(sys.argv) > 3 else "calibration",
                 expect_file=sys.argv[sys.argv.index("--expect") + 1] if "--expect" in sys.argv else None)
