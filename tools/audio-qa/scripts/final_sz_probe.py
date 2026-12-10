"""Phase 08.2 lever (b) probe: is a word-final / liaison [s]/[z] present? (six, dix final [s]; obligatory [z] liaison)

    venv/bin/python scripts/final_sz_probe.py run <out-dir>          # measure (cached)
    venv/bin/python scripts/final_sz_probe.py eval <out-dir> dev     # DEV metrics
    venv/bin/python scripts/final_sz_probe.py heldout <out-dir> <record.json>   # HELD-OUT once, ledger "finalsz/1"

Data: Phase 08 synthetic calibration renders (requested forms, NOT proof of the audio):
  num_final_s swaps (six/dix without final [s]) + their clean renders (with [s]); drop_oblig_liaison swaps whose dropped
  consonant is [z] + their clean renders (with [z]). [n]/[t] liaisons are not frication: out of scope here.
Method: the « plus » verifier's detector, unchanged and NOT tuned: forced alignment (WavLM CTC) of the expected
sequence localises the last vowel of the target word and the next word's first phone; the frication run (4-10 kHz
share, ZCR, level) after that vowel is measured. Decision with the a-priori « plus » limits: run < plyMaxFricS
(10 ms) -> ABSENT, run >= sMinFricS (40 ms) -> PRESENT, between -> UNCERTAIN; next word starting with a fricative ->
UNCERTAIN. Split: by text (sha256 of the normalised text, even -> dev); the clean and the swap of one text share a side.
"""
from collections import Counter
from hashlib import sha256
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from teka_audio_qa import compare, ledger as L, plusverify as PV  # noqa: E402
from teka_audio_qa import phoneset as P  # noqa: E402
from teka_audio_qa.batch import expect_key, load_expect  # noqa: E402
import plus_verify as PVR  # noqa: E402

EVALUATION = "finalsz/1"
W = "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/audioqa/calibration/work"
SZ = {"s", "z"}


def cases():
    items = [json.loads(l) for l in open(W + "/items.jsonl", encoding="utf-8")]
    byid = {i["id"]: i for i in items}
    ev = {e["id"]: e["evidence"] for e in json.load(open(W + "/evidence-index.json"))}
    out = []
    for i in items:
        k = i.get("kind")
        d = i.get("detail") or {}
        t = d.get("target") or {}
        if k == "num_final_s":
            ok = True
        elif k == "drop_oblig_liaison":
            ok = t.get("consonant") == "z"
        else:
            continue
        if not ok:
            continue
        g = i["id"].split(":")[1]
        clean = byid.get("K:%s:clean" % g)
        if not clean:
            continue
        side = "dev" if int(sha256(L.ntext(i["canonicalText"]).encode()).hexdigest(), 16) % 2 == 0 else "heldout"
        for it, present in ((i, False), (clean, True)):
            out.append({"id": it["id"], "sha256": it["sha256"], "file": it["file"], "text": it["canonicalText"],
                        "grade": it["grade"], "evidence": ev.get(it["id"]), "target": t, "kind": k,
                        "present": present, "split": side})
    return out


def measure_one(c, exps, aligner, C):
    import numpy as np
    import torch
    from teka_audio_qa.acoustic import decode_native, ffprobe
    exp = exps[expect_key(c["text"], c["grade"])]
    wi = c["target"]["index"]
    w = exp["words"][wi]
    if PV.norm_word(w.get("display") or "") != PV.norm_word(c["target"]["surface"]):
        return {"ok": False, "why": "target word mismatch %r" % w.get("display")}
    evd = json.load(open(os.path.join(W, c["evidence"]), encoding="utf-8"))
    lp = torch.from_numpy(np.load(os.path.join(W, evd["emissions"])).astype(np.float32))
    rec = [r["phone"] for r in evd.get("phones") or []]
    choice = {int(k): v for k, v in (compare.phone_diff(exp, rec)["variantChoice"] if rec else {}).items()}
    ref, owner, _ = compare.expected_sequence(exp, choice)
    idx = [k for k, o in enumerate(owner) if o == wi]
    if not idx:
        return {"ok": False, "why": "no phones for target"}
    own_ph = [ref[k] for k in idx]
    # consonant-free hypothesis: drop a final [s]/[z] of the target word (liaison or final consonant)
    while own_ph and own_ph[-1] in SZ:
        own_ph.pop()
    vk = [k for k, p in enumerate(own_ph) if p in P.VOWELS]
    if not vk:
        return {"ok": False, "why": "no vowel in target"}
    seq = ref[:idx[0]] + own_ph + ref[idx[-1] + 1:]
    own = owner[:idx[0]] + [wi] * len(own_ph) + owner[idx[-1] + 1:]
    known = [k for k, p in enumerate(seq) if p in aligner.tok2id]
    ali = aligner.align(lp, seq)
    if not ali:
        return {"ok": False, "why": "alignment failed"}
    pos = {known[k]: a for k, a in enumerate(ali)}
    v = pos.get(idx[0] + vk[-1])
    nxt = [k for k, o in enumerate(own) if o == wi + 1]
    n0 = pos.get(nxt[0]) if nxt else None
    loc = {"yStart": v["start"] if v else None, "nextStart": n0["start"] if n0 else None}
    ctx = PV.context(exp, wi)
    x, _ = decode_native(c["file"])
    sr = ffprobe(c["file"])["sampleRate"]
    ac = PV.acoustic_final(x, sr, loc, ctx, C)
    return {"ok": True, "context": ctx, "loc": loc, "acoustic": ac}


def run(d):
    from teka_audio_qa.phonrec import Aligner
    C = PV.load_config()
    os.makedirs(os.path.join(d, "measure"), exist_ok=True)
    cs = cases()
    exps = load_expect(W + "/expect-out-lingref.jsonl")
    al = Aligner()
    with open(os.path.join(d, "cases.jsonl"), "w", encoding="utf-8") as f:
        for c in cs:
            f.write(json.dumps(c, ensure_ascii=False) + "\n")
    n = 0
    for c in cs:
        p = os.path.join(d, "measure", c["sha256"] + ".json")
        if os.path.isfile(p):
            continue
        json.dump(measure_one(c, exps, al, C), open(p, "w"), ensure_ascii=False)
        n += 1
    print("cases", len(cs), Counter((c["kind"], c["present"], c["split"]) for c in cs), "newly measured", n)


def decide(m, C):
    D = C["decision"]
    if not m.get("ok") or not m["acoustic"].get("ok"):
        return None, (m.get("why") or m["acoustic"].get("why"))
    if m["context"]["kind"] in ("fricative", "sibilant"):
        return None, "next word starts with a fricative"
    f = m["acoustic"]["fricS"]
    if f < D["plyMaxFricS"]:
        return False, "frication %d ms" % round(f * 1000)
    if f >= D["sMinFricS"]:
        return True, "frication %d ms" % round(f * 1000)
    return None, "frication %d ms between limits" % round(f * 1000)


def rows_for(d, split):
    C = PV.load_config()
    rows = []
    for l in open(os.path.join(d, "cases.jsonl"), encoding="utf-8"):
        c = json.loads(l)
        if c["split"] != split:
            continue
        m = json.load(open(os.path.join(d, "measure", c["sha256"] + ".json")))
        dec, why = decide(m, C)
        rows.append({"id": c["id"], "kind": c["kind"], "present": c["present"], "decided": dec, "why": why,
                     "fricMs": round(1000 * (m.get("acoustic") or {}).get("fricS", 0)) if m.get("ok") else None,
                     "text": c["text"], "surface": c["target"]["surface"]})
    return rows


def metrics(rows):
    out = {}
    for k in sorted({r["kind"] for r in rows}) + ["all"]:
        R = [r for r in rows if k == "all" or r["kind"] == k]
        absent = [r for r in R if not r["present"]]   # wrong render (consonant missing): should be detected
        pres = [r for r in R if r["present"]]
        det = sum(r["decided"] is False for r in absent)
        fa = sum(r["decided"] is True for r in absent)
        fr = sum(r["decided"] is False for r in pres)
        out[k] = {"n": len(R), "missingDetected": [det, len(absent), PVR.cp(det, len(absent))],
                  "falseAcceptance": [fa, len(absent), PVR.cp(fa, len(absent))],
                  "falseRejection": [fr, len(pres), PVR.cp(fr, len(pres))],
                  "presentPassed": [sum(r["decided"] is True for r in pres), len(pres)],
                  "uncertain": [sum(r["decided"] is None for r in R), len(R)],
                  "confusion": dict(Counter("%s -> %s" % ("present" if r["present"] else "absent",
                                                          {True: "present", False: "absent", None: "UNC"}[r["decided"]])
                                            for r in R)),
                  "fricMsAbsent": sorted(r["fricMs"] for r in absent if r["fricMs"] is not None),
                  "fricMsPresent": sorted(r["fricMs"] for r in pres if r["fricMs"] is not None)}
    return out


def heldout(d, out):
    C = PV.load_config()
    texts = sorted({json.loads(l)["text"] for l in open(os.path.join(d, "cases.jsonl")) if json.loads(l)["split"] == "heldout"})
    tsha = L.text_set_sha(texts)
    ssha = sha256(("finalsz split: sha256(ntext) even -> dev|" + tsha).encode()).hexdigest()
    try:
        if os.path.exists(out):
            raise L.Refused("output exists")
        L.check(EVALUATION, ssha, tsha, C["_sha256"])
    except L.Refused as e:
        print("refused:", e)
        sys.exit(3)
    rows = rows_for(d, "heldout")
    rec = {"evaluation": EVALUATION, "kind": "held-out, first evaluation (synthetic requested forms)",
           "configSha256": C["_sha256"], "splitSha256": ssha, "textSetSha256": tsha, "metrics": metrics(rows), "rows": rows}
    row = L.append(EVALUATION, ssha, tsha, C["_sha256"], out, rec["kind"])
    rec.update({"at": row["at"], "gitHead": row["gitHead"], "toolsDirty": row["toolsDirty"]})
    Path(out).write_text(json.dumps(rec, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(rec["metrics"], indent=1, ensure_ascii=False))


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[0] == "run":
        run(a[1])
    elif a[0] == "eval":
        if a[2] != "dev":
            raise SystemExit("eval prints DEV only")
        print(json.dumps(metrics(rows_for(a[1], "dev")), indent=1, ensure_ascii=False))
    elif a[0] == "heldout":
        heldout(a[1], a[2])
