"""Lesson sources -> narration inventory (pure file reads; never writes into a store).

Scope (owner Phase 08 §9): every narration clip referenced by the 318 September 2026 - January 2027 lessons:
  content/v2/{september,october,november,december,january}/<date>/{PS,MS,GS}.json   (315 lessons)
  content/v2/pilot/*-edition-2.json                                                 (the 3 lessons of 2026-09-03,
                                                                                     current baseline edition)
plus the 16 September candidate renders of Phase 07-D.1 (separate track, priority 3).
A clip is resolved mediaId@version -> sha256 through the media manifests of the owner-preview media store (and any
extra store given); the file is found by sha256. Conflicting bindings are reported, never guessed.
"""
import glob
import json
import os
import re
from pathlib import Path

ROLES = ("intro", "prompt", "help", "positive", "retry")
MONTHS = ("september", "october", "november", "december", "january")
DEFAULT_STORES = ["/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/media-store",
                  # 07-C December media root r4: holds the ps1202-3 correction (MED2-DEC-V-PS-1202-3-INTRO@2) that the
                  # current December source pins; owner-preview bindings win (loaded first).
                  "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07c/content/dec-media-root-r4"]
CANDIDATES_RUN = "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/content/audio-render/run-2"
LISTENING_FAMILIES = {"ART.SND"}


def assessment_class(kind, objective_id):
    """Python mirror of src/components/v2/pilot/assessment.ts pilotAssessmentClass (no overrides today)."""
    if kind == "guided_practice":
        return "adult_guided"
    m = re.match(r"^([A-Z0-9]+)\.([A-Z0-9]+)\.", objective_id or "")
    if not m:
        return "audio_dependent"
    fam = "%s.%s" % (m.group(1), m.group(2))
    return "audio_dependent" if fam.startswith("LAN.") or fam in LISTENING_FAMILIES else "visual"


def lesson_files(repo):
    repo = Path(repo)
    out = []
    for m in MONTHS:
        for f in sorted(glob.glob(str(repo / "content/v2" / m / "*" / "*.json"))):
            if Path(f).name in ("PS.json", "MS.json", "GS.json"):
                out.append((m, f))
    for f in sorted(glob.glob(str(repo / "content/v2/pilot/*-edition-2.json"))):
        out.append(("september", f))
    return out


def media_index(stores=None):
    """(mediaId@version -> asset+manifest) and (sha256 -> file path) over every manifest of the given stores."""
    binding, files, conflicts = {}, {}, []
    for store in stores or DEFAULT_STORES:
        mans = sorted(glob.glob(os.path.join(store, "*", "manifest.json"))) + sorted(glob.glob(os.path.join(store, "manifest.json")))
        for man in mans:
            d = json.loads(Path(man).read_text(encoding="utf-8"))
            mdir = os.path.dirname(man)
            for a in d.get("assets", []):
                if a.get("kind") != "audio":
                    continue
                ref = "%s@%s" % (a["mediaId"], a["version"])
                prev = binding.get(ref)
                if prev and prev["sha256"] != a["sha256"]:
                    conflicts.append({"ref": ref, "a": prev["sha256"], "b": a["sha256"], "manifest": man})
                    continue
                if not prev:
                    binding[ref] = dict(a, manifest=man)
                ext = {"audio/wav": "wav", "audio/mpeg": "mp3"}.get(a.get("mime"), "bin")
                p = os.path.join(mdir, "%s.%s" % (a["sha256"], ext))
                if os.path.isfile(p):
                    files.setdefault(a["sha256"], p)
    return binding, files, conflicts


def build(repo, stores=None):
    binding, files, conflicts = media_index(stores)
    items, missing = {}, []
    for month, f in lesson_files(repo):
        d = json.loads(Path(f).read_text(encoding="utf-8"))
        fx = d if "lesson" in d else d["fixture"]
        lesson = fx["lesson"]
        lesson_id = d.get("lessonId") or Path(f).stem
        grade, date = fx["grade"], fx.get("plannedDate")
        for ai, act in enumerate(lesson["activities"]):
            cls = assessment_class(act["kind"], act.get("objectiveId"))
            for role in ROLES:
                ref_o = act.get(role + "Audio")
                if not ref_o:
                    continue
                ref = "%s@%s" % (ref_o["mediaId"], ref_o["version"])
                text = act.get(role + "Fr")
                use = {"lessonId": lesson_id, "source": os.path.relpath(f, repo), "month": month, "date": date,
                       "grade": grade, "activity": act.get("key"), "activityIndex": ai, "kind": act["kind"],
                       "objectiveId": act.get("objectiveId"), "assessmentClass": cls, "role": role, "textFr": text}
                a = binding.get(ref)
                if not a:
                    missing.append(dict(use, ref=ref, reason="no manifest binding"))
                    continue
                it = items.get(ref)
                if not it:
                    it = items[ref] = {"ref": ref, "sha256": a["sha256"], "mime": a.get("mime"),
                                       "durationMs": a.get("durationMs"), "transcriptFr": a.get("transcriptFr"),
                                       "file": files.get(a["sha256"]), "track": "narration", "uses": []}
                it["uses"].append(use)
    for it in items.values():
        u0 = it["uses"][0]
        it["grade"] = u0["grade"]
        it["month"] = min((u["date"] or "9999", u["month"]) for u in it["uses"])[1]
        it["date"] = min(u["date"] or "9999" for u in it["uses"])
        it["role"] = u0["role"]
        it["assessmentClass"] = ("audio_dependent" if any(u["assessmentClass"] == "audio_dependent" for u in it["uses"])
                                 else u0["assessmentClass"])
        texts = {u["textFr"] for u in it["uses"]}
        it["textMismatch"] = sorted(t for t in texts if t != it["transcriptFr"])
        it["canonicalText"] = it["transcriptFr"]
    return {"items": sorted(items.values(), key=lambda x: x["ref"]), "missing": missing, "conflicts": conflicts}


def candidates(run_dir=CANDIDATES_RUN):
    """The 16 Phase 07-D.1 September candidate renders (narration plan + provenance available)."""
    man = json.loads((Path(run_dir) / "render-manifest.json").read_text(encoding="utf-8"))
    out = []
    for r in man["files"]:
        sha = r.get("sha256")
        prov = None
        if sha:
            p = Path(run_dir) / "store/provenance" / (sha + ".json")
            prov = str(p) if p.is_file() else None
        out.append({"ref": r["mediaRef"], "sha256": sha, "mime": "audio/wav", "transcriptFr": r["transcriptFr"],
                    "canonicalText": r["transcriptFr"], "grade": r["grade"], "month": "september", "date": r["date"],
                    "role": r["role"].replace("_audio", ""), "track": "candidate-07d1",
                    "file": str(Path(run_dir) / "store/audio" / (sha + ".wav")) if sha else None,
                    "provenance": prov, "replaces": r.get("replaces"),
                    "uses": [{"lessonId": r["lessonId"], "activity": r["activity"], "field": r["field"]}]})
    return out
