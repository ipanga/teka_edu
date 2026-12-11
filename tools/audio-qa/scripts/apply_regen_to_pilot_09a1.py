#!/usr/bin/env python3
"""Phase 09-A.1: point the pilot candidate lessons at the regenerated versions chosen by bounded regeneration.

    python3 -I apply_regen_to_pilot_09a1.py --manifest <pilot-manifest-09a1.json> --media-add <media-add.jsonl>
        --out-dir docs/v2-phase09a1/pilot-edition/regen   (prints the --source overrides for pilot_manifest_09a1.py)

For each slot whose intended audio contains a `replacesRef` of media-add, writes a NEW candidate document = the slot's
intended document with ONLY those audio refs moved to the new version (docs/v2-phase08.3/tools/make-pilot-edition.py,
which checks that the parsed documents differ only in those version numbers). Never writes into content/, never
overwrites (refuses an existing output). Nothing here is an approval.
"""
import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
TOOL = ROOT / "docs/v2-phase08.3/tools/make-pilot-edition.py"


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--media-add", required=True, action="append")
    ap.add_argument("--out-dir", required=True)
    a = ap.parse_args(argv)
    m = json.loads(Path(a.manifest).read_text())
    add = {}
    for p in a.media_add:
        for line in Path(p).read_text().splitlines():
            if line.strip():
                r = json.loads(line)
                add[r["replacesRef"]] = r
    out_dir = ROOT / a.out_dir
    overrides = []
    for s in m["slots"]:
        reps = []
        for x in s["audio"]:
            r = add.get(x["ref"])
            if r and r["replacesSha256"] == x["sha256"]:
                mid, frm = x["ref"].rsplit("@", 1)
                reps.append("%s@%s=%d" % (mid, frm, r["version"]))
        if not reps:
            continue
        out = out_dir / s["date"] / (s["grade"] + ".json")
        out.parent.mkdir(parents=True, exist_ok=True)
        cmd = [sys.executable, "-I", str(TOOL), "--base", s["intended"]["file"], "--out", str(out)]
        for r in sorted(set(reps)):
            cmd += ["--replace", r]
        subprocess.run(cmd, check=True)
        overrides.append("%s=%s" % (s["slot"], out.relative_to(ROOT)))
        print("%s: %d refs moved" % (s["slot"], len(set(reps))), file=sys.stderr)
    for o in overrides:
        print("--source " + o)


if __name__ == "__main__":
    main()
