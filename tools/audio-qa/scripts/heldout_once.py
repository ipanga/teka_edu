"""Evaluate the HELD-OUT split exactly once with the frozen thresholds; refuses if a record already exists.

    venv/bin/python scripts/heldout_once.py <calibration-work> <record.json>

The record (UTC time, git HEAD, thresholds sha256, split sha256, metrics) is written BEFORE results are printed and
is committed; a second call refuses (exit 3). This makes « evaluated once » checkable from the record.
"""
import datetime
import json
import os
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import calibrate as C, decide as D, report as R  # noqa: E402


def main(work, out):
    if os.path.exists(out):
        print("refused: held-out already evaluated ->", out)
        sys.exit(3)
    T = D.load_thresholds()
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
    Path(out).write_text(json.dumps(rec, indent=1, ensure_ascii=False, default=str) + "\n", encoding="utf-8")
    print(json.dumps(rec["metrics"]))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
