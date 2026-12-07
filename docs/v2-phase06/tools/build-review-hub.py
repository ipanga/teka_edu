#!/usr/bin/env python3
"""Build the unified French review page (« Relecture Teka V2 ») for September 2026 – January 2027.

    python3 -I -B docs/v2-phase06/tools/build-review-hub.py \
        --september SEPT_CONSOLIDATED_DIR --december-media DEC_MEDIA_ROOT --out NEW_DIR [--import EXPORT.json ...]

SEPT_CONSOLIDATED_DIR is the Phase 05-C consolidated review folder (catalog.js + media/). DEC_MEDIA_ROOT is the
December media root (manifest.json + bytes). Each media file appears ONCE, by SHA-256, with every use in both months,
so identical media are never reviewed twice. Lessons come from content/v2/december (reviewer view: the answer is shown).

Storage is shared with the existing pages on the same origin (http://127.0.0.1:4391):
  teka-media-validator/1      asset decisions by SHA-256 (same format as the consolidated page)
  teka-media-gates/1          human gates by SHA-256 (same format as the consolidated page)
  teka-v2-december-review/1   lesson decisions "lesson:<id>:<sha16>" (same keys as the December page)
Decisions already made on the December page ("art:"/"audio:" keys) are copied into the shared store when absent.
--import embeds earlier JSON exports; they apply only where the browser holds no newer decision.
Nothing here approves, releases or clears rights. Output folder must not exist. Local files only, no network.
"""
import argparse
import hashlib
import importlib.util
import json
import os
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
PILOT_START = "2026-12-14"  # earliest realistic pilot start after the G6 window (≈2026-12-12); see REVIEW-HUB.md

PHONEME = re.compile(r"^(s{3,}|m{3,}|f{3,}|r{3,}|z{3,}|j{3,}|v{3,}|ch|ch{2,}h*|chh+)$", re.I)
ONOMATOPOEIA = {"boum", "ding", "tchic", "tuut", "tuuut", "miaou", "cot-cot", "bêê", "cui-cui", "chut", "wouf", "meuh", "coin-coin",
                "cocorico", "vroum", "toc", "plouf", "tic-tac", "hihan", "groin"}
QUOTED = re.compile(r"«\s*([^»]{1,40}?)\s*»")


def load_december_collect():
    spec = importlib.util.spec_from_file_location("bdr", ROOT / "docs/v2-december/tools/build-december-review.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.collect


def audio_categories(text: str):
    """Automatic, to be confirmed by a listener: which kinds of sound a clip text asks the voice to produce."""
    cats = set()
    for frag in QUOTED.findall(text or ""):
        for part in re.split(r"[,!?.…]\s*", frag.strip().lower()):
            part = part.strip()
            if not part:
                continue
            if PHONEME.match(part):
                cats.add("phoneme")
            elif part in ONOMATOPOEIA or re.sub(r"(.)\1+", r"\1", part) in ONOMATOPOEIA:
                cats.add("onomatopoeia")
            elif (re.fullmatch(r"[a-zàâçéèêëîïôûùüÿœ]+(-[a-zàâçéèêëîïôûùüÿœ]+)+", part) and part not in ONOMATOPOEIA
                  and not re.search(r"-(moi|toi|nous|vous|le|la|les|lui|leur|en|y|il|elle|on|ce)$", part)):
                cats.add("syllables")
    if re.search(r"syllabe|\btapes?\b|tape dans", text or "", re.I):
        cats.add("syllables")
    if re.search(r"\b(la lettre|le son)\s+«?\s*[a-z]\b", text or "", re.I):
        cats.add("letter")
    return sorted(cats) or ["instruction"]


def read_catalog(folder: Path):
    src = (folder / "catalog.js").read_text(encoding="utf-8")
    prefix = "window.TEKA_CONSOLIDATED = "
    if not src.startswith(prefix):
        sys.exit("unexpected catalog.js")
    body = src[len(prefix):].rstrip().rstrip(";")
    cat = json.loads(body)
    if cat.get("schema") != "teka-consolidated-catalog/1":
        sys.exit("unexpected catalog schema")
    return cat


def sha_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def link(src: Path, dst: Path):
    if dst.exists():
        return
    try:
        os.link(src, dst)
    except OSError:
        shutil.copyfile(src, dst)


def vacation_dates():
    """Eligible days inside a vacation (policy "recommend"): optional activities by owner decision of 2026-12-07."""
    cal = json.loads((ROOT / "content/v2/foundations/calendar-drc-2026-2027.json").read_text(encoding="utf-8"))
    return [(v["start"], v["end"]) for v in cal["vacations"]]


VACATIONS = vacation_dates()


def is_optional(date):
    return bool(date) and any(a <= date <= b for a, b in VACATIONS)


def use_priority(code, date):
    """Queue of one lesson use. 1: pilot start (December from PILOT_START); 2: rest of December and the coming month
    (January); 3: optional material (vacation days of any month) and past months used only as revision (October,
    November). September pilot editions are set to 1 from the consolidated catalog."""
    if is_optional(date):
        return 3
    if code == "12":
        return 1 if date >= PILOT_START else 2
    if code == "01":
        return 2
    return 3


def add_month(name, code, mroot, rec, add, ext, lessons, month_assets, versions):
    data, _files = load_december_collect()(mroot, name)
    man = json.loads((mroot / "manifest.json").read_text(encoding="utf-8"))
    by_ref = {"%s@%s" % (x["mediaId"], x["version"]): x for x in man["assets"]}
    for x in man["assets"]:
        versions.setdefault(x["mediaId"], {})[int(x["version"])] = x["sha256"]
    new_refs = {"%s@%s" % (n["mediaId"], 1): n for n in data["newArt"]}
    ref_uses = {}
    for L in data["lessons"]:
        for act in L["activities"]:
            refs = [act["intro"]] + [p["ref"] for p in act["pictures"]] + list(act["audio"].values())
            for ref in refs:
                ref_uses.setdefault(ref, set()).add((L["date"], L["grade"], L["id"], act["key"], act["kind"]))
    for ref, x in by_ref.items():
        r = rec(x["sha256"], x["kind"])
        add(r["ids"], ref)
        add(r["months"], code)
        add(r["texts"], x.get("transcriptFr") or x.get("altFr"))
        r["unused"] = False
        if ref in new_refs:
            r["newIn"] = r["newIn"] or code
        for (d, g, lid, key, kind) in sorted(ref_uses.get(ref, ())):
            add(r["grades"], g)
            add(r["mechanics"], kind)
            r["uses"].append([code, d, g, lid, key])
            r["usePrio"] = min(r["usePrio"], use_priority(code, d))
            if not is_optional(d):
                r["requiredUse"] = True
        p = mroot / ("%s.%s" % (x["sha256"], ext[x["mime"]]))
        if r["src"] is None:
            r["src"] = "media/" + p.name
            r["_file"] = p
    lessons.extend({"month": code, "optional": is_optional(L["date"]), **L} for L in data["lessons"])
    month_assets.update(data["assets"])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--september", required=True)
    ap.add_argument("--december-media", required=True)
    ap.add_argument("--month", action="append", default=[], help="extra month package: NAME=MEDIA_ROOT (e.g. october=...)")
    ap.add_argument("--out", required=True)
    ap.add_argument("--import", dest="imports", nargs="*", default=[])
    a = ap.parse_args()
    sept, dmedia, out = Path(a.september), Path(a.december_media), Path(a.out)
    out.mkdir(parents=False, exist_ok=False)
    (out / "media").mkdir()

    assets = {}  # sha -> record

    def rec(sha, kind):
        r = assets.setdefault(sha, {"sha": sha, "kind": kind, "ids": [], "months": [], "grades": [], "texts": [], "uses": [],
                                    "newIn": None, "cats": [], "prio": 3, "unused": False, "locked": False, "src": None,
                                    "mechanics": [], "usePrio": 9, "requiredUse": False, "prevSha": None})
        return r

    def add(lst, v):
        if v and v not in lst:
            lst.append(v)

    # September (Phase 05-C consolidated catalog): pilot editions, shared Oka/tutorial, new 05-B media, unresolved.
    cat = read_catalog(sept)
    for it in cat["items"]:
        r = rec(it["sha256"], it["kind"])
        for i in it["ids"]:
            add(r["ids"], i)
        scopes = set(it["scope"])
        if scopes & {"pilote", "partage", "nouveau"}:
            add(r["months"], "09")
        if scopes == {"non-resolu"}:
            r["unused"] = True
        if "nouveau" in scopes:
            r["newIn"] = "09"
        for t in it.get("transcripts", []) + it.get("alts", []):
            add(r["texts"], t)
        for u in it.get("uses", []):
            g = u.get("grade")
            add(r["grades"], g)
            r["uses"].append(["09", u.get("date"), g, u.get("lessonId") or u.get("title") or "", u.get("role") or ""])
        hist = it.get("history") or []
        r["locked"] = bool(hist) and hist[-1].get("status") == "accepted"
        if it.get("hasBytes"):
            p = sept / it["src"]
            r["src"] = "media/" + p.name
            r["_file"] = p
        if scopes & {"pilote", "partage", "nouveau"}:
            r["usePrio"] = 1  # September corrected editions are the pilot's first content
            r["requiredUse"] = True

    # Month packages (lessons in the repository, bytes in each month's media root). December first: the pilot month.
    ext = {"image/webp": "webp", "audio/wav": "wav", "audio/x-wav": "wav", "audio/mpeg": "mp3", "image/png": "png"}
    codes = {"october": "10", "november": "11", "december": "12", "january": "01"}
    order = {"09": 0, "10": 1, "11": 2, "12": 3, "01": 4}
    months = [("december", dmedia)] + [(m.split("=", 1)[0], Path(m.split("=", 1)[1])) for m in a.month]
    lessons, month_assets, versions = [], {}, {}
    for name, mroot in months:
        add_month(name, codes[name], mroot, rec, add, ext, lessons, month_assets, versions)
    for r in assets.values():
        r["prio"] = r.pop("usePrio") if r["usePrio"] != 9 else 3
        # Changed media (rule O-3: new bytes = new version): link the previous version so its earlier decision can be
        # SHOWN next to the new file. A decision never carries over to different bytes.
        for ref in r["ids"]:
            mid, _, v = ref.rpartition("@")
            if v.isdigit() and int(v) > 1:
                prev = versions.get(mid, {}).get(int(v) - 1)
                if prev and prev != r["sha"]:
                    r["prevSha"] = prev
    for r in assets.values():
        if r["kind"] == "audio":
            cats = set()
            for t in r["texts"]:
                cats.update(audio_categories(t))
            if len(cats) > 1:
                cats.discard("instruction")
            r["cats"] = sorted(cats)
            if cats & {"phoneme", "onomatopoeia", "syllables", "letter"}:
                r["prio"] = 1
        else:
            r["cats"] = ["illustration"]
        if r["unused"]:
            r["prio"] = 0  # outside the mandatory queues
    # Bytes: every active hash must be playable/viewable, re-hashed here.
    missing = []
    for r in assets.values():
        f = r.pop("_file", None)
        if f is None or not f.is_file():
            missing.append(r["sha"])
            r["src"] = None
            continue
        if sha_file(f) != r["sha"]:
            sys.exit("hash mismatch %s" % f)
        link(f, out / "media" / f.name)
    active_missing = [s for s in missing if not assets[s]["unused"]]
    if active_missing:
        sys.exit("active media without bytes: %d" % len(active_missing))

    imports = []
    for p in a.imports:
        d = json.loads(Path(p).read_text(encoding="utf-8"))
        if d.get("schema") not in ("teka-media-validation/1", "teka-v2-december-review-decisions/1", "teka-v2-review-hub-export/1"):
            sys.exit("unknown export schema in %s" % p)
        imports.append({"file": Path(p).name, "data": d})

    sept_editions = [{"lessonId": e.get("lessonId"), "date": e.get("date"), "grade": e.get("grade"), "title": e.get("title"),
                      "pins": [p.get("sha256") for p in e.get("pins", []) if isinstance(p, dict)]} for e in cat.get("editionIndex", [])]
    alist = sorted(assets.values(), key=lambda r: (r["prio"] if r["prio"] else 9, r["kind"], min((u[1] or "") for u in r["uses"]) if r["uses"] else "~", r["sha"]))
    counts = {
        "assets": len(alist), "active": sum(1 for r in alist if not r["unused"]), "unused": sum(1 for r in alist if r["unused"]),
        "audio": sum(1 for r in alist if r["kind"] == "audio" and not r["unused"]),
        "illustrations": sum(1 for r in alist if r["kind"] == "illustration" and not r["unused"]),
        "september": sum(1 for r in alist if "09" in r["months"]), "december": sum(1 for r in alist if "12" in r["months"]),
        "both": sum(1 for r in alist if {"09", "12"} <= set(r["months"])),
        "newDecember": sum(1 for r in alist if r["newIn"] == "12"), "newOctober": sum(1 for r in alist if r["newIn"] == "10"), "newNovember": sum(1 for r in alist if r["newIn"] == "11"),
        "october": sum(1 for r in alist if "10" in r["months"]), "lessonsOctober": sum(1 for L in lessons if L["month"] == "10"), "lessonsNovember": sum(1 for L in lessons if L["month"] == "11"), "prio1": sum(1 for r in alist if r["prio"] == 1),
        "soundSensitive": sum(1 for r in alist if set(r["cats"]) & {"phoneme", "onomatopoeia", "syllables", "letter"}),
        "lessonsDecember": sum(1 for L in lessons if L["month"] == "12"), "editionsSeptember": len(sept_editions),
        "newJanuary": sum(1 for r in alist if r["newIn"] == "01"), "lessonsJanuary": sum(1 for L in lessons if L["month"] == "01"),
        "changed": sum(1 for r in alist if r["prevSha"] and not r["unused"]),
        "optionalOnly": sum(1 for r in alist if not r["unused"] and not r["requiredUse"]),
        "lessonsOptional": sum(1 for L in lessons if L["optional"]),
        "monthOrder": sorted({c for r in alist for c in r["months"]}, key=lambda c: order.get(c, 9)),
        "perMonth": {c: {"assets": sum(1 for r in alist if c in r["months"] and not r["unused"]),
                         "new": sum(1 for r in alist if r["newIn"] == c),
                         "lessons": sum(1 for L in lessons if L["month"] == c)} for c in sorted({c for r in alist for c in r["months"]}, key=lambda c: order.get(c, 9))},
    }
    hub = {"schema": "teka-v2-review-hub/1", "build": "+".join(["september"] + [m for m, _ in months]), "pilotStart": PILOT_START, "counts": counts,
           "assets": alist, "lessons": lessons, "decAssets": month_assets, "septEditions": sept_editions, "imports": imports}
    (out / "hub-data.js").write_text("window.TEKA_HUB=" + json.dumps(hub, ensure_ascii=False) + ";\n", encoding="utf-8")
    shutil.copyfile(Path(__file__).with_name("review-hub.html"), out / "index.html")
    print(json.dumps(counts, ensure_ascii=False))


if __name__ == "__main__":
    main()
