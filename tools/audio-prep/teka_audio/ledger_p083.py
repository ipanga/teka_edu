"""Owner listening-decisions ledger, Phase 08.3: ledger /4 (docs/v2-phase08.2/audio) carried verbatim + the owner's
08.2 « comparaison » export of 2026-12-10T12:04:48Z. Standard library only (host).

    python3 -I tools/audio-prep/teka_audio/ledger_p083.py --repo <worktree> --out <docs/v2-phase08.3/audio> [--ev <EV>]

Sources, all read-only:
  * docs/v2-phase08.2/audio/decisions-ledger.json                 (ledger /4; carried verbatim, never edited)
  * <EV>/phase083/owner-export/teka-verif-082-…json               (copy of the owner's file; sha256 pinned below)
  * <EV>/phase082/verifier/site/data-082.js, SITE-082-SHA256SUMS, site/qa-audio-082/*   (what the page served)
  * <EV>/phase082/verifier/site-082-manifest.json                 (source path of every served file)
  * <EV>/phase082/challenge/challenge-manifest.json + audio/       (provenance of the 46 « candidat » test renders)
  * <EV>/phase08/audioqa/batch/results.json                         (original files: stored media path per item)

Every decision is keyed by (ref, sha256) and applies to those exact bytes only. In this export the « candidat » files are
08.2 comparison TEST renders (challenge set, notForProduction): an « accepter » is a listening judgment of a test file, it
makes no production media by itself (see adoption: teka_audio.adoption_p083). An original « refuser » given inside an A/B
comparison is recorded as a preference against that file in that pair, not as a « plus » defect label.
"""
import argparse
from collections import Counter
from hashlib import sha256
import json
import os
from pathlib import Path

EXPORT_NAME = "teka-verif-082-003c3bb8c3d1f432-2026-12-10T12-04-48-395Z.json"
EXPORT_SHA = "0823dbc067ff5cf11e9d7a833f82f7305148c6b81a7f9fa5d3d0429330c026ff"
PAGE_BUILD = "003c3bb8c3d1f432"
DECISION_SCHEMA = "teka-v2-listening-082-decisions/1"
SCHEMA = "teka-v2-owner-listening-ledger/5"
BASE_SCHEMA = "teka-v2-owner-listening-ledger/4"
IMPORT_ID = "082-comparaison-2026-12-10"
DECISIONS = {"accepter", "refuser", "a_regenerer", None, ""}
SCOPE_CANDIDATE = ("Listening judgment of this exact TEST render (sha256) of the 08.2 comparison page (challenge set, "
                   "notForProduction). It is not a production media and not a publication approval; it applies to a "
                   "production version only if these exact bytes are adopted byte-identical (adoption table), never to "
                   "a regenerated or re-encoded file.")
SCOPE_ORIGINAL = ("Listening judgment of this exact original file (sha256) given inside an A/B comparison with a test "
                  "render: a preference against / for this file in that pair, not necessarily a « plus » defect label; "
                  "not a pedagogical validation, not a publication approval; never transfers to another file.")


def h(b):
    return sha256(b).hexdigest()


def hfile(p):
    p = Path(p)
    return h(p.read_bytes()) if p.is_file() else None


def load_page(v):
    txt = (v / "site/data-082.js").read_text(encoding="utf-8")
    return json.loads(txt[txt.index("=") + 1:].strip().rstrip(";"))


def build(repo, ev):
    repo, ev = Path(repo), Path(ev)
    base = json.loads((repo / "docs/v2-phase08.2/audio/decisions-ledger.json").read_text(encoding="utf-8"))
    if base["schema"] != BASE_SCHEMA:
        raise SystemExit("base ledger schema %s" % base["schema"])
    src = ev / "phase083/owner-export" / EXPORT_NAME
    raw = src.read_bytes()
    if h(raw) != EXPORT_SHA:
        raise SystemExit("export sha256 mismatch: %s" % h(raw))
    exp = json.loads(raw)
    v = ev / "phase082/verifier"
    page = load_page(v)
    man = json.loads((v / "site-082-manifest.json").read_text(encoding="utf-8"))
    source_of = {x["sha256"]: x["source"] for x in man["audioCopied"].values()}
    sums = {}
    for line in (v / "SITE-082-SHA256SUMS").read_text().splitlines():
        d, name = line.split("  ", 1)
        sums[name] = d
    ch = json.loads((ev / "phase082/challenge/challenge-manifest.json").read_text(encoding="utf-8"))
    renders = {r["sha256"]: r for r in ch["renders"]}
    results = {x["id"]: x for x in json.loads((ev / "phase08/audioqa/batch/results.json").read_text(encoding="utf-8"))["items"]}
    pair = {r["sha256"]: r["original"] for r in page["challengeRows"]}
    problems = []
    if exp["schema"] != DECISION_SCHEMA:
        problems.append({"problem": "schema %s" % exp["schema"]})
    if exp["pageBuild"] != PAGE_BUILD or page.get("build") != PAGE_BUILD:
        problems.append({"problem": "page build export %s / page %s" % (exp["pageBuild"], page.get("build"))})
    if exp.get("resultsSha256") != page.get("resultsSha256"):
        problems.append({"problem": "resultsSha256 export %s / page %s" % (exp.get("resultsSha256"), page.get("resultsSha256"))})
    rows, keys, undecided = [], Counter(), []
    for f in exp["files"]:
        k = (f["ref"], f["sha256"])
        keys[k] += 1
        if f["decision"] not in DECISIONS:
            problems.append({"ref": f["ref"], "problem": "unknown decision %r" % f["decision"]})
        e = page["files"].get(f["sha256"])
        checks = {"pageData": bool(e) and e["ref"] == f["ref"] and e["kind"] == ("original" if f["kind"] == "original"
                                                                                  else e["kind"]),
                  "servedFile": None, "siteSums": None, "storedMedia": None, "provenance": None}
        stored_at, prov = None, None
        if e:
            checks["servedFile"] = hfile(v / "site" / e["src"]) == f["sha256"]
            checks["siteSums"] = sums.get(e["src"]) == f["sha256"]
        if f["kind"] == "candidat":
            r = renders.get(f["sha256"])
            stored_at = str(ev / "phase082/challenge" / r["file"]) if r else None
            checks["storedMedia"] = bool(r) and hfile(stored_at) == f["sha256"] and source_of.get(f["sha256"]) == stored_at
            checks["provenance"] = bool(r) and r["renderId"] == f["ref"]
            if r:
                prov = {"manifest": str(ev / "phase082/challenge/challenge-manifest.json"), "renderId": r["renderId"],
                        "textId": r["textId"], "split": r["split"], "forcedForm": r["forcedForm"],
                        "notForProduction": ch["notForProduction"], "pairedOriginalSha256": pair.get(f["sha256"])}
        else:
            r = results.get(f["ref"])
            if r and r["sha256"] == f["sha256"]:
                stored_at = r["file"]
                checks["storedMedia"] = hfile(stored_at) == f["sha256"]
            else:
                stored_at = source_of.get(f["sha256"])
                checks["storedMedia"] = bool(stored_at) and hfile(stored_at) == f["sha256"]
            checks["provenance"] = bool(r)
        for c, val in checks.items():
            if val is False:
                problems.append({"ref": f["ref"], "sha256": f["sha256"], "problem": c + " differs or missing"})
        if not (f["decision"] or f["comment"]):
            undecided.append({"ref": f["ref"], "sha256": f["sha256"], "kind": f["kind"],
                              "earlier": f.get("preDecisions", [])})
            continue
        rows.append({"import": IMPORT_ID, "phase": "08.2-comparaison", "itemId": f["ref"], "where": f["ref"],
                     "pageLabel": f["kind"], "sha256": f["sha256"],
                     "fileKind": "test_render" if f["kind"] == "candidat" else "original",
                     "candidateRef": None, "testRender": prov, "autoStatusShown": f["autoStatus"],
                     "decision": f["decision"] or None, "comment": f["comment"], "plays": f["plays"],
                     "passagePlays": f["passagePlays"], "updatedAt": f["updatedAt"], "storedAt": stored_at,
                     "hashChecks": checks, "earlier": f.get("preDecisions", []), "askedAgain": f.get("askedAgain"),
                     "plusShown": f.get("plus"),
                     "scope": SCOPE_CANDIDATE if f["kind"] == "candidat" else SCOPE_ORIGINAL})
    for k, n in keys.items():
        if n > 1:
            problems.append({"ref": k[0], "sha256": k[1], "problem": "duplicate (ref, sha256) in export"})
    # the same bytes decided in an earlier import: list both, never merge
    earlier = {}
    for d in base["decisions"]:
        if d.get("sha256"):
            earlier.setdefault(d["sha256"], []).append({"import": d.get("import"), "decision": d.get("decision")})
    seen_before = {r["sha256"]: earlier[r["sha256"]] for r in rows if r["sha256"] in earlier}
    imp = {"id": IMPORT_ID, "source": str(src), "exportSha256": EXPORT_SHA, "exportBytes": len(raw),
           "schema": exp["schema"], "page": exp["page"], "pageBuild": exp["pageBuild"],
           "resultsSha256": exp.get("resultsSha256"), "exportedAt": exp["exportedAt"], "listener": exp["listener"],
           "role": exp["role"], "device": exp["device"], "notice": exp.get("notice"),
           "filesInExport": len(exp["files"]), "decisionsRecorded": len(rows),
           "counts": dict(Counter("%s:%s" % (r["fileKind"], r["decision"]) for r in rows)),
           "undecided": undecided, "sameBytesDecidedInEarlierImport": seen_before, "hashMismatches": problems}
    return {
        "schema": SCHEMA,
        "rule": base["rule"] + " 08.2 comparaison export: « candidat » files are TEST renders (notForProduction); "
                "their decisions apply to those bytes only and reach a production version only through byte-identical "
                "adoption; an original refused inside an A/B comparison is a preference against that file.",
        "imports": base["imports"] + [imp],
        "ownerRuleDecisions": base["ownerRuleDecisions"] + [
            {"id": "OWN-2026-12-10-PLUS-082C",
             "text": "Comments on MED2-PILOT-VOICE-GS-COMPARE-2-RETRY-at-1__ply (refuser) and "
                     "MED2-P04-VOICE-PS-0911-A1-INTRO-at-1__ply (à régénérer): « plus » must be [ply] with a silent s "
                     "in these contexts (comparative before a consonant « le plus petit »; negation « ne bouge plus »).",
             "pipeline": "Agrees with plus-policy (PLUS-C / PLUS-NEG = [ply]); the bare [ply] test renders carried "
                         "the siwis [s]-like hiss. No rule change (docs/v2-phase08.3/drafts/SPEECH-STREAM.md §2)."}],
        "decisions": base["decisions"] + rows,
        "formatBlindTest": base.get("formatBlindTest"),
        "formatBlindTestRound2": base.get("formatBlindTestRound2"),
    }


def write(ledger, out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "decisions-ledger.json").write_text(json.dumps(ledger, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    imp = ledger["imports"][-1]
    md = ["<!-- Generated by tools/audio-prep/teka_audio/ledger_p083.py; do not edit by hand. -->",
          "# Owner listening decisions ledger /5 (07-A … 08 carried + 08.2 comparaison export)", "", ledger["rule"], "",
          "| Import | Export sha256 | Page build | Listener / role / device | Rows | Hash problems |", "|---|---|---|---|---:|---:|"]
    for i in ledger["imports"]:
        n = sum(1 for d in ledger["decisions"] if d["import"] == i["id"])
        md.append("| %s | `%s` | `%s` | %s / %s / %s | %d | %d |" % (i["id"], i["exportSha256"], i["pageBuild"], i["listener"],
                                                                 i["role"], i["device"], n, len(i["hashMismatches"])))
    md += ["", "08.2 comparaison import: %d files in the export, %d decided or commented, %d shown without a new decision "
           "(already decided in 08). Rows by kind:decision: %s." % (imp["filesInExport"], imp["decisionsRecorded"],
                                                                  len(imp["undecided"]),
                                                                  json.dumps(imp["counts"], ensure_ascii=False)), "",
           "## 08.2 comparaison per-file decisions", "",
           "| Ref | Kind | Forced form | sha256 | Decision | Comment (verbatim) | Checks |", "|---|---|---|---|---|---|---|"]
    for d in ledger["decisions"]:
        if d["import"] != IMPORT_ID:
            continue
        ok = all(v is not False for v in d["hashChecks"].values())
        md.append("| %s | %s | %s | `%s…` | %s | %s | %s |" % (
            d["itemId"], d["fileKind"], (d["testRender"] or {}).get("forcedForm", "—"), d["sha256"][:16],
            d["decision"] or "—", ("« %s »" % d["comment"].strip()) if d["comment"] else "", "ok" if ok else "**MISMATCH**"))
    md += ["", "Scope: test renders — " + SCOPE_CANDIDATE, "", "Originals — " + SCOPE_ORIGINAL, ""]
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
    print("082c import: rows", imp["decisionsRecorded"], "counts", imp["counts"], "undecided", len(imp["undecided"]),
          "seenBefore", len(imp["sameBytesDecidedInEarlierImport"]), "problems", len(imp["hashMismatches"]),
          imp["hashMismatches"][:5])
