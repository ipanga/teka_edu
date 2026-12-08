"""Phase 07-B: verify what the pinned Piper environment actually supports (evidence, not assumptions).

Run with tools/audio-prep/run-docker.sh probe. Writes /out/capabilities.json and /out/*.wav, prints a log.
Every fact in docs/v2-phase07b/audio/PIPER-CAPABILITIES.md marked "verified" comes from this output.
"""
from hashlib import sha256
from importlib.metadata import version
from pathlib import Path
import io
import json
import logging
import subprocess
import sys
import wave

import numpy as np

OUT = Path("/out")
SIWIS = Path("/siwis/voice.onnx")

log_stream = io.StringIO()
logging.basicConfig(stream=log_stream, level=logging.WARNING)

from piper import PiperVoice, SynthesisConfig  # noqa: E402
from piper import espeakbridge  # noqa: E402

R = {}


def run(cmd, **kw):
    p = subprocess.run(cmd, capture_output=True, text=True, **kw)
    return {"cmd": cmd if isinstance(cmd, str) else " ".join(cmd), "exit": p.returncode,
            "stdout": p.stdout[-4000:], "stderr": p.stderr[-2000:]}


def silences(x, rate, thr_db=-45, min_ms=40):
    """Internal silent stretches (ms) between speech, 10 ms frames below thr."""
    fr = round(rate * 0.01)
    rms = [np.sqrt(np.mean(x[i:i + fr] ** 2)) for i in range(0, len(x) - fr + 1, fr)]
    quiet = [r < 10 ** (thr_db / 20) for r in rms]
    runs, cur = [], 0
    first = quiet.index(False) if False in quiet else len(quiet)
    last = len(quiet) - 1 - quiet[::-1].index(False) if False in quiet else 0
    for q in quiet[first:last + 1]:
        if q:
            cur += 1
        else:
            if cur * 10 >= min_ms:
                runs.append(cur * 10)
            cur = 0
    return runs


def main():
    OUT.mkdir(exist_ok=True)
    R["versions"] = {"python": sys.version.split()[0], "piper-tts": version("piper-tts"),
                     "onnxruntime": version("onnxruntime"), "numpy": np.__version__}
    try:
        R["versions"]["onnx"] = version("onnx")
    except Exception as e:  # noqa: BLE001
        R["versions"]["onnx"] = "absent: %s" % e
    so = Path(espeakbridge.__file__)
    strings = subprocess.run(["sh", "-c", "grep -a -o -E '1\\.5[0-9]\\.[0-9]+[-a-z0-9.]*' %s | sort -u" % so],
                             capture_output=True, text=True).stdout.split()
    R["versions"]["espeakbridgeSo"] = {"path": str(so), "sha256": sha256(so.read_bytes()).hexdigest(),
                                       "versionStrings": strings}
    R["versions"]["espeakNgCli"] = run(["espeak-ng", "--version"])["stdout"].strip()
    R["cliHelp"] = run([sys.executable, "-m", "piper", "--help"], env={"PYTHONPATH": "/py"})

    voice = PiperVoice.load(SIWIS)
    rate = voice.config.sample_rate

    # 1. Default phonemization (bundled espeak-ng via espeakbridge) vs espeak-ng 1.52 CLI
    phrases = json.loads(Path("/probe/phrases.json").read_text(encoding="utf-8"))
    rows = []
    for t in phrases:
        bundled = ["".join(s) for s in voice.phonemize(t)]
        cli = run(["espeak-ng", "-v", "fr", "--ipa=3", "-q", t])["stdout"].strip()
        rows.append({"text": t, "piperBundled": bundled, "espeakNg152Cli": cli})
    R["phonemize"] = rows

    # 2. Raw phoneme blocks [[ ]]
    t = "Où y a-t-il le [[plˈys]] de bananes ?"
    R["rawPhonemeBlock"] = {"text": t, "phonemes": ["".join(s) for s in voice.phonemize(t)]}

    # 3. Unknown phoneme: silently dropped with a warning?
    ids_ok = voice.phonemes_to_ids(list("sa"))
    ids_bad = voice.phonemes_to_ids(["s", "ʤ", "a"])
    R["unknownPhoneme"] = {"idsKnown": ids_ok, "idsWithUnknown": ids_bad, "dropped": ids_ok == ids_bad,
                           "log": log_stream.getvalue().strip()}

    # 4. Determinism of the ONNX noise (same input twice)
    ph = ["".join(s) for s in voice.phonemize("Touche la tasse.")][0]
    ids = voice.phonemes_to_ids(list(ph))
    det = {}
    for label, ns, nw in (("noise_0.40_0.28", 0.40, 0.28), ("noise_0_0", 0.0, 0.0)):
        cfg = SynthesisConfig(length_scale=1.2, noise_scale=ns, noise_w_scale=nw)
        a = voice.phoneme_ids_to_audio(ids, cfg)
        b = voice.phoneme_ids_to_audio(ids, cfg)
        det[label] = {"identical": bool(np.array_equal(a, b)), "maxAbsDiff": float(np.max(np.abs(a - b))) if a.shape == b.shape else "shape differs",
                      "lenA": int(a.shape[0]), "lenB": int(b.shape[0])}
    R["determinism"] = det

    # 5. length_scale effect on duration
    ls = {}
    for s in (1.0, 1.1, 1.15, 1.2, 1.28):
        a = voice.phoneme_ids_to_audio(ids, SynthesisConfig(length_scale=s, noise_scale=0.4, noise_w_scale=0.0))
        ls[str(s)] = round(len(a) / rate, 3)
    R["lengthScaleSeconds"] = ls

    # 6. Can extra punctuation inside one phoneme sequence lengthen a pause?
    pz = {}
    base = "ekut"  # "écoute"
    for label, mid in (("space", " "), ("comma", ", "), ("colon", ": "), ("comma x3", ",,, "),
                       ("period", ". "), ("ellipsis", "... ")):
        seq = list("ekˈut" + mid + "pˈɛ̃")
        a = voice.phoneme_ids_to_audio(voice.phonemes_to_ids(seq),
                                       SynthesisConfig(length_scale=1.2, noise_scale=0.4, noise_w_scale=0.0))
        pz[label] = {"silencesMs": silences(a, rate), "totalS": round(len(a) / rate, 3)}
    R["punctuationPauseInsideOneCall"] = pz

    # 7. CLI --sentence-silence
    txt = OUT / "cli-in.txt"
    txt.write_text("Écoute bien. Touche la tasse.\n", encoding="utf-8")
    res = {}
    for s in ("0", "0.6"):
        wav = OUT / ("cli-sentence-silence-%s.wav" % s)
        r = run([sys.executable, "-m", "piper", "-m", str(SIWIS), "-i", str(txt), "-f", str(wav),
                 "--sentence-silence", s, "--length-scale", "1.2", "--noise-w-scale", "0"],
                env={"PYTHONPATH": "/py"})
        with wave.open(str(wav)) as f:
            x = np.frombuffer(f.readframes(f.getnframes()), "<i2").astype(np.float64) / 32768
        res[s] = {"exit": r["exit"], "stderr": r["stderr"][-400:], "durationS": round(len(x) / rate, 3),
                  "silencesMs": silences(x, rate), "sha256": sha256(wav.read_bytes()).hexdigest()}
    R["cliSentenceSilence"] = res

    # 8. Alignments (needs the onnx package; in-memory patch)
    try:
        va = PiperVoice.load(SIWIS, include_alignments=True)
        chunks = list(va.synthesize("Les mangues sont propres.", SynthesisConfig(length_scale=1.2, noise_w_scale=0.0),
                                    include_alignments=True))
        al = chunks[0].phoneme_alignments
        R["alignments"] = {"available": al is not None,
                           "sample": [(a.phoneme, int(a.num_samples)) for a in (al or [])][:40]}
    except Exception as e:  # noqa: BLE001
        R["alignments"] = {"available": False, "error": repr(e)}

    (OUT / "capabilities.json").write_text(json.dumps(R, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps({k: R[k] for k in R if k not in ("phonemize", "cliHelp")}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
