#!/usr/bin/env python3
"""Phase 07-D content: renders the French reconciliation report (Markdown) and the static listening / comparison page.

    python3 -I render-rapprochement.py DATA_JSON BASELINE_VERIFY_JSON BASELINE_DB_DIR PS1202_DB_TXT OUT_MD SITE_DIR

Reads only its inputs (and `git show` of two commits for ps1202-3); writes OUT_MD and SITE_DIR (must not exist).
Media are COPIED into SITE_DIR/media/<sha256>.<ext> and re-hashed; the sources (evidence stores, repo) are untouched.
The page loads nothing from the network. Nothing here adopts, approves or publishes anything.
"""
import hashlib, html, json, shutil, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
data_p, verify_p, dbdir_p, ps1202_db_p, out_md, site = sys.argv[1:7]
data = json.load(open(data_p, encoding="utf-8"))
verify = json.load(open(verify_p, encoding="utf-8"))
dbdir = Path(dbdir_p)
site = Path(site)
site.mkdir()
(site / "media").mkdir()
E = html.escape
R4 = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07c/content/dec-media-root-r4")
OWNER_DEC_STORE = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/media-store/5ffdea1b159fe2d9eb94a5fb4e0a3b5805544eddcbc93b508c3d7bd6e0f44018")


def sha_file(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


copied = {}


def copy_media(path, sha):
    """Copy one media file into the site under its digest; refuse if its bytes do not hash to `sha`."""
    if not path or not sha:
        return None
    ext = Path(path).suffix
    name = f"{sha}{ext}"
    if name not in copied:
        if sha_file(path) != sha:
            raise SystemExit(f"hash mismatch {path}")
        shutil.copyfile(path, site / "media" / name)
        if sha_file(site / "media" / name) != sha:
            raise SystemExit(f"copy mismatch {name}")
        copied[name] = {"source": str(path), "sha256": sha, "bytes": (site / "media" / name).stat().st_size}
    return f"media/{name}"


FIELD_FR = {"intro": "introduction", "prompt": "consigne", "help": "aide", "retry": "relance", "positive": "encouragement"}
STATUS = {
    "S1": "Proposé : candidat à l’adoption. Défaut relevé par l’audit documentaire 05 (lecture du texte, sans éducatrice). Adoption seulement par une nouvelle édition, après revue éducatrice et écoute du nouveau fichier.",
    "S2": "Proposé : en attente d’une décision de principe du propriétaire (consignes guidées par l’adulte, raison non documentée), puis revue éducatrice et écoute du nouveau fichier.",
}
STATUS_SHORT = {"S1": "candidat à l’adoption (défaut documenté)", "S2": "décision de principe du propriétaire d’abord (raison non documentée)"}


def status_of(it):
    return "S2" if "adult-led" in it["reasons"] else "S1"


def review_text(side):
    r = (side.get("registry") or {}).get("review") or {}
    gates = r.get("gates") or {}
    parts = []
    if r.get("decision") or any(gates.values()) or r.get("history"):
        parts.append(f"registre des sons : décision {r.get('decision')}, portes {json.dumps(gates, ensure_ascii=False)}")
    else:
        parts.append("registre des sons : aucune décision, aucune porte franchie (écoute, éducatrice, enfants)")
    for h in side.get("human") or []:
        parts.append(f"{h['export']} ({h.get('listener') or '?'}, {h.get('at') or '?'}) : {h['decision']}" + (f" — {h['comment']}" if h.get("comment") else ""))
    if not side.get("human"):
        parts.append("exports d’écoute du propriétaire (07-A, 07-B, 07-B.1, 07-C) : aucune décision pour ce fichier")
    return parts


items = data["items"]
for it in items:
    it["status"] = status_of(it)
counts = {k: sum(1 for i in items if i["status"] == k) for k in STATUS}
by_reason = {}
for i in items:
    for r in i["reasons"]:
        by_reason[r] = by_reason.get(r, 0) + 1

# ------------------------------------------------------------------ ps1202-3 (previous vs corrected edition)


def git_json(rev, rel):
    d = json.loads(subprocess.check_output(["git", "-C", str(ROOT), "show", f"{rev}:{rel}"]))
    return d["fixture"] if isinstance(d.get("fixture"), dict) else d


r4man = json.load(open(R4 / "manifest.json", encoding="utf-8"))
r4 = {(a["mediaId"], a["version"]): a for a in (r4man if isinstance(r4man, list) else r4man["assets"])}
decman = json.load(open(OWNER_DEC_STORE / "manifest.json", encoding="utf-8"))
dec_owner = {(a["mediaId"], a["version"]): a for a in (decman if isinstance(decman, list) else decman["assets"])}
EXT = {"audio/wav": ".wav", "audio/x-wav": ".wav", "audio/mpeg": ".mp3", "image/webp": ".webp", "image/png": ".png"}
ps = {}
for label, rev in (("previous", "f859843^"), ("corrected", "f859843")):
    fx = git_json(rev, "content/v2/december/2026-12-02/PS.json")
    les = fx["lesson"]
    acts = les["activities"]
    a3 = next(a for a in acts if a["key"] == "ps1202-3")
    media = {}
    for k, v in list(a3.items()) + [(f"groupe:{g['key']}", g["illustration"]) for g in a3["params"]["groups"]]:
        if isinstance(v, dict) and "mediaId" in v:
            m = r4[(v["mediaId"], v["version"])]
            in_owner = dec_owner.get((v["mediaId"], v["version"]))
            media[k] = {"ref": f"{v['mediaId']}@{v['version']}", "sha256": m["sha256"], "kind": m["kind"], "durationMs": m.get("durationMs"), "transcriptFr": m.get("transcriptFr"), "altFr": m.get("altFr"),
                        "inOwnerPreviewStore": bool(in_owner and in_owner["sha256"] == m["sha256"]), "src": copy_media(R4 / f"{m['sha256']}{EXT[m['mime']]}", m["sha256"])}
    ps[label] = {"rev": subprocess.check_output(["git", "-C", str(ROOT), "rev-parse", "--short", rev], text=True).strip(), "titleFr": les["titleFr"], "activity": a3, "media": media,
                 "context": [{"key": a["key"], "introFr": a.get("introFr"), "promptFr": a.get("promptFr")} for a in acts if a["key"] != "ps1202-3"]}
ps_db = Path(ps1202_db_p).read_text(encoding="utf-8").strip()

# ------------------------------------------------------------------ 46 items: media copies
for it in items:
    it["old"]["src"] = copy_media(it["old"]["path"], it["old"]["sha256"])
    it["new"]["src"] = copy_media(it["new"]["path"], it["new"]["sha256"])
    if it.get("introPictures"):
        for k in ("current", "proposed"):
            p = it["introPictures"][k]
            if p and p.get("path"):
                p["src"] = copy_media(p["path"], p["sha256"])

# ------------------------------------------------------------------ baseline provenance
db_editions = json.load(open(dbdir / "db-editions-2026-09-03.json", encoding="utf-8"))
db_events = json.load(open(dbdir / "db-edition-events-2026-09-03.json", encoding="utf-8"))
db_session = json.load(open(dbdir / "session.json", encoding="utf-8"))
sums = (dbdir / "SHA256SUMS").read_text(encoding="utf-8")
git_src = {}
for g, name in (("PS", "ps-les-mots-du-jardin"), ("MS", "ms-le-panier-d-oka"), ("GS", "gs-les-coquillages-d-oka")):
    rel = f"content/v2/pilot/{name}-edition-2.json"
    git_src[g] = {"file": rel, "sha256": sha_file(ROOT / rel), "commit": subprocess.check_output(["git", "-C", str(ROOT), "log", "-1", "--format=%h %aI %s", "--", rel], text=True).strip()}

# ------------------------------------------------------------------ Markdown
md = []
w = md.append
w("# Rapprochement de septembre 2026 : les 46 corrections de formulation non adoptées (Phase 05-B)")
w("")
w("Rédigé le 2026-12-09 par Claude Code (flux contenu Phase 07-D, branche `claude/v2-p07d-content`). **Document de travail pour le "
  "propriétaire : rien n’est adopté, approuvé ni publié.** Aucune leçon, aucun média, aucune base n’a été modifié. Les statuts "
  "ci-dessous sont des **propositions** ; le propriétaire décide. Adopter une correction voudrait dire : une nouvelle édition de la "
  "leçon (nouvelle empreinte), une revue éducatrice et l’écoute du nouveau fichier audio.")
w("")
w("Page d’écoute et de comparaison (statique, hors ligne, téléphone 390 px) : "
  "`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d/content/site/index.html`.")
w("")
w("## Sources et méthode")
w("")
w("- Liste des 46 fichiers : `docs/v2-phase07c/content/sept-audio-54-classification.json` (catégorie `unadopted_correction_candidate`), "
  "reclassement refait le 2026-12-09 : **identique** (voir § Les 54 fichiers).")
w("- Texte actuel : la source actuelle de la leçon (`content/v2/september/…` ou `content/v2/pilot/…`). Pour les trois leçons de "
  "référence du 2026-09-03, l’aperçu propriétaire montre l’édition 2 ; son texte et ses sons sont identiques à l’édition 1 "
  "(seules les images changent).")
w("- Texte corrigé : `content/v2/phase05b/editions.json` (surcouche 05-B, `authoring_only`), vérifié égal à la transcription du "
  "manifeste 05-B (`content/v2/phase05b/generated/manifest.json`) et au texte du registre des sons, pour les 46.")
w("- Raisons : `docs/v2-phase05/educator-corrections.md` (audit documentaire, « draft, not approved », sans éducatrice) et "
  "`docs/v2-phase05b/lessons.md`, traduites. Quand le dossier ne donne pas de raison : « raison non documentée ».")
w(f"- Ancien audio (@1) : magasin septembre de l’aperçu propriétaire, manifeste `{data['storeManifestSha256']}` "
  f"(`{data['storeDir']}`). Nouvel audio (@2) : `content/v2/phase05b/generated/<sha256>.wav`. Les 92 empreintes ont été "
  "**recalculées sur les octets** : toutes concordent.")
w(f"- Revues existantes, par empreinte : registre des sons le plus récent (`{data['registry']['file']}`, sha256 "
  f"`{data['registry']['sha256']}`) et les exports d’écoute du propriétaire :")
for e in data["ownerExports"]:
    w(f"  - `{e['file']}` (sha256 `{e['sha256']}`)")
w("")
w("## Résumé")
w("")
w("| Statut proposé (proposition seulement) | Fichiers |")
w("|---|---:|")
for k in STATUS:
    w(f"| {STATUS_SHORT[k]} | {counts[k]} |")
w(f"| **Total** | **{len(items)}** |")
w("")
w("Par raison du dossier 05-B (un fichier peut en avoir deux) : " + ", ".join(f"{k} {v}" for k, v in sorted(by_reason.items())) + ".")
w("")
w("Revues existantes : **aucune décision d’écoute, éducatrice ou enfant** n’est enregistrée pour les 46 nouveaux fichiers ni pour "
  "les 46 anciens, sauf une comparaison de voix 07-A (préférence relative entre trois rendus, ni acceptation ni rejet) qui "
  "touche l’ancien fichier de GS 2026-09-25 `gs-b4-0925-1` consigne. Les décisions sont liées à une empreinte : un nouveau fichier "
  "n’hérite d’aucune décision et demande sa propre écoute (G5b).")
w("")
w("Points communs à toute adoption :")
w("")
w("- l’ancien fichier reste dans le magasin historique (rien n’est supprimé) ; les éditions déjà publiées et les traces "
  "d’apprentissage qui y renvoient ne changent pas ;")
w("- chaque leçon adoptée devient une nouvelle édition (nouvelle empreinte de contenu), à revoir par une éducatrice ;")
w("- pour les leçons de référence du 2026-09-03 (A1, A2), l’édition visible est déjà l’édition 2 : une adoption serait une "
  "**édition 3**, après la décision du propriétaire sur l’édition 2 (décision 13) ;")
w("- 5 des 6 nouvelles images 05-B accompagnent des intros de cette liste (la 6e, BOY-RUN-HOUSE, sert au choix B1, sans audio) ; générées par IA, revue éducatrice et droits G4 en attente.")
w("")
w("Statuts proposés :")
w("")
for k, v in STATUS.items():
    w(f"- **{STATUS_SHORT[k]}** : {v}")
w("")
w("## Les 46 fichiers")
w("")
n = 0
for it in items:
    n += 1
    w(f"### {n}. {it['grade']} {it['date']} — « {it['titleFr']} », activité `{it['activity']}`, {FIELD_FR[it['field']]}")
    w("")
    w(f"- Leçon : `{it['lessonKey']}` (`{it['lessonId']}`), source `{it['source']}`" + (f" ; édition visible : `{it['edition2Source']}` (même texte)" if it.get("edition2Source") else ""))
    w(f"- **Consigne actuelle** : « {it['currentTextFr']} »")
    w(f"- **Consigne corrigée (05-B, non approuvée)** : « {it['correctedTextFr']} »")
    w("- **Raison** : " + " ".join(it["reasonsFr"]))
    if it.get("openPointFr"):
        w(f"- **Point ouvert du dossier** : {it['openPointFr']}")
    w(f"- Ancien audio `{it['old']['ref']}` : sha256 `{it['old']['sha256']}`, `{it['old']['path']}`")
    w(f"- Nouvel audio `{it['new']['ref']}` : sha256 `{it['new']['sha256']}`, `{it['new']['path']}`")
    pics = it.get("introPictures")
    if pics:
        cur, pro = pics["current"], pics["proposed"]
        w(f"- Image d’intro : actuelle `{cur['ref']}` → proposée `{pro['ref']}` ({pro['from']})")
    elif it["sameActivityOtherChanges"]:
        w(f"- Autres changements de l’activité dans 05-B : `{json.dumps(it['sameActivityOtherChanges'], ensure_ascii=False)}`")
    w("- **Revues existantes** : ancien fichier — " + " ; ".join(review_text(it["old"])) + ". Nouveau fichier — " + " ; ".join(review_text(it["new"])) + ".")
    w("- **Effet d’une adoption** : nouvelle empreinte audio, donc nouvelle écoute nécessaire ; aucune décision ne se reporte de "
      "l’ancien fichier ; nouvelle édition de la leçon à revoir.")
    w(f"- **Statut proposé** : {STATUS_SHORT[it['status']]}.")
    w("")

w("## Les trois sources reconstruites du 2026-09-03 (édition 2) : nouvelle vérification")
w("")
w(f"Vérifié le 2026-12-09 par lecture seule de la base de l’aperçu propriétaire `{db_session['database']}` (grappe locale "
  f"127.0.0.1:45530, PostgreSQL {db_session['server_version']}, session `transaction_read_only = {db_session['read_only']}`, "
  f"heure de la base {db_session['at']}). Requêtes : `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d/content/baseline-db-verify/query.sh` ; "
  "comparaison : `verify.mts`. Aucune écriture.")
w("")
w(f"**Résultat : {'aucun écart' if verify['failures'] == 0 else str(verify['failures']) + ' écart(s)'}** sur 6 éditions × 5 ou 6 contrôles "
  f"(racine média septembre `{verify['mediaRootManifestSha256']}`).")
w("")
w("| Niveau | Édition | content_sha256 (base) | Épingle du constructeur | Contrôles |")
w("|---|---:|---|---|---|")
for r in verify["results"]:
    w(f"| {r['grade']} | {r['version']} | `{r['dbContentSha256']}` | `{r['builderPin']}` | " + ", ".join(("ok" if c["ok"] else "ÉCHEC") for c in r["checks"]) + " |")
w("")
w("Contrôles, dans l’ordre : (1) `content_sha256` = `teka_jsonb_sha256(content)` recalculé par la base ; (2) contenu égal à "
  "l’export 07-C du vidage du 2026-12-08 ; (3) contenu égal au JSON publié commis (`docs/v2-phase07c/content/baseline-edition-2/`) ; "
  "(4) `digestOf(contenu)` = épingle de `scripts/v2/september.ts` ; (5) l’épinglage par le constructeur de la source commise, "
  "sur la vraie racine média de septembre, redonne le contenu de la base ; (6, édition 2) sha256 du fichier source = valeur enregistrée.")
w("")
w("Provenance :")
w("")
w("| Niveau | Qui (compte de la base) | Quand (création) | Source commise | sha256 de la source | Commit |")
w("|---|---|---|---|---|---|")
for r in verify["results"]:
    if r["version"] != 2:
        continue
    g = git_src[r["grade"]]
    w(f"| {r['grade']} | `{r['createdBy']}` (compte d’éditeur fictif) | {r['createdAt']} | `{g['file']}` | `{g['sha256']}` | {g['commit']} |")
w("")
w("- Quoi : l’édition 2 est l’édition 1 dont chaque image passe en version 2 (PS 12, MS 20, GS 11 références) ; texte, sons et "
  "activités identiques. Publiée `resume_allowed` le 2026-12-04 vers 18:54 +02 par le script Codex "
  "`/private/tmp/teka-phase01-restore.wzfNr0/publish-art.mjs` (copie : `phase07c/content/baseline-v2-provenance/recovered-scratch/`).")
w("- Les sources commises sont **dérivées** (même transformation appliquée aux sources de l’édition 1), pas des originaux retrouvés ; "
  "elles redonnent les octets de la base à l’identique.")
w("- Événements de la base : " + "; ".join(f"{e['lesson_key']}@{e['version_no']} {e['kind']} ({e['resume_policy'] or '-'}) {e['recorded_at']}" for e in db_events) + ".")
w("- Raison enregistrée de l’édition 2 : validation technique d’une fixture fictive (« Avis pédagogique et média en attente ») ; "
  "aucune approbation pédagogique ou média humaine. Les images v2 sont générées par IA : droits G4 ouverts.")
w("- Empreintes de l’export : `baseline-db-verify/run-1/SHA256SUMS` :")
w("")
w("```")
w(sums.strip())
w("```")
w("")
w("## ps1202-3 : édition précédente et édition corrigée (non approuvée)")
w("")
w(f"PS 2026-12-02 « {ps['previous']['titleFr']} », activité 3 (`compare_quantities`). Le candidat de correction (07-C, commit "
  f"`{ps['corrected']['rev']}`) ne change que l’introduction et son clip ; consigne, réponses, images et autres clips sont identiques.")
w("")
w(f"- Édition précédente (commit `{ps['previous']['rev']}`) : « {ps['previous']['activity']['introFr']} » — clip "
  f"`{ps['previous']['media']['introAudio']['ref']}`, sha256 `{ps['previous']['media']['introAudio']['sha256']}`.")
w(f"- Édition corrigée, **non approuvée** (commit `{ps['corrected']['rev']}`) : « {ps['corrected']['activity']['introFr']} » — clip "
  f"`{ps['corrected']['media']['introAudio']['ref']}`, sha256 `{ps['corrected']['media']['introAudio']['sha256']}`. **Personne ne l’a écouté.**")
w(f"- Base de l’aperçu propriétaire (lecture seule, 2026-12-09) : `{ps_db}` (lesson_key | version | content_sha256 | création | "
  "événements | visible). Seule l’édition précédente y est publiée ; l’édition corrigée **n’a pas été publiée** dans l’aperçu "
  "(seulement dans la copie jetable `teka_test_p07c_content` en 07-C).")
w("- Sur la page : section « ps1202-3 », côte à côte « édition précédente » / « édition corrigée (non approuvée) » (texte, images, audio).")
w("")
w("## Les 54 fichiers de septembre non utilisés")
w("")
w("- Reclassés le 2026-12-09 avec `docs/v2-phase07c/content/tools/classify-sept-audio.py` (lecture seule) et la liste des "
  "empreintes des éditions de septembre lue dans la base de l’aperçu (lecture seule) : **résultat identique** à 07-C "
  "(46 `unadopted_correction_candidate`, 8 `unused_listening_evaluation`) ; même ensemble d’empreintes de base que le vidage 07-C.")
w("- Les 54 fichiers sont présents et leurs octets ont la bonne empreinte (46 dans `content/v2/phase05b/generated/`, 8 auditions "
  "Phase 03 dans `teka_edu-evidence/review-site/phase05c/media/` et deux autres copies). **Rien n’a été supprimé ni déplacé.**")
w("")
w("## Ce qui n’a pas été fait ou vérifié")
w("")
w("- Personne n’a écouté les fichiers ; aucune revue éducatrice ; aucun avis d’enfant. Les statuts sont des propositions de l’agent.")
w("- Les traductions des raisons (dossiers en anglais) sont fidèles mais n’ont pas été relues par un humain.")
w("- Les images proposées n’ont pas été regardées par une éducatrice ; leurs droits (G4) restent ouverts.")
w("- Page vérifiée le 2026-12-09 dans Chrome (DevTools, émulation 390 × 844, mobile), servie en local sur 127.0.0.1:4740 : "
  "largeur de défilement 390 px avec tous les volets ouverts (aucun débordement horizontal), 46 fiches, 102 lecteurs audio, "
  "aucune référence externe ; les 118 médias référencés répondent 200 et `SHA256SUMS` concorde. Pas testée sur un vrai téléphone ; "
  "lecture audio non écoutée.")
w("")
Path(out_md).write_text("\n".join(md), encoding="utf-8")

# ------------------------------------------------------------------ HTML
CSS = """
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;font:16px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#f6f4ec;color:#23301f}
header,main,footer{max-width:1100px;margin:0 auto;padding:12px 14px}
h1{font-size:1.35rem;margin:.4em 0}h2{font-size:1.15rem;margin:1.4em 0 .5em;border-bottom:2px solid #8fb36a;padding-bottom:4px}
h3{font-size:1rem;margin:0 0 .4em}
.notice{background:#fff3cd;border:1px solid #e0c766;border-radius:10px;padding:10px 12px}
.card{background:#fff;border:1px solid #d9dccb;border-radius:12px;padding:12px;margin:12px 0}
.meta{color:#55624c;font-size:.9rem}
.cmp{display:grid;grid-template-columns:1fr;gap:10px;margin-top:8px}
@media (min-width:760px){.cmp{grid-template-columns:1fr 1fr}}
.side{border-radius:10px;padding:10px;min-width:0}
.old{background:#f1f1ee;border:1px solid #d0d0c8}.new{background:#eef6e6;border:1px solid #a9c98b}
.lbl{font-weight:700;font-size:.85rem;text-transform:uppercase;letter-spacing:.02em}
.text{margin:.3em 0;font-size:1.02rem}
audio{width:100%;margin:6px 0}
img{max-width:100%;height:auto;border-radius:8px;background:#fafaf6}
code,.hash{font:12px/1.3 ui-monospace,Menlo,monospace;overflow-wrap:anywhere;word-break:break-all}
details{margin-top:6px}summary{cursor:pointer;color:#3b5d24}
.status{display:inline-block;border-radius:999px;padding:2px 10px;font-size:.85rem;font-weight:600}
.S1{background:#dcecc9;color:#244015}.S2{background:#f6e2c4;color:#5a3a06}
table{border-collapse:collapse;width:100%;font-size:.9rem}td,th{border:1px solid #d9dccb;padding:4px 6px;text-align:left;vertical-align:top}
.tablewrap{overflow-x:auto;max-width:100%}
nav a{display:inline-block;margin:2px 8px 2px 0}
ul{padding-left:1.2em}
"""


def audio(src, ref, sha, extra=""):
    return (f'<audio controls preload="none" src="{E(src)}"></audio><div class="meta">{E(ref)}{E(extra)}</div>'
            f'<details><summary>sha256</summary><div class="hash">{E(sha)}</div></details>')


def picture(p, cap):
    if not p or not p.get("src"):
        return f'<div class="meta">{E(cap)} : image introuvable</div>'
    return (f'<figure style="margin:6px 0"><img src="{E(p["src"])}" alt="{E(p.get("altFr") or "")}" loading="lazy">'
            f'<figcaption class="meta">{E(cap)} : {E(p["ref"])} — {E(p.get("from") or "")}</figcaption></figure>')


h = []
a = h.append
a('<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">')
a('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src \'self\'; media-src \'self\'; style-src \'unsafe-inline\'">')
a("<title>Septembre 2026 : rapprochement des corrections (07-D)</title>")
a(f"<style>{CSS}</style></head><body>")
a("<header><h1>Septembre 2026 : les 46 corrections de formulation non adoptées</h1>")
a('<p class="notice"><strong>Page de travail pour le propriétaire.</strong> Rien n’est adopté, approuvé ni publié. Les statuts sont des '
  "<strong>propositions</strong> : vous décidez. Les décisions d’écoute valent pour un fichier précis (son empreinte sha256) et "
  "ne passent jamais à un autre fichier. Personne n’a encore écouté les nouveaux fichiers.</p>")
a('<nav><a href="#resume">Résumé</a><a href="#items">Les 46</a><a href="#ps1202">ps1202-3</a><a href="#baselines">Références 2026-09-03</a><a href="#non-fait">Non vérifié</a></nav></header><main>')
a('<h2 id="resume">Résumé</h2><div class="tablewrap"><table><tr><th>Statut proposé</th><th>Fichiers</th></tr>')
for k in STATUS:
    a(f'<tr><td><span class="status {k}">{E(STATUS_SHORT[k])}</span><div class="meta">{E(STATUS[k])}</div></td><td>{counts[k]}</td></tr>')
a(f"<tr><th>Total</th><th>{len(items)}</th></tr></table></div>")
a("<p>Aucune décision d’écoute, éducatrice ou enfant n’existe pour ces 92 fichiers (46 anciens, 46 nouveaux), sauf une comparaison de voix 07-A "
  "(préférence relative) sur l’ancien fichier de GS 25 septembre, activité 1. Adopter une correction = nouvelle édition de la leçon + revue éducatrice + écoute du nouveau fichier. "
  "Les leçons du 3 septembre (A1, A2) demanderaient une édition 3.</p>")
a('<h2 id="items">Les 46 fichiers</h2>')
n = 0
for it in items:
    n += 1
    a(f'<section class="card" id="i{n}"><h3>{n}. {E(it["grade"])} {E(it["date"])} — « {E(it["titleFr"])} »</h3>')
    a(f'<div class="meta">Activité <code>{E(it["activity"])}</code> · {E(FIELD_FR[it["field"]])} · <code>{E(it["lessonKey"])}</code></div>')
    a(f'<p><span class="status {it["status"]}">Proposé : {E(STATUS_SHORT[it["status"]])}</span></p>')
    a('<div class="cmp">')
    a(f'<div class="side old"><div class="lbl">Actuel (en service)</div><p class="text">« {E(it["currentTextFr"])} »</p>{audio(it["old"]["src"], it["old"]["ref"], it["old"]["sha256"])}')
    if it.get("introPictures"):
        a(picture(it["introPictures"]["current"], "Image actuelle"))
    a("</div>")
    a(f'<div class="side new"><div class="lbl">Corrigé 05-B (non approuvé, jamais écouté)</div><p class="text">« {E(it["correctedTextFr"])} »</p>{audio(it["new"]["src"], it["new"]["ref"], it["new"]["sha256"])}')
    if it.get("introPictures"):
        a(picture(it["introPictures"]["proposed"], "Image proposée"))
    a("</div></div>")
    a("<details open><summary>Raison</summary><p>" + E(" ".join(it["reasonsFr"])) + "</p>" + (f"<p><strong>Point ouvert :</strong> {E(it['openPointFr'])}</p>" if it.get("openPointFr") else "") + "</details>")
    a("<details><summary>Revues existantes et effet d’une adoption</summary><ul>")
    for t in review_text(it["old"]):
        a(f"<li>Ancien fichier — {E(t)}</li>")
    for t in review_text(it["new"]):
        a(f"<li>Nouveau fichier — {E(t)}</li>")
    a("<li>Adoption : nouvelle empreinte, donc nouvelle écoute ; rien ne se reporte de l’ancien fichier ; nouvelle édition de la leçon à revoir ; l’ancien fichier reste conservé.</li></ul></details>")
    a(f'<details><summary>Fichiers</summary><div class="meta">Source : <code>{E(it["source"])}</code><br>Ancien : <code>{E(it["old"]["path"])}</code><br>Nouveau : <code>{E(it["new"]["path"])}</code></div></details>')
    a("</section>")

# ps1202-3
a('<h2 id="ps1202">ps1202-3 : édition précédente / édition corrigée (non approuvée)</h2>')
a(f'<p>PS 2026-12-02 « {E(ps["previous"]["titleFr"])} », activité 3 (comparer des quantités). Seule l’introduction change. '
  "L’édition corrigée <strong>n’est pas publiée</strong> dans l’aperçu propriétaire ; son clip n’a été écouté par personne.</p>")
a("<details><summary>Contexte : activités 1 et 2 de la leçon</summary><ul>")
for c in ps["previous"]["context"]:
    a(f"<li><code>{E(c['key'])}</code> — intro : « {E(c['introFr'] or '')} » ; consigne : « {E(c['promptFr'] or '')} »</li>")
a("</ul></details>")
a('<div class="cmp">')
for label, cls, title in (("previous", "old", "Édition précédente"), ("corrected", "new", "Édition corrigée (non approuvée)")):
    p = ps[label]
    act = p["activity"]
    m = p["media"]
    a(f'<div class="side {cls}"><div class="lbl">{E(title)}</div><div class="meta">commit {E(p["rev"])}</div>')
    a(f'<p class="text"><strong>Introduction :</strong> « {E(act["introFr"])} »</p>')
    a(audio(m["introAudio"]["src"], m["introAudio"]["ref"], m["introAudio"]["sha256"], f" · {m['introAudio']['durationMs']} ms" if m["introAudio"].get("durationMs") else ""))
    a(picture({"src": m["introIllustration"]["src"], "ref": m["introIllustration"]["ref"], "altFr": m["introIllustration"]["altFr"], "from": "image d’intro"}, "Intro"))
    for fld, lab in (("prompt", "Consigne"), ("help", "Aide"), ("positive", "Encouragement"), ("retry", "Relance")):
        mm = m[f"{fld}Audio"]
        a(f'<p class="text"><strong>{lab} :</strong> « {E(act[fld + "Fr"])} »</p>{audio(mm["src"], mm["ref"], mm["sha256"])}')
    for g in act["params"]["groups"]:
        mm = m[f"groupe:{g['key']}"]
        a(picture({"src": mm["src"], "ref": mm["ref"], "altFr": mm["altFr"], "from": f"{g['labelFr']}, {g['quantity']} ({g['distribution']})"}, "Choix"))
    a("</div>")
a("</div>")
a(f'<p class="meta">Base de l’aperçu propriétaire (lecture seule, 2026-12-09) : <code>{E(ps_db)}</code></p>')

# baselines
a('<h2 id="baselines">Les trois sources reconstruites du 2026-09-03 (édition 2)</h2>')
a(f"<p>Vérification du 2026-12-09, lecture seule de <code>{E(db_session['database'])}</code> : <strong>{'aucun écart' if verify['failures'] == 0 else str(verify['failures']) + ' écart(s)'}</strong>. Détails et provenance : <code>docs/v2-phase07d/content/RAPPROCHEMENT-SEPTEMBRE.md</code>.</p>")
a('<div class="tablewrap"><table><tr><th>Niveau</th><th>Éd.</th><th>content_sha256 (base)</th><th>Contrôles</th></tr>')
for r in verify["results"]:
    a(f'<tr><td>{E(r["grade"])}</td><td>{r["version"]}</td><td class="hash">{E(r["dbContentSha256"])}</td><td>' + ", ".join(("ok" if c["ok"] else "ÉCHEC") for c in r["checks"]) + "</td></tr>")
a("</table></div>")
a('<h2 id="non-fait">Ce qui n’a pas été vérifié</h2><ul><li>Aucune écoute humaine, aucune revue éducatrice, aucun avis d’enfant.</li>'
  "<li>Traductions des raisons non relues par un humain.</li><li>Images proposées : revue et droits (G4) en attente.</li></ul>")
a(f'</main><footer class="meta">Phase 07-D, flux contenu. Données : {E(Path(data_p).name)}. Fichiers copiés et revérifiés par empreinte : {len(copied)}.</footer></body></html>')
(site / "index.html").write_text("".join(h), encoding="utf-8")
json.dump({"copied": copied}, open(site / "media-sources.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
lines = [f"{sha_file(p)}  {p.relative_to(site)}" for p in sorted(site.rglob("*")) if p.is_file()]
(site / "SHA256SUMS").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(json.dumps({"items": len(items), "counts": counts, "byReason": by_reason, "mediaCopied": len(copied)}, ensure_ascii=False))
