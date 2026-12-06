#!/usr/bin/env python3
"""Build the Phase 05-C consolidated media and educator review folder. Local files only; approves nothing.

    python3 -I -B docs/v2-phase05c/build-consolidated-review.py --out NEW_DIR \
        [--previous-catalog DIR_OF_PHASE05_GALLERY] [--edition-use FILE]

Always read (inside this checkout, read only):
  content/v2/phase05b/generated/manifest.json  the 6 new illustrations and 46 new WAV, with the bytes beside it
  content/v2/phase05b/editions.json, audio-requests.json   which edition and grade uses each new asset
  docs/v2-phase05b/evidence/legacy-audio-provenance.json   exact-hash provenance of the 44 legacy recordings

--previous-catalog  output folder of docs/v2-phase05/build-media-catalog.py (catalog.js + media/). Its items keep their
                    bytes, uses and prior decision history. Without it those media are listed only if --edition-use
                    names them, as "octets non fournis": hash and use are shown, nothing can be played or accepted.
--edition-use       teka-edition-use/1 pin file (docs/v2-phase05/evidence/fixture-edition-use.json by default).

Output: NEW_DIR/consolidated-review.html, catalog.js, media/<sha256>.<ext>. Deterministic: same inputs, same bytes.
Release, rights and educational approval are always "none" here. Legal clearance of every source is pending.
"""
import argparse
import hashlib
import json
import re
import shutil
import struct
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SHA = re.compile(r"[0-9a-f]{64}")
EXT = {"image/webp": ".webp", "audio/wav": ".wav", "audio/mpeg": ".mp3"}
SHARED = re.compile(r"TUTO|MOUSE|SOUND|AVATAR|MASCOT|HOME", re.I)
PIPER = "piper.fr_FR-siwis-medium.hifi92-ft.cf910fb"
SOURCES_DOC = "docs/v2-phase05/rights-and-capacity.md"

# Claims below are only what the repository's own receipts say. Nothing here is a legal conclusion.
RIGHTS = {
    "piper-siwis-hifi": {
        "label": "Voix synthétique Piper (SIWIS + HiFi-TTS 92)",
        "status": "pending",
        "claims": [
            "Moteur d’exécution : Piper (GPL-3.0-or-later). Les clips sont du son rendu ; le moteur n’est pas distribué.",
            "Poids du modèle : rhasspy/piper-voices, commit cf910fb. Métadonnées du dépôt : MIT, ré-entraîné depuis hifi_tts_92.",
            "Données d’entrée HiFi-TTS (OpenSLR 109, lecteur 92) : CC BY 4.0, attribution requise.",
            "Données d’entrée françaises SIWIS (DOI 10.7488/ds/1705) : CC BY 4.0, attribution requise.",
            "Aucun consentement explicite de voix ou de ressemblance vocale trouvé. Une licence de jeu de données ne le remplace pas.",
        ],
    },
    "openai-image": {
        "label": "Illustration générée (outil d’image intégré)",
        "status": "pending",
        "claims": [
            "Créée pour la Phase 05-B avec l’outil d’image intégré ; la source brute est identifiée par son SHA-256.",
            "Compte, version des conditions d’utilisation et respect de leurs conditions : à vérifier.",
        ],
    },
    "existing-art": {
        "label": "Illustration existante (origine à documenter)",
        "status": "pending",
        "claims": ["Créateur, outil, date, entrées et conditions : pas encore liés à cette empreinte."],
    },
    "existing-audio-unknown": {
        "label": "Audio existant (source exacte non confirmée)",
        "status": "pending",
        "claims": ["La source exacte n’apparaît pas dans les reçus de lots vérifiés."],
    },
    "shared": {
        "label": "Mascotte Oka ou tutoriel (origine à documenter)",
        "status": "pending",
        "claims": ["Origine et conditions : à documenter avant toute diffusion."],
    },
}


def jload(path):
    if path.stat().st_size > 12_000_000:
        raise ValueError(f"too large: {path}")
    return json.loads(path.read_text(encoding="utf-8"))


def text(v):
    return v if isinstance(v, str) else ""


def technical(path, entry):
    """Re-reads the bytes: digest, size, container magic and, for WAV, the length against the manifest."""
    data = path.read_bytes()
    checks = {"sha256": hashlib.sha256(data).hexdigest() == entry["sha256"], "bytes": len(data) == entry.get("bytes", len(data))}
    if entry["mime"] == "image/webp":
        checks["container"] = data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    elif entry["mime"] == "audio/wav":
        checks["container"] = data[:4] == b"RIFF" and data[8:12] == b"WAVE"
        rate = channels = width = frames = None
        pos = 12
        while pos + 8 <= len(data):
            tag, size = data[pos:pos + 4], struct.unpack("<I", data[pos + 4:pos + 8])[0]
            body = pos + 8
            if tag == b"fmt ":
                # PCM fmt chunk: tag, channels, rate, byte rate, block align, bits = 16 bytes minimum
                if size < 16 or body + 16 > len(data):
                    checks["fmt"] = False
                    break
                _, channels, rate, _, _, bits = struct.unpack("<HHIIHH", data[body:body + 16])
                width = bits // 8
            elif tag == b"data" and rate and channels and width:
                frames = min(size, len(data) - body) // (channels * width)
                checks["data-bounds"] = body + size <= len(data)
            pos = body + size + (size & 1)  # RIFF chunks are padded to even length
        checks["decoded"] = bool(frames)
        if frames and "durationMs" in entry:
            checks["duration"] = abs(frames * 1000 / rate - entry["durationMs"]) <= 25
    return {"automated": all(checks.values()), "checks": sorted(k for k, v in checks.items() if v),
            "failed": sorted(k for k, v in checks.items() if not v)}


def activity_index(editions):
    """(grade, activityId) -> edition record, from the 05-B overlay."""
    index = {}
    for ed in editions["editions"]:
        grade = ed["lessonId"].split("-")[1]
        m = re.search(r"\d{4}-\d{2}-\d{2}", ed.get("base", ""))
        for act in ed.get("activities", {}):
            index[(grade, act)] = {"grade": grade, "date": m.group(0) if m else "", "title": ed["lessonId"], "lessonId": ed["lessonId"]}
    return index


GRADE_ORDER = {"PS": 0, "MS": 1, "GS": 2}


def build_edition_index(root, editions, manifest, items, edition_use, warnings):
    """The corrected editions (exactly those of the 05-B overlay) with their pinned media, one entry per edition.

    Identity, version, grade, date and display title come from generated/lessons.json; the overlay must name the same
    lesson ids. Pins are the exact-hash uses of the edition-use file for the same date and grade (minus bytes superseded
    by a 05-B version) plus the new 05-B assets the overlay assigns to that lesson. Nothing is invented: an edition whose
    media did not change still lists its unchanged pins.
    """
    lessons = jload(root / "content/v2/phase05b/generated/lessons.json")["editions"]
    overlay = {e["lessonId"]: e for e in editions["editions"]}
    ids = [e["lessonId"] for e in lessons]
    if len(ids) != len(set(ids)) or set(ids) != set(overlay):
        raise ValueError("lessons.json and editions.json do not name the same corrected editions")
    replaced = {}
    for m in manifest:
        replaced[m["mediaId"]] = max(replaced.get(m["mediaId"], 0), m["version"])
    records = {}
    if edition_use.is_file():
        for rec in jload(edition_use)["records"]:
            records.setdefault((rec["date"], rec["grade"]), []).append(rec)
    else:
        warnings.append("fichier d’utilisation des éditions absent : index des éditions sans empreintes existantes")
    index = []
    for ed in lessons:
        pins, seen = [], set()

        def pin(media_id, version, sha, role):
            if (sha, role) not in seen:
                seen.add((sha, role))
                pins.append({"mediaId": media_id, "version": version, "sha256": sha, "role": role})

        found = records.get((ed["plannedDate"], ed["grade"]), [])
        if edition_use.is_file() and len(found) != 1:
            warnings.append(f"édition {ed['lessonId']} : {len(found)} enregistrement(s) d’utilisation pour {ed['plannedDate']} {ed['grade']}")
        for rec in found:
            for ref in rec["refs"]:
                if ref["version"] < replaced.get(ref["mediaId"], 0) and ref["sha256"] not in items:
                    continue  # superseded by a 05-B version
                pin(ref["mediaId"], ref["version"], ref["sha256"], ref["role"])
        new = 0
        for item in items.values():
            if "nouveau" not in item["scope"]:
                continue
            for use in item["uses"]:
                if use.get("lessonId") == ed["lessonId"]:
                    media_id, _, version = item["ids"][0].rpartition("@")
                    before = len(pins)
                    pin(media_id, int(version), item["sha256"], use["role"])
                    new += len(pins) - before
        for p in pins:
            if p["sha256"] not in items:
                warnings.append(f"édition {ed['lessonId']} : empreinte épinglée sans média {p['mediaId']}@{p['version']}")
        pins.sort(key=lambda p: (p["role"], p["mediaId"], p["version"], p["sha256"]))
        index.append({"lessonId": ed["lessonId"], "version": ed["version"], "grade": ed["grade"], "date": ed["plannedDate"],
                      "title": ed["lesson"]["titleFr"], "reasons": ed.get("reasons", []), "pins": pins, "newMedia": new})
    index.sort(key=lambda e: (e["date"], GRADE_ORDER.get(e["grade"], 9), e["lessonId"]))
    return index


def main():
    ap =argparse.ArgumentParser(description="Build the consolidated offline review folder.")
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--previous-catalog", type=Path)
    ap.add_argument("--edition-use", type=Path, default=ROOT / "docs/v2-phase05/evidence/fixture-edition-use.json")
    ap.add_argument("--root", type=Path, default=ROOT, help="checkout holding content/v2/phase05b (tests may point elsewhere)")
    args = ap.parse_args()
    root, out = args.root.resolve(), args.out.resolve()
    gen = root / "content/v2/phase05b/generated"
    # a directory holding only empty folders (left by an interrupted build) counts as empty
    if out.exists() and any(p.is_file() or p.is_symlink() for p in out.rglob("*")) and not (out / "catalog.js").is_file():
        ap.error("--out must be new, empty, or a previous output of this tool")

    warnings = []
    manifest = jload(gen / "manifest.json")
    editions = jload(root / "content/v2/phase05b/editions.json")
    requests = jload(root / "content/v2/phase05b/audio-requests.json")["requests"]
    legacy = jload(root / "docs/v2-phase05b/evidence/legacy-audio-provenance.json")
    acts = activity_index(editions)
    req_uses = {(r["mediaId"], r["version"]): r["usedBy"] for r in requests}

    items = {}

    def new_item(sha, kind, src):
        return items.setdefault(sha, {"sha256": sha, "kind": kind, "src": src, "ids": [], "transcripts": [], "alts": [],
                                      "tags": [], "sources": [], "uses": [], "modifiedFrom": [], "history": [],
                                      "scope": [], "hasBytes": True, "provenance": {}, "rights": {}, "technical": {}})

    def add(lst, value):
        if value and value not in lst:
            lst.append(value)

    # 1. The 52 new Phase 05-B assets. Bytes are re-hashed here.
    (out / "media").mkdir(parents=True, exist_ok=True)
    for entry in manifest:
        sha = entry["sha256"]
        path = gen / f"{sha}{EXT[entry['mime']]}"
        if not path.is_file():
            warnings.append(f"fichier absent : {entry['mediaId']}@{entry['version']}")
            continue
        tech = technical(path, entry)
        item = new_item(sha, entry["kind"], f"media/{sha}{EXT[entry['mime']]}")
        add(item["ids"], f"{entry['mediaId']}@{entry['version']}")
        add(item["sources"], "content/v2/phase05b/generated/manifest.json")
        add(item["transcripts"], text(entry.get("transcriptFr")))
        add(item["alts"], text(entry.get("altFr")))
        item["technical"] = tech
        item["provenance"] = dict(entry.get("provenance", {}), releaseEligibility=entry.get("releaseEligibility", ""),
                                  bytes=entry.get("bytes"), mime=entry["mime"])
        if "phonemes" in item["provenance"]:  # long and not needed for a human review
            item["provenance"] = {k: v for k, v in item["provenance"].items() if k not in ("phonemes", "defaultPhonemes")}
        voice = item["provenance"].get("voice")
        item["rights"] = dict(RIGHTS["piper-siwis-hifi" if voice == PIPER else "openai-image" if entry["kind"] == "illustration" else "existing-audio-unknown"],
                              kindKey="piper-siwis-hifi" if voice == PIPER else "openai-image" if entry["kind"] == "illustration" else "existing-audio-unknown")
        item["scope"] = ["nouveau", "pilote"]
        if not tech["automated"]:
            warnings.append(f"contrôle technique échoué : {entry['mediaId']}@{entry['version']} {tech['failed']}")
        if entry["kind"] == "audio":
            for key in req_uses.get((entry["mediaId"], entry["version"]), []):
                grade, act, slot = key.split(":")
                ed = acts.get((grade, act), {"grade": grade, "date": "", "title": ""})
                item["uses"].append({"grade": grade, "date": ed["date"], "title": ed["title"], "lessonId": ed.get("lessonId", ""), "file": "phase05b/editions.json", "role": f"{act} · {slot}"})
        else:
            for ed in editions["editions"]:
                for act, spec in ed.get("activities", {}).items():
                    info = acts[(ed["lessonId"].split("-")[1], act)]
                    stack = [(slot, ref) for slot, ref in spec.items()]
                    while stack:  # references may be nested (options lists)
                        slot, ref = stack.pop(0)
                        if isinstance(ref, dict):
                            if ref.get("mediaId") == entry["mediaId"] and ref.get("version") == entry["version"]:
                                role = f"{act} · {slot}"
                                use = {"grade": info["grade"], "date": info["date"], "title": info["title"], "lessonId": info["lessonId"], "file": "phase05b/editions.json", "role": role}
                                if use not in item["uses"]:
                                    item["uses"].append(use)
                            stack.extend((f"{slot}.{k}", v) for k, v in ref.items())
                        elif isinstance(ref, list):
                            stack.extend((f"{slot}[{i}]", v) for i, v in enumerate(ref))
        if not item["uses"]:
            warnings.append(f"aucune utilisation d’édition trouvée : {entry['mediaId']}@{entry['version']}")

    # 2. Previous gallery items (bytes, uses and prior decisions kept as they are).
    unresolved = []
    if args.previous_catalog:
        prev = args.previous_catalog.resolve()
        raw = (prev / "catalog.js").read_text(encoding="utf-8")
        old = json.loads(raw[raw.index("{"):raw.rindex("}") + 1])
        if old.get("schema") != "teka-media-catalog/1":
            raise ValueError("previous catalog: unexpected schema")
        unresolved = list(old.get("unresolved", []))
        for it in old["items"]:
            sha = it["sha256"]
            src = prev / it["src"]
            if sha in items or not SHA.fullmatch(sha) or not src.is_file() or hashlib.sha256(src.read_bytes()).hexdigest() != sha:
                if sha not in items:
                    warnings.append(f"média précédent ignoré (fichier absent ou octets différents) : {it['ids'][:1]}")
                continue
            item = new_item(sha, it["kind"], it["src"])
            for field in ("ids", "transcripts", "alts", "tags", "sources", "uses", "modifiedFrom", "history"):
                item[field] = it.get(field, [])
            item["technical"] = {"automated": True, "checks": ["sha256"], "failed": []}
            item["provenance"] = {"source": "catalogue Phase 05 précédent"}
            shared = any(SHARED.search(i) for i in it["ids"]) or any(u.get("title") == "Tutoriel souris" for u in it["uses"])
            kind_key = "shared" if shared else "existing-art" if it["kind"] == "illustration" else "existing-audio-unknown"
            item["rights"] = dict(RIGHTS[kind_key], kindKey=kind_key)
            item["scope"] = ["partage", "pilote"] if shared else ["pilote"] if it["uses"] else ["non-resolu"]

    # 3. Pinned uses without bytes: hash and use only. Nothing to play, nothing that can be accepted.
    if args.edition_use.is_file():
        replaced = {}
        for m in manifest:
            replaced[m["mediaId"]] = max(replaced.get(m["mediaId"], 0), m["version"])
        legacy_by_sha = {r["sha256"]: r for r in legacy["records"]}
        for rec in jload(args.edition_use)["records"]:
            for ref in rec["refs"]:
                sha = ref["sha256"]
                if ref["version"] < replaced.get(ref["mediaId"], 0) and sha not in items:
                    continue  # superseded by a Phase 05-B version; the old bytes are not part of the corrected editions
                item = items.get(sha)
                if item is None:
                    kind = "audio" if re.search(r"VOICE|-V-", ref["mediaId"]) else "illustration"
                    item = new_item(sha, kind, "")
                    item["hasBytes"] = False
                    add(item["ids"], f"{ref['mediaId']}@{ref['version']}")
                    item["technical"] = {"automated": False, "checks": [], "failed": ["octets non fournis"]}
                    leg = legacy_by_sha.get(sha)
                    item["provenance"] = dict(leg["provenance"], source="legacy-audio-provenance.json") if leg else {"source": "fixture-edition-use.json (empreinte seule)"}
                    shared = bool(SHARED.search(ref["mediaId"]))
                    if kind == "audio" and (leg or "VOICE" in ref["mediaId"]):
                        key = "piper-siwis-hifi" if (leg and leg["provenance"].get("voice") == PIPER) else "existing-audio-unknown"
                    else:
                        key = "shared" if shared else "existing-art"
                    item["rights"] = dict(RIGHTS[key], kindKey=key)
                    item["scope"] = ["partage", "pilote"] if shared else ["pilote"]
                if not item["hasBytes"]:
                    use = {"grade": rec["grade"], "date": rec["date"], "title": rec["title"], "file": "edition-use", "role": ref["role"]}
                    if use not in item["uses"]:
                        item["uses"].append(use)
    else:
        warnings.append("fichier d’utilisation des éditions absent : médias existants non listés")

    edition_index = build_edition_index(root, editions, manifest, items, args.edition_use, warnings)

    for item in items.values():
        item["uses"].sort(key=lambda u: (u["date"], u["grade"], u["role"]))
        if item["hasBytes"]:
            target = out / item["src"]
            source = (gen / Path(item["src"]).name) if (gen / Path(item["src"]).name).is_file() else args.previous_catalog.resolve() / item["src"]
            shutil.copyfile(source, target)

    ordered = sorted(items.values(), key=lambda i: (not i["hasBytes"], i["kind"], i["ids"][0], i["sha256"]))
    counts = {
        "nouveau": sum("nouveau" in i["scope"] for i in ordered),
        "nouveauIllustrations": sum("nouveau" in i["scope"] and i["kind"] == "illustration" for i in ordered),
        "nouveauAudio": sum("nouveau" in i["scope"] and i["kind"] == "audio" for i in ordered),
        "pilote": sum("pilote" in i["scope"] for i in ordered),
        "sansOctets": sum(not i["hasBytes"] for i in ordered),
        "total": len(ordered),
        "editions": len(edition_index),
        "editionDates": len({e["date"] for e in edition_index}),
    }
    catalog = {"schema": "teka-consolidated-catalog/1", "counts": counts, "warnings": warnings, "unresolved": unresolved,
               "editionIndex": edition_index,
               "rightsSources": SOURCES_DOC, "releaseApproval": "none", "rightsApproval": "none",
               "legacyAudioProvenance": {"hashes": legacy["legacyHashes"], "withProvenance": legacy["withProvenance"], "releaseRights": legacy["releaseRights"]},
               "items": ordered}
    payload = json.dumps(catalog, ensure_ascii=True, sort_keys=True).replace("<", "\\u003c")
    shutil.copyfile(HERE / "consolidated-review.html", out / "consolidated-review.html")
    (out / "catalog.js").write_text(f"window.TEKA_CONSOLIDATED = {payload};\n", encoding="utf-8")
    print(json.dumps(counts, sort_keys=True))
    for w in warnings:
        print(f"warning: {w}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, KeyError) as error:
        print(f"failed: {error!r}", file=sys.stderr)
        sys.exit(1)
