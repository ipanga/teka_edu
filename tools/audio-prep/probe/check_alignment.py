"""Every Phase 08 batch text (4,726) planned with the current rules, with and without the regeneration anti-[s] option:
word-to-token alignment must place every word (no discarded decision, every « plus » located on its exact token).

    run-docker.sh <OUT> python -I /probe/check_alignment.py
"""
import json, sys
sys.path[:0] = ["/py", "/opt/extra", "/app"]
from teka_audio.lingref.corpus import markup_overrides
from teka_audio.markup import auto_markup, strip
from teka_audio.phonctl import align_words, verify_segment_decisions
from teka_audio.plan import Planner
from teka_audio.profiles import load_profile, make_provider

items = json.load(open("/ev/phase08/audioqa/batch/results.json", encoding="utf-8"))["items"]
prov = make_provider(load_profile("siwis-07b-poc"))
over, _, _ = markup_overrides("/content/v2", "/ev")
res = {}
for anti in (False, True):
    pl = Planner(prov, antihiss_ply=anti)
    segs = words = unplaced = disc = plus = plus_unplaced = left = 0
    bad = []
    for it in items:
        mid = it["id"].split("@")[0]
        mk = over.get(mid, (None,))[0]
        if mk is None or strip(mk) != it["text"]:
            mk = auto_markup(it["text"])
        p = pl.build_markup("chk", mk, it["grade"], None)
        for s in p["segments"]:
            if s["type"] != "speech":
                continue
            segs += 1
            al = align_words(s)
            words += len(al)
            for w, k, _e in al:
                if k is None:
                    unplaced += 1
                    if len(bad) < 20:
                        bad.append({"id": it["id"], "word": w["display"], "final": w["final"], "phonemes": s["phonemes"]})
                if w["display"].lower() == "plus":
                    plus += 1
                    plus_unplaced += k is None
            v = verify_segment_decisions(s)
            disc += len(v["discarded"])
            left += sum(1 for x in v.get("unplaced", []) if "token" in x)   # p083: tokens no word accounts for
    res["antihiss" if anti else "default"] = {"segments": segs, "words": words, "unplaced": unplaced,
                                              "discardedDecisions": disc, "leftoverTokens": left, "plusWords": plus,
                                              "plusUnplaced": plus_unplaced, "examples": bad}
print(json.dumps(res, ensure_ascii=False, indent=1))
