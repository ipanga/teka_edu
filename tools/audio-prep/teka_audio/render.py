"""Plan -> audio bytes + provenance. Deterministic for a given plan, profile and seed base (see PiperProvider)."""
from datetime import datetime, timezone
from hashlib import sha256
import json
import re

import numpy as np

from . import PIPELINE_VERSION
from .audio import metrics, normalize, silence, trim_fade, wav_bytes
from .phonctl import verify_segment_decisions

PROVENANCE_SCHEMA = "teka-v2-audio-provenance/1"
PROVENANCE_REQUIRED = ["schema", "assetKey", "pipelineVersion", "gitCommit", "input", "plan", "engine", "settings",
                       "output", "timeline", "status", "createdAt"]


DSP_SLOTS = {"phoneme.s.sustained": "s", "phoneme.ch.sustained": "ʃ", "phoneme.m.sustained": "m",
             "animal.serpent": "s"}
DSP_RELATIVE_RMS = {"s": 0.35, "ʃ": 0.4, "m": 0.5}  # fricatives are quieter than vowels in speech


def _versions():
    from .markup import versions
    return versions()


class NeedsRecording(RuntimeError):
    pass


class DiscardedOverride(RuntimeError):
    """A rule decision or explicit override of the plan is not present in the phoneme string sent to the voice."""


def phoneme_count(ph):
    return len([c for c in ph if c.isalpha() and c not in "ˈˌː"])


def clip_seed(plan, settings, seed_base):
    h = sha256((plan["planSha256"] + json.dumps(settings, sort_keys=True) + str(seed_base)).encode()).hexdigest()
    return int(h[:8], 16) % (2 ** 24)  # ONNX float attribute: exact below 2^24


def render(plan, provider, profile, asset_key, git_commit, preview_slots=False):
    grade = plan["grade"]
    settings = {"lengthScale": profile["lengthScale"][grade], "noiseScale": profile["noiseScale"],
                "noiseWScale": profile["noiseWScale"]}
    trim = profile["trim"]
    seed = clip_seed(plan, settings, profile["seedBase"])
    provider.reset(seed)
    rate = provider.cfg.sample_rate
    parts = [silence(rate, plan["lead_ms"])]
    pos = len(parts[0])
    timeline = []
    for k, seg in enumerate(plan["segments"]):
        if seg["type"] == "speech":
            ver = verify_segment_decisions(seg)
            if ver["discarded"] or ver.get("unplaced"):
                raise DiscardedOverride("segment %d: word decisions / words not at their position in the encoded "
                                        "phonemes: %s %s" % (k, ver["discarded"], ver.get("unplaced")))
            raw, rate, meta = provider.synthesize(seg["phonemes"], settings)
            y = trim_fade(raw, rate, trim["thresholdDb"], trim["leadMarginMs"], trim["tailMarginMs"],
                          trim["fadeInMs"], trim["fadeOutMs"])
            act = np.where(np.abs(raw) > 10 ** (trim["thresholdDb"] / 20))[0]
            cut = max(0, int(act[0]) - round(rate * trim["leadMarginMs"] / 1000)) if act.size else 0
            n_ph = phoneme_count(seg["phonemes"])
            pre_fade = y[-round(rate * (trim["fadeOutMs"] + 20) / 1000):-round(rate * trim["fadeOutMs"] / 1000)]
            end_db = float(20 * np.log10(np.sqrt(np.mean(pre_fade ** 2)) + 1e-9)) if len(pre_fade) else None
            timeline.append({"segment": k, "type": "speech", "startMs": round(pos * 1000 / rate),
                             "durationMs": round(len(y) * 1000 / rate), "rawDurationMs": round(len(raw) * 1000 / rate),
                             "phonemes": n_ph, "msPerPhoneme": round(len(y) * 1000 / rate / max(n_ph, 1), 1),
                             "endRmsDb": round(end_db, 1) if end_db is not None else None,
                             "outOfDistribution": meta.get("outOfDistribution", []),
                             # 08.2 controlled synthesis: the exact ids fed to the ONNX model (asserted equal to an
                             # independent encoding), decisions checked, optional per-id sample counts (alignment)
                             **({"phonemeIds": meta["ids"], "phonemeIdsSha256": meta["idsSha256"],
                                 "decisionsChecked": ver["checked"], "trimCutSamples": cut} if "ids" in meta else {}),
                             **({"samplesPerId": meta["samplesPerId"]} if "samplesPerId" in meta else {})})
            parts.append(y)
            pos += len(y)
        elif seg["type"] == "pause":
            s = silence(rate, seg["ms"])
            timeline.append({"segment": k, "type": "pause", "startMs": round(pos * 1000 / rate), "durationMs": seg["ms"],
                             "kind": seg["kind"]})
            parts.append(s)
            pos += len(s)
        elif seg["type"] == "recording_slot":
            if not preview_slots:
                raise NeedsRecording("%s needs an authorized recording (%s)" % (seg["soundId"], seg["request"]))
            sym = DSP_SLOTS.get(seg["soundId"]) if preview_slots == "dsp" else None
            if sym:
                from .dsp_sounds import RATE as DRATE, resample_linear, synthesize as dsp
                d, dmeta = dsp(sym)
                s = resample_linear(d, DRATE, rate)
                speech = np.concatenate([p for p in parts if len(p)]) if parts else np.zeros(1)
                ref = np.sqrt(np.mean(speech[np.abs(speech) > 1e-3] ** 2)) if np.any(np.abs(speech) > 1e-3) else 0.1
                s = s / (np.sqrt(np.mean(s ** 2)) + 1e-12) * ref * DSP_RELATIVE_RMS[sym]
                note = ("SYNTHETIC DSP stand-in (%s), not a human voice; « placeholder d'évaluation locale », NOT "
                        "releasable" % dmeta["label"])
            else:
                s = silence(rate, seg["previewSilenceMs"])
                note = "silent placeholder in a preview; NOT releasable"
            timeline.append({"segment": k, "type": "recording_slot", "soundId": seg["soundId"],
                             "startMs": round(pos * 1000 / rate), "durationMs": round(len(s) * 1000 / rate),
                             "note": note})
            parts.append(s)
            pos += len(s)
    parts.append(silence(rate, plan["tail_ms"]))
    x = np.concatenate(parts)
    y, gain_db = normalize(x, rate, profile["loudness"]["targetLufs"], profile["loudness"]["truePeakCeilingDbtp"])
    data = wav_bytes(y, rate)
    from .audio import read_wav_bytes
    y16, _ = read_wav_bytes(data)
    m = metrics(y16, rate)
    digest = sha256(data).hexdigest()
    prov = {
        "schema": PROVENANCE_SCHEMA,
        "assetKey": asset_key,
        "pipelineVersion": PIPELINE_VERSION,
        "gitCommit": git_commit,
        "input": {"displayText": plan["displayText"], "grade": grade, "source": plan.get("source"),
                  "textSha256": sha256(plan["displayText"].encode("utf-8")).hexdigest(),
                  **({"narrationMarkup": plan["narrationMarkup"], "markupSha256": plan["markupSha256"]}
                     if "narrationMarkup" in plan else {})},
        "pronunciation": plan.get("pronunciation") or _versions(),
        "plan": {"planSha256": plan["planSha256"], "schema": plan["schema"], "spokenText": plan["spokenText"],
                 "segments": plan["segments"], "rulesApplied": plan["rulesApplied"], "warnings": plan["warnings"],
                 "needsRecording": plan["needsRecording"]},
        "engine": provider.describe(),
        "settings": {"profile": profile.get("id"), "voice": profile["voice"], **settings, "seedBase": profile["seedBase"],
                     "seed": seed, "trim": trim, "leadMs": plan["lead_ms"], "tailMs": plan["tail_ms"],
                     "loudness": profile["loudness"], "gainDb": gain_db},
        "output": {"file": digest + ".wav", "sha256": digest, "bytes": len(data),
                   "format": "WAV PCM 16-bit mono %d Hz" % rate, **m},
        "timeline": timeline,
        "status": {"listening": "pending (no human decision recorded)", "pedagogy": "pending",
                   "rights": "open: " + profile.get("rights", "not reviewed"),
                   "release": "not releasable: local listening candidate (pipeline %s)" % PIPELINE_VERSION + (
                       ("; contains SYNTHETIC DSP stand-ins for recording slots" if preview_slots == "dsp" else
                        "; contains silent recording-slot placeholders") if plan["needsRecording"] else "")},
        "createdAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    return data, prov


def check_provenance(prov, data):
    """Return a list of problems (empty list = complete and consistent)."""
    problems = [k for k in PROVENANCE_REQUIRED if k not in prov]
    if not problems:
        if sha256(data).hexdigest() != prov["output"]["sha256"]:
            problems.append("output.sha256 does not match the bytes")
        if prov["output"]["bytes"] != len(data):
            problems.append("output.bytes mismatch")
        for k in ("modelSha256", "configSha256", "engine"):
            if not prov["engine"].get(k):
                problems.append("engine.%s missing" % k)
        for k in ("lengthScale", "noiseScale", "noiseWScale", "seed"):
            if k not in prov["settings"]:
                problems.append("settings.%s missing" % k)
        if not re.fullmatch(r"[0-9a-f]{64}", prov["plan"]["planSha256"] or ""):
            problems.append("plan.planSha256 invalid")
        if not prov["input"]["displayText"]:
            problems.append("input.displayText empty")
    return problems
