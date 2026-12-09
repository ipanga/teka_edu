"""Owner listening-decisions ledger, Phase 07-D: 07-A + 07-B + 07-B.1 (carried from the 07-C ledger) + the owner's
07-C export of 2026-12-09T06:21:25Z. Standard library only (host or toolbox container).

    python3 -I tools/audio-prep/teka_audio/ledger_d.py --repo <worktree> --out <docs/v2-phase07d/audio> [--ev <evidence root>]

Sources, all read-only:
  * docs/v2-phase07c/audio/decisions-ledger.json        (07-A + 07-B + 07-B.1, already hash-checked; carried verbatim)
  * <EV>/phase07d/owner-input/teka-ecoute-07c-...json   (07-C export, copy of the owner's file; sha256 pinned below)
  * <EV>/phase07c/audio/package-manifest.json, SITE-SHA256SUMS, site/data.js, site/audio/*, store/audio/*
  * <EV>/phase07c/audio/real-sounds/real-sounds.json     (licence records of the real-sound candidates)
  * <EV>/phase07c/audio/format-eval/blind-key-07c.json   (hidden X/Y/Z mapping of round 2; revealed only after the export)

Every 07-C decision is keyed by (sampleId, sha256) and checked against the package manifest, the served bytes,
SITE-SHA256SUMS and, when the file was rendered in 07-C, the append-only store. Every decision the page pre-loaded is
checked against the carried ledger row of the same bytes. Mismatches are listed, never fixed. A decision applies to that
exact file only; it never transfers to other bytes.
"""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path

EXPORT_NAME = "teka-ecoute-07c-bdbc77962ed955c3-2026-12-09T06-21-25-608Z.json"
EXPORT_SHA = "dd3f0020419e431e7f211c4cdba033cbad6cadf097dbedfbe19343d9e3ad28df"
PAGE_BUILD = "bdbc77962ed955c3"
SCHEMA = "teka-v2-owner-listening-ledger/3"
IMPORT_ID = "07C-2026-12-09"
DECISION_SCHEMA = "teka-v2-listening-07c-decisions/1"
DECISIONS = {"accepter", "refuser", "a_regenerer", None}
FORMAT_VARIANT_FR = {"wav": "WAV sans perte (original)", "mp3-64k": "MP3 64 kbit/s", "mp3-96k": "MP3 96 kbit/s",
                     "mp3-128k": "MP3 128 kbit/s", "opus-32k-ogg": "Opus 32 kbit/s (Ogg)",
                     "opus-48k-webm": "Opus 48 kbit/s (WebM)", "opus-64k-webm": "Opus 64 kbit/s (WebM)"}
PRE_PHASE = {"07-B, export": "07B-2026-12-08", "07-B.1, export": "07B1-2026-12-08"}


def h(b):
    return sha256(b).hexdigest()


def interpretation(f, real):
    sid, dec = f["sampleId"], f["decision"]
    if sid == "I-PS-POS-OQLF-07c" and dec == "accepter":
        return ("Accepted for this exact file (PS 1202-3 bravo, « il y a plus de bananes », « plus de » = [plys]). Confirms "
                "rule PLUS-DE-QUANTITY for the affirmative quantity context only; « plus » stays context-dependent "
                "(negation [ply], liaison [plyz], etc.). Not a pedagogical validation, not a publication approval.")
    if f["role"] == "real":
        r = real.get(f["sha256"], {})
        lic = "%s, %s, %s" % (r.get("license"), r.get("author"), r.get("sourcePage"))
        if dec == "accepter":
            return ("Genuine animal recording accepted by listening for this exact normalized file (%s). A free licence "
                    "is not a rights clearance: gate G4 (rights) stays open; not a publication approval." % lic)
        if dec == "refuser":
            return "Genuine animal recording refused for this exact file (%s); not offered again." % lic
    if dec == "accepter":
        return "Listening judgment of this exact file (not a pedagogical validation, not a publication approval)."
    if dec == "refuser":
        return "Refused for this exact file."
    if dec == "a_regenerer":
        return "Regeneration requested for this exact file."
    return None


def build(repo, ev):
    repo, ev = Path(repo), Path(ev)
    base = json.loads((repo / "docs/v2-phase07c/audio/decisions-ledger.json").read_text(encoding="utf-8"))
    exp_path = ev / "phase07d/owner-input" / EXPORT_NAME
    raw = exp_path.read_bytes()
    exp_sha = h(raw)
    if exp_sha != EXPORT_SHA:
        raise SystemExit("07-C export sha256 mismatch: %s" % exp_sha)
    exp = json.loads(raw)
    pkg = ev / "phase07c/audio"
    man = json.loads((pkg / "package-manifest.json").read_text(encoding="utf-8"))
    real = {r["deliverySha256"]: r for r in json.loads((pkg / "real-sounds/real-sounds.json").read_text(encoding="utf-8"))
            if "deliverySha256" in r}
    problems = []
    if exp["schema"] != DECISION_SCHEMA:
        problems.append({"problem": "schema %s" % exp["schema"]})
    if exp["pageBuild"] != PAGE_BUILD or man["build"] != PAGE_BUILD:
        problems.append({"problem": "page build export %s / package %s" % (exp["pageBuild"], man["build"])})
    by_id = {s["sampleId"]: s for s in man["samples"]}
    sums = {}
    for line in (pkg / "SITE-SHA256SUMS").read_text().splitlines():
        d, name = line.split("  ", 1)
        sums[name] = d
    page = json.loads((pkg / "site/data.js").read_text(encoding="utf-8").split("=", 1)[1].strip().rstrip(";"))
    src_of = {}
    for it in page["items"]:
        for s in it.get("samples", []):
            src_of[(s["sampleId"], s["sha256"])] = s["src"]
    carried = {}
    for d in base["decisions"]:
        if "sampleId" in d:
            carried[(d["import"], d["sampleId"], d["sha256"])] = d
    keys = set()
    decisions = []
    pre_checked = 0
    for f in exp["files"]:
        k = (f["sampleId"], f["sha256"])
        if k in keys:
            problems.append({"sampleId": f["sampleId"], "problem": "duplicate key"})
        keys.add(k)
        if f["decision"] not in DECISIONS:
            problems.append({"sampleId": f["sampleId"], "problem": "unknown decision %r" % f["decision"]})
        checks = {"manifest": None, "servedFile": None, "siteSums": None, "storeFile": "n/a (not rendered in 07-C)"}
        m = by_id.get(f["sampleId"])
        if m is None:
            problems.append({"sampleId": f["sampleId"], "problem": "not in package manifest"})
        else:
            checks["manifest"] = m["sha256"] == f["sha256"]
        src = src_of.get(k)
        if src is None:
            checks["servedFile"] = False
        else:
            p = pkg / "site" / src
            checks["servedFile"] = p.exists() and h(p.read_bytes()) == f["sha256"]
            checks["siteSums"] = sums.get(src) == f["sha256"]
        store = pkg / "store/audio" / (f["sha256"] + ".wav")
        if store.exists():
            checks["storeFile"] = h(store.read_bytes()) == f["sha256"]
        for c, v in checks.items():
            if v is False:
                problems.append({"sampleId": f["sampleId"], "problem": c + " sha256 differs or missing"})
        # every decision the page pre-loaded must be the carried ledger row of the same bytes
        for p in f.get("preDecisions", []):
            imp = next((v for kk, v in PRE_PHASE.items() if p["from"].startswith(kk)), None)
            row = carried.get((imp, p["sampleId"], f["sha256"]))
            pre_checked += 1
            if row is None or row["decision"] != p["decision"] or row["comment"] != p["comment"]:
                problems.append({"sampleId": f["sampleId"], "problem": "pre-loaded decision differs from the ledger",
                                 "pre": p})
        if f["decision"] is None and not f["comment"]:
            continue
        r = real.get(f["sha256"]) if f["role"] == "real" else None
        decisions.append({"import": IMPORT_ID, "phase": "07-C", "itemId": f["itemId"], "sampleId": f["sampleId"],
                          "role": f["role"], "sha256": f["sha256"], "decision": f["decision"], "comment": f["comment"],
                          "plays": f["plays"], "fullPlays": f["fullPlays"], "updatedAt": f["updatedAt"],
                          "scope": interpretation(f, real), "hashChecks": checks,
                          **({"realSound": {k: r.get(k) for k in ("dir", "sound", "originalSha256", "masterSha256",
                                                                   "license", "licenseUrl", "author", "sourcePage",
                                                                   "attribution")},
                              "nature": "genuine animal recording (not a human imitation, not synthetic)"} if r else {}),
                          "earlier": f.get("preDecisions", [])})
        if f["role"] == "real" and r is None:
            problems.append({"sampleId": f["sampleId"], "problem": "real sound without a licence record"})
    formats = decode_formats(exp, pkg, page, problems)
    counts = {}
    for d in decisions:
        counts[d["decision"] or "comment only"] = counts.get(d["decision"] or "comment only", 0) + 1
    imp = {"id": IMPORT_ID, "source": str(exp_path), "exportSha256": exp_sha, "exportBytes": len(raw),
           "schema": exp["schema"], "pageBuild": exp["pageBuild"], "packageBuild": man["build"],
           "packageGitCommit": man["gitCommit"], "exportedAt": exp["exportedAt"], "listener": exp["listener"],
           "role": exp["role"], "device": exp["device"], "filesInExport": len(exp["files"]),
           "preDecisionsChecked": pre_checked, "decisionsRecorded": len(decisions), "counts": counts,
           "cards": exp.get("cards", {}), "hashMismatches": problems}
    return {
        "schema": SCHEMA,
        "rule": base["rule"] + " 07-C real-sound decisions apply to the normalized delivery file heard; the untouched "
                "original and the master are linked by sha256 in the licence record, and a free licence is never a "
                "rights clearance (G4).",
        "imports": base["imports"] + [imp],
        "ownerRuleDecisions": base["ownerRuleDecisions"] + [
            {"id": "OWN-2026-12-09-PLUS-DE-ACCEPTED",
             "text": "I-PS-POS-OQLF-07c (« il y a plus de bananes », [plys]) accepté (export 07-C du 2026-12-09).",
             "pipeline": "rule PLUS-DE-QUANTITY kept for the affirmative quantity context; registry "
                         "config/pronunciation-rules.json; « plus » stays context-dependent"},
            {"id": "OWN-2026-12-09-REAL-ANIMALS",
             "text": "Sons d'animaux réels acceptés : chat-c3, poule-c1, poussin-c1, coq-c2 ; refusés : chat-c1, chat-c2, "
                     "poule-c2, poule-c3, coq-c1 (export 07-C).",
             "pipeline": "config/real-sounds.json (accepted clips by sha256); docs/v2-phase07d/audio/SOURCES-AND-LICENSES-07D.md"},
            {"id": "OWN-2026-12-09-FORMAT-ROUND2",
             "text": "Deuxième comparaison à l'aveugle : « aucune différence » sur les 3 paires (casque).",
             "pipeline": "DELIVERY-EVALUATION stays provisional: no format adopted"}],
        "decisions": base["decisions"] + decisions,
        "formatBlindTest": base.get("formatBlindTest"),
        "formatBlindTestRound2": formats,
    }


def decode_formats(exp, pkg, page, problems):
    key = json.loads((pkg / "format-eval/blind-key-07c.json").read_text(encoding="utf-8"))["key"]
    served = {f["id"]: {v["label"]: v["sha256"] for v in f["versions"]} for f in page["formats"]}
    rows = []
    for fid, ans in sorted(exp.get("formats", {}).items()):
        item = fid[len("FMT2-"):]
        k = key.get(item)
        if k is None:
            problems.append({"format": fid, "problem": "no key"})
            continue
        for lab, v in k.items():
            if served.get(fid, {}).get(lab) != v["playedFileSha256"]:
                problems.append({"format": fid, "problem": "key %s does not match the served blind file" % lab})
        pref = ans.get("preferred")
        rows.append({"id": fid, "item": item, "difference": ans.get("difference"), "preferredLabel": pref,
                     "preferredVariant": k[pref]["variant"] if pref in k else ("no preference" if pref == "egal" else pref),
                     "mapping": {lab: k[lab]["variant"] for lab in sorted(k)}, "comment": ans.get("comment", ""),
                     "updatedAt": ans.get("updatedAt"),
                     "reading": "no difference heard; the « preferred » label is recorded as given but carries no "
                                "weight when the listener heard no difference" if ans.get("difference") == "aucune" else ""})
    return {"source": "phase07c/audio/format-eval/blind-key-07c.json (not served; revealed after the export)",
            "listener": exp["listener"], "device": exp["device"], "rows": rows}


def write(ledger, out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "decisions-ledger.json").write_text(json.dumps(ledger, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    imp = ledger["imports"][-1]
    md = ["<!-- Generated by tools/audio-prep/teka_audio/ledger_d.py; do not edit by hand. -->",
          "# Owner listening decisions ledger (07-A + 07-B + 07-B.1 + 07-C)", "", ledger["rule"], "",
          "| Import | Export sha256 | Page build | Listener / role / device | Rows recorded | Hash mismatches |",
          "|---|---|---|---|---:|---:|"]
    for i in ledger["imports"]:
        n = sum(1 for d in ledger["decisions"] if d["import"] == i["id"])
        md.append("| %s | `%s` | `%s` | %s / %s / %s | %d | %d |" % (i["id"], i["exportSha256"], i["pageBuild"], i["listener"],
                                                                 i["role"], i["device"], n, len(i["hashMismatches"])))
    md += ["", "07-C import: %d files in the export, %d pre-loaded earlier decisions re-checked against the ledger, %d "
           "decided or commented; counts %s. Each sha256 checked against the 07-C package manifest, the served file, "
           "SITE-SHA256SUMS and (07-C renders) the store." % (imp["filesInExport"], imp["preDecisionsChecked"],
                                                             imp["decisionsRecorded"],
                                                             json.dumps(imp["counts"], ensure_ascii=False)),
           "", "## 07-C per-file decisions (2026-12-09T06:21Z export)", "",
           "| Item | Sample (role) | sha256 | Decision | Comment (verbatim) | Licence / source | Hash check |",
           "|---|---|---|---|---|---|---|"]
    for d in ledger["decisions"]:
        if d["import"] != IMPORT_ID:
            continue
        ok = all(v is not False for v in d["hashChecks"].values())
        rs = d.get("realSound")
        lic = ("real recording; %s; %s; original `%s…`" % (rs["license"], rs["author"], rs["originalSha256"][:12])) if rs else ""
        md.append("| %s | `%s` (%s) | `%s…` | %s | %s | %s | %s |" % (
            d["itemId"], d["sampleId"], d["role"], d["sha256"][:16], d["decision"] or "—",
            ("« %s »" % d["comment"]) if d["comment"] else "", lic, "ok" if ok else "**MISMATCH**"))
    md += ["", "Scope of every row: listening judgment of that exact file; not a pedagogical validation, not a "
           "publication approval; rights (G4) open for real sounds.",
           "", "## Blind format comparison, round 2 (07-C section Z), decoded after the export", "",
           "Listener %s, device « %s ». Each version was a WAV decoded back from the rendition. One listener, one device, "
           "once: not a conclusion; no format is adopted." % (ledger["formatBlindTestRound2"]["listener"],
                                                              ledger["formatBlindTestRound2"]["device"]), "",
           "| Item | X / Y / Z (hidden) | Difference heard | « Preferred » as entered | = variant |", "|---|---|---|---|---|"]
    for r in ledger["formatBlindTestRound2"]["rows"]:
        md.append("| %s | %s | %s | %s | %s |" % (r["item"], " / ".join("%s=%s" % (k, v) for k, v in r["mapping"].items()),
                                                  r["difference"], r["preferredLabel"],
                                                  FORMAT_VARIANT_FR.get(r["preferredVariant"], r["preferredVariant"])))
    md += ["", "With « aucune » difference on all three pairs the « preferred » X is recorded as entered but read as no "
           "preference (X was a different codec in each pair: WAV, Opus 48k, WAV).", "", "## Owner rule decisions", ""]
    for r in ledger["ownerRuleDecisions"]:
        md.append("- **%s**: %s — pipeline: %s" % (r["id"], r["text"], r["pipeline"]))
    md += ["", "07-A, 07-B and 07-B.1 rows are carried unchanged from `docs/v2-phase07c/audio/decisions-ledger.json`.", ""]
    (out / "DECISIONS-LEDGER.md").write_text("\n".join(md), encoding="utf-8")
    return imp


def decisions_by_sha(ledger):
    """sha256 -> list of earlier decisions (for pre-loading a page). Never keyed by sampleId alone."""
    label = {"07A-2026-12-08": "07-A", "07B-2026-12-08": "07-B", "07B1-2026-12-08": "07-B.1", IMPORT_ID: "07-C"}
    out = {}
    for d in ledger["decisions"]:
        if "sha256" not in d or not (d.get("decision") or d.get("comment")):
            continue
        out.setdefault(d["sha256"], []).append({"from": "%s (%s)" % (label.get(d["import"], d["import"]), d["import"]),
                                                "sampleId": d.get("sampleId"), "decision": d.get("decision"),
                                                "comment": d.get("comment", ""), "at": d.get("updatedAt")})
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--ev", default=os.environ.get("TEKA_EVIDENCE_ROOT",
                                                  "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence"))
    a = ap.parse_args()
    imp = write(build(a.repo, a.ev), a.out)
    print("07-C import: rows", imp["decisionsRecorded"], "counts", imp["counts"], "preChecked", imp["preDecisionsChecked"],
          "mismatches", len(imp["hashMismatches"]), imp["hashMismatches"])
