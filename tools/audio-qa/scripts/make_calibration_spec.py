"""Host side: choose calibration texts and fix the calibration / held-out split BEFORE any tuning.

    python3 scripts/make_calibration_spec.py <repo> <out-dir>

Texts: 120 stratified random library narrations (month x grade) + up to 60 containing pronunciation-sensitive
phenomena (plus, cinq/six/dix/huit, -ouent/-oues, ordinals, « le son »). Each text gets clean + old_rules + two
controlled corruptions cycling through KINDS. Split by TEXT GROUP (clean + all its corruptions together) with
random.Random(SEED); the split file records the seed and the sha256 of the spec and of the split.
"""
from hashlib import sha256
import json
import random
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import inventory as I  # noqa: E402

SEED = 20261209
KINDS = ["drop_final_consonant", "sub_consonant", "drop_consonant", "nasal_to_oral", "add_liaison", "drop_word",
         "repeat_word", "drop_pause", "truncate", "clip", "rate_fast", "rate_slow", "silence_gap"]
PHENOM = re.compile(r"\b(plus|cinq|six|dix|huit|jouent|joues|roues|[0-9]+(er|re|e|ème))\b|le son «", re.I)


def main(repo, out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    items = [x for x in I.build(repo)["items"] if x["transcriptFr"]]
    rng = random.Random(SEED)
    strata = {}
    for x in items:
        strata.setdefault((x["month"], x["grade"]), []).append(x)
    chosen = []
    for k in sorted(strata):
        chosen += rng.sample(strata[k], 8)  # 5 months x 3 grades x 8 = 120
    have = {x["ref"] for x in chosen}
    ph = [x for x in items if PHENOM.search(x["transcriptFr"]) and x["ref"] not in have]
    chosen += rng.sample(ph, min(60, len(ph)))
    spec = []
    for n, x in enumerate(chosen):
        spec.append({"id": "C%03d" % n, "group": "G%03d" % n, "text": x["transcriptFr"], "grade": x["grade"],
                     "sourceRef": x["ref"], "sourceSha256": x["sha256"],
                     "corruptions": ["old_rules", KINDS[(2 * n) % len(KINDS)], KINDS[(2 * n + 1) % len(KINDS)]]})
    body = "".join(json.dumps(s, ensure_ascii=False) + "\n" for s in spec)
    (out / "spec.jsonl").write_text(body, encoding="utf-8")
    groups = sorted({s["group"] for s in spec})
    r2 = random.Random(SEED + 1)
    r2.shuffle(groups)
    half = len(groups) // 2
    split = {"seed": SEED + 1, "method": "group shuffle (text), 50/50", "specSha256": sha256(body.encode()).hexdigest(),
             "calibration": sorted(groups[:half]), "heldout": sorted(groups[half:]),
             "humanLabelled": "owner exports split by item id with the same seed (see calibrate.py)"}
    split["splitSha256"] = sha256(json.dumps(split, sort_keys=True).encode()).hexdigest()
    (out / "split.json").write_text(json.dumps(split, indent=1) + "\n", encoding="utf-8")
    print(len(spec), "texts;", half, "calibration groups;", len(groups) - half, "held-out")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
