"""Phase 07-D comparison package (toolbox container, offline):

    run-docker.sh <EVIDENCE>/phase07d/audio python -m teka_audio.package_d

For a REPRESENTATIVE set of complete activities (listening/samples-07d.json; PS, MS, GS) every screen gets:
  * « avant » : the current lesson clip, and the 07-C page narration of the same text when there was one (same bytes);
  * « corrigé 07-D » : a new render from the narration markup (lexicon + rule registry versions recorded), or, when the
    07-D synthesis plan is identical (same phonemes, pauses, slots, voice settings) to a file the owner already
    accepted, those accepted bytes reused unchanged (no new listening needed: the decision is on that sha256);
  * every decision already recorded in the ledger for the exact sha256, shown and not re-asked.
Real animal sounds: the owner's 07-C decisions per file (accepted / refused) are carried by sha256; undecided candidates
and any new 07-D originals are offered for listening. The lesson audio library is never regenerated or written.
Outputs (/out): store/ (append-only), site/ (derived), real-sounds/ (new originals' masters/delivery), package-manifest.json,
SITE-SHA256SUMS.
"""
import json
import os
from pathlib import Path
import shutil
import time

import numpy as np

from .audio import normalize, wav_bytes
from .ledger_d import decisions_by_sha
from .markup import auto_markup, strip, to_ssml, versions
from .package import short_plan
from .package_b1 import Site, decode_f32, ffmpeg, h, media_bytes, media_index
from .plan import Planner
from .profiles import load_profile, make_provider
from .render import check_provenance, render
from .store import AppendOnlyStore

APP, OUT, EV = Path("/app"), Path("/out"), Path("/ev")
DOCS = Path("/repo-docs")
C07 = EV / "phase07c/audio"
STORES = [EV / "phase07b-audio/store", EV / "phase07b1/audio/store", EV / "phase07c/audio/store"]
PLACEHOLDER = "placeholder d'évaluation locale"
ACCEPT = ("correct", "accepter")
STEPS = (("intro", "Introduction", None), ("prompt", "Consigne", None),
         ("retry", "Pas encore", "L'enfant touche une mauvaise réponse"),
         ("help", "Aide", "Après deux essais, l'aide"), ("positive", "Bravo", "L'enfant touche la bonne réponse"))


def js(path, var):
    return json.loads(Path(path).read_text(encoding="utf-8").split("=", 1)[1].strip().rstrip(";"))


def signature(plan_or_prov_plan, settings):
    """What the voice is asked to say: speech phonemes, pauses, slots + voice settings. Equal signature = same request."""
    segs = []
    for s in plan_or_prov_plan["segments"]:
        if s["type"] == "speech":
            segs.append(("speech", s["phonemes"]))
        elif s["type"] == "pause":
            segs.append(("pause", s["ms"]))
        else:
            segs.append(("slot", s["soundId"]))
    keep = {k: settings.get(k) for k in ("voice", "lengthScale", "noiseScale", "noiseWScale", "leadMs", "tailMs")}
    return json.dumps([segs, keep], ensure_ascii=False, sort_keys=True)


def accepted_signatures(pre):
    """signature -> accepted sha256 (owner « correct »/« accepter », not a DSP placeholder), from earlier stores."""
    out = {}
    for st in STORES:
        pdir = st / "provenance"
        if not pdir.exists():
            continue
        for p in sorted(pdir.glob("*.json")):
            sha = p.name.split(".")[0]
            decs = [d for d in pre.get(sha, []) if d.get("decision")]
            if not decs or decs[-1]["decision"] not in ACCEPT:
                continue
            prov = json.loads(p.read_text(encoding="utf-8"))
            if prov["plan"].get("needsRecording"):
                continue  # contains a slot stand-in: never reused as a narration
            wav = st / "audio" / (sha + ".wav")
            if wav.exists():
                out.setdefault(signature(prov["plan"], prov["settings"]), (sha, wav, decs[-1]))
    return out


def main():
    t0 = time.time()
    spec = json.loads((APP / "listening/samples-07d.json").read_text(encoding="utf-8"))
    profile = load_profile(spec["profile"])
    provider = make_provider(profile)
    git = os.environ.get("TEKA_GIT_COMMIT", "unknown")
    store = AppendOnlyStore(OUT / "store")
    site = Site(OUT / "site")
    ledger = json.loads((DOCS / "v2-phase07d/audio/decisions-ledger.json").read_text(encoding="utf-8"))
    pre = decisions_by_sha(ledger)
    acc_sig = accepted_signatures(pre)
    planner = Planner(provider)
    idx = media_index()
    c_acts = js(C07 / "site/data-activities.js", "x")["activities"]
    c_page = js(C07 / "site/data.js", "x")
    prev07c = {}
    for ac in c_acts:
        for st in ac["steps"]:
            for a in st["audio"]:
                if a["kind"] in ("accepted", "corrected"):
                    prev07c.setdefault((ac["grade"], st.get("text")), a)
    manifest = []

    def put(data, role, extra):
        d, name = site.put(data)
        manifest.append({"sha256": d, "role": role, **{k: v for k, v in extra.items() if k in (
            "stepId", "provenance", "planSha256", "markupSha256", "origin", "sampleId")}})
        return {"src": name, "sha256": d, "preDecisions": pre.get(d, []), **extra}

    # ---------------------------------------------------------------- real sounds (carried by sha256 + new originals)
    real = real_sound_cards(spec, c_page, site, put, pre)
    best_real = {}
    for card in real:
        acc = [s for s in card["samples"] if s["preDecisions"] and s["preDecisions"][-1]["decision"] == "accepter"]
        if acc:
            best_real[card["soundId"]] = acc[0]

    # ---------------------------------------------------------------- activities
    activities = []
    stats = {"rendered": 0, "reusedAccepted": 0, "dspPlaceholder": 0}
    for ac in spec["activities"]:
        d = json.loads((Path("/content/v2") / ac["file"]).read_text(encoding="utf-8"))
        lesson = d["fixture"]["lesson"]
        a = [x for x in lesson["activities"] if x["key"] == ac["activity"]][0]
        grade = d["fixture"]["grade"]
        p = a.get("params", {})
        pics = pictures(a, p, idx, site)
        steps = []
        for role, label, child in STEPS:
            text = a[role + "Fr"]
            mk = ac.get("markup", {}).get(role) or auto_markup(text)
            if strip(mk) != text:
                raise SystemExit("markup does not strip to the displayed text: %r -> %r" % (mk, strip(mk)))
            ref = a[role + "Audio"]
            mref = "%s@%s" % (ref["mediaId"], ref["version"])
            sid = "%s-%s" % (ac["id"], role)
            before = []
            if mref in idx:
                lb, lext = media_bytes(idx[mref])
                before.append(put(lb, "lesson", {"kind": "lesson", "label": "Clip actuel de la leçon (%s)" % mref,
                                                 "mediaRef": mref, "stepId": sid, "origin": "lesson media root"}))
            else:
                before.append({"kind": "missing", "label": "Clip de leçon %s absent des racines média locales" % mref})
            c = prev07c.get((grade, text))
            if c is not None:
                cb = (C07 / "site" / c["src"]).read_bytes()
                assert h(cb) == c["sha256"]
                if all(b.get("sha256") != c["sha256"] for b in before):
                    before.append(put(cb, "previous", {"kind": "07c", "label": "Narration de la page 07-C (" + (
                        c.get("sampleId") or "rendu 07-C") + ")", "stepId": sid, "origin": "07-C page (same bytes)"}))
            plan = planner.build_markup("07d:" + sid, mk, grade, {"lessonId": d["lessonId"], "mediaRef": mref,
                                                                  "activity": ac["activity"], "role": role})
            settings = {"voice": profile["voice"], "lengthScale": profile["lengthScale"][grade],
                        "noiseScale": profile["noiseScale"], "noiseWScale": profile["noiseWScale"],
                        "leadMs": plan["lead_ms"], "tailMs": plan["tail_ms"]}
            hit = acc_sig.get(signature(plan, settings))
            if hit:
                sha, wav, dec = hit
                after = put(wav.read_bytes(), "corrected", {
                    "kind": "unchanged", "label": "Inchangé : même demande à la voix qu'un fichier déjà accepté (réutilisé à l'identique)",
                    "stepId": sid, "planSha256": plan["planSha256"], "markupSha256": plan["markupSha256"],
                    "origin": "reused accepted bytes (identical synthesis plan)"})
                stats["reusedAccepted"] += 1
            else:
                data, prov = render(plan, provider, profile, "07d:" + sid, git, preview_slots="dsp")
                assert not check_provenance(prov, data)
                _, pf = store.put(data, prov)
                after = put(data, "corrected", {
                    "kind": "corrected", "label": "Corrigé 07-D (nouveau fichier)", "stepId": sid,
                    "planSha256": plan["planSha256"], "markupSha256": plan["markupSha256"],
                    "provenance": "store/provenance/" + pf.name, "durationMs": prov["output"]["durationMs"],
                    "technical": {k: prov["output"].get(k) for k in ("lufs", "truePeakDbtp", "clippedSamples", "durationMs")},
                    "origin": "07-D render"})
                stats["rendered"] += 1
            if plan["needsRecording"]:
                after["placeholder"] = True
                after["placeholderNote"] = ("contient un son synthétique DSP (%s) à la place de l'enregistrement d'un "
                                            "phonème tenu : jamais en production" % PLACEHOLDER)
                stats["dspPlaceholder"] += 1
            st = {"key": role, "id": sid, "label": label, "child": child, "text": text, "markup": mk,
                  "ssml": to_ssml(mk, grade), "plan": short_plan(plan), "before": before, "after": after,
                  "imitation": any(s.get("imitation") for s in plan["segments"] if s["type"] == "speech"),
                  "slots": [{"soundId": s["soundId"], "nature": s["nature"]} for s in plan["segments"]
                            if s["type"] == "recording_slot"]}
            if role == "intro" and a.get("introIllustration"):
                st["picture"] = img(a["introIllustration"], idx, site)
            if role != "intro" and pics:
                st["choices"] = pics
            steps.append(st)
            rs = ac.get("realSoundAfter", {}).get(role)
            if rs:
                s = best_real.get(rs)
                if s is None:
                    steps.append({"key": role + "-real", "id": sid + "-real", "label": "Son réel (proposition)",
                                  "text": "Aucun enregistrement réel accepté pour %s : rien n'est joué." % rs,
                                  "realMissing": rs})
                else:
                    steps.append({"key": role + "-real", "id": sid + "-real", "label": "Son réel (proposition)",
                                  "text": "Enregistrement réel joué après l'imitation par la voix (proposition ; rien "
                                          "n'est publié).", "real": {k: s.get(k) for k in (
                                              "src", "sha256", "sampleId", "license", "author", "attribution",
                                              "sourcePage", "preDecisions", "nature")}})
        activities.append({"id": ac["id"], "grade": grade, "lessonId": d["lessonId"], "date": d["fixture"]["plannedDate"],
                           "title": lesson["titleFr"], "activity": a["key"], "kind": a["kind"], "why": ac["why"],
                           "contentFile": "content/v2/" + ac["file"], "steps": steps})
        print("activity", ac["id"], [(s["key"], (s.get("after") or {}).get("kind")) for s in steps], flush=True)

    fmt = {"round1": ledger.get("formatBlindTest"), "round2": ledger.get("formatBlindTestRound2")}
    body = {"schema": "teka-v2-listening-07d-page/1", "activities": activities, "realSounds": real, "formats": fmt,
            "pipeline": versions(), "stats": stats,
            "ownerExports": [{"phase": i["id"], "sha256": i["exportSha256"]} for i in ledger["imports"]]}
    build = h(json.dumps(body, ensure_ascii=False, sort_keys=True).encode())[:16]
    page = {**body, "build": build}
    (site.root / "data.js").write_text("window.LISTENING_07D = " + json.dumps(page, ensure_ascii=False, indent=1) + ";\n",
                                       encoding="utf-8")
    for f in ("index.html", "app.js", "style.css", "activites.html", "activites.js"):
        shutil.copy(APP / "listening/site-07d" / f, site.root / f)
    sums = ["%s  %s" % (h(p.read_bytes()), p.relative_to(site.root)) for p in sorted(site.root.rglob("*")) if p.is_file()]
    (OUT / "SITE-SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8")
    (OUT / "package-manifest.json").write_text(json.dumps({
        "schema": "teka-v2-listening-07d-manifest/1", "build": build, "gitCommit": git, "profile": spec["profile"],
        "engine": provider.describe(), "pipeline": versions(), "stats": stats, "files": manifest,
        "realSounds": real, "ownerExports": body["ownerExports"]}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("build", build, "files", len(manifest), "stats", stats, "seconds", round(time.time() - t0))


def img(ref, idx, site):
    m = idx["%s@%s" % (ref["mediaId"], ref["version"])]
    b, ext = media_bytes(m)
    _, name = site.put(b, "img", ext)
    return {"src": name, "alt": m.get("altFr", ""), "mediaRef": "%s@%s" % (ref["mediaId"], ref["version"]), "sha256": m["sha256"]}


def pictures(a, p, idx, site):
    if p.get("correctKey"):
        good = {p["correctKey"]}
    elif p.get("groups") and p.get("target") in ("most", "least"):
        qs = [g["quantity"] for g in p["groups"]]
        want = max(qs) if p["target"] == "most" else min(qs)
        good = {g["key"] for g in p["groups"] if g["quantity"] == want}
    else:
        good = {t.get("key") for t in p.get("targets", [])}
    out = []
    for k in ("choices", "groups", "targets", "cards"):
        for c in p.get(k, []):
            if not isinstance(c, dict) or "illustration" not in c:
                continue
            try:
                pic = img(c["illustration"], idx, site)
            except KeyError:
                continue
            out.append({**pic, "label": c.get("labelFr"), "quantity": c.get("quantity"), "correct": c.get("key") in good})
    return out


# ---------------------------------------------------------------- real sounds
def real_sound_cards(spec, c_page, site, put, pre):
    """07-C candidates with their exact bytes (decisions carried by sha256) + new 07-D originals (to listen)."""
    by_sound = {c["sound"]: {**c, "samples": []} for c in spec["realSoundCards"]}
    for it in c_page["items"]:
        if it.get("section") != "H":
            continue
        snd = it.get("soundId", "").split(".")[-1]
        if snd not in by_sound:
            continue
        by_sound[snd]["usedBy"] = it.get("usedBy")
        by_sound[snd]["manual"] = it.get("manual", [])
        for s in it["samples"]:
            b = (C07 / "site" / s["src"]).read_bytes()
            assert h(b) == s["sha256"], s["sampleId"]
            by_sound[snd]["samples"].append(put(b, "real", {
                "sampleId": s["sampleId"], "license": s.get("license"), "licenseUrl": s.get("licenseUrl"),
                "author": s.get("author"), "sourcePage": s.get("sourcePage"), "attribution": s.get("attribution"),
                "originalSha256": s.get("originalSha256"), "processing": s.get("processing"),
                "suitability": s.get("suitability"), "durationMs": s.get("durationMs"),
                "nature": "enregistrement réel d'animal (pas une imitation humaine, pas un son synthétique)",
                "origin": "07-C page (same bytes)"}))
    ml = OUT / "real-sounds/manual-download-list.json"
    if ml.exists():
        for c in by_sound.values():
            c["manual"] = []
        for m in json.loads(ml.read_text(encoding="utf-8")):
            if m.get("animal") in by_sound:
                by_sound[m["animal"]]["manual"].append({k: m.get(k) for k in (
                    "site", "pageUrl", "title", "licenceAsShownOnPage", "licenceVerifiedOnPage", "requiredFilename")})
    root = OUT / "real-sounds/originals"
    if root.exists():
        for d in sorted(p for p in root.iterdir() if p.is_dir()):
            meta = json.loads((d / "source.json").read_text(encoding="utf-8"))
            if meta.get("excluded"):
                print("real sound excluded:", d.name, meta["excluded"][:80])
                continue
            f = d / (meta.get("file") or meta["originalFilename"])
            orig = f.read_bytes()
            if h(orig) != meta["sha256"]:
                raise SystemExit("original changed: " + str(f))
            x = decode_f32(f, 48000)
            seg = meta.get("excerpt")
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
            mdir = OUT / "real-sounds/masters"
            mdir.mkdir(parents=True, exist_ok=True)
            (mdir / (h(master) + ".wav")).write_bytes(master)
            deliv = wav_bytes(y, 48000)
            snd = meta["sound"]
            if snd not in by_sound:
                continue
            by_sound[snd]["samples"].append(put(deliv, "real", {
                "sampleId": "R07D-%s" % d.name, "license": meta["licenseShortName"], "licenseUrl": meta.get("licenseUrl"),
                "author": meta.get("author"), "sourcePage": meta.get("sourcePage"), "attribution": meta.get("attribution"),
                "originalSha256": meta["sha256"], "masterSha256": h(master), "durationMs": round(len(y) * 1000 / 48000),
                "processing": "decode -> mono 48 kHz; %s; 10 ms fade-in, %d ms fade-out; one static gain to -23 LUFS "
                              "(true peak <= -1.5 dBTP; gain %.1f dB); no EQ, no compression; original untouched"
                              % (note, n // 48, gain),
                "suitability": meta.get("suitability", ""), "new07d": True,
                "nature": "enregistrement réel d'animal (pas une imitation humaine, pas un son synthétique)",
                "origin": "07-D candidate (%s)" % d.name}))
    out = []
    for c in spec["realSoundCards"]:
        card = by_sound[c["sound"]]
        card["samples"].sort(key=lambda s: ({"accepter": 0, None: 1, "refuser": 2}.get(
            (s["preDecisions"][-1]["decision"] if s["preDecisions"] else None), 1), s["sampleId"]))
        out.append(card)
    return out


if __name__ == "__main__":
    main()
