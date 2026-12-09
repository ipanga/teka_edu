#!/usr/bin/env python3
"""Phase 07-D.1 content §5.1: the 16 documented-defect corrections as LOCAL CANDIDATE lesson editions.

    python3 -I make-candidates.py <repo> <out dir (new)>

Reads only: the current sources (content/v2/september/..., the 2026-09-03 edition-2 sources), the Phase 05-B overlay
(content/v2/phase05b/editions.json, illustration-requests.json, generated/manifest.json) and the September media root
manifest. Writes only <out>: one drop-in candidate file per changed lesson (exactly the shape of the current source,
next version number), plus index.json (every changed field, old/new text and refs, audio to render).

Nothing in content/ is modified: current sources and every playable edition stay as they are. Candidates are NOT
approved, NOT published, NOT in the owner preview.

Rules applied:
  * only the 16 « candidat à l'adoption (défaut documenté) » fields of the 07-D reconciliation (reasons A1-A7, B2, B3,
    C-MS10); the 30 adult-led rewrites are excluded (owner decision of principle first);
  * each changed narration gets a NEW media version @3: @1 is the playable clip, @2 is the Phase 05-B render (published
    only in a 05-B isolated fixture DB; its id@version stays bound to its bytes), so nothing historical is rebound;
  * pictures are reused (same id@version, same bytes) from the September root or the Phase 05-B generated set;
  * one addition beyond 05-B (07-D.1, A6): the « aliments » group picture of gs-b2-0908-1 was the mango, scored in
    gs-b2-0908-2; it becomes the bread picture of the corrected example (no new picture).
"""
import copy, json, sys
from pathlib import Path

REPO, OUT = Path(sys.argv[1]), Path(sys.argv[2])
SEP_ROOT = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-september-2026/media-root")
FIELDS = {"introFr": ("introAudio", "intro_audio"), "promptFr": ("promptAudio", "prompt_audio"),
          "helpFr": ("helpAudio", "help_audio"), "retryFr": ("retryAudio", "retry_audio"),
          "positiveFr": ("positiveAudio", "positive_audio")}
NEW_AUDIO_VERSION = 3
CANDIDATE_LESSONS = {  # lessonId -> (current source, candidate path relative to OUT, baseline?)
    "LSN2-PS-9001": ("content/v2/pilot/ps-les-mots-du-jardin-edition-2.json", "pilot/ps-les-mots-du-jardin-edition-3-candidate.json", True),
    "LSN2-MS-9001": ("content/v2/pilot/ms-le-panier-d-oka-edition-2.json", "pilot/ms-le-panier-d-oka-edition-3-candidate.json", True),
    "LSN2-MS-9005": ("content/v2/september/2026-09-07/MS.json", "september/2026-09-07/MS.json", False),
    "LSN2-PS-9012": ("content/v2/september/2026-09-08/PS.json", "september/2026-09-08/PS.json", False),
    "LSN2-GS-9012": ("content/v2/september/2026-09-08/GS.json", "september/2026-09-08/GS.json", False),
    "LSN2-MS-9013": ("content/v2/september/2026-09-09/MS.json", "september/2026-09-09/MS.json", False),
    "LSN2-MS-9014": ("content/v2/september/2026-09-10/MS.json", "september/2026-09-10/MS.json", False),
    "LSN2-GS-9014": ("content/v2/september/2026-09-10/GS.json", "september/2026-09-10/GS.json", False),
    "LSN2-MS-9016": ("content/v2/september/2026-09-14/MS.json", "september/2026-09-14/MS.json", False),
    "LSN2-GS-9018": ("content/v2/september/2026-09-16/GS.json", "september/2026-09-16/GS.json", False),
}
EXTRA_07D1 = {  # lessonId -> activity -> group key -> new group illustration (with the reason)
    "LSN2-GS-9012": {"gs-b2-0908-1": {"aliments": ({"mediaId": "MED2-P05B-ART-GS-BREAD", "version": 1},
                                                   "A6 (07-D.1) : l’image du groupe « aliments » était la mangue, notée dans gs-b2-0908-2 ; elle devient le pain de l’exemple corrigé")}},
}


def load(p):
    return json.loads(Path(p).read_text(encoding="utf-8"))


def ref(r):
    return "%s@%s" % (r["mediaId"], r["version"])


def lesson_of(doc):
    return doc["fixture"]["lesson"] if isinstance(doc.get("fixture"), dict) else doc["lesson"]


def main():
    if OUT.exists():
        sys.exit("out exists")
    overlay = {e["lessonId"]: e for e in load(REPO / "content/v2/phase05b/editions.json")["editions"]}
    gen = {ref(a): a for a in load(REPO / "content/v2/phase05b/generated/manifest.json")}
    root = {ref(a): a for a in load(SEP_ROOT / "manifest.json")["assets"]}
    ill_req_05b = {ref(r): r for r in load(REPO / "content/v2/phase05b/illustration-requests.json")["new"]}
    # every September request definition (to reuse an existing picture's request verbatim)
    sep_defs = {}
    for f in sorted((REPO / "content/v2/september").glob("*/*.json")):
        for r in load(f)["media"]["requests"]:
            sep_defs.setdefault(ref(r), {k: v for k, v in r.items() if k not in ("grades", "usedBy")})
    index = {"schema": "teka-v2-p07d1-candidates/1", "status": "candidate_not_approved",
             "statusFr": "candidate non approuvée — non publiée, absente de l’aperçu propriétaire, nouvelle écoute requise",
             "newAudioVersion": NEW_AUDIO_VERSION, "lessons": [], "audio": []}
    for lid, (src_rel, out_rel, baseline) in CANDIDATE_LESSONS.items():
        src = load(REPO / src_rel)
        cand = copy.deepcopy(src)
        les = lesson_of(cand)
        grade = (cand["fixture"]["grade"] if isinstance(cand.get("fixture"), dict) else cand["grade"])
        date = (cand["fixture"]["plannedDate"] if isinstance(cand.get("fixture"), dict) else cand["plannedDate"])
        ov = overlay[lid]
        reqs = None if baseline else cand["media"]["requests"]
        changes = []

        def use(r_ref, tag, add):
            """add/remove a usage tag on the request of r_ref (September files only)."""
            if reqs is None:
                return
            hit = [r for r in reqs if ref(r) == r_ref]
            if add:
                if hit:
                    hit[0]["usedBy"].append(tag)
                    return
                d = sep_defs.get(r_ref)
                if d is None:
                    g = ill_req_05b[r_ref]
                    d = {"mediaId": g["mediaId"], "version": g["version"], "kind": "illustration", "altFr": g["altFr"],
                         "contentDetail": g["contentDetail"]}
                reqs.append({**d, "grades": [grade], "usedBy": [tag]})
            else:
                hit[0]["usedBy"].remove(tag)
                if not hit[0]["usedBy"]:
                    reqs.remove(hit[0])

        acts = {a["key"]: a for a in les["activities"]}
        for key, delta in ov["activities"].items():
            a = acts[key]
            for fld, val in delta.items():
                if fld == "introIllustration":
                    old = a.get("introIllustration")
                    a["introIllustration"] = dict(val)
                    use(ref(old), "%s:%s:intro_illustration" % (grade, key), False)
                    use(ref(val), "%s:%s:intro_illustration" % (grade, key), True)
                    src_of = "05-B (nouvelle image)" if ref(val) in gen and ref(val) not in root else "racine média septembre"
                    changes.append({"activity": key, "field": "introIllustration", "old": ref(old), "new": ref(val),
                                    "newFrom": src_of, "oldAlt": root[ref(old)].get("altFr"),
                                    "newAlt": (root.get(ref(val)) or gen[ref(val)]).get("altFr")})
                    continue
                afld, role = FIELDS[fld]
                old_text, old_ref = a[fld], dict(a[afld])
                if old_text == val:
                    continue
                a[fld] = val
                new_ref = {"mediaId": old_ref["mediaId"], "version": NEW_AUDIO_VERSION}
                at2 = "%s@2" % old_ref["mediaId"]
                if at2 not in gen:
                    sys.exit("expected the 05-B render at %s" % at2)
                if old_ref["version"] != 1:
                    sys.exit("current audio not @1: %s" % ref(old_ref))
                a[afld] = new_ref
                if reqs is not None:
                    r = [x for x in reqs if ref(x) == ref(old_ref)][0]
                    if r["usedBy"] != ["%s:%s:%s" % (grade, key, role)]:
                        sys.exit("audio request shared: %s" % ref(old_ref))
                    r["version"], r["transcriptFr"] = NEW_AUDIO_VERSION, val
                changes.append({"activity": key, "field": fld, "oldText": old_text, "newText": val,
                                "oldAudio": ref(old_ref), "phase05bAudio": at2, "phase05bAudioSha256": gen[at2]["sha256"],
                                "newAudio": ref(new_ref)})
                index["audio"].append({"lessonId": lid, "grade": grade, "date": date, "activity": key, "role": role,
                                       "field": fld, "textFr": val, "mediaRef": ref(new_ref), "replaces": ref(old_ref),
                                       "phase05bRender": at2, "candidateFile": out_rel})
        for key, groups in EXTRA_07D1.get(lid, {}).items():
            a = acts[key]
            for g in a["params"]["groups"]:
                if g["key"] in groups:
                    new, why = groups[g["key"]]
                    old = g["illustration"]
                    g["illustration"] = dict(new)
                    use(ref(old), "%s:%s:group:%s" % (grade, key, g["key"]), False)
                    use(ref(new), "%s:%s:group:%s" % (grade, key, g["key"]), True)
                    changes.append({"activity": key, "field": "group:%s:illustration" % g["key"], "old": ref(old),
                                    "new": ref(new), "addedIn": "07-D.1", "why": why,
                                    "newFrom": "05-B (nouvelle image)", "oldAlt": root[ref(old)].get("altFr"),
                                    "newAlt": gen[ref(new)].get("altFr")})
        version_before = cand.get("version") if not baseline else 2
        if not baseline:
            cand["version"] = cand["version"] + 1
        p = OUT / out_rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(cand, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        index["lessons"].append({"lessonId": lid, "grade": grade, "date": date, "title": les["titleFr"],
                                 "baseline": baseline, "currentSource": src_rel, "candidateFile": out_rel,
                                 "currentEdition": version_before, "candidateEdition": version_before + 1,
                                 "reasons": ov["reasons"], "leakTerms": ov.get("leakTerms", {}), "changes": changes})
    (OUT / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("lessons", len(index["lessons"]), "audio", len(index["audio"]))


if __name__ == "__main__":
    main()
