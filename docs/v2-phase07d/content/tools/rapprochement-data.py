#!/usr/bin/env python3
"""Phase 07-D content: data for the September reconciliation report (the 46 unadopted Phase 05-B wording corrections).
READ-ONLY on every input; writes one JSON document to stdout. Changes no lesson, media, registry or database.

    python3 -I rapprochement-data.py SEPT_STORE_DIR SOUND_REGISTRY_JSON OWNER_EXPORT_JSON... > data.json

SEPT_STORE_DIR: the owner-preview September media-store folder (manifest.json + <sha256>.<ext>), read only.
SOUND_REGISTRY_JSON: the latest sound registry (teka-v2-sound-registry/1; review decision and gates per sha256).
OWNER_EXPORT_JSON: human listening exports (teka-ecoute-*.json, owner-decisions-07a.reconciled.json); every decision
they hold is keyed by sha256 and applies to that file only.

Per item: lesson, activity, field, current text (current source), corrected text (05-B editions.json, cross-checked
with the 05-B generated manifest transcript), reasons (05-B record), old audio (@1, store manifest) and new audio (@2,
05-B generated manifest) with sha256 recomputed from the bytes, and every human or registry review found for either
hash.
"""
import hashlib, json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
store = Path(sys.argv[1])
registry_path = Path(sys.argv[2])
exports = [Path(p) for p in sys.argv[3:]]


def sha_file(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


cls = json.load(open(ROOT / "docs/v2-phase07c/content/sept-audio-54-classification.json", encoding="utf-8"))
editions = json.load(open(ROOT / "content/v2/phase05b/editions.json", encoding="utf-8"))["editions"]
gen = {(a["mediaId"], a["version"]): a for a in json.load(open(ROOT / "content/v2/phase05b/generated/manifest.json", encoding="utf-8"))}
smanifest_bytes = (store / "manifest.json").read_bytes()
smanifest = json.loads(smanifest_bytes)
sassets = {(a["mediaId"], a["version"]): a for a in (smanifest if isinstance(smanifest, list) else smanifest["assets"])}
registry_bytes = registry_path.read_bytes()
reg = {a["sha256"]: a for a in json.loads(registry_bytes)["assets"]}

# Human listening decisions keyed by sha256 (owner exports): every non-null decision or pre-decision.
human = {}
export_files = []
for p in exports:
    b = p.read_bytes()
    export_files.append({"file": str(p), "sha256": hashlib.sha256(b).hexdigest()})
    d = json.loads(b)
    # 07-A voice comparison (reconciled): a relative preference among three renderings of one sentence; the lesson's
    # own file is the sample whose lessonSha256 is set. Not an acceptance or rejection of that file.
    for it in d.get("items", []) if isinstance(d, dict) and str(d.get("schema", "")).startswith("teka-v2-owner-listening-07a") else []:
        for smp in it.get("samples", []):
            if smp.get("lessonSha256"):
                human.setdefault(smp["lessonSha256"], []).append({"export": p.name, "sampleId": smp.get("sampleId"), "decision": "comparaison-voix-07A",
                    "comment": f"comparaison de trois rendus de la même phrase ; préférence relative du propriétaire : variante {it.get('preferredVariant') or 'aucune'} ; la variante {smp.get('variant')} est celle rattachée au fichier de la leçon (lessonSha256)" + (f" ; note : {it['note']}" if it.get("note") else ""),
                    "at": it.get("updatedAt"), "listener": (d.get("source") or {}).get("listener")})
    rows = d.get("files") if isinstance(d, dict) else None
    for x in rows or []:
        s = x.get("sha256")
        if not s:
            continue
        for dec in [x] + list(x.get("preDecisions") or []):
            if dec.get("decision"):
                human.setdefault(s, []).append({"export": p.name, "sampleId": dec.get("sampleId") or x.get("sampleId"), "decision": dec["decision"], "comment": dec.get("comment", ""), "at": dec.get("at") or dec.get("updatedAt") or x.get("updatedAt"), "listener": d.get("listener") if isinstance(d, dict) else None})

# Every current lesson source, indexed by audio mediaId -> (file, lesson object, activity, field)
sources = {}
for base in ("content/v2/september", "content/v2/pilot"):
    for f in sorted((ROOT / base).rglob("*.json")):
        try:
            d = json.load(open(f, encoding="utf-8"))
        except Exception:
            continue
        if not isinstance(d, dict):
            continue
        fx = d["fixture"] if isinstance(d.get("fixture"), dict) else d
        les = fx.get("lesson")
        if not isinstance(les, dict):
            continue
        for act in les.get("activities", []):
            for k, v in act.items():
                if k.endswith("Audio") and isinstance(v, dict) and "mediaId" in v:
                    sources.setdefault(v["mediaId"], []).append({"file": str(f.relative_to(ROOT)), "grade": fx.get("grade"), "date": fx.get("plannedDate"), "titleFr": les.get("titleFr"), "activity": act.get("key"), "kind": act.get("kind"), "field": k[:-5], "version": v["version"], "textFr": act.get(k[:-5] + "Fr"), "introIllustration": act.get("introIllustration")})

REASON_FR = {
    "A1": "A1 : la démonstration donne une réponse notée ensuite (l’intro de « ecoute-pomme » dit « la pomme » ; la même activité demande « Touche la pomme »).",
    "A2": "A2 : la démonstration donne des réponses notées ensuite (l’intro de « tri-1 » range la pomme et le chat, notés dans « tri-1 » ; l’intro de « tri-2 » range la banane, notée dans « tri-3 »).",
    "A3": "A3 : la démonstration donne une réponse notée ensuite (intro de « ms0907-1 » : l’image HOME-DUSK est le soir ; même image notée dans « ms0907-2 », item « retour »).",
    "A4": "A4 : la démonstration donne une réponse notée ensuite (intro de « ms0909-1 » : « la fille dort sur la natte » ; même phrase et même image notées dans « ms0909-2 »).",
    "A5": "A5 : la démonstration donne des réponses notées ensuite (intro de « ms0914-1 » : la marmite ; intro de « ms0914-2 » : la robe ; les deux sont notées dans « ms0914-3 »).",
    "A6": "A6 : la démonstration donne une réponse notée ensuite (intro de « gs-b2-0908-1 » : la mangue ; notée dans « gs-b2-0908-2 »).",
    "A7": "A7 : la démonstration donne une réponse notée ensuite (intro de « d0908-tomate-banane » : la pomme est rouge ; la pomme est notée dans « d0908-marche »). L’intro de « d0908-poivron-citron » nomme aussi la pomme ; le dossier propose de la réenregistrer pour rester cohérent.",
    "B2": "B2 : l’ordre de citation donne la réponse (« gs-b3-0916-1 » et « -2 » : les actions sont dites dans l’ordre de la bonne image, de gauche à droite ; « avant » et « après » peuvent être ignorés).",
    "B3": "B3 : « Touche Moïse », alors que les trois images demandées montrent le même garçon (« gs-b2-0910-3 »).",
    "C-MS10": "C : accord incorrect dans « ms0910-1 » (« le ballon ou la boîte qui est grand et rond » ne s’accorde pas avec « la boîte »).",
    "C-MS04": "C : la narration nomme Nino et Sara, alors que les images d’intro sont demandées comme Oka et un ami (MS 04). Le dossier dit « garder l’audio » pour ce point.",
}
ADULT_LED = ("raison non documentée. Le dossier 05-B décrit seulement le changement : « Les consignes disent maintenant ce que "
             "l’enfant fait avec un adulte et se terminent par touche « J’ai fini ». L’écran n’enregistre que la participation ; il "
             "n’observe ni l’action ni la parole. » (docs/v2-phase05b/lessons.md, § Adult-led prompts, traduit). L’audit "
             "éducatif 05 ne classe pas ces 11 leçons comme défaut (docs/v2-phase05/educator-findings.md).")
OPEN_POINTS = {
    "LSN2-MS-9004": "Question ouverte du dossier 05-B : les enregistrements d’intro nomment encore Nino et Sara ; vérifier que les images réutilisées conviennent.",
    "LSN2-GS-9025": "Point d’écoute du dossier 05-B (activité 3) : la phonétisation colle « parce que… » à « Ensuite » ; écouter s’il manque la pause.",
    "LSN2-MS-9001": "Le dossier 05-B renumérote l’image orange/chèvre en @3 (le @2 existant montre les anciennes réponses) ; nouvelles images à revoir (droits G4).",
}

ed_by_media = {}
for e in editions:
    for akey, ch in e["activities"].items():
        for field in ("intro", "prompt", "help", "retry", "positive"):
            if field + "Fr" in ch:
                ed_by_media[(e["lessonId"], akey, field)] = (e, ch)

items = []
for c in [x for x in cls["files"] if x["category"] == "unadopted_correction_candidate"]:
    mid, _, ver = c["mediaRef"].partition("@")
    ver = int(ver)
    srcs = [s for s in sources.get(mid, [])]
    # A 2026-09-03 baseline has its edition-1 source and the derived edition-2 source (Phase 07-C): same audio, same
    # text (edition 2 changes illustrations only). The 05-B overlay is based on the edition-1 file.
    e2 = [x for x in srcs if x["file"].endswith("-edition-2.json")]
    srcs = [x for x in srcs if not x["file"].endswith("-edition-2.json")]
    if len(srcs) != 1 or srcs[0]["version"] != 1 or any(x["textFr"] != srcs[0]["textFr"] or x["version"] != 1 for x in e2):
        raise SystemExit(f"source lookup ambiguous for {mid}: {srcs} {e2}")
    s = srcs[0]
    s["edition2Source"] = e2[0]["file"] if e2 else None
    # The picture the owner preview shows now: the edition-2 one for a baseline (illustrations moved to @2).
    s["visibleIllustration"] = (e2[0] if e2 else s).get("introIllustration")
    lid = None
    for e in editions:
        if e["base"] == s["file"]:
            lid = e["lessonId"]
    key = (lid, s["activity"], s["field"])
    if key not in ed_by_media:
        raise SystemExit(f"no 05-B edition text for {key}")
    e, ch = ed_by_media[key]
    corrected = ch[s["field"] + "Fr"]
    g = gen[(mid, ver)]
    old = sassets[(mid, 1)]
    ext = {"audio/wav": "wav", "audio/x-wav": "wav", "audio/mpeg": "mp3", "audio/ogg": "ogg"}.get(old["mime"], "bin")
    old_path = store / f"{old['sha256']}.{ext}"
    new_path = ROOT / "content/v2/phase05b/generated" / f"{g['sha256']}.wav"
    old_real, new_real = sha_file(old_path), sha_file(new_path)
    regold, regnew = reg.get(old["sha256"], {}), reg.get(g["sha256"], {})
    other_changes = {k: v for k, v in ch.items() if not k.endswith("Fr")}

    def picture(ref):
        if not ref:
            return None
        k = (ref["mediaId"], ref["version"])
        if k in sassets:
            a = sassets[k]
            return {"ref": f"{k[0]}@{k[1]}", "sha256": a["sha256"], "path": str(store / f"{a['sha256']}.webp"), "altFr": a.get("altFr"), "from": "magasin septembre (aperçu propriétaire)"}
        if k in gen:
            a = gen[k]
            return {"ref": f"{k[0]}@{k[1]}", "sha256": a["sha256"], "path": str(ROOT / "content/v2/phase05b/generated" / f"{a['sha256']}.webp"), "altFr": a.get("altFr"), "from": "05-B (nouvelle image, revue et droits en attente)", "provenance": a.get("provenance")}
        return {"ref": f"{k[0]}@{k[1]}", "sha256": None, "path": None, "altFr": None, "from": "introuvable"}

    pictures = None
    if s["field"] == "intro" and "introIllustration" in other_changes:
        pictures = {"current": picture(s["visibleIllustration"]), "proposed": picture(other_changes["introIllustration"])}
    reasons = e["reasons"]
    reason_fr = [REASON_FR[r] if r in REASON_FR else ADULT_LED if r == "adult-led" else "raison non documentée" for r in reasons]
    items.append({
        "lessonId": lid, "lessonKey": ("pilot." + s["grade"].lower() + "." + re.sub(r"^[a-z]{2}-|\.json$", "", Path(s["file"]).name)) if s["file"].startswith("content/v2/pilot/") else f"pilot.september.{lid}",
        "baseline": s["file"].startswith("content/v2/pilot/"),
        "grade": s["grade"], "date": s["date"], "titleFr": s["titleFr"], "activity": s["activity"], "kind": s["kind"], "field": s["field"],
        "source": s["file"], "edition2Source": s["edition2Source"], "currentTextFr": s["textFr"], "correctedTextFr": corrected,
        "transcriptMatches": g.get("transcriptFr") == corrected, "registryTextMatches": c["textFr"] == corrected,
        "reasons": reasons, "reasonsFr": reason_fr, "openPointFr": OPEN_POINTS.get(lid),
        "sameActivityOtherChanges": other_changes, "introPictures": pictures,
        "old": {"ref": f"{mid}@1", "sha256": old["sha256"], "sha256Recomputed": old_real, "path": str(old_path), "mime": old["mime"], "bytes": old.get("bytes"), "durationMs": old.get("durationMs"), "transcriptFr": old.get("transcriptFr"),
                "registry": {"ref": regold.get("ref"), "review": regold.get("review"), "licensing": (regold.get("licensing") or {}).get("status")}, "human": human.get(old["sha256"], [])},
        "new": {"ref": f"{mid}@{ver}", "sha256": g["sha256"], "sha256Recomputed": new_real, "path": str(new_path), "mime": g.get("mime"), "bytes": g.get("bytes"), "durationMs": g.get("durationMs"), "transcriptFr": g.get("transcriptFr"),
                "provenance": g.get("provenance"), "registry": {"ref": regnew.get("ref"), "review": regnew.get("review"), "licensing": (regnew.get("licensing") or {}).get("status")}, "human": human.get(g["sha256"], [])},
    })
items.sort(key=lambda x: (x["date"], {"PS": 0, "MS": 1, "GS": 2}[x["grade"]], x["activity"], ["intro", "prompt", "help", "retry", "positive"].index(x["field"])))
json.dump({"schema": "teka-v2-p07d-sept-reconciliation-data/1", "storeManifestSha256": hashlib.sha256(smanifest_bytes).hexdigest(), "storeDir": str(store), "registry": {"file": str(registry_path), "sha256": hashlib.sha256(registry_bytes).hexdigest()},
           "ownerExports": export_files, "count": len(items), "items": items}, sys.stdout, ensure_ascii=False, indent=1)
