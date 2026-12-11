#!/usr/bin/env python3
"""Phase 09-A.1 listening site: critical-only queue + audio correction reports. Host python3, stdlib only.

    python3 -I tools/audio-qa/scripts/build_site_09a1.py \
        --state <EV>/phase09a1/acceptance-draft/acceptance-state.json \
        --queue <EV>/phase09a1/acceptance-draft/critical-queue.json \
        --manifest <EV>/phase09a1/acceptance-draft/pilot-manifest-09a1.json \
        [--ledger <corrections-ledger.json>] --out <EV>/phase09a1/site/site-draft

Rerunnable on new acceptance-state / critical-queue files (owner order 09-A.1 §6, §8). Sources:
tools/audio-prep/listening/site-09a1/ (the 09-A pages and their code stay untouched).

  critique.html     ONLY the critical-queue items (pilot first), each card with the exact French reason(s); the 09-A
                    decision engine (in-page full play >= 95 % while the card is current, separate owner / reviewer
                    slots, burst flag, import provenance, sha256 re-hash before playing, held keys ignored, one active
                    tab) and the export schema teka-v2-listening-09a-decisions/1 are unchanged. A file whose state is
                    HUMAN_ACCEPTED (or anything but HUMAN_REVIEW_REQUIRED) is never presented, even if a queue lists it.
                    Audio COPIED and re-hashed into qa-audio-09a1/<sha256>.<ext> (queue only: ~140 MB).
  corrections.html  owner report of an audio problem on any shipping file (pilot first, then Sept-Jan): no playback
                    requirement (a report blocks, it never accepts). Audio NOT copied (~940 MB): served read-only by
                    serve_09a1.py from the original files through an allowlist <out>.audio-map.json (sha256 -> path),
                    every mapped file re-hashed here at build time and re-hashed again by the page before playing.
  index.html        links + short French policy explanation; the 09-A pages are reachable under /09a/ (mounted by the
                    launcher from phase09a/audio/site, never copied).
No agent listened to anything.
"""
import argparse
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
OUT_ROOT = EV / "phase09a1" / "site"
SRC = ROOT / "tools" / "audio-prep" / "listening" / "site-09a1"
CONTENT = ROOT / "content" / "v2"
PAGES = ("index.html", "critique.html", "corrections.html", "ecoute-09a1.js", "ecoute-09a1.css", "corrections-09a1.js")
STYLE082 = ("style.css", "controle.css", "verification.css")
SITE082 = EV / "phase082" / "verifier"
MARKER = ".teka-site-09a1"
SCHEMA = "teka-audioqa-09a1-site/1"
STORAGE_KEY = "teka-ecoute-09a1/v1"                    # decisions (critique); NOT tied to the build
CORR_KEY = "teka-ecoute-09a1/corrections/v1"           # reports (corrections); same family, separate key
STATE_SCHEMA = "teka-v2-audio-acceptance/1"
QUEUE_SCHEMA = "teka-v2-critical-queue/1"
LEDGER_SCHEMA = "teka-v2-audio-corrections-ledger/1"
MONTHS = [("september", "septembre", "09"), ("october", "octobre", "10"), ("november", "novembre", "11"),
          ("december", "décembre", "12"), ("january", "janvier", "01")]
MONTH_FR = {m: fr for m, fr, _ in MONTHS}
MONTH_OF_MM = {mm: m for m, _, mm in MONTHS}
STATE_FR = {"HUMAN_ACCEPTED": "accepté à l’écoute (lecture complète enregistrée)",
            "AUTO_ACCEPTED": "accepté automatiquement (contrôles automatiques ; pas une écoute, pas une validation pédagogique)",
            "HUMAN_REVIEW_REQUIRED": "écoute humaine nécessaire (file critique)",
            "REGENERATION_REQUIRED": "à régénérer (défaut connu)",
            "BLOCKED": "bloqué"}
REASON_FR = {"auto:no_consequential_finding": "aucun défaut conséquent détecté par les contrôles automatiques"}
ROLE_FR = {"INTRO": "introduction", "PROMPT": "consigne", "HELP": "aide", "POS": "réponse juste", "RETRY": "nouvel essai",
           "DEMO": "démonstration", "WORD": "mot", "SOUND": "son"}
FIELD_ROLE = {"introAudio": "INTRO", "promptAudio": "PROMPT", "helpAudio": "HELP", "positiveAudio": "POS", "retryAudio": "RETRY"}
REF_RE = re.compile(r"^MED2-[A-Z0-9]+-[A-Z0-9]+-(PS|MS|GS)-(\d{2})(\d{2})-([A-Z]?\d+|[A-Z0-9]+)-([A-Z0-9]+)@(\d+)$")
GORDER = {"PS": 0, "MS": 1, "GS": 2}


def h(b):
    return hashlib.sha256(b).hexdigest()


def hfile(p):
    d = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            d.update(chunk)
    return d.hexdigest()


def die(m):
    raise SystemExit("build_site_09a1: REFUSÉ : " + m)


def parse_ref(ref):
    """MED2-<series>-<kind>-<grade>-<MMDD>-<activity>-<role>@<version> -> dict, or None."""
    m = REF_RE.match(ref or "")
    if not m:
        return None
    grade, mm, dd, act, role, ver = m.groups()
    month = MONTH_OF_MM.get(mm)
    if not month:
        return None
    year = "2027" if mm == "01" else "2026"
    return {"grade": grade, "date": "%s-%s-%s" % (year, mm, dd), "slot": "%s-%s-%s-%s" % (year, mm, dd, grade),
            "month": month, "activity": act.lstrip("A") or act, "role": role, "version": int(ver),
            "mediaId": ref.rsplit("@", 1)[0]}


def fr_reasons(x):
    return [REASON_FR.get(r, r) for r in (x.get("reasonsFr") or x.get("reasons") or [])]


class Lessons:
    """Lesson titles and activity kinds from content/v2/<month>/<date>/<grade>.json (display only)."""

    def __init__(self, root):
        self.root, self.cache = Path(root), {}

    def get(self, slot):
        if slot in self.cache:
            return self.cache[slot]
        date, grade = slot.rsplit("-", 1)
        month = MONTH_OF_MM.get(date[5:7])
        info = {"title": None, "activities": []}
        p = self.root / (month or "?") / date / (grade + ".json")
        try:
            les = json.loads(p.read_text(encoding="utf-8"))["fixture"]["lesson"]
            info = {"title": les.get("titleFr"), "activities": [{"key": a.get("key"), "kind": a.get("kind")} for a in les.get("activities", [])]}
        except (OSError, KeyError, ValueError, TypeError):
            pass
        self.cache[slot] = info
        return info


def load_json(path, schema):
    b = Path(path).read_bytes()
    d = json.loads(b)
    if d.get("schema") != schema:
        die("%s : schéma %r, attendu %r" % (path, d.get("schema"), schema))
    return d, h(b)


def build(state, state_sha, queue, queue_sha, man, man_sha, ledger, out, lessons, copy_audio=True):
    if queue.get("acceptanceStateSha256") and queue["acceptanceStateSha256"] != state_sha:
        die("la file critique a été produite pour un autre état d’acceptation (%s… ≠ %s…)" % (
            queue["acceptanceStateSha256"][:12], state_sha[:12]))
    by_sha = {x["sha256"]: x for x in state["files"]}
    pilot_slots = {s["slot"]: s for s in man["slots"]}
    copied, amap = {}, {}

    def copy(x):
        p = Path(x["file"])
        name = "qa-audio-09a1/%s.%s" % (x["sha256"], p.suffix.lower().lstrip(".") or "bin")
        if name in copied:
            return name
        if copy_audio:
            b = p.read_bytes()
            if h(b) != x["sha256"]:
                die("sha256 déclaré %s ≠ fichier %s" % (x["sha256"], p))
            t = out / name
            t.parent.mkdir(parents=True, exist_ok=True)
            t.write_bytes(b)
            if hfile(t) != x["sha256"]:
                die("copie altérée " + name)
            copied[name] = {"sha256": x["sha256"], "source": str(p), "bytes": len(b)}
        return name

    def where(x):
        for ref in x.get("refs") or []:
            pr = parse_ref(ref)
            if pr and pr["slot"] in (x.get("slots") or [pr["slot"]]):
                return pr
        return None

    # ---------------------------------------------------------------- critique (queue only)
    files, sections, excluded = {}, {}, []
    seen = set()
    for it in sorted(queue["items"], key=lambda i: i.get("rank", 0)):
        sha = it["sha256"]
        x = by_sha.get(sha)
        if sha in seen:
            excluded.append({"sha256": sha, "why": "duplicate_in_queue"})
            continue
        seen.add(sha)
        if x is None:
            excluded.append({"sha256": sha, "why": "not_in_acceptance_state"})
            continue
        if x["state"] != "HUMAN_REVIEW_REQUIRED":
            # HUMAN_ACCEPTED bytes are never presented again; any other state is not a listening question
            excluded.append({"sha256": sha, "why": "state_" + x["state"]})
            continue
        pr = where(x) or {}
        slot = (x.get("slots") or [pr.get("slot")])[0]
        title = (pilot_slots.get(slot) or {}).get("titleFr") or (lessons.get(slot)["title"] if slot else None)
        unpl = x.get("ownerDisposition") == "unplayed_decision" or bool(x.get("unplayedOwnerAccept"))
        reasons = [REASON_FR.get(r, r) for r in (it.get("reasonsFr") or [])] or fr_reasons(x)
        files[sha] = {
            "sha256": sha, "src": copy(x), "ref": (x.get("refs") or [None])[0], "refs": x.get("refs") or [],
            "text": x.get("text") or "", "durationS": x.get("durationS"), "grade": pr.get("grade"), "date": pr.get("date"),
            "role": ROLE_FR.get(pr.get("role"), pr.get("role")), "lessonTitle": title, "spans": [], "slots": x.get("slots") or [],
            "disposition": x.get("ownerDisposition") or "pending_listening", "reason": "; ".join(reasons),
            "reviewerDisposition": x.get("reviewerDisposition") or "pending_listening", "decisions": [],
            "unplayedDecisions": [{"export": "(décision antérieure)", "played": False}] if unpl else [],
            "askable": True, "state": x["state"], "stateFr": STATE_FR[x["state"]], "reasonsFr": reasons, "pilot": bool(x.get("pilot"))}
        more = len(x.get("slots") or []) - 1
        why = "%s %s%s · activité %s · %s%s" % (pr.get("date") or "?", pr.get("grade") or "?", (" « %s »" % title) if title else "",
                                                pr.get("activity") or "?", ROLE_FR.get(pr.get("role"), pr.get("role") or "?"),
                                                (" · mêmes octets dans %d autre(s) leçon(s)" % more) if more > 0 else "")
        key = "pilote" if x.get("pilot") else (pr.get("month") or (x.get("months") or ["autre"])[0])
        sections.setdefault(key, []).append({"sha256": sha, "slot": slot, "why": why, "reasonsFr": reasons})
    order = ["pilote"] + [m for m, _, _ in MONTHS]
    secs = []
    for k in order + sorted(set(sections) - set(order)):
        rows = sections.get(k, [])
        if k == "pilote":
            title, intro = "Pilote 1er–11 septembre", "Fichiers des 27 leçons du pilote qui demandent une personne. À faire en premier."
        else:
            title, intro = "%s (hors pilote)" % MONTH_FR.get(k, k).capitalize(), "Exceptions critiques de ce mois."
        if rows or k == "pilote":
            secs.append({"key": k, "title": title, "rows": rows, "queue": True, "intro": intro})
    pages = {"critique": secs}

    # ---------------------------------------------------------------- corrections (every shipping file + pilot slots)
    corr_files, lessons_out = {}, {}

    def cfile(x):
        sha = x["sha256"]
        if sha not in corr_files:
            p = Path(x["file"])
            amap[sha] = str(p)
            corr_files[sha] = {"text": x.get("text") or "", "durationS": x.get("durationS"), "state": x["state"],
                               "stateFr": STATE_FR.get(x["state"], x["state"]), "reasonsFr": fr_reasons(x),
                               "src": "src-audio/%s.%s" % (sha, p.suffix.lower().lstrip(".") or "bin"), "refs": x.get("refs") or [],
                               "nSlots": len(x.get("slots") or [])}
        return sha

    def lesson(slot, pilot):
        if slot not in lessons_out:
            date, grade = slot.rsplit("-", 1)
            ps = pilot_slots.get(slot)
            info = lessons.get(slot)
            lessons_out[slot] = {"slot": slot, "date": date, "grade": grade, "month": MONTH_OF_MM.get(date[5:7]),
                                 "pilot": pilot, "title": (ps or {}).get("titleFr") or info["title"] or "",
                                 "source": ((ps or {}).get("intended") or {}).get("source"), "activities": {}}
        return lessons_out[slot]

    def add(les, act_idx, act_label, role, ref, sha, field=None):
        a = les["activities"].setdefault(act_label, {"label": act_label, "index": act_idx, "files": []})
        if not any(f["sha256"] == sha and f["ref"] == ref for f in a["files"]):
            a["files"].append({"sha256": sha, "ref": ref, "role": role, "roleFr": ROLE_FR.get(role, role), "field": field})

    missing_pilot = []
    for s in man["slots"]:
        les = lesson(s["slot"], True)
        for a in s["audio"]:
            x = by_sha.get(a["sha256"])
            if x is None:
                missing_pilot.append(a)
                continue
            cfile(x)
            m = re.search(r"activities\[(\d+)\]/(\w+)", a.get("field") or "")
            pr = parse_ref(a["ref"]) or {}
            idx = int(m.group(1)) if m else None
            label = str(idx + 1) if idx is not None else (pr.get("activity") or "?")
            role = FIELD_ROLE.get(m.group(2), pr.get("role")) if m else pr.get("role")
            add(les, idx, label, role, a["ref"], a["sha256"], a.get("field"))
    for x in state["files"]:
        if not x.get("shipping"):
            continue
        for ref in x.get("refs") or []:
            pr = parse_ref(ref)
            if not pr or pr["slot"] in pilot_slots or pr["slot"] not in (x.get("slots") or []):
                continue
            cfile(x)
            act = pr["activity"]
            add(lesson(pr["slot"], False), int(act) - 1 if act.isdigit() else None, act, pr["role"], ref, x["sha256"])
    # shipping files not placed above (pilot-slot files superseded in the frozen pilot candidate, refs outside the
    # MED2-…-<MMDD>-… pattern): still reportable, listed under their lesson(s) in a separate group
    other = "autres (édition actuelle, hors candidat pilote)"
    for x in state["files"]:
        if not x.get("shipping") or x["sha256"] in corr_files:
            continue
        cfile(x)
        for slot in x.get("slots") or []:
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}-(PS|MS|GS)", slot):
                continue
            for ref in x.get("refs") or ["?"]:
                add(lesson(slot, slot in pilot_slots), None, other, ref.rsplit("@", 1)[0].rsplit("-", 1)[-1], ref, x["sha256"])
    roles ={"INTRO": 0, "PROMPT": 1, "HELP": 2, "POS": 3, "RETRY": 4}
    lesson_list = []
    for les in sorted(lessons_out.values(), key=lambda l: (not l["pilot"], l["date"], GORDER.get(l["grade"], 9))):
        info = lessons.get(les["slot"])
        acts = sorted(les["activities"].values(), key=lambda a: (a["index"] if a["index"] is not None else 99, a["label"]))
        for a in acts:
            a["files"].sort(key=lambda f: (roles.get(f["role"], 9), f["ref"]))
            if a["index"] is not None and a["index"] < len(info["activities"]):
                a["kind"] = info["activities"][a["index"]].get("kind")
        lesson_list.append(dict(les, activities=acts))
    for sha, path in amap.items():
        if hfile(path) != sha:
            die("sha256 déclaré %s ≠ fichier %s (page des signalements)" % (sha, path))
    ledger_reports = []
    if ledger:
        for r in ledger.get("reports", []):
            ledger_reports.append({k: r.get(k) for k in ("sha256", "ref", "lessonSlot", "category", "comment", "atSeconds",
                                                         "reportedAt", "listener", "status")})
    return {"files": files, "pages": pages, "excluded": excluded, "copied": copied, "amap": amap,
            "corrFiles": corr_files, "lessons": lesson_list, "ledgerReports": ledger_reports, "missingPilot": missing_pilot}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--state", required=True)
    ap.add_argument("--queue", required=True)
    ap.add_argument("--manifest", default=str(EV / "phase09a1" / "acceptance-draft" / "pilot-manifest-09a1.json"))
    ap.add_argument("--ledger", help="corrections-ledger.json (shown read-only on corrections.html)")
    ap.add_argument("--content", default=str(CONTENT))
    ap.add_argument("--out", required=True)
    a = ap.parse_args(argv)
    final = Path(a.out).resolve()
    if not str(final).startswith(str(OUT_ROOT) + "/"):
        die("sortie autorisée seulement sous %s : %s" % (OUT_ROOT, final))
    if final.exists() and any(final.iterdir()) and not (final / MARKER).is_file():
        die("existe, non vide, sans marqueur : " + str(final))
    state, state_sha = load_json(a.state, STATE_SCHEMA)
    queue, queue_sha = load_json(a.queue, QUEUE_SCHEMA)
    mb = Path(a.manifest).read_bytes()
    man, man_sha = json.loads(mb), h(mb)
    ledger = load_json(a.ledger, LEDGER_SCHEMA)[0] if a.ledger else None
    out = final.with_name(final.name + ".tmp-build")
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    try:
        (out / MARKER).write_text("site 09-A.1 construit par build_site_09a1.py\n", encoding="utf-8")
        sums082 = dict(reversed(l.split("  ", 1)) for l in (SITE082 / "SITE-082-SHA256SUMS").read_text().splitlines() if l.strip())
        for f in STYLE082:
            b = (SITE082 / "site" / f).read_bytes()
            if h(b) != sums082.get(f):
                die("feuille 08.2 modifiée : " + f)
            (out / f).write_bytes(b)
        for f in PAGES:
            shutil.copyfile(SRC / f, out / f)
        r = build(state, state_sha, queue, queue_sha, man, man_sha, ledger, out, Lessons(a.content))
    except BaseException:
        shutil.rmtree(out, ignore_errors=True)
        raise
    tot = state.get("totals", {})
    code = b"".join((SRC / f).read_bytes() for f in PAGES)
    data = {"schema": SCHEMA, "storageKey": STORAGE_KEY, "manifestSha256": queue_sha,
            "acceptanceStateSha256": state_sha, "criticalQueueSha256": queue_sha, "pilotManifestSha256": man_sha,
            "policy": state.get("policy"),
            "notice": "Aucun agent n’a écouté ces fichiers. Seules les exceptions critiques sont présentées ; chaque fiche dit "
                      "pourquoi une personne est nécessaire. Une décision ne vaut que pour les octets exacts (sha256) et "
                      "seulement après leur écoute complète dans cette page. La fin de la lecture ne crée jamais de décision.",
            "secondsPerDecision": 51, "secondsPerDecisionAlt": 29, "playsPerFile": 1.44, "coverageMin": 0.95,
            "dwellMs": 1500, "files": r["files"], "pages": r["pages"], "choices": [], "heardAccepted": [],
            "critiqueTotals": {"queueItems": len(queue["items"]), "presented": len(r["files"]),
                               "pilot": sum(1 for f in r["files"].values() if f["pilot"]),
                               "excluded": len(r["excluded"]),
                               "excludedHumanAccepted": sum(1 for e in r["excluded"] if e["why"] == "state_HUMAN_ACCEPTED")},
            "stateTotals": tot}
    corr = {"schema": "teka-audioqa-09a1-corrections-site/1", "storageKey": CORR_KEY,
            "acceptanceStateSha256": state_sha, "policy": state.get("policy"),
            "categories": [["prononciation", "Prononciation"], ["mot_manquant_ou_errone", "Mot manquant ou erroné"],
                           ["son_ou_bruit", "Son ou bruit"], ["volume_ou_coupure", "Volume ou coupure"],
                           ["consigne_pedagogique", "Consigne pédagogique"], ["autre", "Autre"]],
            "monthsFr": MONTH_FR, "files": r["corrFiles"], "lessons": r["lessons"], "ledgerReports": r["ledgerReports"]}
    # the build id covers both data sets AND the page code (a code-only change also gets a new build id)
    build_id = h(json.dumps([data, corr], ensure_ascii=False, sort_keys=True).encode() + code)[:16]
    data["build"] = corr["build"] = build_id
    (out / "data-09a1.js").write_text("window.ECOUTE_09A = " + json.dumps(data, ensure_ascii=False) + ";\n", encoding="utf-8")
    (out / "data-corrections-09a1.js").write_text("window.CORRECTIONS_09A1 = " + json.dumps(corr, ensure_ascii=False) + ";\n", encoding="utf-8")
    for p in out.rglob("*"):
        if p.is_symlink():
            shutil.rmtree(out, ignore_errors=True)
            die("lien symbolique : " + str(p))
    allf = sorted(p for p in out.rglob("*") if p.is_file() and p.name != MARKER)
    (final.parent / (final.name + ".SHA256SUMS")).write_text(
        "".join("%s  %s\n" % (hfile(p), p.relative_to(out)) for p in allf), encoding="utf-8")
    (final.parent / (final.name + ".audio-map.json")).write_text(json.dumps(
        {"schema": "teka-audioqa-09a1-audio-map/1", "build": build_id, "notice": "Allowlist sha256 -> original file, read-only, "
         "for serve_09a1.py (corrections.html). Every file re-hashed at build time; the page re-hashes before playing.",
         "files": r["amap"]}, indent=0) + "\n", encoding="utf-8")
    manifest = {"build": build_id, "acceptanceStateSha256": state_sha, "criticalQueueSha256": queue_sha,
                "pilotManifestSha256": man_sha, "inputs": {"state": str(Path(a.state).resolve()), "queue": str(Path(a.queue).resolve()),
                                                            "manifest": str(Path(a.manifest).resolve()), "ledger": a.ledger},
                "audioCopied": len(r["copied"]), "audioBytes": sum(v["bytes"] for v in r["copied"].values()),
                "critique": {"queueItems": len(queue["items"]), "presented": len(r["files"]),
                             "rows": {s["key"]: len(s["rows"]) for s in r["pages"]["critique"]},
                             "excluded": r["excluded"]},
                "corrections": {"lessons": len(r["lessons"]), "pilotLessons": sum(1 for l in r["lessons"] if l["pilot"]),
                                "files": len(r["corrFiles"]), "servedFromOriginalPaths": len(r["amap"]),
                                "ledgerReports": len(r["ledgerReports"]), "pilotAudioMissingFromState": r["missingPilot"]},
                "storageKeys": [STORAGE_KEY, CORR_KEY]}
    (final.parent / (final.name + ".manifest.json")).write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    if final.exists():
        shutil.rmtree(final)
    out.rename(final)
    print(json.dumps({k: v for k, v in manifest.items() if k != "inputs"}, ensure_ascii=False)[:2000])


if __name__ == "__main__":
    sys.exit(main())
