"""Phase 07-D.1 listening package (toolbox container, offline):

    run-docker.sh <EVIDENCE>/phase07d1/audio python -m teka_audio.package_d1

Keeps EVERYTHING of the 07-D page byte for byte (14 activities, before / corrected 07-D, the decisions pre-loaded by
sha256, real-sound cards with the owner's accepted / refused files, formats) and adds:
  * the 07-D.1 real-sound candidates found in <OUT>/real-sounds/originals/<id>/ (source.json per file; metadata-only
    « real vs imitation » evidence; never listened to by the agent);
  * the 07-D.1 manual download list (<OUT>/real-sounds/manual-download-list.json);
  * the 07-D.1 rule set version, with the proof that no screen changed: rules teka-rules/2026.12.09-d1.1 give the same
    synthesis request for all 70 narrated screens (signature comparison, checks/signatures-*.json), so NO screen is
    re-rendered and every corrected 07-D file keeps its sha256 (and any decision on it).
Synthetic DSP phoneme stand-ins (/s/ /ʃ/ /m/) are labelled « candidat de test local ».
The lesson audio library is never regenerated or written. Outputs (/out): site/, real-sounds/masters/,
package-manifest.json, SITE-SHA256SUMS.
"""
import json
import os
from pathlib import Path
import shutil
import time

import numpy as np

from .audio import normalize, wav_bytes
from .markup import versions
from .package_b1 import decode_f32, ffmpeg, h

APP, OUT, EV = Path("/app"), Path("/out"), Path("/ev")
PREV = EV / "phase07d/audio"
LOCAL_TEST = "candidat de test local"
PLACEHOLDER_NOTE = ("candidat de test local : son synthétique DSP (placeholder d'évaluation locale) à la place de "
                    "l'enregistrement d'un phonème tenu ; aucune voix humaine, jamais en production")


def js(path):
    return json.loads(Path(path).read_text(encoding="utf-8").split("=", 1)[1].strip().rstrip(";"))


def copy_previous_site(site):
    """Copy the 07-D site (audio, img, blind) byte for byte, verified against its SHA256SUMS."""
    sums = {}
    for line in (PREV / "SITE-SHA256SUMS").read_text(encoding="utf-8").splitlines():
        d, rel = line.split("  ", 1)
        sums[rel] = d
    n = 0
    for rel, d in sorted(sums.items()):
        if rel.split("/")[0] not in ("audio", "img", "blind"):
            continue
        b = (PREV / "site" / rel).read_bytes()
        if h(b) != d:
            raise SystemExit("07-D site file changed since its build: " + rel)
        p = site / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b)
        n += 1
    return n


def auto_excerpt(x, ms):
    """Loudest window of `ms` by short-term energy (50 ms frames). A script choice, not a listening choice."""
    win = int(ms * 48)
    if len(x) <= win:
        return None
    fr = 2400
    e = np.array([np.mean(x[i:i + fr] ** 2) for i in range(0, len(x) - fr, fr)])
    k = max(1, win // fr)
    s = np.convolve(e, np.ones(k), "valid")
    i = int(np.argmax(s)) * fr
    return {"startMs": round(i / 48), "endMs": round((i + win) / 48),
            "why": "fenêtre de %d ms la plus énergique (choix automatique par script, PAS par écoute)" % ms}


def process_original(d, meta):
    """Same processing as 07-D (package_d.real_sound_cards): original untouched; mono 48 kHz; trim or excerpt; cap 4 s;
    10 ms fade-in; fade-out; one static gain to -23 LUFS (true peak <= -1.5 dBTP); no EQ, no compression."""
    f = d / meta["file"]
    orig = f.read_bytes()
    if h(orig) != meta["sha256"]:
        raise SystemExit("original changed: " + str(f))
    x = decode_f32(f, 48000)
    seg = meta.get("excerpt")
    if not seg and meta.get("autoExcerptMs"):
        seg = auto_excerpt(x, meta["autoExcerptMs"])
    if seg:
        x = x[int(seg["startMs"] * 48):int(seg["endMs"] * 48)].copy()
        note = "excerpt %d-%d ms (%s)" % (seg["startMs"], seg["endMs"], seg["why"])
    else:
        act = np.where(np.abs(x) > 10 ** (-50 / 20) * max(np.max(np.abs(x)), 1e-9))[0]
        if act.size:
            x = x[max(0, act[0] - 2400):min(len(x), act[-1] + 7200)]
        note = "trim -50 dB rel. (50/150 ms margins)"
    if len(x) > 4 * 48000:
        x = x[:4 * 48000].copy()
        note += "; cap 4 s"
    n = min(9600, len(x) // 4)
    x[:480] *= np.linspace(0, 1, 480)
    x[-n:] *= np.linspace(1, 0, n)
    y, gain = normalize(x, 48000, -23.0, -1.5)
    master = ffmpeg("-f", "f32le", "-ar", "48000", "-ac", "1", "-i", "pipe:0", "-c:a", "pcm_s24le", "-f", "wav",
                    "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact", "pipe:1",
                    inp=y.astype("<f4").tobytes())
    proc = ("decode -> mono 48 kHz; %s; 10 ms fade-in, %d ms fade-out; one static gain to -23 LUFS (true peak <= "
            "-1.5 dBTP; gain %.1f dB); no EQ, no compression; original untouched" % (note, n // 48, gain))
    return master, wav_bytes(y, 48000), round(len(y) * 1000 / 48000), proc, seg


def main():
    t0 = time.time()
    site = OUT / "site"
    if site.exists():
        shutil.rmtree(site)  # derived view; every byte also lives in the 07-D site / evidence originals
    site.mkdir(parents=True)
    page = js(PREV / "site/data.js")
    copied = copy_previous_site(site)
    manifest = []

    def put(data, role, extra):
        d = h(data)
        name = "audio/%s.wav" % d[:20]
        p = site / name
        if p.exists() and h(p.read_bytes()) != d:
            raise RuntimeError("site name collision " + name)
        p.write_bytes(data)
        manifest.append({"sha256": d, "role": role, **{k: extra[k] for k in ("sampleId", "origin") if k in extra}})
        return {"src": name, "sha256": d, "preDecisions": [], **extra}

    # ---- activities: unchanged files; only the placeholder wording is made explicit (« candidat de test local »)
    n_ph = 0
    for a in page["activities"]:
        for st in a["steps"]:
            af = st.get("after") or {}
            if af.get("placeholder"):
                af["placeholderNote"] = PLACEHOLDER_NOTE
                af["placeholderLabel"] = LOCAL_TEST
                n_ph += 1
                for s in st.get("slots", []):
                    if s["soundId"].startswith("phoneme."):
                        s["nature"] = s["nature"] + " — " + LOCAL_TEST + " (son synthétique DSP)"

    # ---- real sounds: 07-D cards kept as they are; 07-D.1 originals appended to their card
    cards = {c["sound"]: c for c in page["realSounds"]}
    root = OUT / "real-sounds/originals"
    new = []
    for d in sorted(p for p in root.iterdir() if p.is_dir()) if root.exists() else []:
        meta = json.loads((d / "source.json").read_text(encoding="utf-8"))
        if meta.get("excluded"):
            print("real sound excluded:", d.name, meta["excluded"][:80])
            continue
        master, deliv, dur, proc, seg = process_original(d, meta)
        mdir = OUT / "real-sounds/masters"
        mdir.mkdir(parents=True, exist_ok=True)
        (mdir / (h(master) + ".wav")).write_bytes(master)
        s = put(deliv, "real", {
            "sampleId": "R07D1-%s" % d.name, "license": meta["licenseShortName"], "licenseUrl": meta.get("licenseUrl"),
            "author": meta.get("author"), "sourcePage": meta.get("sourcePage"), "attribution": meta.get("attribution"),
            "originalSha256": meta["sha256"], "masterSha256": h(master), "durationMs": dur, "processing": proc,
            "suitability": meta.get("suitability", ""), "realVsImitation": meta.get("realVsImitationEvidence", ""),
            "site": meta.get("site"), "new07d1": True, "excerpt": seg,
            "nature": "enregistrement réel d'animal selon les métadonnées de la source (pas une imitation humaine, pas un "
                      "son synthétique ; non écouté par l'agent)",
            "origin": "07-D.1 candidate (%s)" % d.name})
        cards[meta["sound"]]["samples"].append(s)
        new.append(s["sampleId"])
    ml = OUT / "real-sounds/manual-download-list.json"
    if ml.exists():
        for c in cards.values():
            c["manual"] = []
        for m in json.loads(ml.read_text(encoding="utf-8")):
            if m.get("animal") in cards:
                cards[m["animal"]]["manual"].append({k: m.get(k) for k in (
                    "site", "pageUrl", "title", "licenceAsShownOnPage", "licenceVerifiedOnPage", "requiredFilename",
                    "whyManual")})
    for c in page["realSounds"]:
        c["samples"].sort(key=lambda s: ({"accepter": 0, None: 1, "refuser": 2}.get(
            (s["preDecisions"][-1]["decision"] if s["preDecisions"] else None), 1), 0 if s.get("new07d1") else 1, s["sampleId"]))

    sig = {}
    for v in ("old", "new"):
        p = OUT / "checks" / ("signatures-%s.json" % v)
        if p.exists():
            sig[v] = json.loads(p.read_text(encoding="utf-8"))
    diffs = [k for k in sig.get("old", {}) if sig["old"][k][0] != sig.get("new", {}).get(k, [None])[0]]
    if not sig or diffs:
        raise SystemExit("signature comparison missing or not identical (%s): re-render the affected screens first" % diffs)

    body = {"schema": "teka-v2-listening-07d1-page/1", "activities": page["activities"], "realSounds": page["realSounds"],
            "formats": page["formats"], "pipeline": versions(), "pipeline07d": page["pipeline"],
            "screensChanged": [], "screensCompared": len(sig["old"]),
            "rerenderNote": "Règles 07-D.1 (teka-rules/2026.12.09-d1.1) : même demande à la voix pour les %d écrans "
                            "(signatures comparées, 0 différence) : aucun écran regénéré, chaque fichier corrigé garde son "
                            "SHA-256 et vos décisions." % len(sig["old"]),
            "stats": {**page["stats"], "newRealCandidates07d1": len(new), "placeholderScreens": n_ph},
            "build07d": page["build"], "ownerExports": page["ownerExports"]}
    build = h(json.dumps(body, ensure_ascii=False, sort_keys=True).encode())[:16]
    out = {**body, "build": build}
    (site / "data.js").write_text("window.LISTENING_07D1 = " + json.dumps(out, ensure_ascii=False, indent=1) + ";\n",
                                  encoding="utf-8")
    for f in ("index.html", "app.js", "style.css", "activites.html", "activites.js"):
        shutil.copy(APP / "listening/site-07d1" / f, site / f)
    sums = ["%s  %s" % (h(p.read_bytes()), p.relative_to(site)) for p in sorted(site.rglob("*")) if p.is_file()]
    (OUT / "SITE-SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8")
    (OUT / "package-manifest.json").write_text(json.dumps({
        "schema": "teka-v2-listening-07d1-manifest/1", "build": build, "build07d": page["build"],
        "gitCommit": os.environ.get("TEKA_GIT_COMMIT", "unknown"), "pipeline": versions(),
        "copiedFrom07d": copied, "newFiles": manifest, "newRealCandidates": new, "screensChanged": [],
        "ownerExports": page["ownerExports"]}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("build", build, "copied07d", copied, "new", new, "placeholders", n_ph, "seconds", round(time.time() - t0))


if __name__ == "__main__":
    main()
