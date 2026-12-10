#!/usr/bin/env python3
"""Phase 08.3 owner listening site (risk-based queue). Host python3, stdlib only.

    python3 tools/audio-qa/scripts/build_site_083.py --review <EV>/phase083/review --out <EV>/phase083/review/site

Reads the frozen population (population/), the sample manifest (sampling/), the workload (workload/), the owner
decision history and, IF PRESENT, the speech-stream files
    <EV>/phase083/speech/compare5/compare5.json    the five COMPARE before/after pairs
    <EV>/phase083/speech/plyy/plyy-samples.json    « plus » [plyː] validation set
    <EV>/phase083/speech/names/names-page.json     recurring names reference listening
(absent file → the page shows « en préparation »; nothing is invented). Accepted speech-file shapes: a JSON list, or an
object with one list under "rows" / "pairs" / "samples" / "items" / "files"; each row has "sha256" and "file" (absolute
path) and optionally "text", "ref", "label", "grade", "why", and for a pair "original": {"sha256", "file", …} or
"originalSha256" + "originalFile".

Pages: ecoute.html (priority queue: pilot first; C + D in full, A + B frozen samples), comparaison.html (regenerated
version next to the version it replaces + COMPARE pairs), references.html ([plyː] set + names). The 08.2 style sheets
are copied byte for byte after checking them against SITE-082-SHA256SUMS. Every audio file is copied (never linked),
re-hashed and served as qa-audio-083/<sha256>.<ext>. Files already decided by the owner (same sha256) are shown with
their decision and are not asked again unless the listener explicitly asks again. No agent listened to anything.
"""
import argparse
import hashlib
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "audio-qa"))
from teka_audio_qa import risk  # noqa: E402

EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
SRC = ROOT / "tools" / "audio-prep" / "listening" / "site-083"
PAGES = ("ecoute.html", "comparaison.html", "references.html", "index.html", "ecoute.js", "ecoute.css")
STYLE082 = ("style.css", "controle.css", "verification.css")
SITE082 = EV / "phase082" / "verifier"
SPEECH = {"compare5": "compare5/compare5.json", "plyy": "plyy/plyy-samples.json", "names": "names/names-page.json"}
MARKER = ".teka-site-083"
PILOT = ("2026-09-01", "2026-09-11")


def h(b):
    return hashlib.sha256(b).hexdigest()


def die(m):
    raise SystemExit("build_site_083: REFUSÉ : " + m)


class Audio:
    def __init__(self, site):
        self.site, self.copied = site, {}

    def put(self, path, sha):
        p = Path(path)
        b = p.read_bytes()
        if h(b) != sha:
            die("sha256 déclaré %s ≠ fichier %s" % (sha, path))
        name = "qa-audio-083/%s.%s" % (sha, p.suffix.lower().lstrip(".") or "bin")
        if name not in self.copied:
            t = self.site / name
            t.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(p, t)
            if h(t.read_bytes()) != sha:
                die("copie altérée " + name)
            self.copied[name] = {"sha256": sha, "source": str(p), "bytes": len(b)}
        return name


def speech_rows(path):
    if not path.is_file():
        return None
    d = json.load(open(path, encoding="utf-8"))
    if isinstance(d, dict):
        for k in ("rows", "pairs", "samples", "items", "files"):
            if isinstance(d.get(k), list):
                return d[k], d
        die("format inattendu : " + str(path))
    return d, {}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--review", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--speech-root", default=str(EV / "phase083" / "speech"),
                    help="folder holding compare5/, plyy/, names/ (tests may point to a fixture folder)")
    a = ap.parse_args(argv)
    rv = Path(a.review)
    final = Path(a.out).resolve()
    if not str(final).startswith(str(EV / "phase083" / "review")):
        die("sortie autorisée seulement sous phase083/review : " + str(final))
    if final.exists() and any(final.iterdir()) and not (final / MARKER).is_file():
        die("existe, non vide, sans marqueur : " + str(final))
    out = final.with_name(final.name + ".tmp-build")
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    (out / MARKER).write_text("site 08.3 construit par build_site_083.py\n", encoding="utf-8")
    sums082 = dict(reversed(l.split("  ", 1)) for l in (SITE082 / "SITE-082-SHA256SUMS").read_text().splitlines() if l.strip())
    for f in STYLE082:
        b = (SITE082 / "site" / f).read_bytes()
        if h(b) != sums082.get(f):
            die("feuille 08.2 modifiée : " + f)
        (out / f).write_bytes(b)
    for f in PAGES:
        shutil.copyfile(SRC / f, out / f)

    popb = (rv / "population" / "population.jsonl").read_bytes()
    items = [json.loads(l) for l in popb.decode().splitlines()]
    man = json.load(open(rv / "sampling" / "sample-manifest.json", encoding="utf-8"))
    wl = json.load(open(rv / "workload" / "workload.json", encoding="utf-8"))
    by_sha = {}
    for it in items:
        by_sha.setdefault(it["sha256"], []).append(it)
    stage = {"sept-jan": {}, "pilot-0901-0911": {}}
    for fs, v in man["frameSets"].items():
        for g, x in v["groups"].items():
            for r in x["sample"]:
                stage[fs][r["sha256"]] = r["stage"]
    audio = Audio(out)
    files, queue = {}, []
    POS = {"accepter", "correct"}

    def file_entry(sha, it):
        its = by_sha[sha]
        return {"sha256": sha, "src": audio.put(it["file"], sha), "refs": sorted(x["key"] for x in its),
                "ref": it["key"], "kind": it["kind"], "text": it["text"], "grade": it["grade"], "month": it["month"],
                "date": it["date"], "lesson": it["lessonKey"], "lessonTitle": it.get("lessonTitle"), "role": it["role"],
                "objective": it["objective"], "category": it["category"], "group": it["group"],
                "reasons": it["reasons"], "spans": it["spans"], "plus": it["plus"], "durationS": it["durationS"],
                "qaStatus": it["qaStatus"], "preDecisions": it["ownerHistory"],
                "supersededBy": it.get("supersededBy"), "original": it.get("replacesSha256"),
                "pilot": PILOT[0] <= it["date"] <= PILOT[1]}
    rank = {"D": 0, "C": 1, "B": 2, "A": 3}
    ship = [i for i in items if not i.get("supersededBy")]
    for it in sorted(ship, key=lambda i: (rank[i["category"]], i["date"], i["key"])):
        s = it["sha256"]
        if s in files:
            continue
        pilot = PILOT[0] <= it["date"] <= PILOT[1]
        oc = it.get("ownerCurrent")
        st_p, st_a = stage["pilot-0901-0911"].get(s), stage["sept-jan"].get(s)
        full = it["category"] in ("C", "D")
        if not (full or st_p or st_a or oc):
            continue                              # unsampled A/B: covered by the group bound only (proposal)
        # priority: 1 pilot C+D, 2 pilot stage 1, 3 pilot stage 2, 4 Sept–Jan C+D, 5 Sept–Jan stage 1, 6 stage 2
        if pilot and full:
            pr, why = 1, "Pilote : écoute complète (catégorie %s)" % it["category"]
        elif pilot and st_p == 1:
            pr, why = 2, "Pilote : échantillon, étape 1 (%s)" % it["group"]
        elif pilot and st_p == 2:
            pr, why = 3, "Pilote : échantillon, étape 2 (%s)" % it["group"]
        elif full:
            pr, why = 4, "Septembre–janvier : écoute complète (catégorie %s)" % it["category"]
        elif st_a == 1:
            pr, why = 5, "Septembre–janvier : échantillon, étape 1 (%s)" % it["group"]
        elif st_a == 2:
            pr, why = 6, "Septembre–janvier : échantillon, étape 2 (%s)" % it["group"]
        else:
            pr, why = 7, "Déjà décidé par vous (affiché pour mémoire)"
        if oc and oc not in POS:
            why = "Vous avez refusé ces octets : une nouvelle version est nécessaire (lecture seule)"
        files[s] = file_entry(s, it)
        if it.get("replacesSha256"):
            o = it["replacesSha256"]
            if o not in files:
                files[o] = file_entry(o, by_sha[o][0])
        queue.append({"sha256": s, "priority": pr, "why": why, "pilotStage": st_p, "stage": st_a})
    queue.sort(key=lambda q: (q["priority"], {"D": 0, "C": 1, "B": 2, "A": 3}[files[q["sha256"]]["category"]],
                              files[q["sha256"]]["date"], files[q["sha256"]]["ref"]))
    pairs = [{"sha256": q["sha256"], "original": files[q["sha256"]]["original"],
              "why": "Version régénérée (%s) à la place de la version actuelle" % files[q["sha256"]]["ref"]}
             for q in queue if files[q["sha256"]]["original"]]

    speech = {}
    for key, rel in SPEECH.items():
        path = Path(a.speech_root) / rel
        got = speech_rows(path)
        if got is None:
            speech[key] = {"status": "en préparation", "path": str(path), "rows": []}
            continue
        rows, meta = got
        out_rows = []
        for r in rows:
            sha, fp = r.get("sha256"), r.get("file")
            if not sha or not fp:
                die("ligne sans sha256/file dans " + str(path))
            ent = {"sha256": sha, "src": audio.put(fp, sha), "text": r.get("text", ""), "ref": r.get("ref") or r.get("label") or sha[:12],
                   "grade": r.get("grade", ""), "why": r.get("why") or r.get("label") or "",
                   "preDecisions": (by_sha.get(sha) or [{}])[0].get("ownerHistory", [])}
            o = r.get("original") if isinstance(r.get("original"), dict) else None
            osha = (o or {}).get("sha256") or r.get("originalSha256")
            ofile = (o or {}).get("file") or r.get("originalFile")
            if osha and ofile:
                ent["original"] = {"sha256": osha, "src": audio.put(ofile, osha), "text": (o or {}).get("text", ent["text"]),
                                   "ref": (o or {}).get("ref", osha[:12]),
                                   "preDecisions": (by_sha.get(osha) or [{}])[0].get("ownerHistory", [])}
            out_rows.append(ent)
        speech[key] = {"status": "prêt", "path": str(path), "sha256": h(path.read_bytes()), "rows": out_rows,
                       "notice": meta.get("notice", "")}

    s1 = wl["scenario1_pilot"]
    s2 = wl["scenario2_septjan"]
    data = {"schema": "teka-audioqa-083-site/1", "populationSha256": h(popb), "framesSha256": man["framesSha256"],
            "seed": man["seed"], "classifier": risk.VERSION, "sampleStatus": man["status"],
            "notice": "Résultats automatiques uniquement. Aucun agent n’a écouté ces fichiers. Une catégorie de risque "
                      "n’est pas un verdict ; un échantillon ne prouve jamais que chaque enregistrement est correct. "
                      "Le plan par échantillons est une PROPOSITION, non approuvée.",
            "secondsPerDecision": 51, "secondsPerDecisionAlt": 29,
            "categoryLabels": {"A": "A · narration ordinaire", "B": "B · prononciation sensible au contexte",
                               "C": "C · régénéré, refusé, ambigu ou incertain", "D": "D · son pédagogiquement critique"},
            "groupLabels": risk.GROUP_LABEL, "queue": queue, "files": files, "pairs": pairs, "speech": speech,
            "workload": {"pilot": {"cdFull": s1["listen_CD_only"]["files"], "stage1": s1["listen_CD_plus_stage1"]["files"],
                                   "stage2": s1["listen_CD_plus_stage2"]["files"], "full": s1["listen_full_all"]["files"]},
                         "septjan": {"cdFull": s2["listen_CD_only"]["files"], "stage1": s2["listen_CD_plus_stage1"]["files"],
                                     "stage2": s2["listen_CD_plus_stage2"]["files"], "full": s2["listen_full_all"]["files"]}},
            "previewApp": "http://127.0.0.1:4500/"}
    build = h(json.dumps(data, ensure_ascii=False, sort_keys=True).encode())[:16]
    data["build"] = build
    (out / "data-083.js").write_text("window.ECOUTE_083 = " + json.dumps(data, ensure_ascii=False) + ";\n", encoding="utf-8")
    for p in out.rglob("*"):
        if p.is_symlink():
            die("lien symbolique : " + str(p))
    allf = sorted(p for p in out.rglob("*") if p.is_file() and p.name != MARKER)
    (final.parent / (final.name + ".SHA256SUMS")).write_text(
        "".join("%s  %s\n" % (h(p.read_bytes()), p.relative_to(out)) for p in allf), encoding="utf-8")
    manifest = {"build": build, "queue": len(queue), "byPriority": {}, "files": len(files), "audioCopied": len(audio.copied),
                "audioBytes": sum(v["bytes"] for v in audio.copied.values()), "pairs": len(pairs),
                "speech": {k: v["status"] for k, v in speech.items()}, "populationSha256": h(popb),
                "framesSha256": man["framesSha256"]}
    for q in queue:
        manifest["byPriority"][str(q["priority"])] = manifest["byPriority"].get(str(q["priority"]), 0) + 1
    (final.parent / (final.name + ".manifest.json")).write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    if final.exists():
        shutil.rmtree(final)
    out.rename(final)
    print("site 08.3 %s : file %d (%s), %d fichiers, %d audio (%.0f Mo), paires %d, parole %s" % (
        build, len(queue), manifest["byPriority"], len(files), len(audio.copied), manifest["audioBytes"] / 1e6,
        len(pairs), manifest["speech"]))


if __name__ == "__main__":
    sys.exit(main())
