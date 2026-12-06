"""October French audio synthesis (copy of docs/v2-december/tools/synth-december.py, output names changed only) (local Piper, offline container). Same pinned voice and settings as September.

Run inside the offline container, with the workspace mounted at /audio:
    docker run --rm --pull never --network none --mount type=bind,src=$WS,dst=/audio -e PYTHONPATH=/audio/py \
        python:3.12-slim python /audio/synth-october.py
Inputs : /audio/requests.json  [{"mediaId", "version", "grade", "transcriptFr"}]
         /audio/voice.onnx, /audio/voice.onnx.json (sha256 pinned below), /audio/reuse.json (optional: earlier
         records with identical voice; a clip is reused only for the same transcript and the same length scale).
Outputs: /audio/out/<sha256>.wav and /audio/out/october-audio.json (one record per request). Resumable: an
         existing output record for the same transcript is kept, never regenerated.
Signal chain (unchanged from the September pilot): 120 ms lead silence, per-sentence trimming at -48 dBFS with
23/43 ms margins, 10 ms fades, 240 ms between sentences, 210 ms tail, gain to -19 dBFS RMS capped at -1.5 dBFS peak,
16-bit mono WAV at the model rate. PS length scale 1.15, MS/GS 1.10.
"""
from hashlib import sha256
from importlib.metadata import version
from pathlib import Path
import json
import wave

import numpy as np
from piper import PiperVoice, SynthesisConfig

root = Path("/audio")
out = root / "out"
out.mkdir(exist_ok=True)
model, conf = root / "voice.onnx", root / "voice.onnx.json"
assert sha256(model.read_bytes()).hexdigest() == "b1d946fd68d0347155fa59bce0a018924abbef3c1561181db45ca463d83963ef"
assert sha256(conf.read_bytes()).hexdigest() == "df814aa3dfedd00510a07144442cc0a220ff21e43d03c3b078444fc0be68fc37"
VOICE = "piper.fr_FR-siwis-medium.hifi92-ft.cf910fb"
voice = PiperVoice.load(model)
rate = voice.config.sample_rate
records_path = out / "october-audio.json"


def key(text, length):
    return "%s|%.2f" % (text, length)


cache = {}
for src in (root / "reuse.json", records_path):
    if src.is_file():
        for r in json.loads(src.read_text()):
            p = r.get("provenance") or {}
            if p.get("voice") == VOICE and (out / (r["sha256"] + ".wav")).is_file():
                cache[key(r["transcriptFr"], p.get("lengthScale", 0))] = r


def silence(seconds):
    return np.zeros(round(rate * seconds), dtype=np.float32)


records, made, reused = [], 0, 0
for item in json.loads((root / "requests.json").read_text()):
    text, mid = item["transcriptFr"], item["mediaId"]
    length = 1.15 if item["grade"] == "PS" else 1.10
    hit = cache.get(key(text, length))
    if hit:
        records.append({**hit, "mediaId": mid, "version": item["version"]})
        reused += 1
        continue
    synth = SynthesisConfig(length_scale=length, noise_scale=0.44, noise_w_scale=0.32)
    phonemes = ["".join(s) for s in voice.phonemize(text)]
    parts = [silence(0.12)]
    for i, sent in enumerate(phonemes):
        signal = voice.phoneme_ids_to_audio(voice.phonemes_to_ids(list(sent)), synth)
        active = np.where(np.abs(signal) > 10 ** (-48 / 20))[0]
        assert active.size, mid
        signal = signal[max(0, active[0] - round(rate * 0.023)): active[-1] + round(rate * 0.043)]
        fade = min(round(rate * 0.01), len(signal) // 2)
        signal[:fade] *= np.linspace(0, 1, fade)
        signal[-fade:] *= np.linspace(1, 0, fade)
        parts.extend([signal, silence(0.24 if i < len(phonemes) - 1 else 0.21)])
    signal = np.concatenate(parts)
    gain = min((10 ** (-19 / 20)) / np.sqrt(np.mean(signal ** 2)), (10 ** (-1.5 / 20)) / np.max(np.abs(signal)))
    samples = (signal * gain * 32767).astype("<i2")
    tmp = out / "temp.wav"
    with wave.open(str(tmp), "wb") as f:
        f.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        f.writeframes(samples.tobytes())
    payload = tmp.read_bytes()
    digest = sha256(payload).hexdigest()
    tmp.replace(out / (digest + ".wav"))
    rec = {"mediaId": mid, "version": item["version"], "kind": "audio", "mime": "audio/wav", "sha256": digest,
           "bytes": len(payload), "releaseEligibility": "isolated_evaluation_only", "transcriptFr": text,
           "durationMs": round(len(samples) * 1000 / rate),
           "provenance": {"voice": VOICE, "engine": version("piper-tts"), "lengthScale": length, "phonemes": phonemes,
                          "defaultPhonemes": phonemes}}
    records.append(rec)
    cache[key(text, length)] = rec
    made += 1
    if made % 50 == 0:
        records_path.write_text(json.dumps(records, ensure_ascii=False, indent=1) + "\n")
        print("progress: %d synthesized" % made, flush=True)
records_path.write_text(json.dumps(records, ensure_ascii=False, indent=1) + "\n")
print("records %d · synthesized %d · reused %d · distinct hashes %d" % (len(records), made, reused, len({r["sha256"] for r in records})))
