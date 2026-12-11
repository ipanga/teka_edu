#!/usr/bin/env python3
"""Phase 09-A full pilot listening site (no sampling). Host python3, stdlib only.

    python3 -I tools/audio-qa/scripts/build_site_09a.py --manifest <EV>/phase09a/audio/pilot-manifest.json \
        --out <EV>/phase09a/audio/site

Pages (French), sources in tools/audio-prep/listening/site-09a/ (the 08.3 page code stays untouched):
  pilote.html      EVERY pilot file still to listen (pending_listening + unplayed_decision), no sampling; the 07-D.1
                   corrected-edition clips in a separate section; blocked files read-only; files already accepted
                   WITH playback are never presented again (only counted).
  comparaison.html GS 2026-09-03 edition 3 remaining decisions; COMPARE5 choices (incl. COMPARE-1-INTRO @2 vs @3, both
                   accepted with playback); the 12 « plus » [plyː] before/after pairs; status of the refused files.
  references.html  the 6 recurring names (decided with playback) and the Malia [maljˈa] / [maliˈa] question.
Every audio file is COPIED (never linked), re-hashed and served as qa-audio-09a/<sha256>.<ext>; the page re-hashes the
fetched bytes (SubtleCrypto) before it plays them. A decision is impossible until those bytes were listened to in the
page (coverage >= 95 %). No agent listened to anything.
"""
import argparse
import hashlib
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
SRC = ROOT / "tools" / "audio-prep" / "listening" / "site-09a"
PAGES = ("index.html", "pilote.html", "comparaison.html", "references.html", "ecoute-09a.js", "ecoute-09a.css")
STYLE082 = ("style.css", "controle.css", "verification.css")
SITE082 = EV / "phase082" / "verifier"
MARKER = ".teka-site-09a"
SCHEMA = "teka-audioqa-09a-site/1"
STORAGE_KEY = "teka-ecoute-09a/v1"      # NOT tied to the build: decisions survive page rebuilds (kept by sha256)
SPEECH = EV / "phase083" / "speech"


def h(b):
    return hashlib.sha256(b).hexdigest()


def die(m):
    raise SystemExit("build_site_09a: REFUSÉ : " + m)


class Audio:
    def __init__(self, site):
        self.site, self.copied = site, {}

    def put(self, path, sha):
        if not path:
            die("fichier audio inconnu pour " + sha)
        p = Path(path)
        b = p.read_bytes()
        if h(b) != sha:
            die("sha256 déclaré %s ≠ fichier %s" % (sha, path))
        name = "qa-audio-09a/%s.%s" % (sha, p.suffix.lower().lstrip(".") or "bin")
        if name not in self.copied:
            t = self.site / name
            t.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(p, t)
            if h(t.read_bytes()) != sha:
                die("copie altérée " + name)
            self.copied[name] = {"sha256": sha, "source": str(p), "bytes": len(b)}
        return name


def decisions_of(rows):
    return [{"export": r["export"], "decision": r["decision"], "at": r["at"], "plays": r["plays"],
             "passagePlays": r["passagePlays"], "played": r["played"], "listener": r.get("listener"), "role": r.get("role"),
             "comment": r.get("comment") or ""} for r in rows]


def build_data(man, audio, pop):
    from importlib import util
    spec = util.spec_from_file_location("pm", Path(__file__).with_name("pilot_manifest_09a.py"))
    pm = util.module_from_spec(spec)
    spec.loader.exec_module(pm)
    decisions, _ = pm.load_decisions(EV)
    pop_by_sha = {}
    for it in pop:
        pop_by_sha.setdefault(it["sha256"], []).append(it)
    slot_of = {s["slot"]: s for s in man["slots"]}
    files = {}

    def fentry(sha, path=None, ref=None, text=None, dur=None, extra=None):
        if sha in files:
            if extra:
                files[sha].update({k: v for k, v in extra.items() if v is not None and not files[sha].get(k)})
            return files[sha]
        mf = next((f for f in man["files"] if f["sha256"] == sha), None)
        p = (pop_by_sha.get(sha) or [{}])[0]
        rows = decisions.get(sha, [])
        disp, why = pm.disposition(rows)
        path = path or (mf or {}).get("file") or p.get("file")
        e = {"sha256": sha, "src": audio.put(path, sha), "ref": ref or (mf or {}).get("refs", [None])[0] or p.get("key"),
             "refs": (mf or {}).get("refs") or [x["key"] for x in pop_by_sha.get(sha, [])] or [ref],
             "text": text or (mf or {}).get("text") or p.get("text") or "",
             "durationS": dur or (mf or {}).get("durationS") or p.get("durationS"),
             "grade": p.get("grade"), "date": p.get("date"), "role": p.get("role"), "lessonTitle": p.get("lessonTitle"),
             "category": p.get("category"), "spans": p.get("spans") or [], "slots": (mf or {}).get("slots") or [],
             "disposition": disp, "reason": why, "decisions": decisions_of(rows),
             "reviewerDisposition": pm.disposition(rows, "reviewer")[0],
             "unplayedDecisions": [x for x in decisions_of(rows) if not x["played"]]}
        e.update(extra or {})
        files[sha] = e
        return e

    gorder = {"PS": 0, "MS": 1, "GS": 2}
    pilot_rows, heard, blocked, alt_rows = [], [], [], []
    for s in sorted(man["slots"], key=lambda s: (s["date"], gorder[s["grade"]])):
        for a in s["audio"]:
            f = next(x for x in man["files"] if x["sha256"] == a["sha256"])
            e = fentry(a["sha256"], f["file"], a["ref"], f["text"], f["durationS"])
            e.setdefault("lessonSlot", s["slot"])
            e["lessonTitle"] = e.get("lessonTitle") or s["titleFr"]
            e["intendedSource"] = s["intended"]["source"]
            if any(r.get("sha256") == a["sha256"] for r in pilot_rows + heard + blocked):
                continue
            row = {"sha256": a["sha256"], "slot": s["slot"], "why": "Pilote %s %s (« %s ») : %s" % (
                s["date"], s["grade"], s["titleFr"], {"current_release": "édition actuelle",
                                                       "r5_corrected_candidate": "édition candidate r5 (version régénérée ou adoptée)",
                                                       "gs_0903_edition_3": "édition 3 candidate (COMPARE)"}[s["intended"]["source"]])}
            if e["disposition"] == "heard_accepted":
                heard.append(row)
            elif e["disposition"] == "blocked":
                blocked.append(dict(row, why=row["why"] + " — BLOQUÉ : " + e["reason"]))
            else:
                pilot_rows.append(row)
        for a in (s["alternative"] or {}).get("newAudio", []):
            f = next(x for x in man["files"] if x["sha256"] == a["sha256"])
            e = fentry(a["sha256"], f["file"], a["ref"], f["text"], f["durationS"])
            e["date"], e["grade"] = s["date"], s["grade"]
            if e["disposition"] in ("pending_listening", "unplayed_decision", "burst_flag"):
                alt_rows.append({"sha256": a["sha256"], "slot": s["slot"], "why": (
                    "Seulement si l’édition corrigée 07-D.1 (%s) est retenue pour %s %s : nouveau texte, jamais écouté" % (
                        ", ".join(s["alternative"]["defects"]), s["date"], s["grade"]))})
    # ---------------- comparaison
    c5 = json.loads((SPEECH / "compare5/compare5.json").read_text(encoding="utf-8"))
    e3 = next(s for s in man["slots"] if s["slot"] == "2026-09-03-GS")
    e3_rows = []
    for a in e3["audio"]:
        if a["ref"].endswith("@1"):
            continue
        orig_ref = a["ref"].rsplit("@", 1)[0] + "@1"
        o = next((x for x in pop if x["key"] == orig_ref), None)
        fentry(o["sha256"], o["file"], orig_ref, o["text"], o["durationS"])
        e = files[a["sha256"]]
        state = {"heard_accepted": "déjà accepté AVEC écoute : rien à faire",
                 "pending_listening": "À ÉCOUTER : candidat régénéré 08.2 jamais présenté (« plus » contrôlé automatiquement)",
                 "unplayed_decision": "À ÉCOUTER : décision enregistrée sans écoute"}.get(e["disposition"], e["disposition"])
        e3_rows.append({"sha256": a["sha256"], "original": o["sha256"], "why": "Édition 3 du 2026-09-03 GS : %s remplace %s. %s" % (
            a["ref"], orig_ref, state), "beforeLabel": "Original %s (vous aviez demandé « à regénérer »)" % orig_ref,
            "afterLabel": "%s (édition 3)" % a["ref"], "readonly": e["disposition"] == "heard_accepted"})
    c1 = next(r for r in c5["rows"] if r["ref"].endswith("COMPARE-1-INTRO@1"))
    fentry(c1["original"]["sha256"], c1["original"]["file"], c1["ref"], c1["text"])
    opts = [{"value": "garder-1", "label": "Garder l’original @1 (accepté avec écoute ; édition 3 actuelle)", "sha256": c1["original"]["sha256"]}]
    for c in c1["candidates"]:
        fentry(c["sha256"], c["file"], c["ref"], c1["text"])
        opts.append({"value": "prendre-" + c["ref"].rsplit("@", 1)[1], "label": "Prendre %s (accepté avec écoute ; contrôle automatique : %s)" % (
            c["ref"].rsplit("-", 2)[-1], c["qaStatus"]), "sha256": c["sha256"]})
    choices = [{"key": "COMPARE-1-INTRO", "title": "COMPARE-1-INTRO : quelle version pour l’édition 3 ?",
                "question": "Vous avez accepté, avec écoute, l’original @1, puis @2 et @3 (à 3 s d’intervalle). Une seule version "
                            "peut être dans la leçon. Choisir @2 ou @3 change l’édition 3 (nouvelle version liée, à reconstruire).",
                "options": opts, "text": c1["text"]},
               {"key": "MALIA", "title": "Prénom « Malia » : quelle prononciation de référence ?",
                "question": "Le fichier de référence que vous avez accepté avec écoute demande [maljˈa] (2 syllabes). "
                            "Confirmez-vous [maljˈa] partout, ou voulez-vous [maliˈa] (3 syllabes, nouvelle référence à "
                            "fabriquer et à écouter) ?",
                "options": [{"value": "maljˈa", "label": "[maljˈa] (le fichier accepté)"},
                            {"value": "maliˈa", "label": "[maliˈa] (à fabriquer, puis à écouter)"},
                            {"value": "les-deux", "label": "Les deux sont acceptables"}], "text": "Voici Malia. Malia joue au jardin."}]
    c5_rows = []
    for r in c5["rows"]:
        if r["ref"].endswith("COMPARE-1-INTRO@1"):
            continue
        fentry(r["original"]["sha256"], r["original"]["file"], r["ref"], r["text"])
        for c in r["candidates"]:
            if any(x["sha256"] == c["sha256"] for x in c5_rows):
                c5_rows[[x["sha256"] for x in c5_rows].index(c["sha256"])]["why"] += " Mêmes octets aussi pour %s." % r["ref"]
                continue
            fentry(c["sha256"], c["file"], c["ref"], r["text"])
            c5_rows.append({"sha256": c["sha256"], "original": r["original"]["sha256"],
                            "why": "COMPARE5 %s : candidat [plys] (choix éditorial TEKA ; les deux formes sont admises). "
                                   "L’édition 3 garde l’original accepté [ply] ; accepter ce candidat ne change pas "
                                   "l’édition 3 sans votre décision. Contrôle automatique : %s." % (r["ref"], c["qaStatus"]),
                            "beforeLabel": "Original accepté avec écoute ([ply])", "afterLabel": c["ref"] + " ([plys], à juger)"})
    pl = json.loads((SPEECH / "plyy/plyy-samples.json").read_text(encoding="utf-8"))
    ply_rows = []
    for r in pl["samples"]:
        bf, af = r["before"], r["after"]
        fentry(bf["sha256"], bf["file"], r["ref"], r["text"])
        e = fentry(af["sha256"], af["file"], af["ref"], r["text"])
        v = af.get("verifier") or {}
        is_heard = e["disposition"] == "heard_accepted"
        # review #9 MINOR-7: the text follows the real disposition of the after-file (never « jamais entendu » when the
        # owner accepted these bytes with playback)
        state = ("Déjà entendu et accepté par vous AVEC écoute (%s) : information, rien à décider." % e["reason"]) if is_heard else \
            {"pending_listening": "Jamais présenté : à écouter.", "unplayed_decision": "Décision enregistrée sans écoute : à écouter.",
             "blocked": "Bloqué : " + e["reason"] + ".", "burst_flag": "Décision signalée (trop rapide) : à réécouter."}.get(e["disposition"], e["disposition"])
        ply_rows.append({"sha256": af["sha256"], "original": bf["sha256"], "readonly": is_heard,
                         "why": "« plus » de négation (%s) : [plyː] demandé, mesure automatique %s %s. %s" % (
                             r["context"], v.get("decided"), v.get("verdict"), state),
                         "beforeLabel": "Avant : demandé [%s]" % bf.get("request"),
                         "afterLabel": "Après : demandé [plyː]" + (" (accepté avec écoute)" if is_heard else " (à juger)")})
    ply_heard = sum(1 for x in ply_rows if x["readonly"])
    rr = json.loads((EV / "phase09a/audio/reregister/reregistration.json").read_text(encoding="utf-8"))
    refused_status = [
        {"item": "PS-0915-A1-INTRO (2026-09-15 PS)", "status": "résolu : vos octets acceptés avec écoute réenregistrés en %s, liés au candidat" % rr["results"][0]["ref"]},
        {"item": "MS-0921-1-POS (2026-09-21 MS)", "status": "résolu : vos octets acceptés avec écoute réenregistrés en %s (lié) ; l’autre rendu accepté avec écoute en %s (non lié, à votre choix)" % (rr["results"][1]["ref"], rr["results"][2]["ref"])},
        {"item": "NOV GS-1102-2-RETRY (2026-11-02 GS)", "status": "@2 accepté AVEC écoute (export 08.3) : liable dans une nouvelle édition de novembre (hors pilote)"},
        {"item": "COMPARE-1-POS (2026-09-03 GS)", "status": "@3 accepté avec écoute (08.2), dans l’édition 3"},
        {"item": "COMPARE-2-RETRY (2026-09-03 GS)", "status": "@2 accepté AVEC écoute (export 08.3), dans l’édition 3"},
        {"item": "COMPARE-3-INTRO (2026-09-03 GS)", "status": "@2 dans l’édition 3, jamais écouté : à écouter ci-dessus"},
        {"item": "COMPARE-3-POS (2026-09-03 GS)", "status": "@2 dans l’édition 3, jamais écouté : à écouter ci-dessus"}]
    names = json.loads((SPEECH / "names/names-page.json").read_text(encoding="utf-8"))
    name_rows = []
    for r in names["files"]:
        e = fentry(r["sha256"], str(SPEECH / "names" / r["src"]), "Prénom « %s »" % r["name"], r["text"])
        name_rows.append({"sha256": r["sha256"], "why": "Prénom « %s », prononciation demandée [%s] ; %d occurrence(s). %s" % (
            r["name"], r["phonemes"], r["occurrences"], "Déjà accepté AVEC écoute." if e["disposition"] == "heard_accepted" else ""),
            "readonly": e["disposition"] == "heard_accepted"})
    for e in files.values():
        e["askable"] = e["disposition"] in ("pending_listening", "unplayed_decision", "burst_flag")
    pages = {
        "pilote": [
            {"key": "pilote", "title": "Pilote 1er–11 septembre : tous les fichiers à écouter", "rows": pilot_rows, "queue": True,
             "intro": "Chaque fichier encore à écouter des 27 leçons du pilote, sans échantillon. Les fichiers déjà acceptés "
                      "AVEC écoute (mêmes octets) ne sont pas redemandés."},
            {"key": "alt07d1", "title": "Seulement si les éditions corrigées 07-D.1 sont retenues", "rows": alt_rows, "queue": True,
             "intro": "Défauts de démonstration documentés en 07-D.1 : une édition corrigée existe (non approuvée). Ces "
                      "nouveaux fichiers ne comptent que si vous et l’enseignant·e retenez l’édition corrigée."},
            {"key": "bloques", "title": "Fichiers bloqués (refusés / à regénérer / incertains)", "rows": blocked, "readonly": True,
             "intro": "Lecture seule : une nouvelle version est nécessaire."}],
        "comparaison": [
            {"key": "e3", "title": "Édition 3 du 2026-09-03 GS : décisions restantes", "rows": e3_rows, "queue": True,
             "intro": "Les 4 fichiers qui changent dans l’édition 3. Deux sont déjà acceptés avec écoute ; deux restent à "
                      "écouter. La troisième décision est le choix COMPARE-1-INTRO ci-dessous."},
            {"key": "choix", "title": "Choix COMPARE-1-INTRO", "choices": ["COMPARE-1-INTRO"], "rows": [],
             "intro": "Choix éditorial ; il ne vaut que pour la version choisie (octets exacts)."},
            {"key": "compare5", "title": "COMPARE5 : candidats [plys] des autres médias COMPARE", "rows": c5_rows, "queue": True,
             "intro": "Pour chaque média : l’original accepté avec écoute ([ply]) et le candidat [plys]. Vos « accepter » "
                      "précédents sur ces candidats ont été enregistrés sans écoute : ils sont à écouter."},
            {"key": "plyy", "title": "« plus » [plyː] : %d paires avant / après" % len(ply_rows), "rows": ply_rows, "queue": True,
             "intro": ("Information : les %d fichiers « après » ont déjà été entendus et acceptés par vous AVEC écoute ; rien à "
                       "décider ici (statut conservé). " % ply_heard if ply_heard == len(ply_rows) else
                       "%d sur %d fichiers « après » déjà acceptés avec écoute ; les autres sont à écouter. " % (ply_heard, len(ply_rows)))
                      + "La forme [plyː] reste soumise à la validation éducative et à celle d’un·e relecteur·rice qualifié·e."},
            {"key": "refuses", "title": "Fichiers refusés : où en est-on ?", "status": refused_status, "rows": []}],
        "references": [
            {"key": "names", "title": "Prénoms récurrents", "rows": name_rows, "queue": True,
             "intro": "Une prononciation de référence par prénom ; la décision ne vaut que pour ces octets."},
            {"key": "malia", "title": "Question « Malia »", "choices": ["MALIA"], "rows": []}],
    }
    heard_list = [{"sha256": r["sha256"], "ref": files[r["sha256"]]["ref"], "slot": r["slot"]} for r in heard]
    return files, pages, choices, heard_list


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args(argv)
    final = Path(a.out).resolve()
    if not str(final).startswith(str(EV / "phase09a" / "audio")):
        die("sortie autorisée seulement sous phase09a/audio : " + str(final))
    if final.exists() and any(final.iterdir()) and not (final / MARKER).is_file():
        die("existe, non vide, sans marqueur : " + str(final))
    out = final.with_name(final.name + ".tmp-build")
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    (out / MARKER).write_text("site 09-A construit par build_site_09a.py\n", encoding="utf-8")
    sums082 = dict(reversed(l.split("  ", 1)) for l in (SITE082 / "SITE-082-SHA256SUMS").read_text().splitlines() if l.strip())
    for f in STYLE082:
        b = (SITE082 / "site" / f).read_bytes()
        if h(b) != sums082.get(f):
            die("feuille 08.2 modifiée : " + f)
        (out / f).write_bytes(b)
    for f in PAGES:
        shutil.copyfile(SRC / f, out / f)
    mb = Path(a.manifest).read_bytes()
    man = json.loads(mb)
    pop = [json.loads(x) for x in (EV / "phase083/review/population/population.jsonl").read_text().splitlines() if x.strip()]
    audio = Audio(out)
    files, pages, choices, heard = build_data(man, audio, pop)
    t = man["totals"]
    data = {"schema": SCHEMA, "storageKey": STORAGE_KEY, "manifestSha256": h(mb),
            "notice": "Aucun agent n’a écouté ces fichiers. Une décision ne vaut que pour les octets exacts (sha256) et "
                      "seulement après leur écoute complète dans cette page. La fin de la lecture ne crée jamais de décision.",
            "secondsPerDecision": 51, "secondsPerDecisionAlt": 29, "playsPerFile": 1.44, "coverageMin": 0.95,
            "dwellMs": 1500, "files": files, "pages": pages, "choices": choices, "heardAccepted": heard,
            "pilotTotals": {"lessons": t["lessons"], "files": t["distinctFiles"], "heardAccepted": t["alreadyApproved_heardAccepted"],
                            "blocked": t["blocked"], "remaining": t["remainingToListen"], "unplayed": t["remainingUnplayedDecisions"]}}
    # the build id covers the data AND the page code (a code-only change also gets a new build id)
    build = h(json.dumps(data, ensure_ascii=False, sort_keys=True).encode() + b"".join((SRC / f).read_bytes() for f in PAGES))[:16]
    data["build"] = build
    (out / "data-09a.js").write_text("window.ECOUTE_09A = " + json.dumps(data, ensure_ascii=False) + ";\n", encoding="utf-8")
    for p in out.rglob("*"):
        if p.is_symlink():
            die("lien symbolique : " + str(p))
    allf = sorted(p for p in out.rglob("*") if p.is_file() and p.name != MARKER)
    (final.parent / (final.name + ".SHA256SUMS")).write_text(
        "".join("%s  %s\n" % (h(p.read_bytes()), p.relative_to(out)) for p in allf), encoding="utf-8")
    manifest = {"build": build, "manifestSha256": h(mb), "audioCopied": len(audio.copied),
                "audioBytes": sum(v["bytes"] for v in audio.copied.values()),
                "rows": {pg: {s["key"]: len(s["rows"]) for s in secs} for pg, secs in pages.items()},
                "heardAcceptedNotPresented": len(heard), "storageKey": STORAGE_KEY}
    (final.parent / (final.name + ".manifest.json")).write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    if final.exists():
        shutil.rmtree(final)
    out.rename(final)
    print(json.dumps(manifest, ensure_ascii=False))


if __name__ == "__main__":
    sys.exit(main())
