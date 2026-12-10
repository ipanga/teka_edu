#!/usr/bin/env python3
"""Phase 08.3 (speech), host step after `adoption_p083 compare`: C5 (QA) + decision + byte-identical adoption.

    $QA_PY -I adoption_p083_host.py <pinned verifier tools/audio-qa> <adoption dir> <ledger /5 json> [--register]

C5: the TEKA Audio QA decision of the pinned verifier (aeb82d9; read-only copy, PINNED.txt), recomputed from the
verifier's cached evidence for these exact bytes (phase082/verifier/challenge-work: whisper + WavLM evidence +
lingref expectations), unchanged config: not AUTO_FAIL, no critical finding. HUMAN_REVIEW_REQUIRED is allowed here
because the human review exists (the owner listened to these bytes); it is recorded.

Adoption needs: owner « accepter » on this sha256 in ledger /5 (import 082-comparaison) AND C1..C5 all true. With
--register, each adopted sha gets a new version from teka_audio.versions (legacy Phase 08 bindings + every 08.2
registry observed; identical bytes for the same media reuse their version), the bytes are COPIED unchanged into
<adoption>/audio/<sha>.wav (sha re-verified after the copy), a provenance record is written, and adoption.json +
SHA256SUMS are produced. Nothing is re-encoded. Status of every adopted version: owner-accepted listening of these
exact bytes; NOT production_approved (owner gate), NOT published.
"""
import json
import shutil
import sys
from collections import Counter
from hashlib import sha256
from pathlib import Path

EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
from teka_audio.versions import VersionRegistry, load_legacy  # noqa: E402

REGISTRIES = ["phase082/speech/regen/versions.jsonl", "phase082/speech/regen-delta/versions.jsonl",
              "phase082/speech/regen-unresolved/versions.jsonl", "phase082/speech/regen-1103-2/versions.jsonl"]
PROVENANCE_NOTE = "owner-accepted test render, adopted byte-identical"
IMPORT_ID = "082-comparaison-2026-12-10"


def qa_decisions(qa):
    sys.path.insert(0, str(qa))
    from teka_audio_qa.evaluate import iter_decisions
    w = EV / "phase082/verifier/challenge-work"
    out = {}
    for it, _ev, d in iter_decisions(str(w), str(w / "expect-out-lingref.jsonl")):
        out[it["sha256"]] = {"status": d["status"], "critical": [f for f in d["findings"] if f.get("severity") == "critical"],
                             "routing": sorted({f.get("category") for f in d["findings"]
                                                if f.get("severity") in ("review", "human", "critical")})}
    return out


def regen_candidates():
    """media id -> 08.2 regenerated candidates (ref, sha, decision) from every decisions-a*.jsonl."""
    out = {}
    for d in ("regen", "regen-delta", "regen-unresolved", "regen-1103-2"):
        for a in (1, 2):
            p = EV / "phase082/speech" / d / ("decisions-a%d.jsonl" % a)
            if p.exists():
                for line in p.read_text(encoding="utf-8").splitlines():
                    if line.strip():
                        x = json.loads(line)
                        out.setdefault(x["newRef"].rsplit("@", 1)[0], []).append(
                            {"ref": x["newRef"], "sha256": x["sha256"], "decision": x["decision"], "run": d})
    return out


def main(qa, adir, ledger_path, register=False):
    adir = Path(adir)
    cmp_ = json.loads((adir / "compare.json").read_text(encoding="utf-8"))
    led = json.loads(Path(ledger_path).read_text(encoding="utf-8"))
    dec = {d["sha256"]: d for d in led["decisions"] if d.get("import") == IMPORT_ID}
    qa_ = qa_decisions(qa)
    pinned = (Path(qa).parent.parent / "PINNED.txt").read_text().splitlines()
    pinned_commit = [x.split()[1] for x in pinned if x.startswith("commit:")][0]
    regen = regen_candidates()
    reg = load_legacy(VersionRegistry(adir / "versions.jsonl" if register else None), EV)
    for rp in REGISTRIES:
        for line in (EV / rp).read_text(encoding="utf-8").splitlines():
            if line.strip():
                x = json.loads(line)
                reg.observe(x["ref"], x["sha256"], "08.2 registry %s" % rp)
    rows = []
    for r in cmp_["rows"]:
        sha = r["sha256"]
        d = dec.get(sha)
        q = qa_.get(sha)
        cond = dict(r["conditions"])
        c5 = bool(q) and q["status"] != "AUTO_FAIL" and not q["critical"]
        cond["C5 QA"] = {"ok": c5, "status": q["status"] if q else None, "routing": q["routing"] if q else None,
                         "critical": q["critical"] if q else None, "verifier": "pinned:" + pinned_commit,
                         "evidence": str(EV / "phase082/verifier/challenge-work")}
        owner = d["decision"] if d else None
        failed = [k for k, v in cond.items() if not v.get("ok")]
        mid = r["textId"].split("@")[0]
        row = {"ref": r["textId"], "mediaId": mid, "renderId": r["renderId"], "candidateSha256": sha,
               "ownerDecision": owner, "ownerComment": (d or {}).get("comment") or None, "forcedForm": r["forcedForm"],
               "conditions": {k: v.get("ok") for k, v in cond.items()},
               "antihissDeviation": not r["request"]["equalsRegenAntihiss"],
               "existing082Candidates": regen.get(mid, []), "adoptedVersion": None, "refusedBecause": None}
        if owner != "accepter":
            row["refusedBecause"] = "not owner-accepted (decision: %s)" % owner
        elif failed:
            row["refusedBecause"] = "; ".join("%s: %s" % (k, cond[k].get("why") or "condition false") for k in failed)
        else:
            if row["antihissDeviation"]:
                row["note"] = ("request equals the p082.3 policy ([ply] before a consonant, PLUS-C); it differs from the "
                               "regeneration-only anti-hiss form plyː. The owner listened to and accepted these exact "
                               "bytes, which is the evidence the anti-hiss form exists to obtain.")
            if register:
                ref = reg.allocate(mid, sha, PROVENANCE_NOTE + " (%s, ledger import %s)" % (r["renderId"], IMPORT_ID))
                src = EV / "phase082/challenge/audio" / (sha + ".wav")
                dst = adir / "audio" / (sha + ".wav")
                dst.parent.mkdir(parents=True, exist_ok=True)
                if not dst.exists():
                    shutil.copyfile(src, dst)
                if sha256(dst.read_bytes()).hexdigest() != sha:
                    raise SystemExit("copy changed the bytes: %s" % sha)
                row["adoptedVersion"] = ref
                prov = {"schema": "teka-v2-p083-adopted-version/1", "ref": ref, "sha256": sha,
                        "bytes": dst.stat().st_size, "provenance": PROVENANCE_NOTE, "sourceFile": str(src),
                        "challengeManifest": str(EV / "phase082/challenge/challenge-manifest.json"),
                        "renderId": r["renderId"], "text": r["text"], "grade": r["grade"], "markup": r["markup"],
                        "requestedPhonemes": r["request"]["recorded"], "settings": r["settings"], "seed": r["seed"],
                        "planSha256": r["planSha256"], "renderRulesVersion": r["request"]["renderRulesVersion"],
                        "policyVersionsCompared": r["request"]["policyVersions"], "conditions": cond,
                        "ownerDecision": {"import": IMPORT_ID, "decision": owner, "ledger": str(ledger_path)},
                        "status": {"listening": "owner accepted these exact bytes (A/B comparison page)",
                                   "productionApproved": False, "release": "built_unapproved until the owner's "
                                   "release decision; no publication"}}
                (adir / "provenance").mkdir(exist_ok=True)
                (adir / "provenance" / (sha + ".json")).write_text(json.dumps(prov, ensure_ascii=False, indent=1) + "\n",
                                                                    encoding="utf-8")
        rows.append(row)
    doc = {"schema": "teka-v2-p083-adoption/1",
           "rule": "Only owner-accepted bytes, unchanged, when C1..C5 all hold; never re-encoded; a refused or "
                   "undecided render is never adopted. Adopted = new version of the media with provenance « %s »; "
                   "productionApproved stays false." % PROVENANCE_NOTE,
           "inputs": {"compare": str(adir / "compare.json"), "ledger": str(ledger_path),
                      "verifier": "pinned:" + pinned_commit, "registry": str(adir / "versions.jsonl")},
           "counts": {"candidates": len(rows), "ownerAccepted": sum(r["ownerDecision"] == "accepter" for r in rows),
                      "adopted": sum(bool(r["adoptedVersion"]) for r in rows),
                      "adoptedWithAntihissDeviation": sum(bool(r["adoptedVersion"]) and r["antihissDeviation"] for r in rows),
                      "acceptedButRefused": sum(r["ownerDecision"] == "accepter" and not r["adoptedVersion"] for r in rows),
                      "qaStatus": dict(Counter(qa_.get(r["candidateSha256"], {}).get("status") for r in rows))},
           "rows": rows}
    (adir / "adoption.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    files = ["adoption.json", "compare.json"] + (["versions.jsonl"] if register else []) + \
        sorted("audio/" + p.name for p in (adir / "audio").glob("*.wav")) + \
        sorted("provenance/" + p.name for p in (adir / "provenance").glob("*.json"))
    (adir / "SHA256SUMS").write_text("".join("%s  %s\n" % (sha256((adir / f).read_bytes()).hexdigest(), f)
                                             for f in files if (adir / f).exists()))
    print(json.dumps(doc["counts"]))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3], "--register" in sys.argv[4:])
