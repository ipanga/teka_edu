"""Versioned owner listening-decisions ledger (Phase 07-B.1). Standard library only (runs on the host or in the box).

    python3 -I tools/audio-prep/teka_audio/ledger.py --repo <worktree> --out <docs/v2-phase07b1/audio>

Sources, all read-only:
  * 07-A reconciled record  docs/v2-phase07b/audio/owner-decisions-07a.json (blind comparison: preferences + comments)
  * 07-B owner export       phase07b1/owner-input/teka-ecoute-07b-...json (per-file decisions + comments)
  * 07-B package            phase07b-audio/package-manifest.json, site/audio/*.wav, store/audio/*.wav

Every 07-B decision is keyed by (sampleId, sha256). The sha256 in the export is checked against the manifest AND
against the bytes of the served file and of the store file; any mismatch is listed, never silently fixed. Human text is
copied verbatim. A decision applies to that exact file only (it never transfers to other bytes).
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path

EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
EXPORT_07B = EV / "phase07b1/owner-input/teka-ecoute-07b-0a0b38e2f19c54d2-2026-12-08T12-47-28-595Z.json"
EXPORT_07B_SHA = "d1f0415a055af0ec22b509ac7beef26f6cf9d677691fe91052e3d32dadfdaa23"
PKG_07B = EV / "phase07b-audio"
SCHEMA = "teka-v2-owner-listening-ledger/1"

# Owner decisions given in words on 2026-12-08 (relayed verbatim by the coordinator), recorded as rules.
OWNER_RULE_DECISIONS = [
    {"id": "OWN-2026-12-08-PHONEME-NOT-LETTER",
     "text": "Pour les activités de conscience phonologique, prononcer le phonème réel, pas le nom de la lettre : CH dans "
             "« chat » = /ʃ/ ; « cé, ache » seulement quand on enseigne les noms de lettres ; S comme phonème ou serpent "
             "= /s/ tenu, jamais « ès-ès-ès » ; « Chut ! » = /ʃyt/.",
     "pipeline": "config/real-sounds.json (phoneme slots), config/lexicon.json (chut), rules: letter names only in "
                 "letter-name contexts (G-LETTERS)"},
    {"id": "OWN-2026-12-08-PLUS-QUANTITY",
     "text": "Comparaison de quantité affirmative (« Quel groupe contient le plus de coquillages ? ») = /plys/ avec S "
             "final audible.",
     "pipeline": "rules PLUS-LE-DE, PLUS-QUE (plˈys)"},
    {"id": "OWN-2026-12-08-PLUS-NOT-GENERAL",
     "text": "Ne PAS généraliser à tous les « plus » : garder le français correct selon le contexte (négation « ne… "
             "plus » = [ply], etc.) et la variation légitime. Même approche contextuelle pour les nombres, liaisons, "
             "élisions, ponctuation, paires minimales, sons sensibles.",
     "pipeline": "rules PLUS-NEG, PLUS-FIXED, PLUS-C ([ply], plyː at group end), PLUS-V ([plyz]); "
                 "PLUS-DE-QUANTITY stays a proposal pending decision (I-PS-POS vs I-PS-POS-OQLF)"},
    {"id": "OWN-2026-12-08-VOICE-B-PROVISIONAL",
     "text": "La voix B reste provisoire, non approuvée.", "pipeline": "config/voice-profiles.json status"},
    {"id": "OWN-2026-12-08-FREE-SOUNDS",
     "text": "Les sons libres peuvent venir de https://pixabay.com/sound-effects/ et d'autres ressources gratuites en "
             "ligne.",
     "pipeline": "docs/v2-phase07b1/audio/SOURCES-AND-LICENSES.md; a free licence is not rights clearance (G4 open)"},
]


def h(p):
    return sha256(Path(p).read_bytes()).hexdigest()


def build(repo):
    repo = Path(repo)
    raw = EXPORT_07B.read_bytes()
    exp_sha = sha256(raw).hexdigest()
    if exp_sha != EXPORT_07B_SHA:
        raise SystemExit("07-B export sha256 mismatch: %s" % exp_sha)
    exp = json.loads(raw)
    man = json.loads((PKG_07B / "package-manifest.json").read_text(encoding="utf-8"))
    by_id = {s["sampleId"]: s for s in man["samples"]}
    site_sums = {}
    for line in (PKG_07B / "SITE-SHA256SUMS").read_text().splitlines():
        d, name = line.split("  ", 1)
        site_sums[name] = d
    mism = []
    decisions = []
    for it in exp["items"]:
        if "samples" not in it:
            decisions.append({"import": "07B-2026-12-08", "phase": "07-B", "itemId": it["itemId"], "kind": "card",
                              "soundId": it["soundId"], "status": it["status"], "comment": it["comment"],
                              "interpretation": card_note(it)})
            continue
        for s in it["samples"]:
            m = by_id.get(s["sampleId"])
            checks = {"manifest": None, "servedFile": None, "storeFile": None}
            if m is None:
                mism.append({"sampleId": s["sampleId"], "problem": "not in package manifest"})
            else:
                checks["manifest"] = m["sha256"] == s["sha256"]
                served = PKG_07B / "site" / "audio" / (s["sha256"][:20] + ".wav")
                checks["servedFile"] = served.exists() and h(served) == s["sha256"]
                store = PKG_07B / "store" / "audio" / (s["sha256"] + ".wav")
                checks["storeFile"] = (h(store) == s["sha256"]) if store.exists() else "n/a (original from 07-A kit)"
                for k, v in checks.items():
                    if v is False:
                        mism.append({"sampleId": s["sampleId"], "problem": k + " sha256 differs"})
            decisions.append({"import": "07B-2026-12-08", "phase": "07-B", "itemId": it["itemId"],
                              "sampleId": s["sampleId"], "role": s["role"], "sha256": s["sha256"],
                              "decision": s["decision"], "comment": s["comment"], "plays": s["plays"],
                              "updatedAt": s["updatedAt"], "textFr": it["textFr"], "hashChecks": checks})
    a = json.loads((repo / "docs/v2-phase07b/audio/owner-decisions-07a.json").read_text(encoding="utf-8"))
    for u in a["items"]:
        for s in u["samples"]:
            decisions.append({"import": "07A-2026-12-08", "phase": "07-A", "itemId": u["utteranceId"],
                              "sampleId": s["sampleId"], "role": "variant " + s["variant"], "sha256": s["sha256"],
                              "decision": "preferred" if u["preferredSampleId"] == s["sampleId"] else None,
                              "unclear": s["unclear"], "comment": s["comment"], "plays": s["plays"],
                              "textFr": u["textFr"], "hashChecks": {"07A-reconciliation": "see owner-decisions-07a.json"}})
    return {
        "schema": SCHEMA,
        "rule": "A decision applies only to the file with that exact sha256. Comments are verbatim. « correct » is a "
                "listening judgment of one file: not a pedagogical validation, not a publication approval.",
        "imports": [
            {"id": "07A-2026-12-08", "source": "docs/v2-phase07b/audio/owner-decisions-07a.json",
             "exportSha256": a["source"]["exportSha256"], "pageBuild": a["source"]["pageBuild"],
             "listener": a["source"]["listener"], "role": a["source"]["role"], "device": a["source"]["device"],
             "hashMismatches": a.get("problems", [])},
            {"id": "07B-2026-12-08", "source": str(EXPORT_07B), "exportSha256": exp_sha, "exportBytes": len(raw),
             "schema": exp["schema"], "pageBuild": exp["pageBuild"], "packageBuild": man["build"],
             "exportedAt": exp["exportedAt"], "listener": exp["listener"], "role": exp["role"], "device": exp["device"],
             "hashMismatches": mism},
        ],
        "ownerRuleDecisions": OWNER_RULE_DECISIONS,
        "decisions": decisions,
    }


def card_note(it):
    c = it["comment"].strip()
    if c == "Valery":
        return ("The owner wrote his own name on this recording card. Read as an OFFER to be the adult speaker for this "
                "phoneme recording: a question to confirm, NOT a release. Needs: owner confirmation + written release "
                "(use in Teka, unlimited duration, editing allowed, no model training).")
    if "pixabay" in c.lower():
        return ("Owner points to Pixabay sound effects. Candidate files are searched and documented in "
                "SOURCES-AND-LICENSES.md; a free licence is not rights clearance (G4 open, owner confirms per file).")
    return "No comment." if not c else "See comment."


def write(ledger, out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "decisions-ledger.json").write_text(json.dumps(ledger, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    b = [d for d in ledger["decisions"] if d["import"] == "07B-2026-12-08"]
    rows = []
    for d in b:
        if d.get("kind") == "card":
            rows.append("| %s | carte `%s` | — | %s | « %s » | %s |" % (d["itemId"], d["soundId"], d["status"],
                                                                   d["comment"], d["interpretation"]))
        else:
            rows.append("| %s | %s `%s` | `%s…` | %s | %s | %s |" % (
                d["itemId"], d["role"], d["sampleId"], d["sha256"][:16], d["decision"] or "— (non décidé)",
                ("« %s »" % d["comment"]) if d["comment"] else "",
                "ok" if all(v is not False for v in d["hashChecks"].values()) else "**MISMATCH**"))
    imp = ledger["imports"][1]
    cnt = {}
    for d in b:
        if "role" in d:
            cnt[(d["role"], d["decision"])] = cnt.get((d["role"], d["decision"]), 0) + 1
    md = ["<!-- Generated by tools/audio-prep/teka_audio/ledger.py; do not edit by hand. -->",
          "# Owner listening decisions ledger (07-A + 07-B)", "",
          ledger["rule"], "",
          "| Import | Export sha256 | Page build | Listener / role / device | Hash mismatches |", "|---|---|---|---|---|"]
    for i in ledger["imports"]:
        md.append("| %s | `%s` | `%s` | %s / %s / %s | %s |" % (i["id"], i["exportSha256"], i["pageBuild"], i["listener"],
                                                             i["role"], i["device"], len(i["hashMismatches"])))
    md += ["", "07-B counts: corrected correct %d, corrected à corriger %d, corrected undecided %d, original correct %d, "
           "original undecided %d." % (cnt.get(("corrected", "correct"), 0), cnt.get(("corrected", "a_corriger"), 0),
                                       cnt.get(("corrected", None), 0), cnt.get(("original", "correct"), 0),
                                       cnt.get(("original", None), 0)),
           "", "Each 07-B sha256 was checked against the package manifest, the served file and (for 07-B renders) the "
           "store file.", "", "## Owner rule decisions (2026-12-08, verbatim as relayed)", ""]
    for r in ledger["ownerRuleDecisions"]:
        md.append("- **%s**: %s — pipeline: %s" % (r["id"], r["text"], r["pipeline"]))
    md += ["", "## 07-B per-file decisions", "", "| Item | Sample | sha256 | Decision | Comment (verbatim) | Hash check |",
           "|---|---|---|---|---|---|"] + rows
    md += ["", "07-A decisions (blind comparison, preferences and comments) are carried in the JSON ledger with their "
           "sha256; their reconciled table stays in `docs/v2-phase07b/audio/OWNER-DECISIONS-07A.md`.", ""]
    (out / "DECISIONS-LEDGER.md").write_text("\n".join(md), encoding="utf-8")
    return imp


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    imp = write(build(a.repo), a.out)
    print("07-B import: mismatches", len(imp["hashMismatches"]), imp["hashMismatches"])
