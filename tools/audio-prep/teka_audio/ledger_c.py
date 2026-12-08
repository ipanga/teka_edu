"""Owner listening-decisions ledger, Phase 07-C: 07-A + 07-B (carried from the 07-B.1 ledger) + the owner's 07-B.1
export of 2026-12-08T16:01:15Z. Standard library only (host or toolbox container).

    python3 -I tools/audio-prep/teka_audio/ledger_c.py --repo <worktree> --out <docs/v2-phase07c/audio> [--ev <evidence root>]

Sources, all read-only:
  * docs/v2-phase07b1/audio/decisions-ledger.json      (07-A + 07-B, already hash-checked; carried verbatim)
  * <EV>/phase07c/owner-input/teka-ecoute-07b1-...json  (07-B.1 export; its own sha256 is pinned below)
  * <EV>/phase07b1/audio/package-manifest.json, SITE-SHA256SUMS, site/audio/*, store/audio/*  (the page the owner heard)
  * <EV>/phase07b1/audio/format-eval/blind-key.json     (hidden X/Y/Z mapping; revealed only now, after the export)

Every 07-B.1 decision is keyed by (sampleId, sha256) and checked against the package manifest, the served bytes and,
when the file was rendered in 07-B.1, the append-only store. Mismatches are listed, never fixed. Comments are verbatim.
A decision applies to that exact file only; it is never transferred to other bytes (a re-render is a new file).
"""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path

EXPORT_NAME = "teka-ecoute-07b1-5cff2886253c34ff-2026-12-08T16-01-15-980Z.json"
EXPORT_SHA = "870806daa661be6744154ff20c1f59be054f0ab1db41e4b236c7c7be9b381eaa"
PAGE_BUILD = "5cff2886253c34ff"
SCHEMA = "teka-v2-owner-listening-ledger/2"
IMPORT_ID = "07B1-2026-12-08"
DECISION_SCHEMA = "teka-v2-listening-07b1-decisions/1"
DECISIONS = {"accepter", "refuser", "a_regenerer", None}

# DSP stand-ins (synthetic, not a voice): an « accepter » is recorded with this scope, by owner decision 07-C (2).
DSP_SAMPLES = {"A-U24-dsp", "A-U25-dsp", "G-S-DIAG-07b1", "G-CH-DSP-07b1", "G-M-DSP-07b1"}
DSP_SCOPE = ("Accepted as a LOCAL EVALUATION PLACEHOLDER only (« placeholder d'évaluation locale », synthetic DSP sound, "
             "not a voice): never production-eligible; an authorized adult recording or a licensed real sound stays "
             "required (owner decision 07-C, 2026-12-08).")
FORMAT_VARIANT_FR = {"wav": "WAV sans perte (original)", "mp3-64k": "MP3 64 kbit/s", "opus-32k-ogg": "Opus 32 kbit/s (Ogg)"}


def h(b):
    return sha256(b).hexdigest()


def interpretation(f):
    sid, dec = f["sampleId"], f["decision"]
    if sid in DSP_SAMPLES and dec == "accepter":
        return DSP_SCOPE
    if sid == "I-PS-POS-OQLF-07b" and dec == "a_regenerer":
        return ("Regenerate this exact sentence (PS 1202-3 bravo, « il y a plus de bananes ») with « plus de » = [plys]. "
                "Scope: this affirmative quantity context only (rule PLUS-DE-QUANTITY, no negation); « plus » is not "
                "generalised (negation, « ne… plus », group-final silent s keep [ply]/[plyː]). New candidate "
                "I-PS-POS-OQLF-07c in the 07-C page (new bytes need a new listening decision).")
    if sid == "I-PS-INTRO-07b1-alt" and dec == "accepter":
        return ("Variant B (colon pauses 240 ms) accepted for this file; variant A refused. DECISIONS.md 07-C (4) asked "
                "for confirmation: this export is the owner's per-file decision; no policy is generalised from it.")
    if sid == "A-U19-orig" and dec == "accepter":
        return "Original kept (consistent with the 07-B « correct » on the same bytes); the 07-B candidate is refused."
    if dec == "accepter":
        return "Listening judgment of this exact file (not a pedagogical validation, not a publication approval)."
    if dec == "refuser":
        return "Refused for this exact file."
    return None


def build(repo, ev):
    repo, ev = Path(repo), Path(ev)
    base = json.loads((repo / "docs/v2-phase07b1/audio/decisions-ledger.json").read_text(encoding="utf-8"))
    exp_path = ev / "phase07c/owner-input" / EXPORT_NAME
    raw = exp_path.read_bytes()
    exp_sha = h(raw)
    if exp_sha != EXPORT_SHA:
        raise SystemExit("07-B.1 export sha256 mismatch: %s" % exp_sha)
    exp = json.loads(raw)
    pkg = ev / "phase07b1/audio"
    man = json.loads((pkg / "package-manifest.json").read_text(encoding="utf-8"))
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
    keys = set()
    decisions = []
    for f in exp["files"]:
        k = (f["sampleId"], f["sha256"])
        if k in keys:
            problems.append({"sampleId": f["sampleId"], "problem": "duplicate key"})
        keys.add(k)
        if f["decision"] not in DECISIONS:
            problems.append({"sampleId": f["sampleId"], "problem": "unknown decision %r" % f["decision"]})
        checks = {"manifest": None, "servedFile": None, "siteSums": None, "storeFile": "n/a (not rendered in 07-B.1)"}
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
        if f["decision"] is None and not f["comment"]:
            continue  # undecided rows stay in the raw export; only decisions and comments enter the ledger
        decisions.append({"import": IMPORT_ID, "phase": "07-B.1", "itemId": f["itemId"], "sampleId": f["sampleId"],
                          "role": f["role"], "sha256": f["sha256"], "decision": f["decision"], "comment": f["comment"],
                          "plays": f["plays"], "fullPlays": f["fullPlays"], "updatedAt": f["updatedAt"],
                          "scope": interpretation(f), "hashChecks": checks,
                          "earlier": [p for p in f.get("preDecisions", [])]})
    # cross-check: an earlier decision on the same bytes that the page pre-loaded must equal the 07-B ledger row
    led07b = {(d["sampleId"], d["sha256"]): d for d in base["decisions"] if d["import"] == "07B-2026-12-08" and "sampleId" in d}
    for d in decisions:
        for p in d["earlier"]:
            b = led07b.get((p["sampleId"], d["sha256"]))
            if b is None or b["decision"] != p["decision"] or b["comment"] != p["comment"]:
                problems.append({"sampleId": d["sampleId"], "problem": "pre-loaded 07-B decision differs from the ledger"})
    formats = decode_formats(exp, pkg, page, problems)
    counts = {}
    for d in decisions:
        counts[d["decision"] or "comment only"] = counts.get(d["decision"] or "comment only", 0) + 1
    imp = {"id": IMPORT_ID, "source": str(exp_path), "exportSha256": exp_sha, "exportBytes": len(raw),
           "schema": exp["schema"], "pageBuild": exp["pageBuild"], "packageBuild": man["build"],
           "packageGitCommit": man["gitCommit"], "exportedAt": exp["exportedAt"], "listener": exp["listener"],
           "role": exp["role"], "device": exp["device"], "filesInExport": len(exp["files"]),
           "decisionsRecorded": len(decisions), "counts": counts, "cards": exp.get("cards", {}),
           "hashMismatches": problems}
    return {
        "schema": SCHEMA,
        "rule": base["rule"] + " 07-B.1 decisions are « accepter / refuser / à regénérer »; an « accepter » on a DSP "
                "stand-in is a local-evaluation placeholder acceptance only.",
        "imports": base["imports"] + [imp],
        "ownerRuleDecisions": base["ownerRuleDecisions"] + [
            {"id": "OWN-2026-12-08-07C-AUDIO",
             "text": "07-C (DECISIONS.md 2026-12-08): personal voice recordings not mandatory (list + consent template, "
                     "no consent claimed); synthetic sustained /s/ /ʃ/ /m/ = local evaluation placeholders only; animal "
                     "recognition uses genuine animal recordings (CC0 / public domain preferred, no access restriction "
                     "bypassed); delivery format pending blind listening and real devices, lossless masters kept.",
             "pipeline": "docs/v2-phase07c/audio/*; config/real-sounds.json"},
            {"id": "OWN-2026-12-08-PLUS-DE-PS1202",
             "text": "« Le son exact de « plus de » c'est [plys] » (07-B.1 export, on I-PS-POS-OQLF-07b, « à regénérer »).",
             "pipeline": "rule PLUS-DE-QUANTITY confirmed for the affirmative quantity context of PS 1202-3 (« il y a "
                         "plus de bananes »); negation and other contexts unchanged (regression tests in test_p07c.py)"}],
        "decisions": base["decisions"] + decisions,
        "formatBlindTest": formats,
    }


def decode_formats(exp, pkg, page, problems):
    key = json.loads((pkg / "format-eval/blind-key.json").read_text(encoding="utf-8"))["key"]
    served = {f["id"]: {v["label"]: v["sha256"] for v in f["versions"]} for f in page["formats"]}
    rows = []
    for fid, ans in sorted(exp.get("formats", {}).items()):
        item = fid[len("FMT-"):]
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
                     "updatedAt": ans.get("updatedAt")})
    return {"source": "phase07b1/audio/format-eval/blind-key.json (not served; revealed after the export)",
            "listener": exp["listener"], "device": exp["device"], "rows": rows}


def write(ledger, out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "decisions-ledger.json").write_text(json.dumps(ledger, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    imp = ledger["imports"][-1]
    md = ["<!-- Generated by tools/audio-prep/teka_audio/ledger_c.py; do not edit by hand. -->",
          "# Owner listening decisions ledger (07-A + 07-B + 07-B.1)", "", ledger["rule"], "",
          "| Import | Export sha256 | Page build | Listener / role / device | Rows recorded | Hash mismatches |",
          "|---|---|---|---|---:|---:|"]
    for i in ledger["imports"]:
        n = sum(1 for d in ledger["decisions"] if d["import"] == i["id"])
        md.append("| %s | `%s` | `%s` | %s / %s / %s | %d | %d |" % (i["id"], i["exportSha256"], i["pageBuild"], i["listener"],
                                                                 i["role"], i["device"], n, len(i["hashMismatches"])))
    md += ["", "07-B.1 import: %d files in the export, %d decided or commented; counts %s. Each sha256 checked against "
           "the 07-B.1 package manifest, the served file, SITE-SHA256SUMS and (07-B.1 renders) the store; pre-loaded 07-B "
           "decisions checked against the 07-B ledger rows." % (imp["filesInExport"], imp["decisionsRecorded"],
                                                               json.dumps(imp["counts"], ensure_ascii=False)),
           "", "## 07-B.1 per-file decisions (2026-12-08T16:01Z export)", "",
           "| Item | Sample (role) | sha256 | Decision | Comment (verbatim) | Scope / reading | Hash check |",
           "|---|---|---|---|---|---|---|"]
    for d in ledger["decisions"]:
        if d["import"] != IMPORT_ID:
            continue
        ok = all(v is not False for v in d["hashChecks"].values())
        md.append("| %s | `%s` (%s) | `%s…` | %s | %s | %s | %s |" % (
            d["itemId"], d["sampleId"], d["role"], d["sha256"][:16], d["decision"] or "—",
            ("« %s »" % d["comment"]) if d["comment"] else "", d["scope"] or "", "ok" if ok else "**MISMATCH**"))
    md += ["", "## Blind format comparison (section Z), decoded after the export", "",
           "Listener %s, device « %s ». Each version was a WAV decoded back from the rendition, so the file did not reveal "
           "the codec. One listener, one device: not a conclusion." % (ledger["formatBlindTest"]["listener"],
                                                                       ledger["formatBlindTest"]["device"]), "",
           "| Item | X / Y / Z (hidden) | Difference heard | Preferred | = variant |", "|---|---|---|---|---|"]
    for r in ledger["formatBlindTest"]["rows"]:
        md.append("| %s | %s | %s | %s | %s |" % (r["item"], " / ".join("%s=%s" % (k, v) for k, v in r["mapping"].items()),
                                                  r["difference"], r["preferredLabel"],
                                                  FORMAT_VARIANT_FR.get(r["preferredVariant"], r["preferredVariant"])))
    md += ["", "## Owner rule decisions", ""]
    for r in ledger["ownerRuleDecisions"]:
        md.append("- **%s**: %s — pipeline: %s" % (r["id"], r["text"], r["pipeline"]))
    md += ["", "07-A and 07-B rows are carried unchanged from `docs/v2-phase07b1/audio/decisions-ledger.json` (table in "
           "`docs/v2-phase07b1/audio/DECISIONS-LEDGER.md`).", ""]
    (out / "DECISIONS-LEDGER.md").write_text("\n".join(md), encoding="utf-8")
    return imp


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--ev", default=os.environ.get("TEKA_EVIDENCE_ROOT",
                                                  "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence"))
    a = ap.parse_args()
    imp = write(build(a.repo, a.ev), a.out)
    print("07-B.1 import: rows", imp["decisionsRecorded"], "counts", imp["counts"], "mismatches",
          len(imp["hashMismatches"]), imp["hashMismatches"])
