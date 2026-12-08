"""Phase 07-B.1 review package (run in the toolbox container, offline):

    run-docker.sh <EVIDENCE>/phase07b1/audio python -m teka_audio.package_b1

Builds on the 07-B package (/prev07b, read-only). For every 07-B item the plan is rebuilt with the current rules:
  * same plan sha256 -> the 07-B file is reused byte for byte (so an owner decision on it still applies);
  * different plan  -> a new candidate is rendered; the 07-B file stays in the page as « candidat 07-B précédent ».
Adds locally synthesized sustained phonemes (DSP, labelled synthetic), real-sound candidates (normalized from
originals with recorded licences), lesson activity previews (aperçu, non publié) and the TD-5 format evaluation.
Outputs (/out): store/ (append-only), site/ (derived, rebuilt), real-sounds/delivery/ and formats/ (append-only by
sha256), package-manifest.json, SITE-SHA256SUMS, format-eval/ (measurements + blind key, NOT served).
Lesson audio, lesson manifests and the media store are never written.
"""
from hashlib import sha256
import json
import os
from pathlib import Path
import random
import shutil
import subprocess
import time

import numpy as np

from .audio import lufs, normalize, read_wav_bytes, true_peak_db, wav_bytes
from .package import resolve_media_texts, short_plan
from .plan import PAUSES, SOUNDS, Planner, plan_digest
from .profiles import load_profile, make_provider
from .render import check_provenance, render
from .store import AppendOnlyStore

APP, OUT, PREV, EV, MSTORE = Path("/app"), Path("/out"), Path("/prev07b"), Path("/ev"), Path("/media-store")
EXPORT = Path("/owner07b/teka-ecoute-07b-0a0b38e2f19c54d2-2026-12-08T12-47-28-595Z.json")
EXPORT_SHA = "d1f0415a055af0ec22b509ac7beef26f6cf9d677691fe91052e3d32dadfdaa23"
ROOTS = ["v2-september-2026/media-root", "v2-october-2026/media-root-v1", "v2-november-2026/media-root-v5",
         "v2-december-2026-r3/media-root", "v2-january-2027/media-root-v1", "v2-january-2027/media-root-v2"]
ROLE_LABEL = {"original": "Original", "previous": "Candidat 07-B précédent", "corrected": "Candidat actuel",
              "dsp": "Aperçu avec son synthétique (DSP)", "real": "Son réel (candidat sous licence libre)",
              "lesson": "Clip actuel de la leçon"}


def h(b):
    return sha256(b).hexdigest()


class Site:
    def __init__(self, root):
        self.root = root
        if root.exists():
            shutil.rmtree(root)  # derived view; every byte also lives in an append-only store
        for d in ("audio", "img", "blind"):
            (root / d).mkdir(parents=True)

    def put(self, data, folder="audio", ext=".wav"):
        d = h(data)
        name = "%s/%s%s" % (folder, d[:20], ext)
        p = self.root / name
        if p.exists() and h(p.read_bytes()) != d:
            raise RuntimeError("site name collision " + name)
        p.write_bytes(data)
        return d, name


def ffmpeg(*args, inp=None):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", *args], input=inp,
                       capture_output=True, check=True)
    return r.stdout


def decode_f32(path_or_bytes, rate, channels=1):
    """Decode anything ffmpeg reads to mono float32 at `rate`."""
    if isinstance(path_or_bytes, (bytes, bytearray)):
        out = ffmpeg("-i", "pipe:0", "-ac", str(channels), "-ar", str(rate), "-f", "f32le", "pipe:1", inp=path_or_bytes)
    else:
        out = ffmpeg("-i", str(path_or_bytes), "-ac", str(channels), "-ar", str(rate), "-f", "f32le", "pipe:1")
    return np.frombuffer(out, dtype="<f4").astype(np.float64)


def load_owner_decisions():
    raw = EXPORT.read_bytes()
    assert h(raw) == EXPORT_SHA, "owner export changed"
    exp = json.loads(raw)
    by_sha, cards = {}, {}
    for it in exp["items"]:
        if "samples" not in it:
            cards[it["itemId"]] = it["comment"]
            continue
        for s in it["samples"]:
            if s["decision"] is not None or s["comment"]:
                by_sha.setdefault(s["sha256"], []).append(
                    {"from": "07-B, export du 2026-12-08 (%s)" % exp["listener"], "sampleId": s["sampleId"],
                     "decision": s["decision"], "comment": s["comment"], "at": s["updatedAt"]})
    return by_sha, cards


def media_index():
    idx = {}
    for r in ROOTS:
        mf = EV / r / "manifest.json"
        msha = h(mf.read_bytes())
        for a in json.loads(mf.read_text(encoding="utf-8"))["assets"]:
            idx.setdefault("%s@%s" % (a["mediaId"], a["version"]), {**a, "folder": msha})
    return idx


def media_bytes(a):
    ext = {"image/webp": ".webp", "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/mpeg": ".mp3",
           "image/png": ".png", "image/svg+xml": ".svg"}.get(a["mime"], "")
    p = MSTORE / a["folder"] / (a["sha256"] + ext)
    b = p.read_bytes()
    assert h(b) == a["sha256"], p
    return b, ext


def main():
    t0 = time.time()
    spec7 = json.loads((APP / "listening/samples-07b.json").read_text(encoding="utf-8"))
    spec = json.loads((APP / "listening/samples-07b1.json").read_text(encoding="utf-8"))
    items7 = {it["id"]: it for it in spec7["items"]}
    profile = load_profile(spec["profile"])
    provider = make_provider(profile)
    git = os.environ.get("TEKA_GIT_COMMIT", "unknown")
    store = AppendOnlyStore(OUT / "store")
    site = Site(OUT / "site")
    prev_page = json.loads((PREV / "site/data.js").read_text(encoding="utf-8").split("=", 1)[1].strip().rstrip(";"))
    prev_man = {s["sampleId"]: s for s in json.loads((PREV / "package-manifest.json").read_text())["samples"]}
    owner, owner_cards = load_owner_decisions()
    planners = {}
    manifest = []

    def planner(dis=(), policy=None):
        key = (dis, json.dumps(policy, sort_keys=True) if policy else None)
        if key not in planners:
            planners[key] = Planner(provider, policy=policy or PAUSES, disabled_rules=dis)
        return planners[key]

    def sample(role, sid, data, extra=None, label=None):
        d, name = site.put(data)
        s = {"role": role, "roleLabel": label or ROLE_LABEL[role], "sampleId": sid, "src": name, "sha256": d,
             "preDecisions": owner.get(d, [])}
        s.update(extra or {})
        manifest.append({"sampleId": sid, "role": role, "sha256": d, **{k: v for k, v in (extra or {}).items()
                                                                       if k in ("planSha256", "provenance", "origin")}})
        return s

    def render_new(uid, plan, preview=False):
        data, prov = render(plan, provider, profile, uid, git, preview_slots=preview)
        assert not check_provenance(prov, data)
        _, pf = store.put(data, prov)
        return data, prov, "store/provenance/" + pf.name

    items = []
    for e in prev_page["items"]:
        it7 = items7[e["id"]]
        entry = {k: v for k, v in e.items() if k != "samples"}
        entry["issue"] = spec["issues"].get(e["id"])
        entry["samples"] = []
        if e.get("card"):
            entry["ownerComment07b"] = owner_cards.get(e["id"], "")
            items.append(entry)
            continue
        for s in e["samples"]:
            data = (PREV / "site" / s["src"]).read_bytes()
            assert h(data) == s["sha256"], s["sampleId"]
            if s["role"] == "original":
                entry["samples"].append(sample("original", s["sampleId"], data,
                                               {"label07b": s["label"], "durationMs": s["durationMs"],
                                                "info": s.get("info"), "origin": "07-B page (same bytes)"}))
                continue
            # corrected 07-B candidate: rebuild the plan with the current rules
            new = None
            if e["id"] in spec["dspReplace"]:
                from .dsp_sounds import synthesize
                y, meta = synthesize(spec["dspReplace"][e["id"]])
                new = (wav_bytes(y, meta["sampleRate"]), {"dsp": meta, "durationMs": round(len(y) * 1000 / meta["sampleRate"]),
                                                         "origin": "teka_audio.dsp_sounds"})
            else:
                dis = tuple(it7.get("disabledRules", ()))
                plan = planner(dis).build(e["id"], e["text"], e["grade"], e.get("source"))
                if plan["planSha256"] != prev_man[s["sampleId"]]["planSha256"]:
                    d2, prov, pf = render_new(e["id"], plan, preview=bool(it7.get("preview")))
                    new = (d2, {"plan": short_plan(plan), "planSha256": plan["planSha256"], "provenance": pf,
                                "durationMs": prov["output"]["durationMs"], "needsRecording": plan["needsRecording"],
                                "origin": "07-B.1 render"})
            if new is None:
                entry["samples"].append(sample("corrected", s["sampleId"], data,
                                               {"plan": s.get("plan"), "planSha256": s.get("planSha256"),
                                                "durationMs": s["durationMs"], "reused": True,
                                                "needsRecording": s.get("needsRecording", []),
                                                "origin": "07-B file reused: plan unchanged"}))
            else:
                entry["samples"].append(sample("previous", s["sampleId"], data,
                                               {"plan": s.get("plan"), "planSha256": s.get("planSha256"),
                                                "durationMs": s["durationMs"], "origin": "07-B file"}))
                entry["samples"].append(sample("corrected", e["id"] + "-07b1", new[0], new[1],
                                               label="Candidat 07-B.1" + (" (son synthétique DSP, pas une voix)"
                                                                          if "dsp" in new[1] else "")))
        if e["id"] in spec["dspSamples"]:
            plan = planner(tuple(it7.get("disabledRules", ()))).build(e["id"], e["text"], e["grade"], e.get("source"))
            d2, prov, pf = render_new(e["id"] + "-dsp", plan, preview="dsp")
            entry["samples"].append(sample("dsp", e["id"] + "-dsp", d2, {"plan": short_plan(plan), "provenance": pf,
                                    "planSha256": plan["planSha256"], "durationMs": prov["output"]["durationMs"],
                                    "origin": "07-B.1 render, DSP stand-in in the recording slot"}))
        for alt in spec["alternates"]:
            if alt["id"] == e["id"]:
                pol = json.loads(json.dumps(PAUSES))
                for g in pol["grades"].values():
                    g.update(alt["pauseOverrides"])
                plan = planner((), pol).build(e["id"] + "-" + alt["suffix"], e["text"], e["grade"], e.get("source"))
                d2, prov, pf = render_new(e["id"] + "-" + alt["suffix"], plan)
                entry["samples"].append(sample("corrected", e["id"] + "-07b1-" + alt["suffix"], d2,
                                               {"plan": short_plan(plan), "planSha256": plan["planSha256"],
                                                "provenance": pf, "durationMs": prov["output"]["durationMs"],
                                                "origin": "07-B.1 render (alternate)"}, label=alt["label"]))
        items.append(entry)
        print(e["id"], [(x["role"], x["sha256"][:10]) for x in entry["samples"]], flush=True)

    # new DSP items (after G-S-DIAG)
    from .dsp_sounds import synthesize
    pos = max(i for i, x in enumerate(items) if x["section"] == "G") + 1
    for n in spec["newItems"]:
        y, meta = synthesize(n["dsp"])
        entry = {"id": n["id"], "section": n["section"], "title": n["title"], "expect": n["expect"], "grade": n["grade"],
                 "text": n["text"], "source": {"synthetic": True}, "issue": {
                     "reported": "07-B : demande d'un son continu (cartes G, commentaire « Valery »)",
                     "cause": "Piper ne tient pas le phonème", "fix": "son synthétique local, étiqueté ; enregistrement toujours requis"},
                 "samples": [sample("corrected", n["id"] + "-07b1", wav_bytes(y, meta["sampleRate"]),
                                    {"dsp": meta, "durationMs": round(len(y) * 1000 / meta["sampleRate"]),
                                     "origin": "teka_audio.dsp_sounds"}, label="Candidat 07-B.1 (son synthétique DSP, pas une voix)")]}
        items.insert(pos, entry)
        pos += 1

    real = real_sounds(items, site, sample)
    previews = build_previews(spec, provider, profile, git, site, store, planner)
    formats = build_formats(spec, items, site)

    sections = prev_page["sections"]
    body = {"schema": "teka-v2-listening-07b1-page/1", "sections": sections, "items": items, "formats": formats["page"]}
    build = h(json.dumps(body, ensure_ascii=False, sort_keys=True).encode())[:16]
    page = {**body, "build": build, "ownerExport": {"sha256": EXPORT_SHA, "file": EXPORT.name}}
    (site.root / "data.js").write_text("window.LISTENING_07B1 = " + json.dumps(page, ensure_ascii=False, indent=1) + ";\n",
                                       encoding="utf-8")
    (site.root / "data-preview.js").write_text("window.PREVIEW_07B1 = " + json.dumps(
        {"build": build, "previews": previews}, ensure_ascii=False, indent=1) + ";\n", encoding="utf-8")
    for f in ("index.html", "app.js", "style.css", "preview.html", "preview.js"):
        shutil.copy(APP / "listening/site-07b1" / f, site.root / f)
    sums = ["%s  %s" % (h(p.read_bytes()), p.relative_to(site.root)) for p in sorted(site.root.rglob("*")) if p.is_file()]
    (OUT / "SITE-SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8")
    (OUT / "package-manifest.json").write_text(json.dumps({
        "schema": "teka-v2-listening-07b1-manifest/1", "build": build, "gitCommit": git, "profile": spec["profile"],
        "engine": provider.describe(), "basePackage": {"build": prev_page["build"], "path": "phase07b-audio"},
        "ownerExport": {"file": str(EXPORT.name), "sha256": EXPORT_SHA}, "samples": manifest,
        "realSounds": real, "previewAudio": [a for p in previews for sc in p["screens"] for a in sc["audio"]],
        "formats": formats["manifest"]}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("build", build, "samples", len(manifest), "seconds", round(time.time() - t0))


# ---------------------------------------------------------------- real sounds
EXCLUDE_REAL = {"serpent-1": "generated white noise (Commons « White_noise.ogg »), not a snake recording: not offered as a "
                             "real sound; the DSP [s:] stand-in covers the same need"}
def real_sounds(items, site, sample):
    """Normalize every downloaded original (append-only originals, licences in source.json) to delivery candidates."""
    src = EV / "phase07b1/audio/real-sounds/originals"
    out = OUT / "real-sounds"
    (out / "delivery").mkdir(parents=True, exist_ok=True)
    (out / "masters").mkdir(parents=True, exist_ok=True)
    recs = []
    card_of = {"serpent": "H-CARD-SERPENT", "chevre": "H-CARD-CHEVRE", "chien": "H-CARD-CHIEN", "oiseau": "H-CARD-OISEAU"}
    if not src.exists():
        return recs
    for d in sorted(p for p in src.iterdir() if p.is_dir()):
        meta_p = d / "source.json"
        if not meta_p.exists():
            continue
        meta = json.loads(meta_p.read_text(encoding="utf-8"))
        if d.name in EXCLUDE_REAL:
            recs.append({"dir": d.name, "excluded": EXCLUDE_REAL[d.name]})
            continue
        files = [p for p in d.iterdir() if p.name != "source.json" and p.is_file() and not p.name.startswith(".")]
        if len(files) != 1:
            continue
        orig = files[0].read_bytes()
        if meta.get("sha256") and meta["sha256"] != h(orig):
            recs.append({"dir": d.name, "problem": "sha256 differs from source.json"})
            continue
        x = decode_f32("file:" + str(files[0]), 48000)
        # trim leading/trailing silence (-50 dBFS), keep 50/150 ms margins, then cap at 4 s with a 200 ms fade
        act = np.where(np.abs(x) > 10 ** (-50 / 20) * max(np.max(np.abs(x)), 1e-9))[0]
        if act.size:
            x = x[max(0, act[0] - 2400):min(len(x), act[-1] + 7200)]
        cap = 4 * 48000
        if len(x) > cap:
            x = x[:cap]
            f = 9600
            x[-f:] *= np.linspace(1, 0, f)
        y, gain = normalize(x, 48000, -23.0, -1.5)
        master = ffmpeg("-f", "f32le", "-ar", "48000", "-ac", "1", "-i", "pipe:0", "-c:a", "pcm_s24le", "-f", "wav",
                        "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact", "pipe:1",
                        inp=y.astype("<f4").tobytes())
        mp = out / "masters" / (h(master) + ".wav")
        if not mp.exists():
            mp.write_bytes(master)
        deliv = wav_bytes(y, 48000)
        dp = out / "delivery" / (h(deliv) + ".wav")
        if not dp.exists():
            dp.write_bytes(deliv)
        rec = {"dir": d.name, "sound": meta.get("sound"), "originalSha256": h(orig), "originalFile": files[0].name,
               "masterSha256": h(master), "master": "48 kHz / 24-bit WAV mono", "deliverySha256": h(deliv),
               "delivery": "48 kHz / 16-bit WAV mono, -23 LUFS, true peak <= -1.5 dBTP", "gainDb": gain,
               "durationMs": round(len(y) * 1000 / 48000), "license": meta.get("licenseShortName"),
               "author": meta.get("author"), "sourcePage": meta.get("sourcePage"),
               "attribution": meta.get("attribution") or meta.get("attributionString"),
               "processing": "ffmpeg decode -> mono 48 kHz; trim -50 dB rel. (50/150 ms margins); cap 4 s with 200 ms fade; "
                             "one static gain to -23 LUFS (true peak <= -1.5 dBTP); no EQ, no compression"}
        recs.append(rec)
        cid = card_of.get(meta.get("sound"))
        for it in items:
            if it["id"] == cid:
                it.setdefault("samples", []).append(sample("real", "%s-%s" % (cid, d.name), deliv, {
                    "durationMs": rec["durationMs"], "origin": "real sound candidate", "license": rec["license"],
                    "author": rec["author"], "sourcePage": rec["sourcePage"], "attribution": rec["attribution"]},
                    label="Son réel candidat (%s, %s)" % (rec["license"], rec["author"])))
    (out / "real-sounds.json").write_text(json.dumps(recs, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return recs


# ---------------------------------------------------------------- previews
def build_previews(spec, provider, profile, git, site, store, planner):
    idx = media_index()
    out = []
    for pv in spec["previews"]:
        d = json.loads((Path("/content/v2") / pv["file"]).read_text(encoding="utf-8"))
        lesson = d["fixture"]["lesson"]
        a = [x for x in lesson["activities"] if x["key"] == pv["activity"]][0]
        grade = d["fixture"]["grade"]
        p = a.get("params", {})
        pics = []
        for k in ("choices", "groups", "targets"):
            for c in p.get(k, []):
                pics.append({"key": c.get("key"), "label": c.get("labelFr"), "ref": c["illustration"],
                             "count": c.get("count"), "quantity": c.get("quantity")})
        if p.get("correctKey"):
            good = {p["correctKey"]}
        elif p.get("groups"):
            qs = [g["quantity"] for g in p["groups"]]
            want = max(qs) if p.get("target") == "most" else min(qs)
            good = {g["key"] for g in p["groups"] if g["quantity"] == want}
        else:
            good = set()
        tok = p.get("token")

        def img(ref):
            m = idx["%s@%s" % (ref["mediaId"], ref["version"])]
            b, ext = media_bytes(m)
            _, name = site.put(b, "img", ext)
            return {"src": name, "alt": m.get("altFr", ""), "mediaRef": "%s@%s" % (ref["mediaId"], ref["version"]),
                    "sha256": m["sha256"]}
        screens = []
        for key, label in (("intro", "Introduction"), ("prompt", "Consigne"), ("help", "Aide"), ("positive", "Bravo"),
                           ("retry", "Pas encore")):
            text = a[key + "Fr"]
            ref = a[key + "Audio"]
            mref = "%s@%s" % (ref["mediaId"], ref["version"])
            plan = planner().build(mref, text, grade, {"lessonId": d["lessonId"], "mediaRef": mref, "preview": True})
            data, prov = render(plan, provider, profile, "preview:" + mref, git, preview_slots="dsp")
            assert not check_provenance(prov, data)
            _, pf = store.put(data, prov)
            nsha, nname = site.put(data)
            lm = idx.get(mref)
            lb, lext = media_bytes(lm)
            lsha, lname = site.put(lb, "audio", lext)
            sc = {"key": key, "label": label, "text": text, "audio": [
                {"role": "corrected", "label": "Narration corrigée 07-B.1 (aperçu)", "src": nname, "sha256": nsha,
                 "planSha256": plan["planSha256"], "provenance": "store/provenance/" + pf.name,
                 "synthetic": bool(plan["needsRecording"]),
                 "note": "contient un son synthétique DSP à la place d'un enregistrement" if plan["needsRecording"] else ""},
                {"role": "lesson", "label": "Clip actuel de la leçon", "src": lname, "sha256": lsha, "mediaRef": mref}]}
            if key == "intro" and a.get("introIllustration"):
                sc["picture"] = img(a["introIllustration"])
            if key in ("prompt", "help", "positive", "retry"):
                sc["choices"] = [{**img(c["ref"]), "label": c["label"], "count": c["count"], "quantity": c["quantity"],
                                  "correct": c["key"] in good} for c in pics]
                if tok:
                    sc["token"] = {**img(tok["illustration"]), "label": tok["labelFr"], "supply": p.get("supply")}
                if p.get("model"):
                    sc["model"] = p["model"]
            screens.append(sc)
        out.append({"id": pv["id"], "lessonId": d["lessonId"], "date": d["fixture"]["plannedDate"], "grade": grade,
                    "title": lesson["titleFr"], "activity": a["key"], "kind": a["kind"], "screens": screens,
                    "contentFile": "content/v2/" + pv["file"]})
        print("preview", pv["id"], flush=True)
    return out


# ---------------------------------------------------------------- TD-5 formats
RENDITIONS = [
    ("flac", ".flac", ["-c:a", "flac", "-compression_level", "8"]),
    ("mp3-64k", ".mp3", ["-c:a", "libmp3lame", "-b:a", "64k"]),
    ("mp3-vbr-q5", ".mp3", ["-c:a", "libmp3lame", "-q:a", "5"]),
    ("opus-32k-webm", ".webm", ["-c:a", "libopus", "-b:a", "32k", "-vbr", "on", "-application", "audio"]),
    ("opus-32k-ogg", ".ogg", ["-c:a", "libopus", "-b:a", "32k", "-vbr", "on", "-application", "audio"]),
    ("opus-24k-ogg", ".ogg", ["-c:a", "libopus", "-b:a", "24k", "-vbr", "on", "-application", "audio"]),
]
BLIND = ["wav", "mp3-64k", "opus-32k-ogg"]


def _align_metrics(ref, deg, rate):
    """Align the decoded rendition to the master (FFT cross-correlation, lag within +-4,000 samples), then SNR and
    log-spectral distance. Waveform SNR is meaningless for noise-like sounds (fricatives, Opus noise filling)."""
    n = min(len(ref), len(deg))
    N = 1 << int(np.ceil(np.log2(2 * n)))
    xc = np.fft.irfft(np.fft.rfft(deg[:n], N) * np.conj(np.fft.rfft(ref[:n], N)), N)
    lags = np.concatenate([np.arange(0, 4001), np.arange(-4000, 0)])
    vals = np.concatenate([xc[:4001], xc[-4000:]])
    lag = -int(lags[int(np.argmax(vals))])
    a = ref[max(0, lag):n + min(0, lag)]
    b = deg[max(0, -lag):n - max(0, lag)]
    m = min(len(a), len(b))
    a, b = a[:m], b[:m]
    snr = 10 * np.log10(np.sum(a ** 2) / (np.sum((a - b) ** 2) + 1e-20))
    fr = 1024
    lsd = []
    for i in range(0, m - fr, fr):
        A = np.abs(np.fft.rfft(a[i:i + fr] * np.hanning(fr))) ** 2 + 1e-12
        B = np.abs(np.fft.rfft(b[i:i + fr] * np.hanning(fr))) ** 2 + 1e-12
        if 10 * np.log10(np.mean(A)) > -60:
            lsd.append(np.sqrt(np.mean((10 * np.log10(A) - 10 * np.log10(B)) ** 2)))
    return {"alignLagSamples": lag, "snrDb": round(float(snr), 1), "logSpectralDistanceDb": round(float(np.mean(lsd)), 2)
            if lsd else None}


def build_formats(spec, items, site):
    out = OUT / "formats"
    out.mkdir(exist_ok=True)
    ev = OUT / "format-eval"
    ev.mkdir(exist_ok=True)
    ffv = subprocess.run(["ffmpeg", "-version"], capture_output=True, text=True).stdout.splitlines()[0]
    rng = random.Random(7202612)
    rows, page, key = [], [], {}
    by_id = {it["id"]: it for it in items}
    for iid in spec["formatSet"]:
        it = by_id.get(iid)
        if not it or not it.get("samples"):
            rows.append({"item": iid, "skipped": "no audio (no real sound obtained yet)" if iid.startswith("H-") else "missing"})
            continue
        s = [x for x in it["samples"] if x["role"] in ("corrected", "real")][0]
        master = (site.root / s["src"]).read_bytes()
        rate = read_wav_bytes(master)[1]
        mp = out / (h(master) + ".wav")
        if not mp.exists():
            mp.write_bytes(master)
        ref = decode_f32(mp, rate)
        rec = {"item": iid, "sampleId": s["sampleId"], "masterSha256": h(master), "masterBytes": len(master),
               "rate": rate, "durationMs": round(len(ref) * 1000 / rate), "renditions": {}}
        variants = {"wav": master}
        for name, ext, args in RENDITIONS:
            tmp = Path("/tmp/enc" + ext)  # a seekable file, so the LAME/Xing tag (encoder delay) is written
            if tmp.exists():
                tmp.unlink()
            ffmpeg("-i", str(mp), "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact", *args, str(tmp))
            enc = tmp.read_bytes()
            rp = out / (h(enc) + ext)
            if not rp.exists():
                rp.write_bytes(enc)
            times = []
            for _ in range(5):
                t = time.perf_counter()
                dec = decode_f32(rp, rate)
                times.append((time.perf_counter() - t) * 1000)
            met = {"sha256": h(enc), "file": "formats/" + rp.name, "bytes": len(enc),
                   "kbps": round(len(enc) * 8 / (len(ref) / rate) / 1000, 1),
                   "ratioToWav": round(len(enc) / len(master), 3), "ffmpegDecodeMsMedian": round(float(np.median(times)), 1),
                   "encoder": "%s; args %s" % (ffv, " ".join(args)), **_align_metrics(ref, dec, rate)}
            rec["renditions"][name] = met
            variants[name] = wav_bytes(dec / max(1.0, float(np.max(np.abs(dec)))), rate)
        rows.append(rec)
        order = BLIND[:]
        rng.shuffle(order)
        labels = ["X", "Y", "Z"]
        blind = []
        for lab, v in zip(labels, order):
            d, name = site.put(variants[v], "blind")
            blind.append({"label": lab, "src": name, "sha256": d})
            key.setdefault(iid, {})[lab] = {"variant": v, "playedFileSha256": d,
                                            "sourceSha256": rec["masterSha256"] if v == "wav" else rec["renditions"][v]["sha256"]}
        page.append({"id": "FMT-" + iid, "item": iid, "title": it["title"], "text": it.get("text") or it.get("label"),
                     "versions": blind})
    (ev / "format-measurements.json").write_text(json.dumps({"ffmpeg": ffv, "rows": rows}, ensure_ascii=False, indent=1) + "\n",
                                                 encoding="utf-8")
    (ev / "blind-key.json").write_text(json.dumps({"note": "NOT served. Reveal only after the listener exported.",
                                                   "key": key}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return {"page": page, "manifest": rows}


if __name__ == "__main__":
    main()
