"""Host side: Sep 2026 - Jan 2027 narration inventory -> prioritised batch items (owner §9) + expectation requests.

    venv/bin/python scripts/make_batch_items.py <repo> <work>

Priority (owner §9 + coordinator 2026-12-09): 1 owner-reported defect classes (« plus », cinq/six/dix/huit, letter/phoneme cues, the liaisons and words the
owner flagged: « sais utiliser », « Essaie encore », « phrase », « moins »),
2 lingref suspected defects (text-level predictions, phase08/linguistic/suspected-defects.json), 3 audio-dependent
activities (assessment.ts class), 4 the 16 Phase 07-D.1 September candidates, 5 rest of September, 6 October - January.
"""
import json
import os
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import inventory as I  # noqa: E402
from teka_audio_qa.batch import expect_key  # noqa: E402

OWNER_CLASSES = re.compile(r"\b(plus|cinq|six|dix|huit|phrase|moins)\b|sais utiliser|essaie encore|le son «|la lettre",
                           re.I)


def main(repo, work):
    Path(work).mkdir(parents=True, exist_ok=True)
    inv = I.build(repo)
    sus = defaultdict(list)
    sp = "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/linguistic/suspected-defects.json"
    if os.path.isfile(sp):
        d = json.load(open(sp, encoding="utf-8"))
        for r in (d if isinstance(d, list) else d.get("defects", d.get("items", []))):
            sus[r["mediaId"]].append({k: r.get(k) for k in ("word_index", "surface", "requested", "expected", "rule_id",
                                                             "liaison_after")})
    items = []
    for x in inv["items"]:
        t = x["canonicalText"] or ""
        mid = x["ref"].rsplit("@", 1)[0]
        pr = 1 if OWNER_CLASSES.search(t) else 2 if mid in sus else 3 if x["assessmentClass"] == "audio_dependent" \
            else 5 if x["month"] == "september" else 6
        items.append({"id": x["ref"], "sha256": x["sha256"], "file": x["file"], "canonicalText": t,
                      "grade": x["grade"], "track": "narration", "month": x["month"], "date": x["date"],
                      "role": x["role"], "assessmentClass": x["assessmentClass"], "priority": pr,
                      "lessons": sorted({u["lessonId"] for u in x["uses"]}),
                      "activities": sorted({"%s/%s/%s" % (u["lessonId"], u["activity"], u["kind"]) for u in x["uses"]}),
                      "source": "library", "lingrefSuspected": sus.get(mid, [])})
    for c in I.candidates():
        items.append({"id": c["ref"], "sha256": c["sha256"], "file": c["file"], "canonicalText": c["canonicalText"],
                      "grade": c["grade"], "track": "narration", "month": "september", "date": c["date"],
                      "role": c["role"], "assessmentClass": None, "priority": 4, "replaces": c["replaces"],
                      "lessons": [u["lessonId"] for u in c["uses"]], "provenance": c["provenance"],
                      "activities": ["%s/%s" % (u["lessonId"], u["activity"]) for u in c["uses"]],
                      "source": "candidate-07d1"})
    items.sort(key=lambda r: (r["priority"], r["date"] or "", r["id"]))
    with open(Path(work) / "items.jsonl", "w", encoding="utf-8") as f:
        for it in items:
            f.write(json.dumps(it, ensure_ascii=False) + "\n")
    texts = sorted({(it["canonicalText"], it["grade"]) for it in items})
    with open(Path(work) / "expect-in.jsonl", "w", encoding="utf-8") as f:
        for t, g in texts:
            f.write(json.dumps({"key": expect_key(t, g), "text": t, "grade": g}, ensure_ascii=False) + "\n")
    print(len(items), "items,", len({i["sha256"] for i in items}), "unique files,", len(texts), "texts;",
          Counter(i["priority"] for i in items), "conflicts", len(inv["conflicts"]), "missing", len(inv["missing"]))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
