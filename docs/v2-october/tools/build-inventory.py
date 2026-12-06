#!/usr/bin/env python3
"""October 2026 media inventory: reused and new illustrations, audio clips (with the owner's speech classes), and the
needs_sound_asset list. Reads the 66 candidates, the library index, the December and October art manifests, the
October local/generated art records and the December Piper records. Local files only; approves nothing.

    python3 -B docs/v2-october/tools/build-inventory.py --dec-audio DEC_RECORDS_JSON \
        [--local-art DIR] [--generated-art DIR] [--audio-records OCT_RECORDS_JSON]

Writes docs/v2-october/media/{illustration-reuse.tsv, illustration-new.tsv, audio-inventory.tsv,
needs-sound-asset.tsv, inventory-summary.json}.
"""
import argparse
import csv
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
MEDIA = ROOT / "docs/v2-october/media"
VOICE = "piper.fr_FR-siwis-medium.hifi92-ft.cf910fb"
ONOMATOPOEIA = re.compile(r"\b(miaou|cot-cot|cocorico|ouaf|wouf|meuh|bê+|coin-coin|cui-cui|boum|ding|dong|tic-tac|pin-pon|vroum|plouf|toc|tchic|tuu+t|bzz+|hi-han|groin)\b", re.I)
LETTER = re.compile(r"\blettres? [A-Z]\b|« [A-Za-z] »")
SYLL = re.compile(r"« ?[a-zàâçéèêëîïôûù]{1,4}(?:, [a-zàâçéèêëîïôûù]{1,5}){1,4} ?»|\b[a-zàâéèêîôû]{1,4}(?:-[a-zàâéèêîôû]{1,4}){2,}\b", re.I)
PHONEME = re.compile(r"« ?(?:[bcdfghjklmnpqrstvwxz]|([a-z])\1{2,}) ?»|\[[a-zʃʒɛɔœø̃ ]+\]", re.I)


def speech_class(text):
    classes = []
    if LETTER.search(text):
        classes.append("letter_name")
    if SYLL.search(text):
        classes.append("syllable")
    if ONOMATOPOEIA.search(text):
        classes.append("onomatopoeia")
    if PHONEME.search(text):
        classes.append("phoneme")
    return "+".join(classes) or "instruction"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dec-audio", required=True)
    ap.add_argument("--local-art")
    ap.add_argument("--generated-art")
    ap.add_argument("--audio-records")
    a = ap.parse_args()

    lib = {}
    with open(ROOT / "docs/v2-december/media/illustration-library.tsv", encoding="utf-8") as f:
        for r in csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE):
            src = "pilot" if "-PILOT-" in r["mediaId"] else ("phase05b" if "-P05B-" in r["mediaId"] else "september-library")
            lib[(r["mediaId"], int(r["version"]))] = (r["sha256"], r["altFr"], src)
    dec_art = {(r["mediaId"], r["version"]): r for r in json.loads((ROOT / "content/v2/december/illustration-requests.json").read_text(encoding="utf-8"))["requests"]}
    dec_root = json.loads(Path("/private/tmp/teka-v2-december.4UZ7zd/media-v2/manifest.json").read_text(encoding="utf-8"))
    dec_sha = {(x["mediaId"], x["version"]): x["sha256"] for x in dec_root["assets"] if x["kind"] == "illustration"}
    oct_art = {(r["mediaId"], r["version"]): r for r in json.loads((ROOT / "content/v2/october/illustration-requests.json").read_text(encoding="utf-8"))["requests"]}
    made = {}
    for d, name in ((a.local_art, "local-art.json"), (a.generated_art, "generated-art.json")):
        if d and (Path(d) / name).is_file():
            data = json.loads((Path(d) / name).read_text(encoding="utf-8"))
            for r in data if isinstance(data, list) else data["records"]:
                made[(r["mediaId"], r["version"])] = r

    uses = defaultdict(set)
    clips, slots = [], []
    for f in sorted((ROOT / "content/v2/october").glob("*/*.json")):
        c = json.loads(f.read_text(encoding="utf-8"))
        slot = "%s/%s" % (c["fixture"]["plannedDate"], c["fixture"]["grade"])
        L = c["fixture"]["lesson"]
        slots.append({"slot": slot, "lessonId": c["lessonId"], "title": L["titleFr"], "objectives": L["objectiveIds"],
                      "kinds": [x["kind"] for x in L["activities"]]})
        for r in c["media"]["requests"]:
            key = (r["mediaId"], r["version"])
            if r["kind"] == "illustration":
                if r.get("role") != "style-master":
                    uses[key].add(slot)
            else:
                m = re.match(r"MED2-OCT-V-(PS|MS|GS)-(\d{4})-(\d)-([A-Z]+)$", r["mediaId"])
                clips.append({"mediaId": r["mediaId"], "grade": m.group(1), "role": m.group(4), "slot": slot, "transcriptFr": r["transcriptFr"]})

    reuse_rows, new_rows = [], []
    for key in sorted(uses):
        if key in lib:
            sha, alt, src = lib[key]
            reuse_rows.append([key[0], key[1], sha, src, alt, " ".join(sorted(uses[key]))])
        elif key in dec_art:
            reuse_rows.append([key[0], key[1], dec_sha.get(key, ""), "december-DEC-ILLUS-01-candidate", dec_art[key]["altFr"], " ".join(sorted(uses[key]))])
        elif key in oct_art:
            r = oct_art[key]
            m = made.get(key)
            state = "rendered_candidate" if m and r["production"] != "ai_generation" else ("generated_candidate" if m else ("pending_generation" if r["production"] == "ai_generation" else "pending_render"))
            new_rows.append([key[0], key[1], r["production"], r["aspect"], state, m["sha256"] if m else "", r["altFr"], " ".join(sorted(uses[key]))])
        else:
            raise SystemExit("unknown illustration %s@%s" % key)

    dec_records = {}
    for rec in json.loads(Path(a.dec_audio).read_text(encoding="utf-8")):
        p = rec.get("provenance") or {}
        if p.get("voice") == VOICE:
            dec_records.setdefault((rec["transcriptFr"], p.get("lengthScale")), rec)
    oct_records = {}
    if a.audio_records and Path(a.audio_records).is_file():
        for rec in json.loads(Path(a.audio_records).read_text(encoding="utf-8")):
            oct_records[rec["mediaId"]] = rec
    audio_rows, distinct, reused = [], set(), set()
    for c in clips:
        scale = 1.15 if c["grade"] == "PS" else 1.10
        k = (c["transcriptFr"], scale)
        dec = dec_records.get(k)
        rec = oct_records.get(c["mediaId"])
        if dec:
            reused.add(k)
            origin = "reuse_december:" + dec["mediaId"]
        else:
            distinct.add(k)
            origin = "new_tts"
        audio_rows.append([c["mediaId"], c["grade"], c["role"], c["slot"], speech_class(c["transcriptFr"]), origin,
                           rec["sha256"] if rec else "", "candidate (not listened, rights open)" if rec else "not_synthesized", c["transcriptFr"]])

    sound_rows = []
    for g in ("PS", "MS", "GS"):
        p = MEDIA / ("sound-needs-%s.tsv" % g)
        if p.is_file():
            with open(p, encoding="utf-8") as fh:
                for r in csv.DictReader(fh, delimiter="\t", quoting=csv.QUOTE_NONE):
                    sound_rows.append([r["slot"], r["activityKey"], r["role"], r["kind"], "needs_sound_asset", r["spec"]])

    def write(name, header, rows):
        with open(MEDIA / name, "w", encoding="utf-8", newline="") as fh:
            fh.write("\t".join(header) + "\n")
            for r in rows:
                fh.write("\t".join(str(x).replace("\t", " ").replace("\n", " ") for x in r) + "\n")

    write("illustration-reuse.tsv", ["mediaId", "version", "sha256", "source", "altFr", "usedBy"], reuse_rows)
    write("illustration-new.tsv", ["mediaId", "version", "production", "aspect", "state", "sha256", "altFr", "usedBy"], new_rows)
    write("audio-inventory.tsv", ["mediaId", "grade", "role", "slot", "speechClass", "origin", "sha256", "status", "transcriptFr"], audio_rows)
    if sound_rows:
        write("needs-sound-asset.tsv", ["slot", "activityKey", "role", "kind", "status", "spec"], sound_rows)
    kinds = Counter(k for s in slots for k in s["kinds"])
    summary = {
        "lessons": len(slots), "byGrade": Counter(s["slot"][-2:] for s in slots),
        "objectivesCovered": {g: len({o for s in slots if s["slot"].endswith(g) for o in s["objectives"]}) for g in ("PS", "MS", "GS")},
        "activities": sum(kinds.values()), "activitiesByKind": dict(kinds.most_common()),
        "illustrations": {"reused": len(reuse_rows), "reusedBySource": dict(Counter(r[3] for r in reuse_rows)),
                          "new": len(new_rows), "newByProduction": dict(Counter(r[2] for r in new_rows)),
                          "newByState": dict(Counter(r[4] for r in new_rows))},
        "audio": {"refs": len(audio_rows), "distinctNewClips": len(distinct), "distinctReusedFromDecember": len(reused),
                  "bySpeechClass": dict(Counter(r[4] for r in audio_rows)),
                  "synthesized": sum(1 for r in audio_rows if r[6])},
        "needsSoundAsset": len(sound_rows),
        "status": "drafted; technically validated only when the validator passes; not human-reviewed",
    }
    (MEDIA / "inventory-summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    main()
