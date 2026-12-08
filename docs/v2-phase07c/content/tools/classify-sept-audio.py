#!/usr/bin/env python3
"""Phase 07-C (decision 17): classify the 54 sound-registry files that no media-root manifest of the owner-preview store
references (docs/v2-phase07b1/audio/RECONCILIATION.md). READ-ONLY; deletes and moves nothing.

    python3 -I classify-sept-audio.py RECONCILIATION_JSON STORE_DIR OWNER_REVIEW_CATALOG_JS DB_SHAS_TXT > out.json

DB_SHAS_TXT: lines lesson_key|version_no|date|grade|event kinds|sha256 for every sha256 pinned in a September edition
of a pg_dump clone of the owner-preview DB (read-only export). Evidence per file: registry row, owner-review catalog
entry (scope, sources), 05-B generated manifest, store manifests (same mediaId at any version), current lesson sources
(content/v2/september, content/v2/pilot) and DB editions pinning the bytes. Category rules are printed with the output.
"""
import csv, json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
rec, store, catalog, dbtxt = sys.argv[1:5]
miss = json.load(open(rec))["historicalUnchanged"]["registryFilesNoLongerInAnyManifest"]
reg = {r["sha256"]: r for r in csv.DictReader(open(ROOT / "docs/v2-phase06/sound-registry/sound-registry.tsv", encoding="utf-8"), delimiter="\t", quoting=csv.QUOTE_NONE)}
cat = json.loads(Path(catalog).read_text(encoding="utf-8").split("=", 1)[1].strip().rstrip(";"))
catmedia = {}
for k, v in cat.items():
    if isinstance(v, list):
        for x in v:
            if isinstance(x, dict) and "sha256" in x and "scope" in x:
                catmedia[x["sha256"]] = x
gen = {x["sha256"]: x for x in json.load(open(ROOT / "content/v2/phase05b/generated/manifest.json"))}
stores = {}
for line in open(Path(store) / "manifests.txt"):
    h = line.strip()
    if h:
        d = json.load(open(Path(store) / h / "manifest.json"))
        for x in d if isinstance(d, list) else d["assets"]:
            stores.setdefault(x["mediaId"], []).append((h[:12], x["version"], x["sha256"]))
refs = {}
for base in ("content/v2/september", "content/v2/pilot"):
    for f in sorted((ROOT / base).rglob("*.json")):
        for m in re.finditer(r'"mediaId":\s*"([^"]+)",\s*"version":\s*(\d+)', f.read_text(encoding="utf-8")):
            refs.setdefault(m.group(1), set()).add((int(m.group(2)), str(f.relative_to(ROOT))))
db = {}
for line in open(dbtxt):
    p = line.rstrip("\n").split("|")
    if len(p) == 6:
        db.setdefault(p[5], set()).add("%s v%s %s %s [%s]" % (p[2], p[1], p[3], p[0], p[4]))
out = []
for sha in miss:
    r = reg.get(sha, {})
    mref = (r.get("mediaRefs") or "").split(";")[0]
    mid, _, ver = mref.partition("@")
    c = catmedia.get(sha, {})
    ev = {"sha256": sha, "registryRef": r.get("ref"), "mediaRef": mref, "uses": r.get("uses"), "firstUse": r.get("firstUse"),
          "sourceKind": r.get("sourceKind"), "flags": r.get("flags"), "textFr": r.get("textFr"),
          "ownerReviewScope": c.get("scope"), "ownerReviewSources": c.get("sources"),
          "in05bGeneratedManifest": sha in gen,
          "storeSameMediaId": sorted(set((v, s[:12]) for (_, v, s) in stores.get(mid, []))),
          "currentSourceRefs": sorted(set(v for v, _ in refs.get(mid, set()))),
          "ownerDbEditions": sorted(db.get(sha, set()))}
    vs = [v for v, _ in ev["storeSameMediaId"]]
    if ev["ownerDbEditions"]:
        cls = "historical"  # pinned by an edition of the owner-preview DB but no manifest serves it: MISSING REFERENCE for that edition
        if not any(s == sha for (_, _, s) in stores.get(mid, [])):
            cls = "missing_reference"
    elif r.get("uses") in ("0", "", None):
        # never in a lesson; a Phase 03 isolated voice-audition clip when the owner-review catalog says so
        cls = "unused_listening_evaluation" if any("audio-followup" in x for x in (c.get("sources") or [])) else "unused"
    elif ver and ev["currentSourceRefs"] and int(ver) not in ev["currentSourceRefs"]:
        # a later version than any current source uses: produced for the Phase 05-B version-2 overlay
        # (content/v2/phase05b, authoring_only) but never adopted by the sources, the owner preview or the builder
        cls = "unadopted_correction_candidate" if ev["in05bGeneratedManifest"] and max(ev["currentSourceRefs"]) < int(ver) else "superseded"
    elif ver and ev["currentSourceRefs"] and int(ver) in ev["currentSourceRefs"] and int(ver) not in vs:
        cls = "missing_reference"
    else:
        cls = "other"
    ev["category"] = cls
    out.append(ev)
summary = {}
for e in out:
    summary[e["category"]] = summary.get(e["category"], 0) + 1
json.dump({"schema": "teka-v2-p07c-sept-audio-classification/1", "summary": summary, "files": out}, sys.stdout, ensure_ascii=False, indent=1)
print(json.dumps(summary), file=sys.stderr)
