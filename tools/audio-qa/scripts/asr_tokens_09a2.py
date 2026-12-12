#!/usr/bin/env python3
"""Phase 09-B (policy 2.5): the independent transcriber's word tokens of every evaluated file, by sha256. Host python3,
read-only; reuses teka_audio_qa.textnorm (the verifier's own word normalisation).

    python3 -I tools/audio-qa/scripts/asr_tokens_09a2.py --out <asr-tokens.jsonl> \
        --results <results.json> [--results ...] --evidence-root <EV> [--evidence-root ...]

For each (sha256, evidenceKey) of the given verifier results, the raw evidence file <root>/**/evidence/<kk>/<key>.json
(written by the verifier: whisper, NO prompt and NO canonical text given to the decoder) is read; it must name the same
sha256. Output per sha256: evidenceKey, the evidence file and its sha256, refWords (textnorm.words of the item text) and
the tokens [{w, start, end, p, norm}] (p = the lowest sub-token probability of the word; norm = textnorm.words(w)).
A key with several raw files whose tokens differ is marked conflict=true (policy 2.5 then never uses it). A file without
raw evidence is simply absent (policy 2.5: no confirmation, never covered at another length scale).
"""
import argparse
import hashlib
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import textnorm  # noqa: E402


def raw_index(roots):
    idx = {}
    for root in roots:
        for p in sorted(Path(root).glob("**/evidence/[0-9a-f][0-9a-f]/*.json")):
            idx.setdefault(p.stem, []).append(p)
    return idx


def build(results, roots):
    raw = raw_index(roots)
    want = {}
    for r in results:
        for it in json.loads(Path(r).read_text())["items"]:
            if it.get("evidenceKey"):
                want.setdefault(it["sha256"], {})[it["evidenceKey"]] = it.get("text")
    out = {}
    for sha, keys in sorted(want.items()):
        for key, text in sorted(keys.items()):
            got = []
            for p in raw.get(key, []):
                b = p.read_bytes()
                d = json.loads(b)
                if (d.get("item") or {}).get("sha256") != sha or not isinstance((d.get("asr") or {}).get("tokens"), list):
                    continue
                got.append((p, hashlib.sha256(b).hexdigest(), d["asr"]["tokens"]))
            if not got:
                continue
            p, h, toks = got[0]
            rec = {"sha256": sha, "evidenceKey": key, "evidenceFile": str(p), "evidenceFileSha256": h,
                   "refWords": textnorm.words(text or ""),
                   "tokens": [{"w": t.get("w"), "start": t.get("start"), "end": t.get("end"), "p": t.get("p"),
                               "norm": textnorm.words(t.get("w") or "")} for t in toks]}
            if any(g[2] != toks for g in got[1:]):
                rec["conflict"] = True
            out.setdefault(sha, {})[key] = rec
    return out


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--results", action="append", required=True)
    ap.add_argument("--evidence-root", action="append", required=True)
    a = ap.parse_args(argv)
    if Path(a.out).exists():
        raise SystemExit("refused: %s exists (never overwritten)" % a.out)
    idx = build(a.results, a.evidence_root)
    b = "".join(json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n"
                for keys in idx.values() for r in keys.values()).encode()
    Path(a.out).write_bytes(b)
    print(json.dumps({"files": len(idx), "records": sum(len(k) for k in idx.values()),
                      "conflicts": sum(1 for k in idx.values() for r in k.values() if r.get("conflict")),
                      "sha256": hashlib.sha256(b).hexdigest()}))


if __name__ == "__main__":
    sys.exit(main())
