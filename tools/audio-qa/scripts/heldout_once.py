"""Evaluate the HELD-OUT split exactly once with the frozen thresholds; refuses if a record already exists.

    venv/bin/python scripts/heldout_once.py <calibration-work> <record.json> [--posthoc]

The record (UTC time, git HEAD, dirty flag, thresholds sha256, split sha256, metrics) is written BEFORE results are
printed and is committed. The guard is a LEDGER (docs/v2-phase08/audioqa/calibration-v2/heldout-ledger.jsonl) keyed on
split sha256 + thresholds sha256, not on the output path (re-review 2026-12-09 f): a split already evaluated refuses
(exit 3); --posthoc allows ONE labelled post-hoc record per (split, thresholds) pair, never reported as held-out.
"""
import datetime
import json
import os
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import calibrate as C, decide as D, report as R  # noqa: E402


LEDGER = Path(__file__).resolve().parents[3] / "docs/v2-phase08/audioqa/calibration-v2/heldout-ledger.jsonl"


def main(work, out, posthoc=False):
    T = D.load_thresholds()
    split = json.load(open(C.EV + "/calibration/split-v2.json"))["splitSha256"]
    led = [json.loads(l) for l in open(LEDGER, encoding="utf-8")] if LEDGER.exists() else []
    same_split = [e for e in led if e["splitSha256"] == split]
    if same_split and not posthoc:
        print("refused: held-out split already evaluated (ledger)", same_split[0]["record"])
        sys.exit(3)
    if any(e["thresholdsSha256"] == T["_sha256"] for e in same_split) or os.path.exists(out):
        print("refused: this (split, thresholds) pair or output already recorded")
        sys.exit(3)
    rows = [r for r in C.load_rows(work, T=T) if r[0]["split"] == "heldout"]
    head = subprocess.run(["git", "rev-parse", "HEAD"], capture_output=True, text=True,
                          cwd=Path(__file__).resolve().parent).stdout.strip()
    dirty = subprocess.run(["git", "status", "--porcelain", "--", "."], capture_output=True, text=True,
                           cwd=Path(__file__).resolve().parents[1]).stdout.strip()
    m = C.metrics(rows, quiet=True)
    rec = {"at": datetime.datetime.utcnow().isoformat() + "Z", "gitHead": head, "toolsDirty": bool(dirty),
           "thresholdsSha256": T["_sha256"],
           "splitSha256": json.load(open(C.EV + "/calibration/split-v2.json"))["splitSha256"],
           "metrics": {k: m[k] for k in ("n", "negatives", "positives", "recall", "falseAcceptance", "precision",
                                         "falseRejection", "positivesFlagged", "humanShare", "autoFailPrecision")},
           "missed": m["missed"], "report": R.summary(rows, T)}
    rec["kind"] = "posthoc (NOT a held-out result: split already seen)" if posthoc else "held-out, first evaluation"
    with open(LEDGER, "a", encoding="utf-8") as fl:
        fl.write(json.dumps({"at": rec["at"], "splitSha256": split, "thresholdsSha256": T["_sha256"],
                             "gitHead": head, "toolsDirty": bool(dirty), "kind": rec["kind"],
                             "record": os.path.relpath(out, LEDGER.parents[3])}) + "\n")
    Path(out).write_text(json.dumps(rec, indent=1, ensure_ascii=False, default=str) + "\n", encoding="utf-8")
    print(json.dumps(rec["metrics"]))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], "--posthoc" in sys.argv[3:])
