"""Phase 08.3 (speech), task 6: recurring-name inventory over the 4,726 batch texts + ONE reference render per name.

    run-module.sh <OUT> teka_audio.names_p083 build        (container; holds no lock itself: the host takes it)

Writes <OUT>/names-inventory.json, <OUT>/audio/<sha>.wav (TEST renders, notForProduction, never adopted),
<OUT>/names-page.json (data for the review stream's listening page) and <OUT>/name-references.draft.json (the config
file content: every entry pending_owner). Names: the closed set of character names found in the texts (capitalised,
never written lower case, not a French word; lingref properNames). For each name: occurrences / items / grades /
months / roles, the in-context phoneme forms the current planner requests (espeak-ng 1.52 bundled with the voice), the
Piper phoneme ids of the reference form, and the reference render (sha256, seed, settings, ids).
"""
import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path
import re

NAMES = ["Oka", "Sara", "Nino", "Malia", "Moïse", "Lisa"]
CARRIER = "Voici {n}. {n} joue au jardin."
ELIDED = ("d’", "l’", "d'", "l'", "qu’", "qu'")
WHY = {
    "Oka": "Mascot (Le jardin d'Oka). French reading [oka], final stress as every French word; the current request is "
           "espeak-ng's in-context form. No owner decision recorded (lingref LR-PROPER-NAME).",
    "Sara": "First name. French reading [saʁa] (uvular r); no owner decision recorded.",
    "Nino": "First name, also used as a label word (« Nino » commence par N). French reading [nino].",
    "Malia": "First name. [malja] (synaeresis) and [malia] (diaeresis) are both heard; the current request decides. "
             "The owner's choice is what this entry asks for.",
    "Moïse": "Biblical first name, diaeresis: two syllables [mɔiz], never [mwaz].",
    "Lisa": "First name; intervocalic s = [z]: [liza] ([lisa] is also heard for this name). One corpus occurrence only.",
}


def name_of(display):
    d = display.split()[-1] if display.split() else display   # elided groups are displayed « d’ Oka »
    for p in ELIDED:
        if d.lower().startswith(p):
            d = d[len(p):]
    return d if d in NAMES else None


def position(text, off, n):
    pre = text[:off].rstrip()
    pre = re.sub(r"(d|l|qu)[’']$", "", pre, flags=re.I).rstrip()
    post = text[off + n:].lstrip()
    if not pre or pre[-1] in ".!?:…«":
        return "initial"
    if not post or post[0] in ".!?…,;:»":
        return "before-pause"
    return "mid"


def build(out, ev="/ev", content="/content/v2"):
    from .lingref.corpus import markup_overrides
    from .markup import auto_markup, strip, versions
    from .phonctl import encode_ids
    from .plan import Planner
    from .profiles import load_profile, make_provider
    from .render import render
    out = Path(out)
    (out / "audio").mkdir(parents=True, exist_ok=True)
    items = json.loads((Path(ev) / "phase08/audioqa/batch/results.json").read_text(encoding="utf-8"))["items"]
    prof = load_profile("siwis-07b-poc")
    prov = make_provider(prof)
    pl = Planner(prov)
    over, _s, _c = markup_overrides(content, ev)
    inv = {n: {"occurrences": 0, "items": set(), "grades": Counter(), "months": Counter(), "roles": Counter(),
               "forms": Counter(), "positions": Counter(), "elided": Counter(), "examples": []} for n in NAMES}
    errors = []
    for it in items:
        mid = it["id"].split("@")[0]
        mk = over.get(mid, (None,))[0]
        if mk is None or strip(mk) != it["text"]:
            mk = auto_markup(it["text"])
        try:
            plan = pl.build_markup(it["id"], mk, it["grade"], {"mediaRef": it["id"]})
        except Exception as e:  # noqa: BLE001 - recorded
            errors.append({"id": it["id"], "error": repr(e)})
            continue
        for s in plan["segments"]:
            if s["type"] != "speech":
                continue
            for w in s["words"]:
                n = name_of(w["display"])
                if not n:
                    continue
                r = inv[n]
                r["occurrences"] += 1
                r["items"].add(it["id"])
                r["grades"][it["grade"]] += 1
                r["months"][it["month"]] += 1
                r["roles"][it["role"]] += 1
                f = w["final"]
                if " " in w["display"].strip():   # « d’ Oka » -> dokˈa: the name part follows the elided consonant
                    r["elided"][w["display"].split()[0]] += 1
                    f = f[1:]   # d’ [d], l’ [l], qu’ [k]: one phoneme
                r["forms"][f] += 1
                r["positions"][position(it["text"], w.get("offset", 0), len(w["display"]))] += 1
                if len(r["examples"]) < 5:
                    r["examples"].append({"id": it["id"], "display": w["display"], "final": w["final"],
                                          "sha256": it["sha256"]})
    idmap, clusters = prov.cfg.phoneme_id_map, prov.cfg.vowel_clusters
    entries, page = [], []
    for n in NAMES:
        r = inv[n]
        grade = r["grades"].most_common(1)[0][0] if r["grades"] else "MS"
        bare = Counter()
        for f, k in r["forms"].items():  # strip the elided consonant of d'/l'/qu' groups: keep the name part
            bare[f] += k
        main = bare.most_common(1)[0][0] if bare else None
        text = CARRIER.format(n=n)
        plan = pl.build_markup("NAMEREF-" + n, auto_markup(text), grade, None)
        data, pv = render(plan, prov, prof, "NAMEREF-" + n, "names-p083")
        sha = sha256(data).hexdigest()
        (out / "audio" / (sha + ".wav")).write_bytes(data)
        ref_forms = [w["final"] for s in plan["segments"] if s["type"] == "speech" for w in s["words"]
                     if w["display"] == n]
        ref_form = ref_forms[0] if ref_forms else None
        ids, _u, _o = encode_ids(ref_form, idmap, clusters) if ref_form else (None, None, None)
        spans = []
        for t in pv["timeline"]:
            if t["type"] == "speech":
                spans.append({"segment": t["segment"], "startMs": t["startMs"], "durationMs": t["durationMs"]})
        ipa = re.sub("[ˈˌ]", "", ref_form) if ref_form else None
        e = {"form": n, "ipa": ipa, "phonemes": ref_form, "piperIds": ids,
             "piperIdsNote": "BOS, PAD, (id, PAD) per symbol, EOS — voice phoneme_id_map of siwis-07b-poc",
             "rationale": WHY[n], "lingref": "LR-PROPER-NAME (human-review)",
             "corpus": {"occurrences": r["occurrences"], "items": len(r["items"]), "grades": dict(r["grades"]),
                        "months": dict(r["months"]), "roles": dict(r["roles"]), "positions": dict(r["positions"]),
                        "elidedPrefixes": dict(r["elided"]),
                        "requestedForms": dict(r["forms"].most_common()), "examples": r["examples"]},
             "currentRenders": "stored library files: the in-context espeak-ng forms above (requestedForms); "
                               "no TEKA rule applies to names today",
             "referenceRender": {"sha256": sha, "file": "audio/%s.wav" % sha, "text": text, "grade": grade,
                                 "voice": prof["voice"], "seed": pv["settings"]["seed"],
                                 "settings": {k: pv["settings"][k] for k in ("lengthScale", "noiseScale", "noiseWScale")},
                                 "requested": [s["phonemes"] for s in plan["segments"] if s["type"] == "speech"],
                                 "durationMs": pv["output"]["durationMs"], "lufs": pv["output"].get("lufs"),
                                 "notForProduction": True, "speechSpans": spans},
             "status": "pending_owner", "approval": None}
        entries.append(e)
        page.append({"name": n, "sha256": sha, "src": "audio/%s.wav" % sha, "text": text, "grade": grade,
                     "ipa": ipa, "phonemes": ref_form, "occurrences": r["occurrences"], "items": len(r["items"]),
                     "question": "La prononciation de « %s » dans ce fichier est-elle celle à utiliser partout ? "
                                 "(accepter = cette prononciation devient la référence ; refuser = à corriger)" % n,
                     "status": "pending_owner"})
    invj = {n: dict(v, items=len(v["items"]), grades=dict(v["grades"]), months=dict(v["months"]), roles=dict(v["roles"]), elided=dict(v["elided"]),
                    forms=dict(v["forms"]), positions=dict(v["positions"])) for n, v in inv.items()}
    (out / "names-inventory.json").write_text(json.dumps({"itemsScanned": len(items), "errors": errors,
                                                          "versions": versions(), "names": invj},
                                                         ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    cfg = {"schema": "teka-v2-name-references/1", "version": "teka-names/2026.12.10-p083.1",
           "rule": "An entry is used by synthesis (rule NAME-REF) only when approved by an owner export decision "
                   "« accepter » on the exact sha256 of its reference render (teka_audio.namerefs). pending_owner and "
                   "refused entries are never used. Approval never skips contextual rules, acoustic QA or listening "
                   "routing.",
           "voice": prof["voice"], "itemsScanned": len(items), "entries": entries}
    (out / "name-references.draft.json").write_text(json.dumps(cfg, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    (out / "names-page.json").write_text(json.dumps({
        "schema": "teka-v2-p083-names-page/1", "title": "Prénoms récurrents : une prononciation de référence par prénom",
        "notice": "Fichiers de TEST (voix siwis), jamais destinés à la production. Une décision s'applique à ce fichier "
                  "exact (sha256). Aucun agent n'a écouté ces fichiers.",
        "exportSchema": "teka-v2-listening-083-names-decisions/1", "configVersion": cfg["version"], "files": page},
        ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    (out / "SHA256SUMS").write_text("".join("%s  %s\n" % (p["sha256"], p["src"]) for p in page))
    return cfg


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["build"])
    ap.add_argument("--out", default="/out")
    a = ap.parse_args(argv)
    cfg = build(a.out)
    for e in cfg["entries"]:
        print(e["form"], e["phonemes"], e["corpus"]["occurrences"], e["corpus"]["items"], e["corpus"]["requestedForms"],
              e["referenceRender"]["sha256"][:12])


if __name__ == "__main__":
    main()
