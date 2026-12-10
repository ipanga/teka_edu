"""Dump the synthesis request of every Phase 08 batch item with a given teka_audio package (old or new code).

    run-docker.sh <OUT> python -I /probe/request_dump.py <package parent dir> <out.jsonl>

Used for the p08.1 -> p082.1 request diff: the same script runs once with the p08.1 code (extracted from ddd2baf with
git archive into the evidence dir) and once with the worktree code; the host compares the two dumps
(docs/v2-phase08.2/tools/compare_dumps.py). The request = speech segments' phoneme strings + pause plan.
"""
import json
import sys

pkg, out = sys.argv[1], sys.argv[2]
sys.path[:0] = ["/py", "/opt/extra", pkg]

from teka_audio.lingref.corpus import markup_overrides  # noqa: E402
from teka_audio.markup import auto_markup, strip, versions  # noqa: E402
from teka_audio.plan import Planner  # noqa: E402
from teka_audio.profiles import load_profile, make_provider  # noqa: E402

items = json.load(open("/ev/phase08/audioqa/batch/results.json", encoding="utf-8"))["items"]
pl = Planner(make_provider(load_profile("siwis-07b-poc")))
over, set07d, cands = markup_overrides("/content/v2", "/ev")
n = 0
with open(out, "w", encoding="utf-8") as f:
    f.write(json.dumps({"versions": versions(), "pkg": pkg}) + "\n")
    for it in items:
        mid = it["id"].split("@")[0]
        mk = over.get(mid, (None,))[0]
        if mk is None or strip(mk) != it["text"]:
            mk = auto_markup(it["text"])
        try:
            p = pl.build_markup("dump", mk, it["grade"], {"mediaRef": it["id"]})
            req = [[s["type"], s.get("phonemes"), s.get("ms")] for s in p["segments"]]
            rules = [[a["rule"], a["word"], a["offset"], a["final"]] for a in p["rulesApplied"]]
            err = None
        except Exception as e:  # noqa: BLE001
            req, rules, err = None, None, repr(e)
        f.write(json.dumps({"id": it["id"], "mid": mid, "source": it["source"], "in07d": mid in set07d,
                            "in07d1": mid in cands, "text": it["text"], "markup": mk, "request": req,
                            "rules": rules, "error": err}, ensure_ascii=False) + "\n")
        n += 1
print("dumped", n)
