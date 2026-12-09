"""Container side: synthesis-request diff of a rule change, over EVERY narration text of the corpus (Sep-Jan library,
07-D listening set with its reviewed markup, 07-D.1 candidates with their render markup).

    run-toolbox.sh <OUT> python -I /qa/scripts/request_diff.py RULE_ID [RULE_ID...]

For each text the narration plan is built twice with the source media id set (as the render path does): with the
listed rules disabled (= the previous rule set) and with the current rule set. A request differs when the speech
segments' phonemes or the pause plan differ. Writes /out/request-diff.json.
"""
import json
import sys

sys.path[:0] = ["/py", "/opt/extra", "/app", "/qa"]

from teka_audio.lingref.corpus import markup_overrides, narration_texts  # noqa: E402
from teka_audio.markup import auto_markup, versions as registry_versions  # noqa: E402
from teka_audio.plan import Planner  # noqa: E402
from teka_audio.profiles import load_profile, make_provider  # noqa: E402


def req(plan):
    return [(s["type"], s.get("phonemes"), s.get("durationMs")) for s in plan["segments"]]


def main(rules):
    prov = make_provider(load_profile("siwis-07b-poc"))
    new, old = Planner(prov), Planner(prov, disabled_rules=tuple(rules))
    texts = narration_texts("/content/v2")
    over, set07d, cands = markup_overrides("/content/v2", "/ev")
    diffs, n, err = [], 0, []
    for t in texts:
        mk = over.get(t["mediaId"], (None,))[0] or auto_markup(t["text"])
        src = {"mediaRef": "%s@%s" % (t["mediaId"], t.get("version") or 1)}
        try:
            a = old.build_markup("diff", mk, t["grade"], src)
            b = new.build_markup("diff", mk, t["grade"], src)
        except Exception as e:  # noqa: BLE001 - recorded
            err.append({"mediaId": t["mediaId"], "error": repr(e)})
            continue
        n += 1
        if req(a) != req(b):
            diffs.append({"mediaId": t["mediaId"], "in07dSet": t["mediaId"] in set07d,
                          "in07d1Candidates": t["mediaId"] in cands, "text": t["text"], "markup": mk,
                          "grade": t["grade"], "version": t.get("version"),
                          "before": [s[1] for s in req(a) if s[0] == "speech"],
                          "after": [s[1] for s in req(b) if s[0] == "speech"]})
    out = {"schema": "teka-request-diff/1", "rulesCompared": rules, "versions": registry_versions(),
           "texts": len(texts), "planned": n, "errors": err, "in07dSet": len(set07d), "in07d1Candidates": len(cands),
           "changed": len(diffs), "changed07d": sum(d["in07dSet"] for d in diffs),
           "changed07d1": sum(d["in07d1Candidates"] for d in diffs), "diffs": diffs}
    json.dump(out, open("/out/request-diff.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("texts", len(texts), "planned", n, "errors", len(err), "changed", len(diffs), "07d", out["changed07d"],
          "07d1", out["changed07d1"])


if __name__ == "__main__":
    main(sys.argv[1:])
