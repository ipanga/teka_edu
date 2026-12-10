#!/usr/bin/env python3
"""Phase 08.2 focused French review site (extends the Phase 08 site; host python3, stdlib only).

    python3 tools/audio-qa/scripts/build_site_082.py --plus-batch <plus-batch dir> --results <redecided results.json>
        --reproduce <reproduce-08-export.json> --out <EV>/phase082/verifier/site [--challenge <manifest.jsonl>]

The built Phase 08 site (phase08/audioqa/site) is copied byte for byte and verified against its SITE-SHA256SUMS (refused
on any difference); NOTHING of it is modified. Added: verification.html (« Vérification ciblée 08.2 »),
comparaison.html (before/after challenge cases), verification.js/.css, data-082.js, qa-audio-082/<sha256>.<ext>.
Every audio file is copied (never linked) and re-hashed. Files already decided by the owner (any export, same sha256)
are shown with their decision and NEVER get a decision control again. Sections: incoherences to confirm, « plus »
uncertain, « plus » FAIL confirmation sample, one representative per validated category, previously rejected,
before/after candidates, pedagogically sensitive sounds, stratified random samples of automatic passes.
Automated results only: no agent listened; AUTO_PASS / acoustic PASS is never a human approval.
"""
import argparse
import hashlib
import json
import random
import shutil
import sys
from collections import defaultdict
from pathlib import Path

EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
PREV = EV / "phase08" / "audioqa"
SRC = Path(__file__).resolve().parents[2] / "audio-prep" / "listening" / "site-082"
PAGE_FILES = ("verification.html", "comparaison.html", "verification.js", "verification.css")
MARKER = ".teka-site-082"
SEED = 20261217
EXPORTS = [("07-B", "phase07b1/owner-input/teka-ecoute-07b-0a0b38e2f19c54d2-2026-12-08T12-47-28-595Z.json"),
           ("07-B.1", "phase07c/owner-input/teka-ecoute-07b1-5cff2886253c34ff-2026-12-08T16-01-15-980Z.json"),
           ("07-C", "phase07d/owner-input/teka-ecoute-07c-bdbc77962ed955c3-2026-12-09T06-21-25-608Z.json"),
           ("08", "phase082/owner-export/teka-controle-08-2c0955fa8f60c0b5-2026-12-10T07-12-38-033Z.json")]


def h(b):
    return hashlib.sha256(b).hexdigest()


def die(msg):
    raise SystemExit("build_site_082: REFUSÉ : " + msg)


def prior_decisions():
    out = defaultdict(list)
    for tag, rel in EXPORTS:
        d = json.load(open(EV / rel, encoding="utf-8"))
        samples = []
        for it in d.get("items", []):
            samples += it.get("samples", [])
        samples += d.get("files", [])
        for s in samples:
            if s.get("decision"):
                x = {"from": tag, "decision": s["decision"], "comment": s.get("comment", ""), "at": s.get("updatedAt")}
                if x not in out[s["sha256"]]:
                    out[s["sha256"]].append(x)
    return out


def copy_site(dst):
    sums = [l.split("  ", 1) for l in (PREV / "SITE-SHA256SUMS").read_text(encoding="utf-8").splitlines() if l.strip()]
    for sha, rel in sums:
        s = PREV / "site" / rel
        if s.is_symlink() or not s.is_file():
            die("fichier 08 absent ou lien : " + rel)
        b = s.read_bytes()
        if h(b) != sha:
            die("fichier 08 modifié depuis sa construction : " + rel)
        t = dst / rel
        t.parent.mkdir(parents=True, exist_ok=True)
        t.write_bytes(b)
    return sums


def put_audio(site, path, declared, copied):
    p = Path(path)
    b = p.read_bytes()
    sha = h(b)
    if sha != declared:
        die("sha256 déclaré %s ≠ fichier %s (%s)" % (declared, sha, path))
    name = "qa-audio-082/%s.%s" % (sha, p.suffix.lower().lstrip(".") or "bin")
    if name not in copied:
        (site / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(p, site / name)
        if h((site / name).read_bytes()) != sha:
            die("copie audio altérée : " + name)
        copied[name] = {"sha256": sha, "source": str(p), "bytes": len(b)}
    return name


def occ_view(o):
    return {"ordinal": o["ordinal"], "next": o["context"].get("next"), "context": o["context"]["kind"],
            "expected": o["expected"], "expectationSource": o["expectationSource"], "decided": o["decided"],
            "verdict": o["verdict"], "confidence": o["confidence"], "fricMs": o["fricMs"],
            "reasons": o["reasons"], "time": o.get("time")}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--plus-batch", required=True)
    ap.add_argument("--results", required=True)
    ap.add_argument("--reproduce", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--challenge")
    ap.add_argument("--regen", action="append", default=[], help="speech regen decisions-aN.jsonl (QA + « plus » verdicts per candidate)")
    ap.add_argument("--crosscheck", help="verifier cross-check json (sha256 -> agreement), optional")
    a = ap.parse_args(argv)
    final = Path(a.out).resolve()
    if not str(final).startswith(str(EV / "phase082" / "verifier")):
        die("sortie autorisée seulement sous phase082/verifier : " + str(final))
    if final.exists() and any(final.iterdir()) and not (final / MARKER).is_file():
        die("existe, non vide, sans marqueur : " + str(final))
    out = final.with_name(final.name + ".tmp-build")
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    (out / MARKER).write_text("site 08.2 construit par build_site_082.py\n", encoding="utf-8")
    sums08 = copy_site(out)
    for f in PAGE_FILES:
        shutil.copyfile(SRC / f, out / f)
    pre = prior_decisions()
    res = json.load(open(a.results, encoding="utf-8"))
    rbytes = Path(a.results).read_bytes()
    meta = {}
    for it in res["items"]:
        base = {"ref": it["id"], "text": it["text"], "grade": it["grade"], "date": it["date"], "month": it["month"],
                "role": it["role"], "lessons": it.get("lessons", []), "activityKinds": it.get("activityKinds", []),
                "status": it["status"], "file": it["file"], "soundSensitive": it.get("soundSensitive"),
                "optionalVariation": it.get("optionalVariation"), "sampled": it.get("sampled")}
        meta.setdefault(it["sha256"], dict(base, kind="original"))
        for c in it["corrected"]:
            meta.setdefault(c["sha256"], dict(base, ref=c.get("newRef"), kind="candidat", status=c["status"],
                                              file=c["file"], original=it["sha256"]))
    plus = {}
    for l in open(Path(a.plus_batch) / "plus-batch-decisions.jsonl", encoding="utf-8"):
        r = json.loads(l)
        plus[r["sha256"]] = r
    rep = json.load(open(a.reproduce, encoding="utf-8"))
    rng = random.Random(SEED)
    sections = defaultdict(list)
    placed = set()

    def place(sec, sha, why):
        if sha in placed or sha not in meta:
            return False
        placed.add(sha)
        sections[sec].append({"sha256": sha, "why": why})
        return True
    ACC = ("accepter", "correct")

    def current(sha):  # history kept; the most recent export's decision on this sha256 is the current one
        return pre[sha][-1]["decision"] if pre.get(sha) else None
    # 1. owner questions: the current owner decision is « accepted », but the file was requested with another form than
    #    the speech policy (plus-batch ownerQuestion), or the verifier measures a form the owner rejected elsewhere
    for sha, r in sorted(plus.items()):
        q = [o for o in r["occurrences"] if o.get("ownerQuestion") and o["verdict"] != "PASS"]
        if q and current(sha) in ACC:
            place("incoherences", sha, "Question : vous avez accepté ce fichier ; la règle « plus » (%s) attend %s ; "
                  "l’outil mesure %s" % (q[0]["expectationSource"], "/".join("[%s]" % f for f in q[0]["expected"]),
                                         ", ".join("[%s]" % (o["decided"] or "?") for o in q)))
    for r in rep:
        if current(r["sha256"]) not in ACC:
            continue
        for o in r["plusVerifier"]:
            lb = o.get("label") or {}
            if lb.get("tier") == "accepted-stated" and o["verdict"] == "FAIL":
                place("incoherences", r["sha256"], "Accepté, mais l’outil mesure [%s] (attendu %s d’après vos autres décisions)"
                      % (o["decided"], "/".join(o["expected"])))
    # 2. « plus » uncertain (all), not yet decided
    for sha, r in sorted(plus.items()):
        if r["state"]["acousticPlus"] == "UNCERTAIN" and not pre.get(sha):
            place("plus_incertain", sha, "; ".join(sorted({x["reasons"][0] for x in r["occurrences"] if x["reasons"]}))[:200])
    # 3. « plus » FAIL: stratified confirmation sample (direction x context), 3 per stratum
    strata = defaultdict(list)
    for sha, r in sorted(plus.items()):
        if r["state"]["acousticPlus"] == "FAIL" and not pre.get(sha):
            x = [o for o in r["occurrences"] if o["verdict"] == "FAIL"][0]
            strata["%s→%s|%s" % ("/".join(x["expected"]), x["decided"], x["context"]["kind"])].append(sha)
    fail_plan = {}
    for k in sorted(strata):
        pick = sorted(rng.sample(strata[k], min(3, len(strata[k]))))
        fail_plan[k] = {"failFiles": len(strata[k]), "sampled": len(pick)}
        for sha in pick:
            place("plus_echec", sha, "Échantillon de confirmation : " + k)
    # 4. one representative per validated pronunciation category (PASS, owner-stated class)
    reps = defaultdict(list)
    for sha, r in sorted(plus.items()):
        if r["state"]["acousticPlus"] == "PASS":
            for o in r["occurrences"]:
                if o["expectationSource"].startswith(("owner-stated", "speech policy")):
                    rule = o["expectationSource"].split("(", 1)[1].split(";")[0].rstrip(")")
                    reps["%s · [%s] · %s" % (rule, o["decided"], o["context"]["kind"])].append(sha)
    for k in sorted(reps):
        cands = [s for s in reps[k] if not pre.get(s) and s not in placed]
        if cands:
            place("representants", rng.choice(sorted(cands)), "Représentant : " + k)
    # 5. stratified random sample of « plus » PASS (2 per category, after the representative)
    for k in sorted(reps):
        cands = sorted(s for s in reps[k] if not pre.get(s) and s not in placed)
        for sha in rng.sample(cands, min(2, len(cands))):
            place("plus_pass_echantillon", sha, "Échantillon aléatoire PASS : " + k)
    # 6. before/after: originals with a plus FAIL or an owner rejection, and their corrected candidates
    for sha, m in sorted(meta.items()):
        if m["kind"] == "candidat" and sha not in placed:
            o = m["original"]
            if o in plus or any(x["decision"] != "accepter" and x["decision"] != "correct" for x in pre.get(o, [])):
                sections["avant_apres"].append({"sha256": sha, "original": o,
                                                "why": "Candidat corrigé (avant/après)"})
                placed.add(sha)
    # 7. previously rejected (read-only; decisions shown, never asked again)
    for sha, ds in sorted(pre.items()):
        if sha in meta and current(sha) in ("refuser", "a_regenerer", "a_corriger"):
            if sha not in placed:
                placed.add(sha)
                sections["deja_refuses"].append({"sha256": sha, "why": "Décision actuelle : refusé ou à regénérer (va en regénération)"})
    # 8. pedagogically sensitive sounds (letter names, syllables, « le son … »): 3 per grade, not yet decided
    by_g = defaultdict(list)
    for sha, m in sorted(meta.items()):
        if m["kind"] == "original" and m.get("soundSensitive") and not pre.get(sha) and sha not in placed:
            by_g[m["grade"]].append(sha)
    for g in sorted(by_g):
        for sha in sorted(rng.sample(by_g[g], min(3, len(by_g[g])))):
            place("sons_sensibles", sha, "Son pédagogiquement sensible (%s)" % g)
    # 9. general AUTO_PASS: stratified random sample (grade x audio-dependent x optional variation), 2 per stratum
    st = defaultdict(list)
    for it in res["items"]:
        if it["status"] == "AUTO_PASS" and not pre.get(it["sha256"]) and it["sha256"] not in placed:
            st["%s|%s|%s" % (it["grade"], "audio" if it.get("assessmentClass") == "audio_dependent" else "autre",
                             "variation" if it.get("optionalVariation") else "simple")].append(it["sha256"])
    ap_plan = {}
    for k in sorted(st):
        pick = sorted(rng.sample(sorted(set(st[k])), min(2, len(set(st[k])))))
        ap_plan[k] = {"autoPass": len(set(st[k])), "sampled": len(pick)}
        for sha in pick:
            place("auto_pass", sha, "AUTO_PASS, tirage stratifié " + k)
    # speech regeneration candidates: focused queue (FAIL, « plus » UNCERTAIN, liaison context, then one PASS per rule)
    regen_rows = []
    if a.regen:
        ref2sha = {}
        for sha, m in meta.items():
            if m["kind"] == "original":
                ref2sha.setdefault(m["ref"], sha)
        cands = [dict(json.loads(l), _dir=str(Path(rf).parent)) for rf in a.regen for l in open(rf, encoding="utf-8")]
        seen_rule = set()

        def bucket(c):
            occ = c.get("plusOccurrences") or []
            if c.get("decision") == "FAIL" or c.get("qaStatus") == "AUTO_FAIL" or any(o["verdict"] == "FAIL" for o in occ):
                return 0, "Échec automatique (QA %s, « plus » %s)" % (c.get("qaStatus"), "/".join(c.get("plusVerdicts") or []) or "—")
            if any(o["verdict"] == "UNCERTAIN" for o in occ):
                return 1, "« plus » incertain"
            if any(o["context"]["kind"] == "vowel" or "plyz" in o["expected"] for o in occ):
                return 2, "« plus » devant voyelle (liaison : toujours écoute humaine)"
            return 3, None
        for c in sorted(cands, key=lambda c: (bucket(c)[0], -c.get("attempt", 1), c["ref"], c["sha256"])):
            b, why = bucket(c)
            if b == 3 and any(str(x).startswith("owner") for x in c.get("reason") or []):
                why = "vous aviez demandé cette régénération (tous les candidats sont montrés)"
            elif b == 3 and c.get("attempt", 1) > 1:
                why = "nouvelle tentative après un échec (tout est montré)"
            elif b == 3:
                rule = "/".join(c.get("reason") or ["?"])
                if rule in seen_rule or not c.get("plusOccurrences"):
                    continue
                seen_rule.add(rule)
                why = "Représentant PASS de la règle %s" % rule
            before = ref2sha.get(c["ref"])
            if not before or c["sha256"] in placed:
                continue
            placed.add(c["sha256"])
            regen_rows.append({"sha256": c["sha256"], "original": before, "why": "Régénération %d : %s" % (c["attempt"], why),
                               "cand": c, "file": str(Path(c["_dir"]) / c["file"])})
        sections["regen"] = []
    copied = {}
    files = {}
    for sec, rows in sections.items():
        for r in rows:
            for sha in [r["sha256"]] + ([r["original"]] if r.get("original") else []):
                if sha in files:
                    continue
                m = meta[sha]
                p = plus.get(sha)
                files[sha] = {"sha256": sha, "src": put_audio(out, m["file"], sha, copied), "ref": m["ref"],
                              "kind": m["kind"], "text": m["text"], "grade": m["grade"], "date": m["date"],
                              "month": m["month"], "role": m["role"], "lessons": m["lessons"],
                              "activityKinds": m["activityKinds"], "autoStatus": m["status"],
                              "preDecisions": pre.get(sha, []),
                              "plus": [occ_view(o) for o in p["occurrences"]] if p else [],
                              "state": p["state"] if p else {"humanReview": [x["decision"] for x in pre.get(sha, [])] or "not reviewed",
                                                             "productionApproved": False}}
    # challenge (speech stream, NOT for production): per text, the library original (before) next to the render whose
    # requested forms all equal the policy form (after). Verifier output is shown for information only.
    xc = json.load(open(a.crosscheck, encoding="utf-8")) if a.crosscheck else {}
    for row in regen_rows:
        c = row.pop("cand")
        fpath = row.pop("file")
        o = row["original"]
        if files.get(o) is None:
            m = meta[o]
            p = plus.get(o)
            files[o] = {"sha256": o, "src": put_audio(out, m["file"], o, copied), "ref": m["ref"], "kind": "original",
                        "text": m["text"], "grade": m["grade"], "date": m["date"], "month": m["month"], "role": m["role"],
                        "lessons": m["lessons"], "activityKinds": m["activityKinds"], "autoStatus": m["status"],
                        "preDecisions": pre.get(o, []), "plus": [occ_view(x) for x in p["occurrences"]] if p else [],
                        "state": p["state"] if p else {"productionApproved": False}}
        files[c["sha256"]] = {"sha256": c["sha256"], "src": put_audio(out, fpath, c["sha256"], copied),
                              "ref": c.get("newRef"), "kind": "candidat", "text": c["text"], "grade": c["grade"],
                              "date": meta[o]["date"], "month": meta[o]["month"], "role": c.get("role") or "",
                              "lessons": c.get("lessons") or [], "activityKinds": meta[o]["activityKinds"],
                              "autoStatus": c.get("qaStatus"), "preDecisions": pre.get(c["sha256"], []),
                              "plus": [{"ordinal": x["ordinal"], "next": x["context"].get("next"), "context": x["context"]["kind"],
                                        "expected": x["expected"], "expectationSource": "politique « plus » (speech)",
                                        "decided": x["decided"], "verdict": x["verdict"], "confidence": x["confidence"],
                                        "fricMs": x["fricMs"], "reasons": x["reasons"], "time": x["time"]}
                                       for x in c.get("plusOccurrences") or []],
                              "state": {"linguisticExpectation": ["speech policy"], "intendedPhonemesVerified":
                                        c.get("requestEqualsPolicy"), "acousticPlus": "/".join(c.get("plusVerdicts") or []) or "—",
                                        "humanReview": "not reviewed", "productionApproved": False,
                                        "verifierCrossCheck": xc.get(c["sha256"])}}
        sections["regen"].append(row)
    challenge, crows = [], []
    if a.challenge:
        by_text = {}
        for sha, m in meta.items():
            if m["kind"] == "original":
                by_text.setdefault((m["text"], m["grade"]), sha)
        for l in open(a.challenge, encoding="utf-8"):
            r = json.loads(l)
            if not r["occurrences"] or any(o["requested"].replace("ˈ", "") not in o["expected"] for o in r["occurrences"]):
                continue
            before = by_text.get((r["text"], r["grade"]))
            if not before or r["sha256"] in files:
                continue
            challenge.append(r["renderId"])
            for sha in (before, r["sha256"]):
                if sha not in files:
                    files[sha] = None
            crows.append({"sha256": r["sha256"], "original": before, "why": "Cas de test %s (%s) : rendu de test demandé "
                          "[%s], forme attendue %s — fichier de test, jamais destiné à la production"
                          % (r["textId"], r["split"], r["forcedForm"], "/".join(r["occurrences"][0]["expected"])),
                          "render": r})
        for row in crows:
            r = row["render"]
            if files.get(row["original"]) is None:
                m = meta[row["original"]]
                p = plus.get(row["original"])
                files[row["original"]] = {"sha256": row["original"], "src": put_audio(out, m["file"], row["original"], copied),
                                          "ref": m["ref"], "kind": "original", "text": m["text"], "grade": m["grade"],
                                          "date": m["date"], "month": m["month"], "role": m["role"], "lessons": m["lessons"],
                                          "activityKinds": m["activityKinds"], "autoStatus": m["status"],
                                          "preDecisions": pre.get(row["original"], []),
                                          "plus": [occ_view(o) for o in p["occurrences"]] if p else [],
                                          "state": p["state"] if p else {"productionApproved": False}}
            files[r["sha256"]] = {"sha256": r["sha256"], "src": put_audio(out, r["file"], r["sha256"], copied),
                                  "ref": r["renderId"], "kind": "candidat", "text": r["text"], "grade": r["grade"],
                                  "date": "", "month": "", "role": "test", "lessons": [], "activityKinds": [],
                                  "autoStatus": "TEST (non destiné à la production)", "preDecisions": pre.get(r["sha256"], []),
                                  "plus": [{"ordinal": o["ordinal"], "next": o["context"].get("next"),
                                            "context": o["context"]["kind"], "expected": o["expected"],
                                            "expectationSource": "forme attendue (politique)", "decided": o["decided"],
                                            "verdict": o["verdict"], "confidence": o["confidence"], "fricMs": o["fricMs"],
                                            "reasons": o["reasons"], "time": o["time"]} for o in r["occurrences"]],
                                  "state": {"linguisticExpectation": ["policy form"], "intendedPhonemesVerified": None,
                                            "acousticPlus": "/".join(sorted({o["verdict"] for o in r["occurrences"]})),
                                            "humanReview": "not reviewed", "productionApproved": False}}
            del row["render"]
    data = {"schema": "teka-audioqa-082-site/1", "resultsSha256": h(rbytes), "seed": SEED,
            "notice": "Résultats automatiques uniquement. Aucun agent n’a écouté ces fichiers. Un PASS acoustique "
                      "ou un AUTO_PASS n’est jamais une validation humaine ni une autorisation de publication.",
            "sections": sections, "files": files, "failSamplePlan": fail_plan, "autoPassSamplePlan": ap_plan,
            "challenge": challenge, "challengeRows": crows, "previewApp": "http://127.0.0.1:4500/"}
    build = h(json.dumps(data, ensure_ascii=False, sort_keys=True).encode())[:16]
    data["build"] = build
    (out / "data-082.js").write_text("window.VERIF_082 = " + json.dumps(data, ensure_ascii=False, indent=1) + ";\n",
                                     encoding="utf-8")
    for p in out.rglob("*"):
        if p.is_symlink():
            die("lien symbolique : " + str(p))
    allf = sorted(p for p in out.rglob("*") if p.is_file() and p.name != MARKER)
    sums = ["%s  %s" % (h(p.read_bytes()), p.relative_to(out)) for p in allf]
    now = {s.split("  ", 1)[1]: s.split("  ", 1)[0] for s in sums}
    changed = sorted(rel for sha, rel in sums08 if now.get(rel) != sha)
    if changed:
        die("fichiers 08 modifiés : %s" % changed[:5])
    (final.parent / "SITE-082-SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8")
    manifest = {"build": build, "files08": len(sums08), "files08Identical": len(sums08),
                "added": sorted(r for r in now if r not in dict((rel, 1) for _, rel in sums08)),
                "audioCopied": copied, "sections": {k: len(v) for k, v in sections.items()},
                "filesShown": len(files), "withPriorDecision": sum(1 for f in files.values() if f["preDecisions"]),
                "failSamplePlan": fail_plan, "autoPassSamplePlan": ap_plan, "resultsSha256": h(rbytes)}
    (final.parent / "site-082-manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n",
                                                         encoding="utf-8")
    if final.exists():
        shutil.rmtree(final)
    out.rename(final)
    print("site 08.2 %s : %d fichiers 08 identiques, sections %s, %d fichiers affichés (%d déjà décidés), %d audio copiés"
          % (build, len(sums08), manifest["sections"], len(files), manifest["withPriorDecision"], len(copied)))


if __name__ == "__main__":
    sys.exit(main())
