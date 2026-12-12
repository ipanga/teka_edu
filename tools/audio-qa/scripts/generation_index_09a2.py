#!/usr/bin/env python3
"""Phase 09-B (policy 2.4): generation metadata of every known audio file, by sha256. Host python3, stdlib only, read-only.

    python3 -I tools/audio-qa/scripts/generation_index_09a2.py --out <generation-index.jsonl> \
        --registry docs/v2-phase06/sound-registry/sound-registry.tsv --provenance-root <EV> [--provenance-root ...]

Sources: the Phase 06 sound registry (sourceKind, voice, lengthScale of every registered file, including the files
rendered before narration markup existed) and every append-only store provenance record (teka-v2-audio-provenance/1:
engine provider, model sha256, speaker, settings, narration markup, plan word overrides) under the given roots (**/provenance/*.json).
A file present in several sources with a DIFFERENT voice, provider or length scale is marked conflict=true (policy 2.4
then never covers it). One JSON line per sha256, sorted.
"""
import argparse
import csv
import hashlib
import json
import sys
from pathlib import Path

PROVIDER = {"piper-tts": "piper"}
KEYS = ("provider", "voice", "lengthScale")


def from_registry(path):
    out = {}
    with open(path, encoding="utf-8", newline="") as fh:
        for r in csv.DictReader(fh, delimiter="\t"):
            sha = r.get("sha256") or ""
            if len(sha) != 64:
                continue
            try:
                ls = float(r["lengthScale"]) if r.get("lengthScale") else None
            except ValueError:
                ls = None
            out[sha] = {"sha256": sha, "sources": ["registry:" + r["ref"]],
                        "provider": PROVIDER.get(r.get("sourceKind") or ""), "voice": r.get("voice") or None,
                        "lengthScale": ls, "markup": None, "planOverrides": None,
                        "markupSource": "registry (no narration markup recorded)"}
    return out


def from_provenance(roots):
    out = {}
    for root in roots:
        for p in sorted(Path(root).glob("**/provenance/*.json")):
            try:
                d = json.loads(p.read_text(encoding="utf-8"))
            except (ValueError, UnicodeDecodeError):
                continue
            if d.get("schema") != "teka-v2-audio-provenance/1":
                continue
            sha = ((d.get("output") or {}).get("sha256")) or p.stem[:64]
            eng, st, inp = d.get("engine") or {}, d.get("settings") or {}, d.get("input") or {}
            rec = {"sha256": sha, "sources": ["provenance:" + str(p)], "provider": eng.get("provider"),
                   "voice": st.get("voice"), "lengthScale": st.get("lengthScale"),
                   "modelSha256": eng.get("modelSha256"), "speaker": eng.get("speaker"),
                   "noiseScale": st.get("noiseScale"), "noiseWScale": st.get("noiseWScale"),
                   "markup": inp.get("narrationMarkup"), "markupSource": "provenance input.narrationMarkup",
                   # words whose phonemes the narration plan changed (a rule, or final != the plain espeak reading)
                   "planOverrides": sorted({str(w.get("display") or "").lower() for sg in (d.get("plan") or {}).get("segments") or []
                                            for w in sg.get("words") or [] if isinstance(w, dict)
                                            and (w.get("rule") or (w.get("final") or "") != (w.get("espeak") or ""))})}
            prev = out.get(sha)
            if prev is None:
                out[sha] = rec
            else:
                prev["sources"] += rec["sources"]
                if any(prev.get(k) != rec.get(k) for k in KEYS + ("modelSha256", "markup", "planOverrides")):
                    prev["conflict"] = True
    return out


def build(registry, roots):
    reg, prov = from_registry(registry), from_provenance(roots)
    out = {}
    for sha in sorted(set(reg) | set(prov)):
        if sha in prov:
            r = dict(prov[sha])
            if sha in reg:
                r["sources"] = reg[sha]["sources"] + r["sources"]
                if any(reg[sha].get(k) is not None and reg[sha].get(k) != r.get(k) for k in KEYS):
                    r["conflict"] = True
        else:
            r = reg[sha]
        out[sha] = r
    return out


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--registry", required=True)
    ap.add_argument("--provenance-root", action="append", default=[])
    a = ap.parse_args(argv)
    idx = build(a.registry, a.provenance_root)
    b = "".join(json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n" for r in idx.values()).encode()
    Path(a.out).write_bytes(b)
    print(json.dumps({"files": len(idx), "conflicts": sum(1 for r in idx.values() if r.get("conflict")),
                      "sha256": hashlib.sha256(b).hexdigest()}))


if __name__ == "__main__":
    sys.exit(main())
