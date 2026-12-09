"""Container side: correction loop renders (owner §7) as NEW media versions, through the existing 07-D pipeline.

    run-toolbox.sh <OUT> python -I /qa/scripts/render_corrections.py /out/spec.jsonl

Spec lines: {ref, newRef, text, grade, attempt (1|2), lessonId, activity, role, lengthScaleFactor?, seedOffset?,
markup?}. Attempt 1 = the current versioned narration plan (auto markup -> rules teka-rules/… -> pauses policy) with
voice profile siwis-07b-poc. Attempt 2 = same plan with a documented prosody/seed variation from the spec (never a
text change). The displayed text is never altered: markup must strip back to it. Output: <OUT>/store (append-only,
content-addressed, one provenance per file, check_provenance clean) + renders.jsonl. Nothing is published.
"""
import json
import os
import sys

sys.path[:0] = ["/py", "/opt/extra", "/app", "/qa"]

from teka_audio.markup import auto_markup, strip  # noqa: E402
from teka_audio.plan import Planner  # noqa: E402
from teka_audio.profiles import load_profile, make_provider  # noqa: E402
from teka_audio.render import check_provenance, render  # noqa: E402
from teka_audio.store import AppendOnlyStore  # noqa: E402

PROFILE = "siwis-07b-poc"


def apply_ipa(mk, surface, ipa):
    """Force lingref's expected phones on the ONE untagged occurrence of `surface` (ambiguous -> not applied)."""
    import re
    parts = re.split(r"(\{[^{}]*\})", mk)
    pat = re.compile(r"(?<![\w’'-])%s(?![\w’'-])" % re.escape(surface))
    hits = [(i, m) for i, p in enumerate(parts) if not p.startswith("{") for m in pat.finditer(p)]
    if len(hits) != 1:
        return mk, False
    i, m = hits[0]
    parts[i] = parts[i][:m.start()] + "{ipa:%s|%s}" % (ipa, surface) + parts[i][m.end():]
    return "".join(parts), True


def main(spec):
    out = "/out"
    prof = load_profile(PROFILE)
    prov = make_provider(prof)
    planner = Planner(prov)
    store = AppendOnlyStore(os.path.join(out, "store"))
    git = os.environ.get("TEKA_GIT_COMMIT", "unknown")
    done = set()
    rp = os.path.join(out, "renders.jsonl")
    if os.path.isfile(rp):
        done = {(json.loads(l)["newRef"], json.loads(l)["attempt"]) for l in open(rp, encoding="utf-8")}
    fo = open(rp, "a", encoding="utf-8")
    for line in open(spec, encoding="utf-8"):
        s = json.loads(line)
        if (s["newRef"], s["attempt"]) in done:
            continue
        mk = s.get("markup") or auto_markup(s["text"])
        skipped = []
        for ov in s.get("ipaOverrides") or []:
            mk, ok = apply_ipa(mk, ov["surface"], ov["ipa"])
            if not ok:
                skipped.append(ov["surface"])
        if skipped:
            fo.write(json.dumps({**s, "skipped": "ambiguous ipa override (escalate): " + ", ".join(skipped)},
                                ensure_ascii=False) + "\n")
            continue
        if strip(mk) != s["text"]:
            raise SystemExit("markup does not strip to the displayed text: " + s["ref"])
        key = "p08:%s#a%d" % (s["newRef"], s["attempt"])
        plan = planner.build_markup(key, mk, s["grade"], {"lessonId": s.get("lessonId"), "mediaRef": s["newRef"],
                                                         "activity": s.get("activity"), "role": s.get("role"),
                                                         "replaces": s["ref"]})
        if plan["needsRecording"]:
            fo.write(json.dumps({**s, "skipped": "needs a recording slot (human track)"}, ensure_ascii=False) + "\n")
            continue
        p2 = dict(prof)
        if s.get("lengthScaleFactor"):
            p2["lengthScale"] = {g: round(v * s["lengthScaleFactor"], 3) for g, v in prof["lengthScale"].items()}
        if s.get("seedOffset"):
            p2["seedBase"] = prof["seedBase"] + int(s["seedOffset"])
        data, pv = render(plan, prov, p2, key, git, preview_slots=False)
        problems = check_provenance(pv, data)
        if problems:
            raise SystemExit("provenance incomplete for %s: %s" % (s["newRef"], problems))
        wav, pf = store.put(data, pv)
        o = pv["output"]
        fo.write(json.dumps({**s, "markup": mk, "planSha256": plan["planSha256"], "sha256": o["sha256"],
                             "file": "store/audio/" + wav.name, "provenance": "store/provenance/" + pf.name,
                             "durationMs": o["durationMs"], "lufs": o.get("lufs"), "voiceProfile": PROFILE,
                             "lengthScale": p2["lengthScale"][s["grade"]], "seedBase": p2["seedBase"],
                             "status": "candidate, not approved; new listening required; not published"},
                            ensure_ascii=False) + "\n")
        fo.flush()
        print("rendered", s["newRef"], "attempt", s["attempt"], o["sha256"][:12], flush=True)


if __name__ == "__main__":
    main(sys.argv[1])
