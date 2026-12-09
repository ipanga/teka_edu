"""Decision-parameter grid on the CALIBRATION split only (committed with its log, review 2026-12-09).

    venv/bin/python scripts/tune_grid.py <calibration-work> <log.json>

Criterion (owner rule: a missed critical pronunciation error is worse than an extra review): maximise recall on
synthetic negatives, then recall on pronunciation kinds, then minimise good files sent to humans, then AUTO_FAIL on
good files. Only parameters that can make the check stricter or looser in a documented way are searched; the
removed downgrades (recogniser confusions, alignment presence) are not parameters any more.
"""
import copy
import datetime
import itertools
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import calibrate as C, decide as D  # noqa: E402

PRON = {"drop_final_consonant", "drop_consonant", "sub_consonant", "nasal_to_oral", "add_liaison", "old_rules",
        "wrong_number", "oral_vowel", "plus_swap", "drop_oblig_liaison"}
# re-review 2026-12-09 (e): words.unconfirmedSeverity=info and phones.reviewMinWords>1 removed from the grid (they
# re-introduce downgrades; load_thresholds refuses them).
GRID = {"words.confirmPhones": [1, 2], "clicks.maxSilentFramesWithJump": [0, 3], "phones.failCriticalWords": [3, 4, 6]}


def setp(T, key, v):
    a, b = key.split(".")
    T[a][b] = v


def main(work, log):
    rows = [r for r in C.load_rows(work) if r[0]["split"] == "calibration" and r[0]["track"] == "narration"]
    T0 = D.load_thresholds()
    res = []
    for combo in itertools.product(*GRID.values()):
        T = copy.deepcopy(T0)
        for k, v in zip(GRID, combo):
            setp(T, k, v)
        c = {"neg": 0, "negF": 0, "pron": 0, "pronF": 0, "pos": 0, "posF": 0, "posFail": 0}
        for it, _, ev in rows:
            d = D.decide(ev, T)
            if it["label"] in C.NEG:
                c["neg"] += 1
                c["negF"] += d["status"] != "AUTO_PASS"
                if it["kind"] in PRON or it["kind"] == "human":
                    c["pron"] += 1
                    c["pronF"] += d["status"] != "AUTO_PASS"
            elif it["label"] in C.POS:
                c["pos"] += 1
                c["posF"] += d["status"] != "AUTO_PASS"
                c["posFail"] += d["status"] == "AUTO_FAIL"
        res.append({"params": dict(zip(GRID, combo)), "recall": round(c["negF"] / c["neg"], 4),
                    "pronRecall": round(c["pronF"] / c["pron"], 4), "goodFlagged": round(c["posF"] / c["pos"], 4),
                    "goodAutoFail": round(c["posFail"] / c["pos"], 4), "counts": c})
    res.sort(key=lambda r: (-r["recall"], -r["pronRecall"], r["goodFlagged"], r["goodAutoFail"]))
    head = subprocess.run(["git", "rev-parse", "HEAD"], capture_output=True, text=True,
                          cwd=Path(__file__).resolve().parent).stdout.strip()
    dirty = subprocess.run(["git", "status", "--porcelain", "--", "."], capture_output=True, text=True,
                           cwd=Path(__file__).resolve().parents[1]).stdout.strip()
    rec = {"at": datetime.datetime.utcnow().isoformat() + "Z", "gitHead": head, "toolsDirty": bool(dirty),
           "split": "calibration (split v2)",
           "splitSha256": json.load(open(C.EV + "/calibration/split-v2.json"))["splitSha256"],
           "baseThresholdsSha256": T0["_sha256"], "grid": GRID, "nRows": len(rows), "chosen": res[0], "all": res}
    Path(log).write_text(json.dumps(rec, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    for r in res[:8]:
        print(r["recall"], r["pronRecall"], r["goodFlagged"], r["goodAutoFail"], r["params"])


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
