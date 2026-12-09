"""Independent word transcription with whisper.cpp (Homebrew whisper.cpp 1.9.6, `whisper-cli`, Metal on Apple GPU).

No prompt and no canonical text is given to the decoder (an independent transcription, not a confirmation).
French forced (-l fr), deterministic decoding (temperature 0, beam 5). Token timestamps/probabilities are kept for
localisation only. One process transcribes a whole chunk of files so the model loads once.
"""
import json
import os
import subprocess
import time

MODELS = os.environ.get("TEKA_QA_MODELS", "/Users/Apple/Documents/AppDev/Flutter/teka_audio_qa_models")
WHISPER_MODELS = {"small-q5_1": "ggml-small-q5_1.bin", "medium-q5_0": "ggml-medium-q5_0.bin",
                  "large-v3-turbo-q5_0": "ggml-large-v3-turbo-q5_0.bin"}
DEFAULT_MODEL = os.environ.get("TEKA_QA_WHISPER", "large-v3-turbo-q5_0")


def whisper_version():
    out = subprocess.run(["whisper-cli", "--version"], capture_output=True, text=True)
    return (out.stdout + out.stderr).strip().splitlines()[0] if (out.stdout + out.stderr).strip() else "whisper.cpp"


def transcribe_many(wav16_paths, model=DEFAULT_MODEL, threads=8):
    """16 kHz WAV paths -> {path: {"text", "words":[{w,start,end,p}], "seconds"}}; writes <path>.json beside each."""
    mpath = os.path.join(MODELS, "whisper", WHISPER_MODELS[model])
    todo = [p for p in wav16_paths if not os.path.isfile(p + ".%s.json" % model)]
    if todo:
        args = ["whisper-cli", "-m", mpath, "-l", "fr", "-t", str(threads), "-bs", "5", "-tp", "0", "-ojf", "-np"]
        for p in todo:
            args += ["-f", p]
        t0 = time.time()
        subprocess.run(args, check=True, capture_output=True)
        dt = (time.time() - t0) / max(len(todo), 1)
        for p in todo:
            os.replace(p + ".json", p + ".%s.json" % model)
            with open(p + ".%s.time" % model, "w") as f:
                f.write("%.3f" % dt)
    return {p: parse(p + ".%s.json" % model) for p in wav16_paths}


def parse(json_path):
    d = json.load(open(json_path, encoding="utf-8", errors="replace"))
    text, words = [], []
    for seg in d.get("transcription", []):
        text.append(seg.get("text", ""))
        cur = None
        for tok in seg.get("tokens", []):
            t = tok.get("text", "")
            if t.startswith("[_") or t.startswith("<|"):
                continue
            off = tok.get("offsets", {})
            s, e = off.get("from", 0) / 1000.0, off.get("to", 0) / 1000.0
            if t.startswith(" ") or cur is None:
                cur = {"w": t.strip(), "start": s, "end": e, "p": tok.get("p", 0.0)}
                words.append(cur)
            else:
                cur["w"] += t
                cur["end"] = e
                cur["p"] = min(cur["p"], tok.get("p", 0.0))
    return {"text": " ".join(x.strip() for x in text).strip(), "words": [w for w in words if w["w"]]}
