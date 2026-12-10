#!/usr/bin/env python3
"""Evaluate an acceptance-sampling draw against 08.3 listening exports (deterministic; c = 0; escalation).

    python3 tools/audio-qa/scripts/acceptance_evaluate.py --manifest <EV>/phase083/review/sampling-v2/sample-definitive.json \
        --export <teka-ecoute-083-….json> [--export …] [--frame-set sept-jan] [--stage 1] \
        [--cause <sha256>=B.liaison_obligatory,B.number] [--out result.json]

Reads the frames and population named by the manifest's freeze record (hash-checked). Prints one line per group and
the escalations. A preview manifest is evaluated for training only and is labelled so.
"""
import argparse
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "audio-qa"))
from teka_audio_qa import sample_eval  # noqa: E402


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--export", action="append", required=True)
    ap.add_argument("--frame-set", default="sept-jan")
    ap.add_argument("--stage", type=int, default=1, choices=[1, 2])
    ap.add_argument("--cause", action="append", default=[])
    ap.add_argument("--out")
    a = ap.parse_args(argv)
    man = json.load(open(a.manifest, encoding="utf-8"))
    rec = json.load(open(man["freezeRecord"], encoding="utf-8"))
    fb = Path(rec["framesFile"]).read_bytes()
    if hashlib.sha256(fb).hexdigest() != man["framesSha256"]:
        raise SystemExit("REFUSED: frames changed since the draw")
    popf = Path(rec["framesFile"]).parent.parent / "population" / "population.jsonl"
    if hashlib.sha256(popf.read_bytes()).hexdigest() != man["populationSha256"]:
        raise SystemExit("REFUSED: population changed since the draw")
    reasons = {}
    for line in open(popf, encoding="utf-8"):
        it = json.loads(line)
        reasons.setdefault(it["sha256"], set()).update(it["reasons"])
    reasons = {k: sorted(v) for k, v in reasons.items()}
    frames = json.loads(fb)["frameSets"][a.frame_set]["groups"]
    exports = [json.load(open(p, encoding="utf-8")) for p in a.export]
    for e in exports:
        if e.get("schema") != "teka-v2-listening-083-decisions/1":
            raise SystemExit("REFUSED: not an 08.3 export: %s" % e.get("schema"))
    dec = {k: v[0] for k, v in sample_eval.latest_decisions(exports).items()}
    causes = {}
    for c in a.cause:
        sha, codes = c.split("=", 1)
        causes[sha] = [x for x in codes.split(",") if x]
    r = sample_eval.evaluate(man, a.frame_set, a.stage, dec, reasons, frames, causes)
    r["exports"] = [{"listener": e.get("listener"), "role": e.get("role"), "device": e.get("device"),
                     "pageBuild": e.get("pageBuild"), "exportedAt": e.get("exportedAt")} for e in exports]
    print("%s, stage %d, %s" % (a.frame_set, a.stage, r["drawKind"]))
    for g, v in r["groups"].items():
        print("  %-11s drawn %3d  accepted %3d  defects %d  undecided %d  -> %s" % (g, v["drawn"], v["accepted"],
              len(v["defectsHeard"]), v["undecided"], v["status"]))
    for g, why in r["escalations"].items():
        print("  ESCALATE %s: %s" % (g, "; ".join(why[:4]) + (" …" if len(why) > 4 else "")))
    if a.out:
        Path(a.out).write_text(json.dumps(r, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    sys.exit(main())
