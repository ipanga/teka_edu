"""Owner listening-decisions ledger, Phase 08.2: the carried ledger (07-A, 07-B, 07-B.1, 07-C; docs/v2-phase07d/audio)
+ the owner's Phase 08 « contrôle » export of 2026-12-10T07:12:38Z. Standard library only (host or toolbox container).

    python3 -I tools/audio-prep/teka_audio/ledger_p082.py --repo <worktree> --out <docs/v2-phase08.2/audio> [--ev <EV>]

Sources, all read-only:
  * docs/v2-phase07d/audio/decisions-ledger.json            (latest ledger; carried verbatim, never edited)
  * <EV>/phase082/owner-export/teka-controle-08-…json        (copy of the owner's file; sha256 pinned below)
  * <EV>/phase08/audioqa/site/data-08.js, SITE-SHA256SUMS, site/qa-audio/*   (what the page served)
  * <EV>/phase08/audioqa/batch/results.json                  (original files: media-store path per item)
  * <EV>/phase08/audioqa/{corrections,liaison-forbidden}/store/audio/*       (correction candidates)

Every decision is keyed by (itemId, sha256). The page label (« corrige#<attempt> ») is NOT a unique key: Phase 08
correction attempts shared one id@version (review finding m5), so two different files can carry the same label; the
ledger records the label as given and resolves it by sha256 only. Each sha256 is checked against the page data, the
served bytes, SITE-SHA256SUMS and the stored media (media store or correction store). Mismatches are listed, never
fixed. A decision applies to that exact file only; it never transfers to other bytes (an acceptance never transfers to a
modified or regenerated file).
"""
import argparse
from collections import Counter
from hashlib import sha256
import json
import os
from pathlib import Path

EXPORT_NAME = "teka-controle-08-2c0955fa8f60c0b5-2026-12-10T07-12-38-033Z.json"
EXPORT_SHA = "a62edbfbd07e7ad9ecdb7f4589c7ebe206a52a8b31bb584d5e25bf1bf478ab32"
PAGE_BUILD = "2c0955fa8f60c0b5"
DECISION_SCHEMA = "teka-v2-listening-08-decisions/1"
SCHEMA = "teka-v2-owner-listening-ledger/4"
IMPORT_ID = "08-2026-12-10"
DECISIONS = {"accepter", "refuser", "a_regenerer", None, ""}


def h(b):
    return sha256(b).hexdigest()


def hfile(p):
    p = Path(p)
    return h(p.read_bytes()) if p.is_file() else None


def build(repo, ev):
    repo, ev = Path(repo), Path(ev)
    base = json.loads((repo / "docs/v2-phase07d/audio/decisions-ledger.json").read_text(encoding="utf-8"))
    raw = (ev / "phase082/owner-export" / EXPORT_NAME).read_bytes()
    if h(raw) != EXPORT_SHA:
        raise SystemExit("08 export sha256 mismatch: %s" % h(raw))
    exp = json.loads(raw)
    qa = ev / "phase08/audioqa"
    page_txt = (qa / "site/data-08.js").read_text(encoding="utf-8")
    page = json.loads(page_txt[page_txt.index("=") + 1:].strip().rstrip(";"))
    results = {x["id"]: x for x in json.loads((qa / "batch/results.json").read_text(encoding="utf-8"))["items"]}
    sums = {}
    for line in (qa / "SITE-SHA256SUMS").read_text().splitlines():
        d, name = line.split("  ", 1)
        sums[name] = d
    problems = []
    if exp["schema"] != DECISION_SCHEMA:
        problems.append({"problem": "schema %s" % exp["schema"]})
    if exp["pageBuild"] != PAGE_BUILD or page.get("build") != PAGE_BUILD:
        problems.append({"problem": "page build export %s / page %s" % (exp["pageBuild"], page.get("build"))})
    if exp.get("resultsSha256") != page.get("resultsSha256"):
        problems.append({"problem": "resultsSha256 export %s / page %s" % (exp.get("resultsSha256"), page.get("resultsSha256"))})
    served = {}  # (itemId, sha) -> (src, label kind, attempt, newRef)
    for it in page["items"]:
        served[(it["id"], it["sha256"])] = {"src": it["src"], "kind": "original", "newRef": None, "attempt": None}
        for c in it.get("corrected", []):
            served[(it["id"], c["sha256"])] = {"src": c["src"], "kind": "candidate", "newRef": c["newRef"],
                                               "attempt": c["attempt"], "autoStatus": c["status"]}
    stores = [qa / "corrections/store/audio", qa / "liaison-forbidden/store/audio"]
    rows, keys, by_sha = [], Counter(), {}
    for f in exp["files"]:
        k = (f["itemId"], f["sha256"])
        keys[k] += 1
        if f["decision"] not in DECISIONS:
            problems.append({"where": f["where"], "problem": "unknown decision %r" % f["decision"]})
        s = served.get(k)
        checks = {"pageData": s is not None, "servedFile": None, "siteSums": None, "storedMedia": None}
        label = f["where"].split(":", 1)[1] if ":" in f["where"] else ""
        if s:
            p = qa / "site" / s["src"]
            checks["servedFile"] = hfile(p) == f["sha256"]
            checks["siteSums"] = sums.get(s["src"]) == f["sha256"]
            if s["kind"] == "original":
                r = results.get(f["itemId"])
                checks["storedMedia"] = bool(r) and r["sha256"] == f["sha256"] and hfile(r["file"]) == f["sha256"]
                stored_at = r["file"] if r else None
                if label != "original":
                    problems.append({"where": f["where"], "problem": "label %r on an original file" % label})
            else:
                hit = [st / (f["sha256"] + ".wav") for st in stores if (st / (f["sha256"] + ".wav")).is_file()]
                checks["storedMedia"] = bool(hit) and hfile(hit[0]) == f["sha256"]
                stored_at = str(hit[0]) if hit else None
                if label != "corrige#%s" % s["attempt"]:
                    problems.append({"where": f["where"], "problem": "label %r but served attempt %s" % (label, s["attempt"])})
        else:
            stored_at = None
        for c, v in checks.items():
            if v is False:
                problems.append({"where": f["where"], "sha256": f["sha256"], "problem": c + " sha256 differs or missing"})
        if not (f["decision"] or f["comment"]):
            continue
        by_sha.setdefault(f["sha256"], []).append(f["where"])
        rows.append({"import": IMPORT_ID, "phase": "08", "itemId": f["itemId"], "where": f["where"], "pageLabel": label,
                     "sha256": f["sha256"], "fileKind": s["kind"] if s else None,
                     "candidateRef": s.get("newRef") if s else None, "candidateAttempt": s.get("attempt") if s else None,
                     "autoStatusShown": f["autoStatus"], "sampled": f["sampled"], "decision": f["decision"] or None,
                     "comment": f["comment"], "plays": f["plays"], "passagePlays": f["passagePlays"],
                     "updatedAt": f["updatedAt"], "storedAt": stored_at, "hashChecks": checks,
                     "earlier": f.get("preDecisions", []),
                     "scope": "Listening judgment of this exact file (sha256) only; not a pedagogical validation, not a "
                              "publication approval; never transfers to another or a regenerated file."})
    for k, n in keys.items():
        if n > 1:
            problems.append({"itemId": k[0], "sha256": k[1], "problem": "duplicate (itemId, sha256) in export"})
    dup_files = {s: w for s, w in by_sha.items() if len(w) > 1}
    counts = Counter(r["decision"] or "comment only" for r in rows)
    unique_files = Counter()
    seen = {}
    for r in rows:
        seen.setdefault((r["sha256"], r["decision"]), r)
    for (_, d) in seen:
        unique_files[d or "comment only"] += 1
    labels = Counter((r["itemId"], r["pageLabel"]) for r in rows)
    ambiguous = [{"itemId": i, "pageLabel": l, "sha256": [r["sha256"] for r in rows if (r["itemId"], r["pageLabel"]) == (i, l)]}
                 for (i, l), n in labels.items() if n > 1]
    imp = {"id": IMPORT_ID, "source": str(ev / "phase082/owner-export" / EXPORT_NAME), "exportSha256": EXPORT_SHA,
           "exportBytes": len(raw), "schema": exp["schema"], "pageBuild": exp["pageBuild"],
           "build07d1": exp.get("build07d1"), "resultsSha256": exp.get("resultsSha256"), "exportedAt": exp["exportedAt"],
           "listener": exp["listener"], "role": exp["role"], "device": exp["device"], "notice": exp.get("notice"),
           "filesInExport": len(exp["files"]), "decisionsRecorded": len(rows), "counts": dict(counts),
           "countsByUniqueFile": dict(unique_files),
           "sameFileDecidedTwice": dup_files,
           "ambiguousPageLabels": ambiguous,
           "hashMismatches": problems}
    return {
        "schema": SCHEMA,
        "rule": base["rule"] + " Phase 08 decisions are keyed by (itemId, sha256); the page label « corrige#n » is the "
                "attempt number and is not unique (two versions shared attempt numbers).",
        "imports": base["imports"] + [imp],
        "ownerRuleDecisions": base["ownerRuleDecisions"] + [
            {"id": "OWN-2026-12-10-PLUS-08",
             "text": "20 comments « Dans ce context(e) « plus » se prononce « plys » / « ply » » on « plus » sentences "
                     "(export 08). Per sentence; they are authoritative for those sentences.",
             "pipeline": "config/plus-owner-statements.json (regression fixtures), config/plus-policy.json, rules "
                         "teka-rules/2026.12.10-p082.1 (PLUS-DAVANTAGE-V new; PLUS-LOCUTION-VAR [plys])"}],
        "decisions": base["decisions"] + rows,
        "formatBlindTest": base.get("formatBlindTest"),
        "formatBlindTestRound2": base.get("formatBlindTestRound2"),
    }


def write(ledger, out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "decisions-ledger.json").write_text(json.dumps(ledger, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    imp = ledger["imports"][-1]
    md = ["<!-- Generated by tools/audio-prep/teka_audio/ledger_p082.py; do not edit by hand. -->",
          "# Owner listening decisions ledger (07-A … 07-C carried + Phase 08 contrôle export)", "", ledger["rule"], "",
          "| Import | Export sha256 | Page build | Listener / role / device | Rows | Hash problems |", "|---|---|---|---|---:|---:|"]
    for i in ledger["imports"]:
        n = sum(1 for d in ledger["decisions"] if d["import"] == i["id"])
        md.append("| %s | `%s` | `%s` | %s / %s / %s | %d | %d |" % (i["id"], i["exportSha256"], i["pageBuild"], i["listener"],
                                                                 i["role"], i["device"], n, len(i["hashMismatches"])))
    md += ["", "Phase 08 import: %d files in the export, %d decided or commented. Rows: %s. By unique file: %s." % (
        imp["filesInExport"], imp["decisionsRecorded"], json.dumps(imp["counts"], ensure_ascii=False),
        json.dumps(imp["countsByUniqueFile"], ensure_ascii=False)), "",
        "Same file (sha256) decided in two rows: %s" % (json.dumps(imp["sameFileDecidedTwice"], ensure_ascii=False) or "none"), "",
        "Page labels used for two different files: %s" % (json.dumps(imp["ambiguousPageLabels"], ensure_ascii=False) or "none"),
        "", "## Phase 08 per-file decisions", "",
        "| Item | Label | Candidate | sha256 | Decision | Comment (verbatim) | Checks |", "|---|---|---|---|---|---|---|"]
    for d in ledger["decisions"]:
        if d["import"] != IMPORT_ID:
            continue
        ok = all(v is not False for v in d["hashChecks"].values())
        md.append("| %s | %s | %s | `%s…` | %s | %s | %s |" % (
            d["itemId"], d["pageLabel"], ("%s a%s" % (d["candidateRef"], d["candidateAttempt"])) if d["candidateRef"] else "—",
            d["sha256"][:16], d["decision"] or "—", ("« %s »" % d["comment"].strip()) if d["comment"] else "",
            "ok" if ok else "**MISMATCH**"))
    md += ["", "Scope of every row: listening judgment of that exact file; not a pedagogical validation, not a publication "
           "approval. Earlier ledger rows are carried unchanged from `docs/v2-phase07d/audio/decisions-ledger.json`.", ""]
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
    print("08 import: rows", imp["decisionsRecorded"], "counts", imp["counts"], "unique", imp["countsByUniqueFile"],
          "dupFiles", imp["sameFileDecidedTwice"], "ambiguous", len(imp["ambiguousPageLabels"]),
          "problems", len(imp["hashMismatches"]), imp["hashMismatches"][:5])
