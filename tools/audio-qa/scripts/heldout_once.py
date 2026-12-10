"""Evaluate the HELD-OUT split exactly once with the frozen thresholds; refuses if the ledger already has it.

    venv/bin/python scripts/heldout_once.py <calibration-work> <record.json> [--posthoc]

The record (UTC time, git HEAD, dirty flag, thresholds sha256, split sha256, held-out text-set sha256, metrics) is
written and the ledger row appended BEFORE results are printed; both are committed. The guard is the shared ledger
(teka_audio_qa/ledger.py, evaluation "audioqa-checker"): keyed on split sha256 AND the normalised held-out text set
(Phase 08.2 m4), refused if the ledger file is missing but known to Git. --posthoc allows ONE labelled post-hoc record
per (split, thresholds) pair, never reported as held-out.
"""
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import calibrate as C, decide as D, ledger as L, report as R  # noqa: E402

EVALUATION = L.LEGACY_EVALUATION


def heldout_text_sha(split_rec, items_path):
    ids = {k for k, v in split_rec["assign"].items() if v == "heldout"}
    texts = [json.loads(l).get("canonicalText") for l in open(items_path, encoding="utf-8")
             if json.loads(l)["id"] in ids]
    return L.text_set_sha(texts)


def main(work, out, posthoc=False):
    T = D.load_thresholds()
    sp = json.load(open(C.EV + "/calibration/split-v2.json"))
    split = sp["splitSha256"]
    text_sha = heldout_text_sha(sp, os.path.join(work, "items.jsonl"))
    try:
        if os.path.exists(out):
            raise L.Refused("output already exists: %s" % out)
        # legacy rows (before m4) carry no text-set hash; they all evaluated split v2, whose text set is computed here
        L.check(EVALUATION, split, text_sha, T["_sha256"], posthoc,
                legacy_text_sha=lambda e: text_sha if e["splitSha256"] == split else None)
    except L.Refused as e:
        print("refused:", e)
        sys.exit(3)
    rows = [r for r in C.load_rows(work, T=T) if r[0]["split"] == "heldout"]
    m = C.metrics(rows, quiet=True)
    kind = "posthoc (NOT a held-out result: split already seen)" if posthoc else "held-out, first evaluation"
    rec = {"evaluation": EVALUATION, "thresholdsSha256": T["_sha256"], "splitSha256": split, "textSetSha256": text_sha,
           "metrics": {k: m[k] for k in ("n", "negatives", "positives", "recall", "falseAcceptance", "precision",
                                         "falseRejection", "positivesFlagged", "humanShare", "autoFailPrecision")},
           "missed": m["missed"], "report": R.summary(rows, T), "kind": kind}
    Path(out).write_text(json.dumps(rec, indent=1, ensure_ascii=False, default=str) + "\n", encoding="utf-8")
    row = L.append(EVALUATION, split, text_sha, T["_sha256"], out, kind)
    rec.update({"at": row["at"], "gitHead": row["gitHead"], "toolsDirty": row["toolsDirty"]})
    Path(out).write_text(json.dumps(rec, indent=1, ensure_ascii=False, default=str) + "\n", encoding="utf-8")
    print(json.dumps(rec["metrics"]))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], "--posthoc" in sys.argv[3:])
