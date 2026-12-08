#!/usr/bin/env python3
"""Phase 07-A voice comparison, step 1 (host, standard library only; run with python3 -I).

Resolves every selected utterance (utterances.json) to its exact lesson transcript (content/v2/**) and to the exact
lesson WAV currently in use (sound registry: mediaRef -> SHA-256), copies those bytes unchanged into WS/a-src/, and
picks a fixed random sample of other registry clips for the loudness audit (WS/audit-src/). Synthesizes nothing.

    python3 -I docs/v2-phase07a/tools/prepare.py --ws EVIDENCE/voice-comparison-07a/ws --evidence EVIDENCE

Writes WS/utterances.resolved.json and WS/audit-sample.json.
"""
import argparse
import csv
import hashlib
import json
import os
import random
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
TOOLS = Path(__file__).resolve().parent
REGISTRY = ROOT / "docs/v2-phase06/sound-registry/sound-registry.tsv"
MONTHS = ["september", "october", "november", "december", "january"]
AUDIT_SAMPLE = 60
AUDIT_SEED = 7_2026_12_08


def lesson_requests():
    found = {}
    for month in MONTHS:
        for f in sorted((ROOT / "content/v2" / month).glob("*/*.json")):
            d = json.loads(f.read_text(encoding="utf-8"))
            if "media" not in d:
                continue
            for r in d["media"]["requests"]:
                if r["kind"] != "audio":
                    continue
                found.setdefault(r["mediaId"], []).append({
                    "version": r["version"], "transcriptFr": r["transcriptFr"], "lessonId": d["lessonId"],
                    "grade": d["fixture"]["grade"], "date": d["fixture"]["plannedDate"],
                    "file": str(f.relative_to(ROOT)), "month": month})
    return found


def wav_index(evidence):
    idx = {}
    for dirpath, dirnames, filenames in os.walk(evidence):
        if "voice-comparison-07a" in dirpath:
            continue
        for n in filenames:
            if n.endswith(".wav") and len(n) == 68:
                idx.setdefault(n[:-4], os.path.join(dirpath, n))
    return idx


def copy_verified(sha, idx, dst_dir):
    src = idx.get(sha)
    if not src:
        raise SystemExit("no file for %s" % sha)
    data = Path(src).read_bytes()
    if hashlib.sha256(data).hexdigest() != sha:
        raise SystemExit("hash mismatch for %s" % src)
    dst_dir.mkdir(parents=True, exist_ok=True)
    (dst_dir / (sha + ".wav")).write_bytes(data)
    return src


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ws", required=True)
    ap.add_argument("--evidence", required=True)
    a = ap.parse_args()
    ws = Path(a.ws)
    ws.mkdir(parents=True, exist_ok=True)
    sel = json.loads((TOOLS / "utterances.json").read_text(encoding="utf-8"))["utterances"]
    reqs = lesson_requests()
    rows = list(csv.DictReader(REGISTRY.open(encoding="utf-8"), delimiter="\t"))
    by_ref = {}
    for r in rows:
        for m in r["mediaRefs"].split(","):
            m = m.strip()
            if m:
                by_ref[m] = r
    idx = wav_index(a.evidence)
    out = []
    for u in sel:
        cands = reqs.get(u["mediaId"])
        if not cands:
            raise SystemExit("mediaId not in content: %s" % u["mediaId"])
        texts = {c["transcriptFr"] for c in cands}
        if len(texts) != 1:
            raise SystemExit("several transcripts for %s" % u["mediaId"])
        c = cands[0]
        ref = "%s@%s" % (u["mediaId"], c["version"])
        row = by_ref.get(ref)
        if not row:
            raise SystemExit("no registry row for %s" % ref)
        if " ".join(row["textFr"].split()) != " ".join(c["transcriptFr"].split()):
            raise SystemExit("registry text differs for %s" % ref)
        src = copy_verified(row["sha256"], idx, ws / "a-src")
        out.append({**u, "mediaRef": ref, "transcriptFr": c["transcriptFr"], "lessonId": c["lessonId"],
                    "grade": c["grade"], "date": c["date"], "month": c["month"], "contentFile": c["file"],
                    "usedBy": [{"lessonId": x["lessonId"], "grade": x["grade"], "date": x["date"]} for x in cands],
                    "soundRef": row["ref"], "category": row["category"], "flags": row["flags"],
                    "a": {"sha256": row["sha256"], "bytes": int(row["bytes"]), "durationMs": int(row["durationMs"]),
                          "sourceKind": row["sourceKind"], "voice": row["voice"],
                          "lengthScale": row["lengthScale"], "evidenceFile": src.replace(a.evidence, "evidence:")}})
    (ws / "utterances.resolved.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    # audit sample: piper clips only, fixed seed, plus the selected A clips (measured separately)
    piper = sorted((r for r in rows if r["sourceKind"] == "piper-tts"), key=lambda r: r["sha256"])
    rnd = random.Random(AUDIT_SEED)
    sample = rnd.sample(piper, AUDIT_SAMPLE)
    unconfirmed = sorted((r for r in rows if r["sourceKind"] == "unconfirmed" and r["sha256"] in idx),
                         key=lambda r: r["sha256"])[:5]
    audit = []
    for r in sample + unconfirmed:
        src = copy_verified(r["sha256"], idx, ws / "audit-src")
        audit.append({"ref": r["ref"], "sha256": r["sha256"], "sourceKind": r["sourceKind"],
                      "lengthScale": r["lengthScale"], "months": r["months"], "category": r["category"],
                      "durationMs": int(r["durationMs"]), "textFr": r["textFr"]})
    (ws / "audit-sample.json").write_text(json.dumps({"seed": AUDIT_SEED, "clips": audit}, ensure_ascii=False,
                                                    indent=1) + "\n", encoding="utf-8")
    print("utterances %d (A clips copied, hashes verified); audit clips %d" % (len(out), len(audit)))


if __name__ == "__main__":
    sys.exit(main())
