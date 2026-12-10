"""Small listening sample set per prosody preset (≤ 12 files per preset). Container side; heavy lock held by caller.

    run-module.sh <OUT> teka_audio.prosody_samples

NOT FOR PRODUCTION: the presets are a proposal (config/prosody-presets.json). Same texts, same voice, same seeds for
every preset, so the only difference is the preset. Writes <out>/<preset>/<sha>.wav and <out>/prosody-samples.json.
"""
import copy
from hashlib import sha256
import json
from pathlib import Path
import sys

from .markup import auto_markup
from .plan import PAUSES, Planner
from .profiles import load_profile, make_provider
from .render import render

PRESETS = json.loads((Path(__file__).resolve().parent.parent / "config/prosody-presets.json").read_text(encoding="utf-8"))
TEXTS = [  # one instruction+example, one enumeration, one question, one counting / quoted target (corpus sentences)
    ("PS", "Regarde comment je fais. Je mets une tasse du haut avec une tasse du bas. En haut, il y en a plus."),
    ("MS", "Exemple avec des citrons : j’en mets un en haut avec un en bas, deux par deux."),
    ("GS", "Dis chaque nom : les sandales, la chemise, le pantalon."),
    ("GS", "Où y a-t-il le plus de bananes ?"),
]


def policy_for(preset):
    p = copy.deepcopy(PAUSES)
    kinds = preset.get("pauseKinds") or []
    for g, sc in preset["pauseScale"].items():
        for k in kinds:
            p["grades"][g][k] = int(round(p["grades"][g][k] * sc))
    return p


def main(out="/out"):
    out = Path(out)
    prof = load_profile("siwis-07b-poc")
    prov = make_provider(prof)
    rows = []
    for name, pr in PRESETS["presets"].items():
        (out / name).mkdir(parents=True, exist_ok=True)
        pl = Planner(prov, policy=policy_for(pr))
        p = copy.deepcopy(prof)
        if pr.get("lengthScale"):
            p["lengthScale"] = pr["lengthScale"]
        for k, (g, t) in enumerate(TEXTS):
            plan = pl.build_markup("prosody-%s-%d" % (name, k), auto_markup(t), g, None)
            data, pv = render(plan, prov, p, "prosody-%s-%d" % (name, k), "prosody-p082")
            d = sha256(data).hexdigest()
            (out / name / (d + ".wav")).write_bytes(data)
            rows.append({"preset": name, "presetVersion": PRESETS["version"], "grade": g, "text": t, "file": "%s/%s.wav" % (name, d),
                         "sha256": d, "durationMs": pv["output"].get("durationMs"),
                         "loudness": {k2: pv["output"].get(k2) for k2 in ("lufs", "truePeakDbtp", "samplePeakDbfs")},
                         "pauses": [s["ms"] for s in plan["segments"] if s["type"] == "pause"],
                         "lengthScale": p["lengthScale"][g]})
    (out / "prosody-samples.json").write_text(json.dumps({"schema": "teka-v2-prosody-samples/1", "notForProduction": True,
                                                          "presets": PRESETS, "samples": rows}, ensure_ascii=False, indent=1) + "\n",
                                              encoding="utf-8")
    print("samples", len(rows))


if __name__ == "__main__":
    main(*(sys.argv[1:2] or ["/out"]))
