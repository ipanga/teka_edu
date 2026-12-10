"""« plus » verifier on the SPEECH challenge set (Phase 08.2, synthetic, requested-form labels only).

    venv/bin/python scripts/plus_challenge.py cases <challenge-manifest.json> <work-dir> <plus-dir>
    venv/bin/python scripts/plus_verify.py run <plus-dir>                       # measure (cached)
    venv/bin/python scripts/plus_challenge.py eval <plus-dir> dev               # DEV metrics (tuning allowed on dev)
    venv/bin/python scripts/plus_challenge.py heldout <plus-dir> <record.json>  # HELD-OUT once, ledger key below

Labels are the REQUESTED (forced) form from the manifest, never the verifier's output; plyː / plˌy (anti-hiss forms of
[ply]) are mapped to [ply]. The PASS/FAIL view compares the decided form with the POLICY form of the occurrence
(policyForm): a render whose requested form differs from the policy is a « wrong » render (should FAIL), one that
equals it is « right » (should PASS). The [ply]/[plys] separation gate only uses occurrences whose requested and
policy forms are both in {ply, plys}; [plyz] is reported apart (liaison stays human-routed). Every metric is given
for all occurrences and without labelUncertain ones (manifest flag: phrase-final unstressed [ply] + speech DSP check).
"""
from collections import Counter
from hashlib import sha256
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import ledger as L, plusverify as PV  # noqa: E402
from teka_audio_qa.batch import expect_key, load_expect, raw_key  # noqa: E402
import plus_verify as PVR  # noqa: E402

EVALUATION = "plusverify/1-challenge-p082"
FORM = {"ply": "ply", "plyː": "ply", "plˌy": "ply", "plˈy": "ply", "plys": "plys", "plˈys": "plys", "plyz": "plyz"}


def prep(manifest, work):
    """items.jsonl + expect-in.jsonl for a manifest in the teka-v2-plus-challenge/1 render schema (sha256 verified)."""
    import hashlib
    d = json.load(open(manifest, encoding="utf-8"))
    os.makedirs(work, exist_ok=True)
    ex = {}
    with open(os.path.join(work, "items.jsonl"), "w", encoding="utf-8") as items:
        for r in d["renders"]:
            f = str(Path(manifest).parent / r["file"])
            h = hashlib.sha256(open(f, "rb").read()).hexdigest()
            if h != r["sha256"]:
                raise SystemExit("REFUSED: sha256 mismatch %s" % f)
            items.write(json.dumps({"id": r["renderId"], "sha256": h, "file": f, "canonicalText": r["text"],
                                    "grade": r["grade"], "track": "narration", "split": r.get("split")},
                                   ensure_ascii=False) + "\n")
            k = expect_key(r["text"], r["grade"])
            ex[k] = {"key": k, "text": r["text"], "grade": r["grade"]}
    with open(os.path.join(work, "expect-in.jsonl"), "w", encoding="utf-8") as f:
        for x in ex.values():
            f.write(json.dumps(x, ensure_ascii=False) + "\n")
    print("renders", len(d["renders"]), "texts", len(ex))


def cases(manifest, work, out):
    from teka_audio_qa import asr
    d = json.load(open(manifest, encoding="utf-8"))
    mb = Path(manifest).read_bytes()
    os.makedirs(out, exist_ok=True)
    ef = os.path.join(work, "expect-out-lingref.jsonl")
    exps = load_expect(ef)
    wm, wv = asr.DEFAULT_MODEL, asr.whisper_version()
    rows, bad = [], []
    for r in d["renders"]:
        it = {"sha256": r["sha256"], "track": "narration"}
        k = raw_key(it, wm, wv)
        evp = "evidence/%s/%s.json" % (k[:2], k)
        exp = exps.get(expect_key(r["text"], r["grade"]))
        occ = PV.occurrences(exp) if exp else []
        labels = []
        for o in r["occurrences"]:
            n = o["occurrence"] - 1
            if n >= len(occ):
                bad.append((r["renderId"], "occurrence %d not found" % o["occurrence"]))
                continue
            labels.append({"ordinal": n, "heard": FORM[o["intendedForm"]], "requestedExact": o["intendedForm"],
                           "tier": "synthetic-requested", "expected": [FORM[o["policyForm"]]],
                           "labelUncertain": bool(o.get("labelUncertain")), "uncertainReasons": o.get("uncertainReasons"),
                           "speechDspMs": o.get("postVowelSibilantMs"), "contextClass": o.get("contextClass")})
        rows.append({"sha256": r["sha256"], "file": str(Path(manifest).parent / r["file"]), "workDir": work,
                     "evidence": evp, "expectFile": ef, "itemId": r["renderId"], "textId": r.get("textId", r["renderId"]),
                     "text": r["text"], "grade": r["grade"], "plusCount": len(occ), "hasExpect": bool(exp),
                     "labelSource": "synthetic", "split": r.get("split", "candidates"), "pickClass": r.get("pickClass"),
                     "occLabels": labels, "meta": {"synthKind": "challenge", "forcedForm": r.get("forcedForm")},
                     "evidenceExists": os.path.isfile(os.path.join(work, evp))})
    with open(os.path.join(out, "cases.jsonl"), "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    meta = {"manifest": manifest, "manifestSha256": sha256(mb).hexdigest(),
            "heldoutTextIds": sorted(d.get("heldoutTextIds", [])),
            "splitSha256": sha256(json.dumps(sorted(d.get("heldoutTextIds", []))).encode()).hexdigest()}
    json.dump(meta, open(os.path.join(out, "challenge-split.json"), "w"), indent=1)
    print("cases", len(rows), "occurrences", sum(len(r["occLabels"]) for r in rows), "evidence missing",
          sum(not r["evidenceExists"] for r in rows), "problems", bad)


def rows_for(d, split, C):
    rows = []
    for c, occs in PVR.load_measured(d, C):
        if c["split"] != split:
            continue
        by = {o["ordinal"]: o for o in occs}
        for lb in c["occLabels"]:
            o = by.get(lb["ordinal"])
            if not o:
                continue
            dec, conf, verdict, reasons = PVR.redecide(o, lb["expected"], C)
            rows.append({"case": c["itemId"], "textId": c["textId"], "ordinal": lb["ordinal"], "heard": lb["heard"],
                         "requestedExact": lb["requestedExact"], "expected": lb["expected"], "decided": dec,
                         "verdict": verdict, "labelUncertain": lb["labelUncertain"], "speechDspMs": lb["speechDspMs"],
                         "context": o["context"]["kind"], "next": o["context"].get("next"),
                         "contextClass": lb["contextClass"], "fricS": (o.get("acoustic") or {}).get("fricS"),
                         "voiceBar": (o.get("acoustic") or {}).get("voiceBarFrac"), "modelBest": o.get("modelBest"),
                         "reasons": reasons, "text": c["text"]})
    return rows


def block(R):
    two = [r for r in R if r["heard"] in ("ply", "plys") and r["expected"][0] in ("ply", "plys")]
    wrong = [r for r in two if r["heard"] != r["expected"][0]]
    right = [r for r in two if r["heard"] == r["expected"][0]]
    cnt = lambda L_, v: sum(r["verdict"] == v for r in L_)  # noqa: E731
    z = [r for r in R if r["heard"] == "plyz"]
    conf = Counter("%s -> %s" % (r["heard"], r["decided"] or "UNCERTAIN") for r in R)
    dec3 = [r for r in R if r["decided"]]
    return {"n": len(R),
            "confusion3x3": dict(sorted(conf.items())),
            "requestedExactConfusion": dict(sorted(Counter("%s -> %s" % (r["requestedExact"], r["decided"] or "UNCERTAIN")
                                                           for r in R).items())),
            "separation_ply_plys": {
                "wrong": len(wrong), "right": len(right),
                "sensitivity": [cnt(wrong, "FAIL"), len(wrong), PVR.cp(cnt(wrong, "FAIL"), len(wrong))],
                "falseAcceptance": [cnt(wrong, "PASS"), len(wrong), PVR.cp(cnt(wrong, "PASS"), len(wrong))],
                "wrongRouted": [cnt(wrong, "UNCERTAIN"), len(wrong)],
                "falseRejection": [cnt(right, "FAIL"), len(right), PVR.cp(cnt(right, "FAIL"), len(right))],
                "rightAutoPass": [cnt(right, "PASS"), len(right), PVR.cp(cnt(right, "PASS"), len(right))],
                "rightRouted": [cnt(right, "UNCERTAIN"), len(right)],
                "uncertainShare": [sum(r["verdict"] == "UNCERTAIN" for r in two), len(two)]},
            "plyz": {"n": len(z), "decided": dict(Counter(r["decided"] or "UNCERTAIN" for r in z)),
                     "verdict": dict(Counter(r["verdict"] for r in z))},
            "decidedAccuracy3": [sum(r["heard"] == r["decided"] for r in dec3), len(dec3),
                                 PVR.cp(sum(r["heard"] == r["decided"] for r in dec3), len(dec3))],
            "uncertainShare": [sum(r["decided"] is None for r in R), len(R)],
            "uncertainReasons": Counter(r["reasons"][0].split("(")[0].split(":")[0] if r["reasons"] else "?"
                                        for r in R if r["decided"] is None).most_common(),
            "byContext": {k: dict(Counter("%s->%s" % (r["heard"], r["decided"] or "UNC") for r in R if r["context"] == k))
                          for k in sorted({r["context"] for r in R})}}


def metrics(rows):
    return {"all": block(rows), "withoutLabelUncertain": block([r for r in rows if not r["labelUncertain"]]),
            "labelUncertainOnly": block([r for r in rows if r["labelUncertain"]])}


def evaluate(d, split):
    if split != "dev":
        raise SystemExit("eval prints DEV only; held-out goes through 'heldout' (ledger)")
    C = PV.load_config()
    m = metrics(rows_for(d, "dev", C))
    print(json.dumps(m, indent=1, ensure_ascii=False, default=str))
    return m


def heldout(d, out):
    C = PV.load_config()
    sp = json.load(open(os.path.join(d, "challenge-split.json")))
    texts = sorted({c["text"] for c in PVR.load_cases(d) if c["split"] == "heldout"})
    tsha = L.text_set_sha(texts)
    try:
        if os.path.exists(out):
            raise L.Refused("output exists")
        L.check(EVALUATION, sp["splitSha256"], tsha, C["_sha256"])
    except L.Refused as e:
        print("refused:", e)
        sys.exit(3)
    rows = rows_for(d, "heldout", C)
    rec = {"evaluation": EVALUATION, "kind": "challenge held-out, first evaluation (synthetic, requested-form labels)",
           "configSha256": C["_sha256"], "manifestSha256": sp["manifestSha256"], "splitSha256": sp["splitSha256"],
           "textSetSha256": tsha, "metrics": metrics(rows), "rows": rows}
    row = L.append(EVALUATION, sp["splitSha256"], tsha, C["_sha256"], out, rec["kind"])
    rec.update({"at": row["at"], "gitHead": row["gitHead"], "toolsDirty": row["toolsDirty"]})
    Path(out).write_text(json.dumps(rec, indent=1, ensure_ascii=False, default=str) + "\n", encoding="utf-8")
    print(json.dumps(rec["metrics"], indent=1, ensure_ascii=False, default=str))


def export(d, out):
    """Per render: verifier output per occurrence (for the comparison page; display only, never a label)."""
    C = PV.load_config()
    with open(out, "w", encoding="utf-8") as f:
        for c, occs in PVR.load_measured(d, C):
            by = {o["ordinal"]: o for o in occs}
            occ = []
            for lb in c["occLabels"]:
                o = by.get(lb["ordinal"])
                if not o:
                    continue
                dec, conf, verdict, reasons = PVR.redecide(o, lb["expected"], C)
                occ.append({"ordinal": lb["ordinal"], "requested": lb["requestedExact"], "expected": lb["expected"],
                            "decided": dec, "verdict": verdict, "confidence": round(conf, 2), "reasons": reasons,
                            "fricMs": round(1000 * ((o.get("acoustic") or {}).get("fricS") or 0)),
                            "context": o["context"], "time": o.get("time"), "labelUncertain": lb["labelUncertain"]})
            f.write(json.dumps({"sha256": c["sha256"], "file": c["file"], "renderId": c["itemId"], "textId": c["textId"],
                                "split": c["split"], "text": c["text"], "grade": c["grade"],
                                "forcedForm": c["meta"].get("forcedForm"), "verifierVersion": PV.VERSION,
                                "configSha256": C["_sha256"], "occurrences": occ}, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    a = sys.argv[1:]
    {"prep": lambda: prep(a[1], a[2]), "cases": lambda: cases(a[1], a[2], a[3]), "eval": lambda: evaluate(a[1], a[2]),
     "heldout": lambda: heldout(a[1], a[2]), "export": lambda: export(a[1], a[2])}[a[0]]()
