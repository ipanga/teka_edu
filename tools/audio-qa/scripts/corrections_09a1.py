#!/usr/bin/env python3
"""Phase 09-A.1 audio correction reports: import an owner export into the append-only ledger + correction plan.
Host python3, stdlib only (owner order 09-A.1 §8).

    python3 -I tools/audio-qa/scripts/corrections_09a1.py import <teka-corrections-09a1-….json> --out <dir> \
        [--state <acceptance-state.json>]

Input: export of corrections.html, schema teka-v2-audio-corrections/1
  {exportedAt, listener, pageBuild, acceptanceStateSha256, reports:[{sha256, ref, lessonSlot, category, comment,
   atSeconds, reportedAt, listener, status: open|withdrawn, …}]}
Output in <dir>:
  corrections-ledger.json  schema teka-v2-audio-corrections-ledger/1, read by acceptance_state_09a1.py --corrections
      reports[]: exactly {sha256, ref, lessonSlot, category, comment, atSeconds, reportedAt, listener, status, source}
      (source = {file, sha256} of the export that FIRST brought the report). Append-only, keyed by
      (sha256, reportedAt): a report is never removed; open -> withdrawn is the only status change and is terminal (an
      older export that still says « open » never reopens it). imports[] (one per export file, by its sha256: the same
      file twice is a no-op) and events[] (withdrawals, ignored reopenings, conflicting duplicates) keep the history.
  correction-plan.json / correction-plan.md  one entry per OPEN report: lesson, activity, ref, sha256, category,
      comment, suggested action (targeted regeneration for pronunciation / missing word / volume; content edit +
      educator for a pedagogical instruction; source check / replacement for a sound; triage otherwise).
An open report makes the acceptance engine put the file in REGENERATION_REQUIRED. A report never accepts anything.
Exit: 0 imported (or already imported), 2 refused (schema, unreadable file, existing ledger invalid).
"""
import argparse
import datetime as dt
import hashlib
import json
import os
import re
import sys
from pathlib import Path

EXPORT_SCHEMA = "teka-v2-audio-corrections/1"
LEDGER_SCHEMA = "teka-v2-audio-corrections-ledger/1"
PLAN_SCHEMA = "teka-v2-audio-correction-plan/1"
STATE_SCHEMA = "teka-v2-audio-acceptance/1"
LEDGER_KEYS = ("sha256", "ref", "lessonSlot", "category", "comment", "atSeconds", "reportedAt", "listener", "status", "source")
CATEGORIES = {
    "prononciation": ("Prononciation", "targeted_regeneration",
                      "Régénération ciblée (règle de prononciation / référence approuvée), puis vérification automatique ; "
                      "écoute humaine seulement si le fichier reste critique."),
    "mot_manquant_ou_errone": ("Mot manquant ou erroné", "targeted_regeneration",
                               "Vérifier le texte de la demande, puis régénération ciblée et vérification automatique "
                               "(transcription + phonèmes)."),
    "volume_ou_coupure": ("Volume ou coupure", "targeted_regeneration",
                          "Régénération ciblée ou re-normalisation (FFmpeg) du même texte, puis contrôles silence / "
                          "saturation / durée."),
    "consigne_pedagogique": ("Consigne pédagogique", "content_edit_and_educator",
                             "Modifier le contenu de la leçon (nouvelle édition), validation par l’enseignant·e, puis "
                             "nouvel audio et vérification automatique."),
    "son_ou_bruit": ("Son ou bruit", "sound_source_check",
                     "Vérifier la source du son (droits, authenticité) ; remplacement par un son libre ou régénération "
                     "si c’est une voix ; écoute humaine si le son sert à évaluer."),
    "autre": ("Autre", "triage", "À trier par le coordinateur selon le commentaire."),
}
STATUSES = ("open", "withdrawn")
SKEW = dt.timedelta(minutes=5)
REF_RE = re.compile(r"^MED2-.+-(PS|MS|GS)-(\d{4})-([A-Z]?\d+)-([A-Z0-9]+)@(\d+)$")


class Refused(Exception):
    pass


def sha_bytes(b):
    return hashlib.sha256(b).hexdigest()


def parse_time(v):
    if not isinstance(v, str) or not v:
        return None
    try:
        t = dt.datetime.fromisoformat(v.replace("Z", "+00:00"))
    except ValueError:
        return None
    return t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)


def problems(r, exported_at):
    p = []
    if not isinstance(r, dict):
        return ["not_an_object"]
    if not (isinstance(r.get("sha256"), str) and re.fullmatch(r"[0-9a-f]{64}", r["sha256"])):
        p.append("sha256")
    if not (isinstance(r.get("ref"), str) and r["ref"]):
        p.append("ref")
    if r.get("lessonSlot") is not None and not isinstance(r.get("lessonSlot"), str):
        p.append("lessonSlot")
    if r.get("category") not in CATEGORIES:
        p.append("category")
    if not isinstance(r.get("comment", ""), str):
        p.append("comment")
    a = r.get("atSeconds")
    if a is not None and (isinstance(a, bool) or not isinstance(a, (int, float)) or a < 0 or a != a):
        p.append("atSeconds")
    t = parse_time(r.get("reportedAt"))
    if t is None:
        p.append("reportedAt")
    elif exported_at is not None and t > exported_at + SKEW:
        p.append("reportedAt_after_export")
    if not (isinstance(r.get("listener"), str) and r["listener"].strip()):
        p.append("listener")
    if r.get("status") not in STATUSES:
        p.append("status")
    return p


def activity_of(ref):
    m = REF_RE.match(ref or "")
    return {"activity": m.group(3).lstrip("A"), "role": m.group(4), "version": int(m.group(5))} if m else {}


def load_ledger(path):
    if not path.exists():
        return {"schema": LEDGER_SCHEMA, "reports": [], "imports": [], "events": []}
    try:
        d = json.loads(path.read_bytes())
    except ValueError as e:
        raise Refused("registre illisible : %s" % e)
    if d.get("schema") != LEDGER_SCHEMA or not isinstance(d.get("reports"), list):
        raise Refused("registre existant invalide (schéma %r)" % d.get("schema"))
    d.setdefault("imports", [])
    d.setdefault("events", [])
    return d


def write_json(path, obj):
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def import_export(export_path, out_dir, state_path=None, now=None):
    export_path, out_dir = Path(export_path), Path(out_dir)
    now = now or dt.datetime.now(dt.timezone.utc)
    try:
        b = export_path.read_bytes()
        d = json.loads(b)
    except (OSError, ValueError) as e:
        raise Refused("export illisible : %s" % e)
    if not isinstance(d, dict) or d.get("schema") != EXPORT_SCHEMA:
        raise Refused("schéma %r, attendu %r" % (d.get("schema") if isinstance(d, dict) else None, EXPORT_SCHEMA))
    if not isinstance(d.get("reports"), list):
        raise Refused("export sans liste reports")
    exported_at = parse_time(d.get("exportedAt"))
    if exported_at is None:
        raise Refused("exportedAt manquant ou invalide")
    if exported_at > now + SKEW:
        raise Refused("exportedAt dans le futur : %s" % d.get("exportedAt"))
    out_dir.mkdir(parents=True, exist_ok=True)
    lpath = out_dir / "corrections-ledger.json"
    ledger = load_ledger(lpath)
    source = {"file": str(export_path.resolve()), "sha256": sha_bytes(b)}
    stamp = now.isoformat().replace("+00:00", "Z")
    summary = {"file": source["file"], "sha256": source["sha256"], "exportedAt": d.get("exportedAt"), "listener": d.get("listener"),
               "pageBuild": d.get("pageBuild"), "acceptanceStateSha256": d.get("acceptanceStateSha256"), "importedAt": stamp,
               "rows": len(d["reports"]), "added": 0, "withdrawn": 0, "duplicates": 0, "reopenIgnored": 0, "conflicts": 0,
               "rejected": []}
    if any(i.get("sha256") == source["sha256"] for i in ledger["imports"]):
        summary["alreadyImported"] = True
    else:
        index = {(r["sha256"], r["reportedAt"]): r for r in ledger["reports"]}
        for n, r in enumerate(d["reports"]):
            pb = problems(r, exported_at)
            if pb:
                summary["rejected"].append({"index": n, "problems": pb, "row": r})
                continue
            key = (r["sha256"], r["reportedAt"])
            cur = index.get(key)
            if cur is None:
                new = {k: r.get(k) for k in LEDGER_KEYS if k != "source"}
                new["comment"] = new.get("comment") or ""
                new["source"] = dict(source)
                ledger["reports"].append(new)
                index[key] = new
                summary["added"] += 1
                if new["status"] == "withdrawn":
                    ledger["events"].append({"event": "added_withdrawn", "sha256": key[0], "reportedAt": key[1], "at": stamp,
                                             "withdrawnAt": r.get("withdrawnAt"), "source": dict(source)})
                continue
            if any(cur.get(k) != r.get(k) for k in ("ref", "category", "atSeconds", "listener", "lessonSlot")) or \
                    (cur.get("comment") or "") != (r.get("comment") or ""):
                summary["conflicts"] += 1
                ledger["events"].append({"event": "conflicting_duplicate_kept_first", "sha256": key[0], "reportedAt": key[1],
                                         "at": stamp, "row": r, "source": dict(source)})
            if r["status"] == "withdrawn" and cur["status"] == "open":
                cur["status"] = "withdrawn"
                summary["withdrawn"] += 1
                ledger["events"].append({"event": "withdrawn", "sha256": key[0], "reportedAt": key[1], "at": stamp,
                                         "withdrawnAt": r.get("withdrawnAt"), "source": dict(source)})
            elif r["status"] == "open" and cur["status"] == "withdrawn":
                summary["reopenIgnored"] += 1
                ledger["events"].append({"event": "reopen_ignored_withdrawn_is_final", "sha256": key[0], "reportedAt": key[1],
                                         "at": stamp, "source": dict(source)})
            else:
                summary["duplicates"] += 1
    if not summary.get("alreadyImported"):
        ledger["imports"].append(summary)
    ledger["updatedAt"] = stamp
    ledger["notice"] = ("Registre des signalements audio (append-only). Un signalement ouvert (status open) bloque le "
                        "fichier sha256 (REGENERATION_REQUIRED) ; il n’accepte jamais rien. Un signalement retiré reste ici.")
    write_json(lpath, ledger)
    plan = make_plan(ledger, state_path)
    write_json(out_dir / "correction-plan.json", plan)
    (out_dir / "correction-plan.md").write_text(plan_md(plan), encoding="utf-8")
    return summary, ledger, plan


def make_plan(ledger, state_path=None):
    states = {}
    st_sha = None
    if state_path:
        b = Path(state_path).read_bytes()
        s = json.loads(b)
        if s.get("schema") != STATE_SCHEMA:
            raise Refused("état d’acceptation : schéma %r" % s.get("schema"))
        st_sha = sha_bytes(b)
        states = {x["sha256"]: x for x in s.get("files", [])}
    items = []
    for r in ledger["reports"]:
        if r.get("status", "open") != "open":
            continue
        label, action, detail = CATEGORIES.get(r["category"], CATEGORIES["autre"])
        x = states.get(r["sha256"], {})
        items.append({"lessonSlot": r.get("lessonSlot"), **activity_of(r.get("ref")), "ref": r.get("ref"), "sha256": r["sha256"],
                      "category": r["category"], "categoryFr": label, "comment": r.get("comment") or "",
                      "atSeconds": r.get("atSeconds"), "reportedAt": r["reportedAt"], "listener": r.get("listener"),
                      "text": x.get("text"), "file": x.get("file"), "stateBefore": x.get("state"),
                      "otherLessons": [sl for sl in x.get("slots", []) if sl != r.get("lessonSlot")],
                      "suggestedAction": action, "suggestedActionFr": detail,
                      "needsEducator": action == "content_edit_and_educator",
                      "rule": "open report => REGENERATION_REQUIRED; a new version (new sha256) needs new automated verification"})
    items.sort(key=lambda i: (i["lessonSlot"] or "", i["ref"] or "", i["reportedAt"]))
    return {"schema": PLAN_SCHEMA, "acceptanceStateSha256": st_sha, "openReports": len(items),
            "withdrawnReports": sum(1 for r in ledger["reports"] if r.get("status") == "withdrawn"),
            "byAction": {a: sum(1 for i in items if i["suggestedAction"] == a) for a in sorted({c[1] for c in CATEGORIES.values()})},
            "items": items}


def plan_md(plan):
    out = ["# Plan de correction audio (09-A.1)", "",
           "Signalements ouverts : %d · retirés : %d. Un signalement ouvert bloque le fichier (REGENERATION_REQUIRED) "
           "jusqu’à une nouvelle version vérifiée. Généré par corrections_09a1.py ; ne rien éditer à la main." % (
               plan["openReports"], plan["withdrawnReports"]), "",
           "| Leçon | Activité | Fichier | sha256 | Catégorie | Commentaire | Action proposée |", "|---|---|---|---|---|---|---|"]
    for i in plan["items"]:
        cell = lambda v: str(v if v is not None else "").replace("|", "/").replace("\n", " ")
        out.append("| %s | %s | %s | %s… | %s | %s%s | %s |" % (cell(i["lessonSlot"]), cell(i.get("activity")), cell(i["ref"]),
                   i["sha256"][:12], cell(i["categoryFr"]), cell(i["comment"]),
                   (" (à %s s)" % i["atSeconds"]) if i["atSeconds"] is not None else "", cell(i["suggestedActionFr"])))
    return "\n".join(out) + "\n"


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    im = sub.add_parser("import")
    im.add_argument("export")
    im.add_argument("--out", required=True)
    im.add_argument("--state")
    a = ap.parse_args(argv)
    try:
        summary, ledger, plan = import_export(a.export, a.out, a.state)
    except Refused as e:
        print("corrections_09a1: REFUSÉ : %s" % e, file=sys.stderr)
        return 2
    print(json.dumps({"import": {k: (len(v) if k == "rejected" else v) for k, v in summary.items()},
                      "ledgerReports": len(ledger["reports"]),
                      "open": sum(1 for r in ledger["reports"] if r["status"] == "open"), "planItems": plan["openReports"]},
                     ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
