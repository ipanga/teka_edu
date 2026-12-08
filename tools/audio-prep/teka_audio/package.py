"""Build the Phase 07-B listening proof-of-concept package (run inside the toolbox container, see run-docker.sh).

    run-docker.sh <EVIDENCE>/phase07b-audio python -m teka_audio.package

Inputs (read-only mounts): listening/samples-07b.json, content/v2 (exact lesson texts), the 07-A kit (/src07a: the exact
sample bytes the owner heard + reveal key + per-sample phonemes), the sound registry TSV and December lesson media.
Outputs in /out: store/ (append-only audio + provenance), site/ (static review page, rebuilt each run),
package-manifest.json and SITE-SHA256SUMS (outside the served folder). Lesson media and manifests are never written.
"""
import csv
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil

from .audio import normalize, read_wav_bytes, wav_bytes
from .plan import SOUNDS, Planner, plan_digest
from .profiles import load_profile, make_provider
from .render import check_provenance, render
from .store import AppendOnlyStore

APP = Path("/app")
OUT = Path("/out")
SRC07A = Path("/src07a")


def resolve_media_texts():
    found = {}
    for f in sorted(Path("/content/v2").glob("*/*/*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        if "media" not in d:
            continue
        for r in d["media"]["requests"]:
            if r["kind"] == "audio":
                ref = "%s@%s" % (r["mediaId"], r["version"])
                found.setdefault(ref, {"text": r["transcriptFr"], "lessonId": d["lessonId"],
                                       "grade": d["fixture"]["grade"], "file": str(f.relative_to("/content"))})
    return found


def registry_sha(media_ref):
    with open("/registry/sound-registry.tsv", encoding="utf-8") as f:
        for row in csv.DictReader(f, delimiter="\t"):
            if media_ref in row["mediaRefs"].split(","):
                return row["sha256"], row
    raise KeyError(media_ref)


def short_plan(plan):
    """What the page shows under « plan phonétique »."""
    segs = []
    for s in plan["segments"]:
        if s["type"] == "speech":
            segs.append({"t": "speech", "text": s["text"], "phonemes": s["phonemes"]})
        elif s["type"] == "pause":
            segs.append({"t": "pause", "ms": s["ms"], "kind": s["kind"]})
        else:
            segs.append({"t": "slot", "soundId": s["soundId"], "label": s["label"], "request": s["request"]})
    rules = [{"rule": r["rule"], "word": r["word"], "from": r["espeak"], "to": r["final"], "changed": r["changed"],
              "note": r["note"]} for r in plan["rulesApplied"]]
    return {"segments": segs, "rules": rules, "warnings": plan["warnings"], "disabledRules": plan.get("disabledRules", [])}


def main():
    spec = json.loads((APP / "listening" / "samples-07b.json").read_text(encoding="utf-8"))
    profile = load_profile(spec["profile"])
    provider = make_provider(profile)
    planners = {}
    store = AppendOnlyStore(OUT / "store")
    git = os.environ.get("TEKA_GIT_COMMIT", "unknown")
    texts = resolve_media_texts()
    utts = {u["id"]: u for u in json.loads((SRC07A / "ws" / "utterances.resolved.json").read_text(encoding="utf-8"))}
    key_bytes = (SRC07A / "key" / "reveal-key.json").read_bytes()
    key = {it["id"]: it for it in json.loads(key_bytes)["items"]}
    variants = json.loads((SRC07A / "ws" / "variants.json").read_text(encoding="utf-8"))
    vrec = {r["id"]: r for r in variants["records"]}
    owner_path = Path("/owner/owner-decisions-07a.reconciled.json")
    owner = {i["utteranceId"]: i for i in json.loads(owner_path.read_text(encoding="utf-8"))["items"]}

    site = OUT / "site"
    if site.exists():
        shutil.rmtree(site)  # the site is a derived view; the store keeps every rendered byte (append-only)
    (site / "audio").mkdir(parents=True)
    items, manifest = [], []

    def publish(data, sample_id):
        h = sha256(data).hexdigest()
        name = "audio/%s.wav" % h[:20]
        (site / name).write_bytes(data)
        return h, name

    for it in spec["items"]:
        entry = {"id": it["id"], "section": it["section"], "title": it["title"], "expect": it.get("expect", ""),
                 "samples": []}
        if "card" in it:
            s = SOUNDS["sounds"][it["card"]]
            entry.update({"card": True, "soundId": it["card"], "label": s["label"], "request": s["request"],
                          "status": s["status"], "spec": s["spec"], "why": s["why"],
                          "authorization": SOUNDS["authorization"]})
            items.append(entry)
            continue
        source = None
        if "from07a" in it:
            u = utts[it["from07a"]]
            text, grade = u["transcriptFr"], u["grade"]
            source = {"lessonId": u["lessonId"], "mediaRef": u["mediaRef"], "from07a": it["from07a"]}
            o = owner[it["from07a"]]
            entry["owner07a"] = {"preferredVariant": o["preferredVariant"],
                                 "comments": [{"variant": x["variant"], "label": x["label"], "comment": x["comment"],
                                               "unclear": x["unclear"]} for x in o["samples"] if x["comment"] or x["unclear"]]}
        elif "mediaRef" in it:
            m = texts[it["mediaRef"]]
            text, grade = m["text"], m["grade"]
            source = {"lessonId": m["lessonId"], "mediaRef": it["mediaRef"], "contentFile": m["file"]}
        else:
            text, grade = it["text"], it["grade"]
            source = {"constructed": True} if it.get("constructed") else {"diagnostic": True}
        entry.update({"grade": grade, "text": text, "source": source})

        # ---- original sample ----
        if "from07a" in it and not it.get("corrected_only"):
            ks = [s for s in key[it["from07a"]]["samples"] if s["variant"] == it["original"]][0]
            data = (SRC07A / "site" / "audio" / (ks["sampleId"] + ".wav")).read_bytes()
            assert sha256(data).hexdigest() == ks["sha256"], "07-A sample bytes changed"
            h, name = publish(data, ks["sampleId"])
            r = vrec[it["from07a"]]
            ph = r["phonemesA"] if it["original"] == "A" else r["phonemes%sClauses" % it["original"]]
            vmeta = variants["variants"][it["original"]]
            entry["samples"].append({"role": "original", "sampleId": it["id"] + "-orig",
                                     "label": "Original 07-A (version %s, fichier exact entendu)" % it["original"],
                                     "src": name, "sha256": h, "durationMs": r["matched"][it["original"]]["durationMs"],
                                     "info": {"variant": it["original"], "voice": vmeta["voice"],
                                              "settings": vmeta["settings"], "phonemes": ph,
                                              "sampleId07a": ks["sampleId"], "lessonSha256": ks.get("lessonSha256")}})
            manifest.append({"sampleId": it["id"] + "-orig", "sha256": h, "origin": "07-A sample %s" % ks["sampleId"]})
        if it.get("lessonOriginal"):
            lsha, row = registry_sha(it["mediaRef"])
            raw = Path("/media-dec/%s.wav" % lsha).read_bytes()
            assert sha256(raw).hexdigest() == lsha
            x, rate = read_wav_bytes(raw)
            y, gain = normalize(x, rate, profile["loudness"]["targetLufs"], profile["loudness"]["truePeakCeilingDbtp"])
            data = wav_bytes(y, rate)
            h, name = publish(data, it["id"] + "-orig")
            entry["samples"].append({"role": "original", "sampleId": it["id"] + "-orig",
                                     "label": "Original : fichier de la leçon (volume égalisé seulement)", "src": name,
                                     "sha256": h, "durationMs": round(len(y) * 1000 / rate),
                                     "info": {"lessonSha256": lsha, "gainDb": gain, "voice": row["voice"],
                                              "lengthScale": row["lengthScale"],
                                              "phonemes": provider.phonemize(text)}})
            manifest.append({"sampleId": it["id"] + "-orig", "sha256": h, "origin": "lesson clip %s re-gained %+.2f dB" % (lsha, gain)})

        # ---- corrected 07-B sample ----
        dis = tuple(it.get("disabledRules", ()))
        if dis not in planners:
            planners[dis] = Planner(provider, disabled_rules=dis)
        if "raw" in it:
            plan = {"schema": "teka-v2-narration-plan/1", "id": it["id"], "grade": grade, "displayText": text,
                    "source": source, "spokenText": "", "lead_ms": 120, "tail_ms": 260,
                    "segments": [{"type": "speech", "text": "[[%s]]" % it["raw"], "terminal": ".",
                                  "phonemes": it["raw"] + ".", "espeakRaw": "", "mapping": "raw", "words": []}],
                    "rulesApplied": [], "warnings": ["raw phoneme diagnostic, not a lesson text"],
                    "disabledRules": [], "needsRecording": []}
            plan["planSha256"] = plan_digest(plan)
        else:
            plan = planners[dis].build(it["id"], text, grade, source)
        data, prov = render(plan, provider, profile, it["id"], git, preview_slots=bool(it.get("preview")))
        problems = check_provenance(prov, data)
        assert not problems, problems
        wav, provfile = store.put(data, prov)
        h, name = publish(data, it["id"])
        entry["samples"].append({"role": "corrected", "sampleId": it["id"] + "-07b",
                                 "label": "Corrigé 07-B" + (" (aperçu : silence à la place du son à enregistrer)"
                                                            if plan["needsRecording"] else "")
                                 + (" — diagnostic" if it.get("diagnostic") else ""),
                                 "src": name, "sha256": h, "durationMs": prov["output"]["durationMs"],
                                 "plan": short_plan(plan), "planSha256": plan["planSha256"],
                                 "needsRecording": plan["needsRecording"]})
        manifest.append({"sampleId": it["id"] + "-07b", "sha256": h, "planSha256": plan["planSha256"],
                         "provenance": "store/provenance/" + provfile.name, "metrics": {
                             k: prov["output"][k] for k in ("durationMs", "lufs", "truePeakDbtp", "clippedSamples")}})
        items.append(entry)
        print(it["id"], h[:12], prov["output"]["durationMs"], "ms", plan["warnings"] or "", flush=True)

    sections = spec["sections"]
    body = {"schema": "teka-v2-listening-07b-page/1", "sections": sections, "items": items}
    build = sha256(json.dumps(body, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:16]
    page = {**body, "build": build}
    (site / "data.js").write_text("window.LISTENING_07B = " + json.dumps(page, ensure_ascii=False, indent=1) + ";\n",
                                  encoding="utf-8")
    for f in ("index.html", "app.js", "style.css"):
        shutil.copy(APP / "listening" / "site" / f, site / f)
    sums = []
    for p in sorted(site.rglob("*")):
        if p.is_file():
            sums.append("%s  %s" % (sha256(p.read_bytes()).hexdigest(), p.relative_to(site)))
    (OUT / "SITE-SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8")
    n_audio = sum(len(i["samples"]) for i in items)
    (OUT / "package-manifest.json").write_text(json.dumps({
        "schema": "teka-v2-listening-07b-manifest/1", "build": build, "gitCommit": git, "profile": spec["profile"],
        "engine": provider.describe(), "audioSamples": n_audio, "cards": sum(1 for i in items if i.get("card")),
        "samples": manifest}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("build", build, "audio samples", n_audio, "items", len(items))


if __name__ == "__main__":
    main()
