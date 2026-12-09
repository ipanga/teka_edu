"""Phase 07-D.1 content §5.1: render ONLY the changed narration of the local candidate editions (toolbox container,
offline):

    run-docker.sh <OUT> python -I -m teka_audio.candidates_d1

Input: /out/spec.json = the « audio » list of docs/v2-phase07d1/content/candidates/index.json (copied there by the
caller). For each entry: narration markup = auto_markup(displayed text) (strip must give the text back), plan through the
07-D pipeline (versioned lexicon + rule registry), synthesis with voice profile siwis-07b-poc (« voix B », provisional,
not approved). A plan that needs a recording slot is refused (no DSP stand-in in a candidate). Outputs (/out):
store/ (append-only, content-addressed, one provenance per file), render-manifest.json, SHA256SUMS.
Nothing else is rendered: the lesson audio library is not regenerated. No network, no paid API.
"""
import json
import os
from pathlib import Path
import time

from .markup import auto_markup, strip, to_ssml, versions
from .package import short_plan
from .plan import Planner
from .profiles import load_profile, make_provider
from .render import check_provenance, render
from .store import AppendOnlyStore

OUT = Path("/out")
PROFILE = "siwis-07b-poc"
STATUS_FR = "nouvelle écoute requise"


def main():
    t0 = time.time()
    spec = json.loads((OUT / "spec.json").read_text(encoding="utf-8"))
    profile = load_profile(PROFILE)
    provider = make_provider(profile)
    git = os.environ.get("TEKA_GIT_COMMIT", "unknown")
    store = AppendOnlyStore(OUT / "store")
    planner = Planner(provider)
    out = []
    for a in spec:
        text = a["textFr"]
        mk = a.get("markup") or auto_markup(text)
        if strip(mk) != text:
            raise SystemExit("markup does not strip to the displayed text: %r" % a["mediaRef"])
        key = "07d1:" + a["mediaRef"]
        plan = planner.build_markup(key, mk, a["grade"], {"lessonId": a["lessonId"], "mediaRef": a["mediaRef"],
                                                         "activity": a["activity"], "role": a["role"]})
        if plan["needsRecording"]:
            raise SystemExit("%s needs a recording slot: not rendered" % a["mediaRef"])
        data, prov = render(plan, provider, profile, key, git, preview_slots=False)
        problems = check_provenance(prov, data)
        if problems:
            raise SystemExit("provenance incomplete for %s: %s" % (a["mediaRef"], problems))
        wav, pf = store.put(data, prov)
        o = prov["output"]
        out.append({**{k: a[k] for k in ("lessonId", "grade", "date", "activity", "role", "field", "mediaRef",
                                         "replaces", "phase05bRender")},
                    "transcriptFr": text, "narrationMarkup": mk, "markupSha256": plan["markupSha256"],
                    "ssml": to_ssml(mk, a["grade"]), "plan": short_plan(plan), "planSha256": plan["planSha256"],
                    "sha256": o["sha256"], "bytes": o["bytes"], "durationMs": o["durationMs"],
                    "technical": {k: o.get(k) for k in ("lufs", "truePeakDbtp", "clippedSamples", "durationMs")},
                    "file": "store/audio/" + wav.name, "provenance": "store/provenance/" + pf.name,
                    "voiceProfile": PROFILE, "voice": profile["voice"], "lengthScale": profile["lengthScale"][a["grade"]],
                    "statusFr": STATUS_FR, "listening": "pending (no human decision recorded)"})
        print("rendered", a["mediaRef"], o["sha256"][:16], o["durationMs"], "ms", flush=True)
    doc = {"schema": "teka-v2-p07d1-candidate-audio/1", "profile": PROFILE, "engine": provider.describe(),
           "pipeline": versions(), "gitCommit": git, "count": len(out), "statusFr": STATUS_FR, "files": out}
    (OUT / "render-manifest.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("done", len(out), "files in", round(time.time() - t0), "s")


if __name__ == "__main__":
    main()
