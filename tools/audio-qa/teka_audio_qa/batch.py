"""Resumable batch: items -> evidence (expensive, cached) -> decisions (cheap, re-run with any threshold config).

    venv/bin/python -m teka_audio_qa.batch <items.jsonl> <expect-out.jsonl> <work-dir> [--limit N]

items.jsonl lines: {id, sha256, file, canonicalText, grade, track, ...meta}. Expectations: expect-out.jsonl from
scripts/expect_batch.py, keyed by expect_key(text, grade). Evidence cache key = sha256 over (audio sha256, canonical
text, expectation fingerprint, whisper model + version, phone model id, pipeline version): a cached evidence file is
reused only when all of them are identical. Decision key adds the threshold-config sha256 and the rule version.
Progress: <work>/progress.json; per-file evidence: <work>/evidence/<key[:2]>/<key>.json.
"""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import os
import sys
import time

from . import PIPELINE_VERSION, analyze, asr
from .phonrec import RECOGNISER_VERSION as MODEL_ID

CHUNK = 64


def expect_key(text, grade):
    return sha256(("%s\x00%s" % (grade, text)).encode()).hexdigest()


def load_expect(path):
    out = {}
    for l in open(path, encoding="utf-8"):
        r = json.loads(l)
        out[r["key"]] = r.get("expect")
    return out


def evidence_key(item, exp, whisper_model, whisper_ver):
    parts = [item["sha256"], item.get("canonicalText") or "", (exp or {}).get("fingerprint") or "none",
             whisper_model, whisper_ver, MODEL_ID, PIPELINE_VERSION]
    return sha256("\x00".join(parts).encode()).hexdigest()


def run(items_path, expect_path, work, limit=None, whisper_model=asr.DEFAULT_MODEL):
    items = [json.loads(l) for l in open(items_path, encoding="utf-8") if l.strip()]
    if limit:
        items = items[:limit]
    exps = load_expect(expect_path)
    wver = asr.whisper_version()
    os.makedirs(os.path.join(work, "evidence"), exist_ok=True)
    todo, keys = [], set()
    for it in items:
        exp = exps.get(expect_key(it.get("canonicalText") or "", it["grade"] or "GS"))
        it["_exp"] = exp
        it["_key"] = evidence_key(it, exp, whisper_model, wver)
        it["_ev"] = os.path.join(work, "evidence", it["_key"][:2], it["_key"] + ".json")
        if not os.path.isfile(it["_ev"]) and it["_key"] not in keys:
            keys.add(it["_key"])
            todo.append(it)
    print("items", len(items), "to analyse", len(todo), flush=True)
    t0 = time.time()
    with ThreadPoolExecutor(6) as ex:
        list(ex.map(lambda it: it.__setitem__("_wav16", analyze.ensure_wav16(work, it["sha256"], it["file"])), todo))
    print("wav16 ready", round(time.time() - t0, 1), "s", flush=True)
    for it in todo:
        it["_speech"] = it.get("track", "narration") == "narration"
    from .phonrec import PhoneRecognizer
    recog = PhoneRecognizer()
    done = 0
    for c in range(0, len(todo), CHUNK):
        chunk = todo[c:c + CHUNK]
        wavs = sorted({it["_wav16"] for it in chunk if it["_speech"]})
        ta = time.time()
        tr = asr.transcribe_many(wavs, whisper_model) if wavs else {}
        ta = time.time() - ta
        for it in chunk:
            tb = time.time()
            is_speech = it["_speech"]
            ev = analyze.analyse(it, it["_exp"] if is_speech else None, tr.get(it["_wav16"]) if is_speech else None,
                                 recog if is_speech and it["_exp"] else None, it["_wav16"])
            ev["key"] = it["_key"]
            ev["item"] = {k: v for k, v in it.items() if not k.startswith("_")}
            ev["expect"] = it["_exp"]
            ev["timing"] = {"asrPerFileS": round(ta / max(1, len(wavs)), 3), "analyseS": round(time.time() - tb, 3)}
            ev["versions"] = {"pipeline": PIPELINE_VERSION, "whisper": [whisper_model, wver], "phoneModel": MODEL_ID}
            os.makedirs(os.path.dirname(it["_ev"]), exist_ok=True)
            tmp = it["_ev"] + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(ev, f, ensure_ascii=False)
            os.replace(tmp, it["_ev"])
            done += 1
        with open(os.path.join(work, "progress.json"), "w") as f:
            json.dump({"done": done, "todo": len(todo), "elapsedS": round(time.time() - t0, 1)}, f)
        print("analysed", done, "/", len(todo), round(time.time() - t0, 1), "s", flush=True)
    index = [{"id": it["id"], "evidence": os.path.relpath(it["_ev"], work), "key": it["_key"]} for it in items]
    with open(os.path.join(work, "evidence-index.json"), "w") as f:
        json.dump(index, f)
    return index


if __name__ == "__main__":
    a = sys.argv[1:]
    lim = int(a[a.index("--limit") + 1]) if "--limit" in a else None
    run(a[0], a[1], a[2], lim)
