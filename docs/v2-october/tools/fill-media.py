#!/usr/bin/env python3
"""Normalize October authoring candidates (adapted from docs/v2-december/tools/fill-media.py): wrapper, audio refs and the media request block. Local files only.

    python3 -I docs/v2-october/tools/fill-media.py [--month november] content/v2/october/2026-10-01/PS.json [...]

Each file must hold at least {"fixture": {"grade", "plannedDate", "lesson": {...}}} (any other wrapper field is
rebuilt). The tool:
  * sets the candidate wrapper (schema teka-v2-month-candidate/1, status authoring_only, version 1,
    lessonId LSN2-<G>-10NN where NN is the date's index among October's eligible dates);
  * gives every activity canonical audio refs MED2-OCT-V-<G>-<MMDD>-<n>-<ROLE> (n = activity position), version 1
    unless the month's media/media-versions.json names a later version (rule O-3: new bytes = new version);
  * rebuilds media.requests from the lesson: one request per (mediaId, version) with every usage tag, audio
    transcripts copied from the lesson text, illustration alt text copied VERBATIM from the library index
    (docs/v2-december/media/illustration-library.tsv), December's new-art manifest (reused DEC-ILLUS-01 candidates)
    or October's (content/v2/october/illustration-requests.json, merged from docs/v2-october/media/art-requests-*.json).
    An unknown illustration stops the tool.
It never invents wording, approves or publishes anything. Run the validator afterwards: tsx scripts/v2/month.ts october full.
"""
import csv
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import month_cfg  # noqa: E402

ROOT = Path(__file__).resolve().parents[3]
M = month_cfg.MONTHS["october"]  # replaced by main() when --month is given
VERSIONS = {}  # audio mediaId -> version (media-versions.json of the month; empty = version 1)
ROLES = [("introAudio", "INTRO", "introFr", "intro_audio"), ("promptAudio", "PROMPT", "promptFr", "prompt_audio"),
         ("helpAudio", "HELP", "helpFr", "help_audio"), ("positiveAudio", "POS", "positiveFr", "positive_audio"),
         ("retryAudio", "RETRY", "retryFr", "retry_audio")]
STYLE = ("One flat, warm, child-friendly style matching the Le jardin d'Oka library. Plain light background. "
         "One subject per picture unless the brief says otherwise. No text, letters, numerals, arrows, ticks or highlights "
         "except typographic letter and numeral cards.")


def art_index():
    alt = {}
    with open(ROOT / "docs/v2-december/media/illustration-library.tsv", encoding="utf-8") as f:
        for row in csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE):
            alt[(row["mediaId"], int(row["version"]))] = (row["altFr"], "LIBRARY: reused, unchanged bytes.")
    for manifest, label in M["reused"]:
        for r in json.loads((ROOT / manifest).read_text(encoding="utf-8"))["requests"]:
            if r["status"] != "rejected":
                alt[(r["mediaId"], r["version"])] = (r["altFr"], "REUSED (%s candidate, %s): %s" % (label, r["production"], r["brief"]))
    p = ROOT / M["content"] / "illustration-requests.json"
    new = json.loads(p.read_text(encoding="utf-8")) if p.is_file() else {"requests": []}
    for r in new["requests"]:
        if r["status"] != "rejected":
            detail = "NEW (%s, %s): %s" % (M["batch"], r["production"], r["brief"])
            if len(detail) > 1000:  # pilot contract limit; the full brief stays in the month's manifest
                detail = detail[:960].rsplit(" ", 1)[0] + " … (full brief: %s manifest)" % M["batch"]
            alt[(r["mediaId"], r["version"])] = (r["altFr"], detail)
    return alt


def group_index():
    """Quantity-picture layouts (`group`), their style-master sprites and the shared groupCanvas, copied verbatim
    from the accepted September and pilot request definitions. Nothing is invented here."""
    groups, masters, canvas = {}, {}, None
    docs = []
    for p in sorted((ROOT / "content/v2/september").glob("*/*.json")):
        docs.append(json.loads(p.read_text(encoding="utf-8")).get("media", {}))
    for p in sorted((ROOT / "content/v2/pilot").glob("*.json")):
        d = json.loads(p.read_text(encoding="utf-8"))
        if d.get("schema") == "teka-v2-pilot-media-requests/1":
            docs.append(d)
    for doc in docs:
        canvas = canvas or doc.get("groupCanvas")
        for r in doc.get("requests", []):
            key = (r["mediaId"], r["version"])
            if "group" in r:
                groups.setdefault(key, r["group"])
                groups.setdefault(r["mediaId"], r["group"])  # same id, later picture version: same cells
            if r.get("role") == "style-master":
                masters.setdefault(r["mediaId"], r)
    if canvas is not None:
        canvas = {"grid": canvas["grid"], "rule": "Every <SPRITE>-Q-LAYOUT id is an alias of its single sprite (same bytes, same digest), never a drawing of a collection. The player repeats the single sprite at the fixed cells for the lesson quantity and distribution."}
    return groups, masters, canvas


def illustration_uses(a):
    p, k = a["params"], a["kind"]
    uses = [("intro_illustration", a["introIllustration"])]
    if k == "listen_and_choose":
        uses += [("choice:" + c["key"], c["illustration"]) for c in p["choices"]]
    elif k == "sort_by_group":
        uses += [("group:" + g["key"], g["illustration"]) for g in p["groups"]]
        uses += [("item:" + i["key"], i["illustration"]) for i in p["items"]]
    elif k == "compare_quantities":
        uses += [("group:" + g["key"], g["illustration"]) for g in p["groups"]]
    elif k == "order_sequence":
        uses += [("item:" + i["key"], i["illustration"]) for i in p["items"]]
    elif k == "build_collection":
        uses += [("token", p["token"]["illustration"])] + [("target:" + t["key"], t["illustration"]) for t in p["targets"]]
    elif k == "match_equal_sets":
        uses += [("model", p["model"]["illustration"])] + [("group:" + g["key"], g["illustration"]) for g in p["groups"]]
    elif k == "guided_practice":
        uses += [("item:" + s["key"], s["illustration"]) for s in p["steps"]]
    else:
        raise SystemExit("unknown kind %s" % k)
    return uses


def audio_versions():
    """Per-month media version table (rule O-3: a clip whose bytes change gets a new version, never the same id@1).
    <docs>/media/media-versions.json = {"schema": "teka-v2-media-versions/1", "audio": {mediaId: version}}; absent
    (October, December) = every audio ref stays version 1, exactly as before."""
    p = ROOT / M["docs"] / "media" / "media-versions.json"
    if not p.is_file():
        return {}
    doc = json.loads(p.read_text(encoding="utf-8"))
    if doc.get("schema") != "teka-v2-media-versions/1":
        raise SystemExit("%s: unknown schema" % p)
    table = doc.get("audio", {})
    for mid, v in table.items():
        if not (isinstance(v, int) and 1 <= v <= 1000) or not mid.startswith("MED2-%s-V-" % M["code"]):
            raise SystemExit("%s: bad entry %s" % (p, mid))
    return table


def fill(path, alt, gx):
    doc = json.loads(Path(path).read_text(encoding="utf-8"))
    fx = doc["fixture"]
    grade, date, lesson = fx["grade"], fx["plannedDate"], fx["lesson"]
    if grade not in ("PS", "MS", "GS") or date not in M["dates"]:
        raise SystemExit("%s: bad grade/date" % path)
    if Path(path).parent.name != date or Path(path).stem != grade:
        raise SystemExit("%s: path does not match grade/date" % path)
    mmdd = date[5:7] + date[8:10]
    reqs = {}
    order = []

    def use(ref, kind, tag, extra):
        key = (ref["mediaId"], ref["version"])
        if key not in reqs:
            reqs[key] = {"mediaId": ref["mediaId"], "version": ref["version"], "kind": kind, "grades": [grade], **extra, "usedBy": []}
            order.append(key)
        elif kind == "audio" and reqs[key]["transcriptFr"] != extra["transcriptFr"]:
            raise SystemExit("%s: one audio ref, two transcripts: %s" % (path, ref["mediaId"]))
        reqs[key]["usedBy"].append("%s:%s" % (grade, tag))

    for n, a in enumerate(lesson["activities"], 1):
        for field, role, text, tag in ROLES:
            mid = "MED2-%s-V-%s-%s-%d-%s" % (M["code"], grade, mmdd, n, role)
            a[field] = {"mediaId": mid, "version": VERSIONS.get(mid, 1)}
        for tag, ref in illustration_uses(a):
            key = (ref["mediaId"], ref["version"])
            if key not in alt:
                raise SystemExit("%s: illustration %s@%s is in neither the library, %s nor %s (add it with docs/v2-october/tools/add-art.py)" % (path, *key, ", ".join(b for _, b in M["reused"]), M["batch"]))
            use(ref, "illustration", "%s:%s" % (a["key"], tag), {"altFr": alt[key][0], "contentDetail": alt[key][1]})
        for field, role, text, tag in ROLES:
            use(a[field], "audio", "%s:%s" % (a["key"], tag), {"transcriptFr": a[text]})
    # Keep a stable shape: illustrations first, then audio, each in first-use order.
    requests = [reqs[k] for k in order if reqs[k]["kind"] == "illustration"] + [reqs[k] for k in order if reqs[k]["kind"] == "audio"]
    groups, masters, canvas = gx
    shells = []
    for r in requests:
        g = groups.get((r["mediaId"], r["version"])) or groups.get(r["mediaId"])
        if g is not None and r["kind"] == "illustration":
            r["group"] = g
            if g["shellStyle"] not in shells:
                shells.append(g["shellStyle"])
    for r in requests:
        if r["kind"] == "illustration":
            r_ordered = {k: r[k] for k in ("mediaId", "version", "kind", "grades", "altFr", "contentDetail", "usedBy", "group") if k in r}
        else:
            r_ordered = {k: r[k] for k in ("mediaId", "version", "kind", "grades", "usedBy", "transcriptFr")}
        r.clear()
        r.update(r_ordered)
    for sid in shells:
        m = masters.get(sid)
        if m is None:
            raise SystemExit("%s: no accepted style-master definition for %s" % (path, sid))
        if any(r["mediaId"] == sid for r in requests):
            raise SystemExit("%s: %s is both a style master and a direct picture" % (path, sid))
        lib = [k for k in alt if k[0] == sid]
        if len(lib) != 1:
            raise SystemExit("%s: style master %s has no single library version" % (path, sid))
        key = lib[0]
        if alt[key][0] != m["altFr"]:
            raise SystemExit("%s: style master %s differs from the library" % (path, sid))
        requests.insert(len([r for r in requests if r["kind"] == "illustration"]),
                        {"mediaId": key[0], "version": key[1], "kind": "illustration", "role": "style-master", "grades": [grade],
                         "altFr": m["altFr"], "contentDetail": "LIBRARY: reused, unchanged bytes. Single sprite repeated by the player at the group cells; never shown alone here.",
                         "usedBy": []})
    out = {
        "schema": "teka-v2-month-candidate/1",
        "status": "authoring_only",
        "lessonId": "LSN2-%s-%s%02d" % (grade, M["mm"], M["dates"].index(date) + 1),
        "version": 1,
        "fixture": {"fixture": "teka-v2-pilot-fixture/1", "provisional": True, "grade": grade, "plannedDate": date,
                    "mediaPinning": "unpinned", "lesson": lesson},
        "media": {"schema": "teka-v2-pilot-media-requests/1", "provisional": True,
                  "note": M["note"],
                  "illustrationStyle": STYLE, "requests": requests, **({"groupCanvas": canvas} if shells else {})},
    }
    Path(path).write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main(argv):
    global M, VERSIONS
    M, argv = month_cfg.pop_month(argv)
    if not argv:
        raise SystemExit(__doc__)
    VERSIONS = audio_versions()
    alt = art_index()
    gx = group_index()
    for p in argv:
        fill(p, alt, gx)
    print("filled %d file(s)" % len(argv))


if __name__ == "__main__":
    main(sys.argv[1:])
