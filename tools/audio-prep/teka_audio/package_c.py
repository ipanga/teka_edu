"""Phase 07-C owner listening package (toolbox container, offline):

    run-docker.sh <EVIDENCE>/phase07c/audio/pkg python -m teka_audio.package_c

Base: the 07-B.1 page the owner heard (/ev/phase07b1/audio, read-only). Every 07-B.1 file is copied byte for byte (sha256
checked) and carries the owner's decisions of 07-B and 07-B.1 as « Déjà décidé » (by sha256 only). Adds:
  * I-PS-POS-OQLF-07c: the regeneration the owner asked for (« plus de » = [plys] in that exact sentence);
  * genuine animal-sound candidates (originals append-only with licence records; normalized derivatives separately);
  * complete audio-guided activities (PS, MS, GS) sequenced as a child hears them (aperçu, non publié);
  * the revealed result of the 07-B.1 blind format test and a second blind round for the per-category policy;
  * a delivery sample (TD-5 §3): per-category renditions for real-browser tests (not the lesson library).
Outputs (/out): store/ (append-only), site/ (derived), real-sounds/, formats/, delivery-sample/, format-eval/ (keys, NOT
served), package-manifest.json, SITE-SHA256SUMS. Lesson audio, lesson manifests and the media store are never written.
"""
import json
import os
from pathlib import Path
import random
import shutil
import subprocess
import time

import numpy as np

from .audio import normalize, read_wav_bytes, wav_bytes
from .package import short_plan
from .package_b1 import Site, _align_metrics, decode_f32, ffmpeg, h, load_owner_decisions, media_bytes, media_index
from .plan import PAUSES, Planner
from .profiles import load_profile, make_provider
from .render import check_provenance, render
from .store import AppendOnlyStore

APP, OUT, EV = Path("/app"), Path("/out"), Path("/ev")
PREV = EV / "phase07b1/audio"
EXPORT_B1 = EV / "phase07c/owner-input/teka-ecoute-07b1-5cff2886253c34ff-2026-12-08T16-01-15-980Z.json"
EXPORT_B1_SHA = "870806daa661be6744154ff20c1f59be054f0ab1db41e4b236c7c7be9b381eaa"
REAL_ROOTS = [EV / "phase07b1/audio/real-sounds/originals", EV / "phase07c/audio/real-sounds/originals"]
PLACEHOLDER = "placeholder d'évaluation locale"
DSP_IDS = {"A-U24-dsp", "A-U25-dsp", "G-S-DIAG-07b1", "G-CH-DSP-07b1", "G-M-DSP-07b1"}
LICENCE_RANK = {"cc0": 0, "public domain": 0, "pd": 0, "cc by": 1, "cc by-sa": 2}


def lic_rank(lic):
    lic = (lic or "").lower()
    if "sa" in lic and "by" in lic:
        return 2
    if lic.startswith("cc by"):
        return 1
    if "cc0" in lic or "public domain" in lic or lic.startswith("pd"):
        return 0
    return 3


def load_b1_decisions():
    raw = EXPORT_B1.read_bytes()
    assert h(raw) == EXPORT_B1_SHA, "07-B.1 owner export changed"
    exp = json.loads(raw)
    by_sha = {}
    for f in exp["files"]:
        if f["decision"] is None and not f["comment"]:
            continue
        by_sha.setdefault(f["sha256"], []).append(
            {"from": "07-B.1, export du 2026-12-08 (%s)" % exp["listener"], "sampleId": f["sampleId"],
             "decision": f["decision"], "comment": f["comment"], "at": f["updatedAt"],
             **({"scope": PLACEHOLDER} if f["sampleId"] in DSP_IDS and f["decision"] == "accepter" else {})})
    return exp, by_sha


def main():
    t0 = time.time()
    spec = json.loads((APP / "listening/samples-07c.json").read_text(encoding="utf-8"))
    profile = load_profile(spec["profile"])
    provider = make_provider(profile)
    git = os.environ.get("TEKA_GIT_COMMIT", "unknown")
    store = AppendOnlyStore(OUT / "store")
    site = Site(OUT / "site")
    prev = json.loads((PREV / "site/data.js").read_text(encoding="utf-8").split("=", 1)[1].strip().rstrip(";"))
    pre07b, _cards = load_owner_decisions()
    exp_b1, pre07b1 = load_b1_decisions()
    manifest = []
    planners = {}

    def planner(dis=(), policy=None):
        key = (dis, json.dumps(policy, sort_keys=True) if policy else None)
        if key not in planners:
            planners[key] = Planner(provider, policy=policy or PAUSES, disabled_rules=dis)
        return planners[key]

    def pre_for(sha):
        return pre07b.get(sha, []) + pre07b1.get(sha, [])

    def sample(role, sid, data, extra=None, label=None):
        d, name = site.put(data)
        s = {"role": role, "roleLabel": label, "sampleId": sid, "src": name, "sha256": d, "preDecisions": pre_for(d)}
        s.update(extra or {})
        manifest.append({"sampleId": sid, "role": role, "sha256": d,
                         **{k: v for k, v in (extra or {}).items() if k in ("planSha256", "provenance", "origin")}})
        return s

    def render_new(uid, plan, preview=False):
        data, prov = render(plan, provider, profile, uid, git, preview_slots=preview)
        assert not check_provenance(prov, data)
        _, pf = store.put(data, prov)
        return data, prov, "store/provenance/" + pf.name

    # ------------------------------------------------------------ 07-B.1 items, same bytes, decisions pre-loaded
    items = []
    for e in prev["items"]:
        if e["section"] == "H":
            continue  # rebuilt below with every real-sound candidate
        entry = {k: v for k, v in e.items() if k != "samples"}
        entry["samples"] = []
        for s in e.get("samples", []):
            data = (PREV / "site" / s["src"]).read_bytes()
            assert h(data) == s["sha256"], s["sampleId"]
            extra = {k: v for k, v in s.items() if k not in ("role", "roleLabel", "sampleId", "src", "sha256", "preDecisions")}
            label = s["roleLabel"]
            if s["sampleId"] in DSP_IDS:
                extra["placeholder"] = True
                label = label + " — " + PLACEHOLDER
            role = s["role"]
            if s["sampleId"] == "I-PS-POS-OQLF-07b":
                role, label = "previous", "Candidat 07-B ([ply], « à regénérer » le 8 décembre)"
            extra.setdefault("origin", "07-B.1 page (same bytes)")
            entry["samples"].append(sample(role, s["sampleId"], data, extra, label))
        if e["id"] == "I-PS-POS-OQLF":
            r = spec["regenerate"]["I-PS-POS-OQLF"]
            entry.update({"title": r["title"], "expect": r["expect"], "issue": r["issue"]})
            plan = planner().build(r["uid"], e["text"], e["grade"], e.get("source"))
            data, prov, pf = render_new(r["uid"], plan)
            entry["samples"].append(sample("corrected", r["sampleId"], data, {
                "plan": short_plan(plan), "planSha256": plan["planSha256"], "provenance": pf,
                "durationMs": prov["output"]["durationMs"], "needsRecording": plan["needsRecording"],
                "origin": "07-C render (all current rules; PLUS-DE-QUANTITY on)"}, label="Candidat 07-C ([plys])"))
        if e.get("card") and e["section"] == "G":
            entry["placeholderNote"] = ("Les sons synthétiques de cette section sont des « %s » : jamais une voix, jamais "
                                        "un fichier de production." % PLACEHOLDER)
        items.append(entry)
        print(e["id"], [(x["role"], x["sha256"][:10]) for x in entry["samples"]], flush=True)

    real = real_sounds(spec, items, site, sample, prev)
    activities = build_activities(spec, provider, profile, git, site, store, planner, items, real)
    fmt = build_formats(spec, items, site, real)
    delivery = build_delivery_sample(spec, items, real)

    sections = [s for s in prev["sections"]]
    for s in sections:
        if s["id"] == "H":
            s.update(spec["sectionH"])
        if s["id"] == "G":
            s["intro"] = s["intro"] + " Les sons synthétiques DSP sont des « %s »." % PLACEHOLDER
    body = {"schema": "teka-v2-listening-07c-page/1", "sections": sections, "items": items,
            "formats": fmt["page"], "formatsRound1": fmt["round1"]}
    build = h(json.dumps(body, ensure_ascii=False, sort_keys=True).encode())[:16]
    page = {**body, "build": build, "ownerExports": [
        {"phase": "07-B", "sha256": "d1f0415a055af0ec22b509ac7beef26f6cf9d677691fe91052e3d32dadfdaa23"},
        {"phase": "07-B.1", "sha256": EXPORT_B1_SHA, "file": EXPORT_B1.name}]}
    (site.root / "data.js").write_text("window.LISTENING_07C = " + json.dumps(page, ensure_ascii=False, indent=1) + ";\n",
                                       encoding="utf-8")
    (site.root / "data-activities.js").write_text("window.ACTIVITIES_07C = " + json.dumps(
        {"build": build, "activities": activities}, ensure_ascii=False, indent=1) + ";\n", encoding="utf-8")
    for f in ("index.html", "app.js", "style.css", "activites.html", "activites.js"):
        shutil.copy(APP / "listening/site-07c" / f, site.root / f)
    sums = ["%s  %s" % (h(p.read_bytes()), p.relative_to(site.root)) for p in sorted(site.root.rglob("*")) if p.is_file()]
    (OUT / "SITE-SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8")
    (OUT / "package-manifest.json").write_text(json.dumps({
        "schema": "teka-v2-listening-07c-manifest/1", "build": build, "gitCommit": git, "profile": spec["profile"],
        "engine": provider.describe(), "basePackage": {"build": prev["build"], "path": "phase07b1/audio"},
        "ownerExports": page["ownerExports"], "samples": manifest, "realSounds": real,
        "activityAudio": [a for ac in activities for st in ac["steps"] for a in st["audio"]],
        "formats": fmt["manifest"], "deliverySample": delivery}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("build", build, "samples", len(manifest), "seconds", round(time.time() - t0))


# ---------------------------------------------------------------- real sounds
def real_sounds(spec, items, site, sample, prev):
    """Normalize every original (append-only, licence in source.json) into a 48 kHz/24-bit master and a delivery WAV."""
    out = OUT / "real-sounds"
    (out / "delivery").mkdir(parents=True, exist_ok=True)
    (out / "masters").mkdir(parents=True, exist_ok=True)
    recs = []
    cards = {c["sound"]: c for c in spec["animalCards"]}
    prev_cards = {e["id"]: e for e in prev["items"] if e["section"] == "H"}
    entries = {}
    for c in spec["animalCards"]:
        base = prev_cards.get(c["id"], {})
        entries[c["sound"]] = {"id": c["id"], "section": "H", "title": c["title"], "expect": c["expect"], "card": True,
                               "soundId": c["soundId"], "label": c["label"], "request": c["request"],
                               "status": "needs_recording", "spec": c["spec"], "why": c["why"],
                               "usedBy": c["usedBy"], "issue": None, "ownerComment07b": base.get("ownerComment07b", ""),
                               "manual": [], "samples": []}
    manual = []
    ml = EV / "phase07c/audio/real-sounds/manual-download-list.json"
    if ml.exists():
        manual = json.loads(ml.read_text(encoding="utf-8"))
        for m in manual:
            if m.get("animal") in entries:
                entries[m["animal"]]["manual"].append({k: m.get(k) for k in ("site", "pageUrl", "title", "licenceAsShownOnPage",
                                                                             "licenceVerifiedOnPage", "requiredFilename")})
    for root in REAL_ROOTS:
        if not root.exists():
            continue
        for d in sorted(p for p in root.iterdir() if p.is_dir()):
            meta_p = d / "source.json"
            if not meta_p.exists():
                continue
            meta = json.loads(meta_p.read_text(encoding="utf-8"))
            rid = "%s/%s" % (root.parent.parent.parent.name, d.name)
            if d.name in spec["excludeReal"]:
                recs.append({"dir": rid, "excluded": spec["excludeReal"][d.name]})
                continue
            files = [p for p in d.iterdir() if p.name != "source.json" and p.is_file() and not p.name.startswith(".")]
            if len(files) != 1:
                recs.append({"dir": rid, "problem": "expected exactly one original file"})
                continue
            orig = files[0].read_bytes()
            if meta.get("sha256") and meta["sha256"] != h(orig):
                recs.append({"dir": rid, "problem": "sha256 differs from source.json"})
                continue
            x = decode_f32("file:" + str(files[0]), 48000)
            seg = spec["segments"].get(d.name)
            note = "trim -50 dB rel. (50/150 ms margins); cap 4 s with 200 ms fade"
            if seg:
                a, b = int(seg["startMs"] * 48), int(seg["endMs"] * 48)
                x = x[a:b].copy()
                f = min(4800, len(x) // 4)
                x[:480] *= np.linspace(0, 1, 480)
                x[-f:] *= np.linspace(1, 0, f)
                note = "excerpt %d-%d ms (%s); 10 ms fade-in, %d ms fade-out" % (seg["startMs"], seg["endMs"], seg["why"],
                                                                                 f // 48)
            else:
                act = np.where(np.abs(x) > 10 ** (-50 / 20) * max(np.max(np.abs(x)), 1e-9))[0]
                if act.size:
                    x = x[max(0, act[0] - 2400):min(len(x), act[-1] + 7200)]
                cap = 4 * 48000
                if len(x) > cap:
                    x = x[:cap].copy()
                    x[-9600:] *= np.linspace(1, 0, 9600)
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
            lic = meta.get("licenseShortName")
            rec = {"dir": rid, "sound": meta.get("sound"), "originalSha256": h(orig), "originalFile": files[0].name,
                   "originalBytes": len(orig), "masterSha256": h(master), "master": "48 kHz / 24-bit WAV mono",
                   "deliverySha256": h(deliv), "delivery": "48 kHz / 16-bit WAV mono, -23 LUFS, true peak <= -1.5 dBTP",
                   "gainDb": gain, "durationMs": round(len(y) * 1000 / 48000), "license": lic, "licenseRank": lic_rank(lic),
                   "licenseUrl": meta.get("licenseUrl"), "author": meta.get("author"), "sourcePage": meta.get("sourcePage"),
                   "attribution": meta.get("attribution") or meta.get("attributionString"),
                   "suitability": meta.get("suitability") or meta.get("notes"), "agentListened": False,
                   "processing": "ffmpeg decode -> mono 48 kHz; " + note + "; one static gain to -23 LUFS (true peak <= "
                                 "-1.5 dBTP); no EQ, no compression; original kept untouched"}
            recs.append(rec)
            ent = entries.get(meta.get("sound"))
            if ent is not None:
                ent["samples"].append(sample("real", "%s-%s" % (ent["id"], d.name), deliv, {
                    "durationMs": rec["durationMs"], "origin": "real sound candidate (" + rid + ")", "license": lic,
                    "licenseUrl": rec["licenseUrl"], "author": rec["author"], "sourcePage": rec["sourcePage"],
                    "attribution": rec["attribution"], "suitability": rec["suitability"], "processing": rec["processing"],
                    "originalSha256": rec["originalSha256"]},
                    label="Son réel candidat %s (%s, %s)" % (d.name, lic, rec["author"])))
    for ent in entries.values():
        ent["samples"].sort(key=lambda s: (lic_rank(s.get("license")), s["sampleId"]))
    pos = max(i for i, x in enumerate(items) if x["section"] < "H") + 1
    for c in spec["animalCards"]:
        items.insert(pos, entries[c["sound"]])
        pos += 1
    (out / "real-sounds.json").write_text(json.dumps(recs, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return recs


# ---------------------------------------------------------------- complete activities
def accepted_by_text(items):
    """Files the owner judged correct/accepted, by (grade, exact text). Used only for the identical text and grade."""
    ok = {}
    for it in items:
        if not it.get("text") or not it.get("grade"):
            continue
        for s in it.get("samples", []):
            if s["role"] not in ("corrected", "original"):
                continue
            last = [p for p in s.get("preDecisions", []) if p.get("decision")]
            if last and last[-1]["decision"] in ("correct", "accepter") and not s.get("placeholder"):
                ok[(it["grade"], it["text"])] = s
    return ok


def build_activities(spec, provider, profile, git, site, store, planner, items, real):
    idx = media_index()
    accepted = accepted_by_text(items)
    best_real = {}
    for it in items:
        if it.get("card") and it["section"] == "H" and it["samples"]:
            best_real[it["soundId"]] = it["samples"][0]
    out = []
    for ac in spec["activities"]:
        d = json.loads((Path("/content/v2") / ac["file"]).read_text(encoding="utf-8"))
        lesson = d["fixture"]["lesson"]
        a = [x for x in lesson["activities"] if x["key"] == ac["activity"]][0]
        grade = d["fixture"]["grade"]
        p = a.get("params", {})
        pics = []
        for k in ("choices", "groups", "targets"):
            for c in p.get(k, []):
                pics.append({"key": c.get("key"), "label": c.get("labelFr"), "ref": c["illustration"],
                             "quantity": c.get("quantity"), "count": c.get("count")})
        if p.get("correctKey"):
            good = {p["correctKey"]}
        elif p.get("groups"):
            qs = [g["quantity"] for g in p["groups"]]
            want = max(qs) if p.get("target") == "most" else min(qs)
            good = {g["key"] for g in p["groups"] if g["quantity"] == want}
        else:
            good = {t.get("key") for t in p.get("targets", [])}

        def img(ref):
            m = idx["%s@%s" % (ref["mediaId"], ref["version"])]
            b, ext = media_bytes(m)
            _, name = site.put(b, "img", ext)
            return {"src": name, "alt": m.get("altFr", ""), "mediaRef": "%s@%s" % (ref["mediaId"], ref["version"]),
                    "sha256": m["sha256"]}

        def clip(role):
            text = a[role + "Fr"]
            ref = a[role + "Audio"]
            mref = "%s@%s" % (ref["mediaId"], ref["version"])
            lm = idx[mref]
            lb, lext = media_bytes(lm)
            lsha, lname = site.put(lb, "audio", lext)
            lesson_clip = {"kind": "lesson", "label": "Clip actuel de la leçon (" + mref + ")", "src": lname,
                           "sha256": lsha, "mediaRef": mref}
            acc = accepted.get((grade, text))
            if acc is not None:
                pre = [x for x in acc["preDecisions"] if x.get("decision")][-1]
                main = {"kind": "accepted", "label": "Fichier déjà accepté le 8 décembre (%s)" % acc["sampleId"],
                        "src": acc["src"], "sha256": acc["sha256"], "sampleId": acc["sampleId"],
                        "decision": pre["decision"], "decisionFrom": pre["from"]}
            else:
                plan = planner().build(mref, text, grade, {"lessonId": d["lessonId"], "mediaRef": mref, "preview": True})
                data, prov = render(plan, provider, profile, "activity:" + mref, git, preview_slots="dsp")
                assert not check_provenance(prov, data)
                _, pf = store.put(data, prov)
                nsha, nname = site.put(data)
                main = {"kind": "corrected", "label": "Narration corrigée 07-C (aperçu)", "src": nname, "sha256": nsha,
                        "planSha256": plan["planSha256"], "provenance": "store/provenance/" + pf.name,
                        "placeholder": bool(plan["needsRecording"]),
                        "note": ("contient un son synthétique DSP (%s) à la place d'un enregistrement" % PLACEHOLDER)
                        if plan["needsRecording"] else ""}
            return text, [main, lesson_clip]

        choices = [{**img(c["ref"]), "label": c["label"], "quantity": c["quantity"], "count": c["count"],
                    "correct": c["key"] in good} for c in pics]
        steps = []
        for role, label, child in (("intro", "Introduction", None), ("prompt", "Consigne", None),
                                   ("retry", "Pas encore", "L'enfant touche une mauvaise réponse"),
                                   ("help", "Aide", "Après deux essais, l'aide"),
                                   ("positive", "Bravo", "L'enfant touche la bonne réponse")):
            text, audio = clip(role)
            st = {"key": role, "label": label, "text": text, "child": child, "audio": audio}
            if role == "intro" and a.get("introIllustration"):
                st["picture"] = img(a["introIllustration"])
            if role != "intro" and choices:
                st["choices"] = choices
            if p.get("token") and role != "intro":
                st["token"] = {**img(p["token"]["illustration"]), "label": p["token"]["labelFr"], "supply": p.get("supply")}
            if p.get("model") and role != "intro":
                st["model"] = p["model"]
            steps.append(st)
            rs = ac.get("realSoundAfter", {}).get(role)
            if rs and rs in best_real:
                s = best_real[rs]
                steps.append({"key": role + "-real", "label": "Son réel (proposition)", "child": None,
                              "text": "Son réel joué après l'imitation par la voix (candidat %s, %s, %s). Proposition : la "
                                      "fiche de la leçon le prévoit ; rien n'est publié." % (s["sampleId"], s["license"],
                                                                                         s["author"]),
                              "audio": [{"kind": "real", "label": "Son réel candidat (" + s["license"] + ")", "src": s["src"],
                                         "sha256": s["sha256"], "sampleId": s["sampleId"],
                                         "attribution": s.get("attribution")}]})
        out.append({"id": ac["id"], "grade": grade, "lessonId": d["lessonId"], "date": d["fixture"]["plannedDate"],
                    "title": lesson["titleFr"], "activity": a["key"], "kind": a["kind"], "why": ac["why"],
                    "contentFile": "content/v2/" + ac["file"], "steps": steps})
        print("activity", ac["id"], [(s["key"], s["audio"][0]["kind"]) for s in steps], flush=True)
    return out


# ---------------------------------------------------------------- formats: round-1 reveal + round 2 (per category)
def encode(master_path, ext, args):
    tmp = Path("/tmp/enc" + ext)
    if tmp.exists():
        tmp.unlink()
    ffmpeg("-i", str(master_path), "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact", *args, str(tmp))
    return tmp.read_bytes()


def find_sample(items, sample_id):
    for it in items:
        for s in it.get("samples", []):
            if s["sampleId"] == sample_id:
                return it, s
    raise KeyError(sample_id)


def build_formats(spec, items, site, real):
    out = OUT / "formats"
    out.mkdir(exist_ok=True)
    ev = OUT / "format-eval"
    ev.mkdir(exist_ok=True)
    ffv = subprocess.run(["ffmpeg", "-version"], capture_output=True, text=True).stdout.splitlines()[0]
    # round 1: reveal (the owner exported on 2026-12-08T16:01Z; the key was never served)
    key1 = json.loads((PREV / "format-eval/blind-key.json").read_text(encoding="utf-8"))["key"]
    exp = json.loads(EXPORT_B1.read_bytes())
    round1 = []
    for fid, ans in sorted(exp["formats"].items()):
        k = key1[fid[4:]]
        round1.append({"id": fid, "item": fid[4:], "difference": ans["difference"], "preferred": ans["preferred"],
                       "preferredVariant": k[ans["preferred"]]["variant"] if ans["preferred"] in k else None,
                       "mapping": {lab: k[lab]["variant"] for lab in sorted(k)}})
    rng = random.Random(7202613)
    policy = spec["deliveryPolicy"]
    rows, page, key = [], [], {}
    for b in spec["blindRound2"]:
        if b["sampleId"].startswith("REAL:"):
            cands = [it for it in items if it.get("soundId") == b["sampleId"][5:] and it["samples"]]
            if not cands:
                rows.append({"item": b["id"], "skipped": "no real-sound candidate"})
                continue
            it, s = cands[0], cands[0]["samples"][0]
        else:
            it, s = find_sample(items, b["sampleId"])
        master = (site.root / s["src"]).read_bytes()
        rate = read_wav_bytes(master)[1]
        mp = out / (h(master) + ".wav")
        if not mp.exists():
            mp.write_bytes(master)
        ref = decode_f32(mp, rate)
        cat = policy["categories"][b["category"]]
        variants = {"wav": master}
        rec = {"item": b["id"], "sampleId": s["sampleId"], "category": b["category"], "masterSha256": h(master), "rate": rate,
               "renditions": {}}
        for vname in (cat["primary"], cat["fallback"]):
            v = policy["renditions"][vname]
            enc = encode(mp, v["ext"], v["args"])
            rp = out / (h(enc) + v["ext"])
            if not rp.exists():
                rp.write_bytes(enc)
            dec = decode_f32(rp, rate)
            rec["renditions"][vname] = {"sha256": h(enc), "bytes": len(enc), "file": "formats/" + rp.name,
                                        "kbps": round(len(enc) * 8 / (len(ref) / rate) / 1000, 1),
                                        "encoder": "%s; args %s" % (ffv, " ".join(v["args"])),
                                        **_align_metrics(ref, dec, rate)}
            variants[vname] = wav_bytes(dec / max(1.0, float(np.max(np.abs(dec)))), rate)
        rows.append(rec)
        order = list(variants)
        rng.shuffle(order)
        vers = []
        for lab, vname in zip("XYZ", order):
            dsha, name = site.put(variants[vname], "blind")
            vers.append({"label": lab, "src": name, "sha256": dsha})
            key.setdefault(b["id"], {})[lab] = {"variant": vname, "playedFileSha256": dsha,
                                                "sourceSha256": rec["masterSha256"] if vname == "wav"
                                                else rec["renditions"][vname]["sha256"]}
        page.append({"id": "FMT2-" + b["id"], "item": b["id"], "title": b["title"], "category": b["category"],
                     "text": it.get("text") or it.get("label"), "versions": vers})
    (ev / "format-measurements-07c.json").write_text(json.dumps({"ffmpeg": ffv, "rows": rows}, ensure_ascii=False,
                                                                indent=1) + "\n", encoding="utf-8")
    (ev / "blind-key-07c.json").write_text(json.dumps({"note": "NOT served. Reveal only after the listener exported.",
                                                       "key": key}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return {"page": page, "round1": round1, "manifest": rows}


# ---------------------------------------------------------------- TD-5 §3 delivery sample (browser tests)
def build_delivery_sample(spec, items, real):
    """A SAMPLE of per-category renditions for real-browser playback tests. Never the lesson library."""
    policy = spec["deliveryPolicy"]
    root = OUT / "delivery-sample"
    (root / "files").mkdir(parents=True, exist_ok=True)
    ffv = subprocess.run(["ffmpeg", "-version"], capture_output=True, text=True).stdout.splitlines()[0]
    recs = []
    for d in spec["deliverySample"]:
        if d["sampleId"].startswith("REAL:"):
            cands = [it for it in items if it.get("soundId") == d["sampleId"][5:] and it["samples"]]
            if not cands:
                continue
            s = cands[0]["samples"][0]
        else:
            _, s = find_sample(items, d["sampleId"])
        master = (OUT / "site" / s["src"]).read_bytes()
        rate = read_wav_bytes(master)[1]
        mp = root / "files" / (h(master) + ".wav")
        if not mp.exists():
            mp.write_bytes(master)
        ref = decode_f32(mp, rate)
        cat = policy["categories"][d["category"]]
        files = [{"variant": "wav", "mime": "audio/wav", "file": "files/" + mp.name, "sha256": h(master),
                  "bytes": len(master), "kbps": round(len(master) * 8 / (len(ref) / rate) / 1000, 1)}]
        for vname in cat["candidates"]:
            v = policy["renditions"][vname]
            enc = encode(mp, v["ext"], v["args"])
            rp = root / "files" / (h(enc) + v["ext"])
            if not rp.exists():
                rp.write_bytes(enc)
            dec = decode_f32(rp, rate)
            files.append({"variant": vname, "mime": v["mime"], "file": "files/" + rp.name, "sha256": h(enc),
                          "bytes": len(enc), "kbps": round(len(enc) * 8 / (len(ref) / rate) / 1000, 1),
                          "encoder": "%s; args %s" % (ffv, " ".join(v["args"])), **_align_metrics(ref, dec, rate)})
        recs.append({"id": d["id"], "sampleId": s["sampleId"], "category": d["category"], "rate": rate,
                     "durationMs": round(len(ref) * 1000 / rate), "order": cat["order"], "files": files})
    (root / "manifest.json").write_text(json.dumps({"schema": "teka-v2-delivery-sample/1", "policy": policy,
                                                    "items": recs}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return recs


if __name__ == "__main__":
    main()
