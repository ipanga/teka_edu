"""Resumable batch: items -> RAW evidence (expensive, cached by audio + models) -> derived evidence + decision (cheap).

    venv/bin/python -m teka_audio_qa.batch <items.jsonl> <work-dir> [--limit N]

items.jsonl lines: {id, sha256, file, canonicalText, grade, track, ...meta}.
Raw evidence key = sha256(audio sha256, whisper model + version, phone recogniser revision, pipeline version): model
outputs do not depend on the text, so a new expectation (lingref variants, rule version) never re-runs a model.
Decision key (evaluate.decision_key) = raw key + canonical text + expectation fingerprint + rule version + threshold
config sha256. Progress: <work>/progress.json; evidence: <work>/evidence/<key[:2]>/<key>.json; emissions .npy.
"""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import os
import sys
import time

from . import PIPELINE_VERSION, analyze, asr
from .phonrec import RECOGNISER_VERSION

CHUNK = 64


def expect_key(text, grade):
    return sha256(("%s\x00%s" % (grade, text)).encode()).hexdigest()


def load_expect(path):
    out = {}
    for l in open(path, encoding="utf-8"):
        r = json.loads(l)
        out[r["key"]] = r.get("expect")
    return out


def raw_key(item, whisper_model, whisper_ver):
    speech = item.get("track", "narration") == "narration"
    parts = [item["sha256"], whisper_model if speech else "-", whisper_ver if speech else "-",
             RECOGNISER_VERSION if speech else "-", PIPELINE_VERSION]
    return sha256("\x00".join(parts).encode()).hexdigest()


def run(items_path, work, limit=None, whisper_model=asr.DEFAULT_MODEL):
    items = [json.loads(l) for l in open(items_path, encoding="utf-8") if l.strip()]
    if limit:
        items = items[:limit]
    wver = asr.whisper_version()
    os.makedirs(os.path.join(work, "evidence"), exist_ok=True)
    todo, keys = [], set()
    for it in items:
        it["_key"] = raw_key(it, whisper_model, wver)
        it["_ev"] = os.path.join(work, "evidence", it["_key"][:2], it["_key"] + ".json")
        it["_speech"] = it.get("track", "narration") == "narration"
        if not os.path.isfile(it["_ev"]) and it["_key"] not in keys:
            keys.add(it["_key"])
            todo.append(it)
    print("items", len(items), "to analyse", len(todo), flush=True)
    t0 = time.time()
    recog = None
    if todo:
        with ThreadPoolExecutor(6) as ex:
            list(ex.map(lambda it: it.__setitem__("_wav16", analyze.ensure_wav16(work, it["sha256"], it["file"])), todo))
        print("wav16 ready", round(time.time() - t0, 1), "s", flush=True)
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
            sp = it["_speech"]
            ev = analyze.raw(it, tr.get(it["_wav16"]) if sp else None, recog if sp else None, it["_wav16"], work)
            ev["key"] = it["_key"]
            ev["item"] = {k: v for k, v in it.items() if not k.startswith("_")}
            ev["timing"] = {"asrPerFileS": round(ta / max(1, len(wavs)), 3), "analyseS": round(time.time() - tb, 3)}
            ev["versions"] = {"pipeline": PIPELINE_VERSION, "whisper": [whisper_model, wver],
                              "phoneModel": RECOGNISER_VERSION}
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
    run(a[0], a[1], lim)
