#!/usr/bin/env python3
"""Phase 07-D.1 content §5.6: static French comparison page (no script, no network; CSP default-src 'none').

    python3 -I render-site.py <repo> <evidence dir phase07d1/content> <new site dir>

Shows the 16 candidates (current vs candidate: text, pictures, audio, answers, demonstration check), the 30-item
triage, ps1202-3, the 2026-09-03 edition-2 re-verification, the 54 files and the builder dry run. Media are copied
into <site>/media/<sha256>.<ext> and re-hashed. Reads only.
"""
import hashlib, html, json, shutil, sys
from pathlib import Path

REPO, EV, SITE = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
SEP_ROOT = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-september-2026/media-root")
CAND_ROOT = EV / "media-root-candidates"
DEC_ROOT = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07c/content/dec-media-root-r4")
P07D_DATA = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d/content/data/rapprochement-data.json")
EXT = {"audio/wav": "wav", "audio/mpeg": "mp3", "image/webp": "webp", "image/png": "png"}
E = html.escape
FIELD_FR = {"introFr": "Introduction (démonstration)", "promptFr": "Consigne", "helpFr": "Aide", "retryFr": "« Pas encore »",
            "introIllustration": "Image d’introduction"}


def load(p):
    return json.loads(Path(p).read_text(encoding="utf-8"))


def sha(b):
    return hashlib.sha256(b).hexdigest()


class Media:
    def __init__(self):
        self.idx = {}
        for root in (CAND_ROOT, DEC_ROOT):
            for a in load(root / "manifest.json")["assets"]:
                self.idx.setdefault("%s@%s" % (a["mediaId"], a["version"]), (root, a))
        (SITE / "media").mkdir(parents=True)
        self.copied = {}

    def get(self, ref):
        root, a = self.idx[ref]
        name = "%s.%s" % (a["sha256"], EXT[a["mime"]])
        if name not in self.copied:
            b = (root / name).read_bytes()
            if sha(b) != a["sha256"]:
                raise SystemExit("hash mismatch " + ref)
            (SITE / "media" / name).write_bytes(b)
            self.copied[name] = ref
        return a, "media/" + name


def lesson_of(doc):
    return doc["fixture"]["lesson"] if isinstance(doc.get("fixture"), dict) else doc["lesson"]


def ref(r):
    return "%s@%s" % (r["mediaId"], r["version"])


def img(M, r, cls="thumb", caption=True):
    a, src = M.get(ref(r))
    cap = "<figcaption>%s<br><code>%s</code></figcaption>" % (E(a.get("altFr", "")), E(ref(r))) if caption else ""
    return '<figure class="%s"><img src="%s" alt="%s" loading="lazy">%s</figure>' % (cls, src, E(a.get("altFr", "")), cap)


def audio(M, r, extra=""):
    a, src = M.get(ref(r))
    return ('<audio controls preload="none" src="%s"></audio><div class="meta"><code>%s</code> · %s ms · sha256 <span class="hash">%s</span>%s</div>'
            % (src, E(ref(r)), a.get("durationMs", "?"), a["sha256"], extra))


def answers(M, a):
    p = a.get("params", {})
    out = []
    if a["kind"] == "listen_and_choose":
        for c in p["choices"]:
            ok = c["key"] == p["correctKey"]
            out.append('<li class="%s">%s<span>%s%s</span></li>' % ("ok" if ok else "", img(M, c["illustration"], "mini", False),
                                                                      E(c["labelFr"]), " — <strong>bonne réponse</strong>" if ok else ""))
        return "<p class=\"meta\">Choix (la bonne réponse est notée) :</p><ul class=\"ans\">%s</ul>" % "".join(out)
    if a["kind"] == "sort_by_group":
        gl = {g["key"]: g["labelFr"] for g in p["groups"]}
        gs = "".join('<li>%s<span>groupe « %s »</span></li>' % (img(M, g["illustration"], "mini", False), E(g["labelFr"])) for g in p["groups"])
        its = "".join('<li class="ok">%s<span>%s → %s</span></li>' % (img(M, i["illustration"], "mini", False), E(i["labelFr"]), E(gl[i["groupKey"]]))
                      for i in p["items"])
        return ('<p class="meta">Groupes affichés :</p><ul class="ans">%s</ul><p class="meta">Images à ranger (toutes notées) et leur bon groupe :</p><ul class="ans">%s</ul>' % (gs, its))
    return ""


NOTES = {  # agent observations (reading, not an educator review)
    "LSN2-PS-9001": ["L’image d’accueil du jardin (MED2-PILOT-GARDEN@2) est remplacée par la chaise de l’exemple sur cette seule introduction : la première activité perd son image d’accueil. La chaise (bibliothèque de septembre P04) n’apparaît dans aucune activité de la leçon.",
                     "Édition 3 d’une leçon de référence : construite à blanc par le chemin ajouté au générateur le 2026-12-09 (<code>--baseline-edition 3 --baseline-key</code>, déclaration consignée dans le manifeste) ; version 3 remplaçant la 2, reprise fermée. Non publiée ; l’édition 2 jouable ne change pas."],
    "LSN2-MS-9001": ["Nouvelle image MED2-PILOT-ART-DEMO-MS-GROUPING@3 (05-B) : même mise en page que @2 ; l’orange est posée sur le panier alors que le texte alternatif dit « à côté du panier » (déjà relevé en 05-B).",
                     "L’intro de tri-3 (« le chat ») reste : le chat est déjà noté dans tri-1 et tri-2 avant cette démonstration (convention de l’audit 05 : pas un défaut).",
                     "Édition 3 d’une leçon de référence : construite à blanc comme PS (version 3 remplaçant la 2), non publiée."],
    "LSN2-MS-9005": ["La nouvelle image (05-B) montre une adulte qui allume une lampe électrique, fenêtre de nuit avec la lune. L’image notée « le dîner » (MED2-P04-ART-SUPPER-LAMP) montre aussi une lampe et une fenêtre de nuit : la démonstration enseigne l’indice (« il fait nuit ») plutôt que l’image elle-même. À juger par une éducatrice, ainsi que la lampe électrique à interrupteur (la scène du dîner montre une lampe-tempête)."],
    "LSN2-PS-9012": ["Les deux introductions utilisent le même tissu rouge (05-B), au rendu presque photographique. Le tissu n’est rangé dans aucune activité."],
    "LSN2-GS-9012": ["Ajout 07-D.1 (pas dans 05-B) : dans gs-b2-0908-1, l’image du groupe « aliments » était la mangue, notée ensuite dans gs-b2-0908-2 ; elle devient le pain de l’exemple corrigé (aucune nouvelle image).",
                     "Reste (non corrigé, convention 05) : l’image du groupe « aliments » de gs-b2-0908-2 est la pomme, notée dans gs-b2-0908-3, mais déjà notée une première fois dans gs-b2-0908-1."],
    "LSN2-MS-9013": ["L’image de l’exemple (la fille lit sur la natte) est un mauvais choix dans ms0909-2 et ms0909-3, jamais la bonne réponse. L’action « regarder un livre » est aussi celle de la bonne réponse de ms0909-3, mais le lieu diffère (sous l’arbre) : l’enfant doit toujours distinguer le lieu."],
    "LSN2-MS-9014": ["Seule la consigne change (accord). Les deux indices restent nécessaires : une grande boîte (grand, pas rond) et un petit ballon (rond, pas grand) parmi les choix."],
    "LSN2-GS-9014": ["Les trois images montrent le même garçon (ventre, bâillement, froid) : la consigne demande maintenant quelle image montre qu’il a faim. L’aide est inchangée."],
    "LSN2-MS-9016": ["La louche (05-B) et les chaussettes (image GS de septembre, réutilisée en MS) n’apparaissent dans aucune activité de la leçon."],
    "LSN2-GS-9018": ["L’ordre des mots est maintenant inverse de l’ordre des images dans les deux consignes ; l’ancienne aide 1 (« en premier dans la phrase ») aurait induit en erreur et est reformulée. Les « Pas encore » 1 et 2 et l’aide 2 restent justes sans changement."],
}


def main():
    if SITE.exists():
        sys.exit("site exists")
    M = Media()
    idx = load(REPO / "docs/v2-phase07d1/content/candidates/index.json")
    demo = {l["lessonId"]: l for l in load(EV / "demo-check/demo-check.json")["lessons"]}
    rend = {f["mediaRef"]: f for f in load(EV / "audio-render/run-2/render-manifest.json")["files"]}
    p07d = {(i["lessonId"], i["activity"], i["field"]): i for i in load(P07D_DATA)["items"]}
    triage = load(REPO / "docs/v2-phase07d1/content/triage-30.json")
    dry = load(EV / "builder-dryrun/run-4/pkg-cand-summary.json")
    dry3 = load(EV / "builder-dryrun/run-4/pkg-b3-summary.json")
    steps = [l.split("\t") for l in (EV / "builder-dryrun/run-4/steps.tsv").read_text().splitlines()]
    verify = load(EV / "baseline-db-verify/run-1/verify.json")
    ident = load(EV / "baseline-db-verify/run-1/db-identity.json")
    p54 = load(EV / "sept-audio-54/presence.json")
    h = []
    w = h.append
    w('<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src \'self\'; media-src \'self\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'
      '<title>Septembre 2026 : 16 candidates de correction (07-D.1) — candidate non approuvée</title><style>' + CSS + '</style></head><body>')
    w('<header><h1>Septembre 2026 : les 16 corrections de défauts documentés, en éditions candidates</h1>'
      '<p class="notice"><strong>Candidate non approuvée.</strong> Éditions locales seulement : rien n’est publié, rien n’est dans l’aperçu propriétaire, les éditions jouables actuelles ne changent pas. '
      'Chaque nouveau fichier audio est marqué <span class="tag">nouvelle écoute requise</span> : personne ne l’a écouté. Les statuts et classements sont des <strong>propositions</strong> ; le propriétaire décide. '
      'Aucune revue éducatrice, aucune écoute, aucun droit n’est validé par cette page.</p>'
      '<nav><a href="#resume">Résumé</a><a href="#cand">Les 16 candidates</a><a href="#tri">Les 30 autres</a><a href="#ps1202">ps1202-3</a><a href="#ed2">Édition 2 du 3 septembre</a><a href="#f54">Les 54 fichiers</a><a href="#build">Générateur (à blanc)</a><a href="#nonfait">Non vérifié</a></nav></header><main>')
    # summary
    nfields = sum(1 for L in idx["lessons"] for c in L["changes"] if c["field"].endswith("Fr"))
    w('<h2 id="resume">Résumé</h2><div class="card"><ul>'
      '<li><strong>%d champs de texte</strong> corrigés dans <strong>%d leçons</strong> (défauts A1–A7, B2, B3, C-MS10) ; %d nouveaux fichiers audio rendus par la chaîne de prononciation 07-D, voix B (<code>siwis-07b-poc</code>, provisoire, non approuvée), version <code>@3</code> (le <code>@1</code> est le clip jouable, le <code>@2</code> le rendu 05-B jamais adopté).</li>'
      '<li>Vérification texte/données : défauts de démonstration dans les éditions actuelles <strong>%d</strong>, dans les candidates <strong>%d</strong> ; contrôles particuliers (B2, B3, C-MS10) échoués : actuelles %d, candidates %d.</li>'
      '<li>Générateur de paquets, à blanc sur un magasin jetable : les <strong>8</strong> leçons de septembre deviennent de nouvelles éditions (version 2 remplaçant la 1) ; les 2 leçons de référence du 2026-09-03 (A1, A2) deviennent l’<strong>édition 3</strong> (version 3 remplaçant la 2) par déclaration explicite au générateur. Les 10 leçons, donc les 16 corrections, sont construites ; rien n’est publié.</li>'
      '<li>Images : aucune nouvelle illustration à demander ; les images utilisées existent (bibliothèque de septembre ou 05-B). Les 5 images 05-B utilisées sont générées par IA, sans revue artistique, éducatrice ni droits (G4).</li>'
      '<li>Les 30 autres propositions (consignes guidées par l’adulte) : classées en a/b/c, recommandation par ligne (§ Les 30 autres).</li></ul></div>'
      % (nfields, len(idx["lessons"]), len(rend), sum(len(d["current"]["leaks"]) for d in demo.values()),
         sum(len(d["candidate"]["leaks"]) for d in demo.values()),
         sum(1 for d in demo.values() for s in d["current"]["specific"] if not s["ok"]),
         sum(1 for d in demo.values() for s in d["candidate"]["specific"] if not s["ok"])))
    # status table
    w('<div class="card"><h3>Statut par candidate (16 champs)</h3><ul class="plain">')
    n = 0
    for L in idx["lessons"]:
        for c in L["changes"]:
            if not c["field"].endswith("Fr"):
                continue
            n += 1
            st = ("candidate locale — acceptée à blanc comme édition 3 (déclaration explicite)" if L["baseline"]
                  else "candidate locale — acceptée à blanc comme nouvelle édition")
            w('<li><strong>%d.</strong> %s %s <code>%s</code> %s — %s <span class="tag">nouvelle écoute requise</span></li>'
              % (n, L["grade"], L["date"], c["activity"], E(FIELD_FR[c["field"]]), E(st)))
    w('</ul></div>')
    # candidates
    w('<h2 id="cand">Les 16 candidates</h2>')
    for L in idx["lessons"]:
        cur = lesson_of(load(REPO / L["currentSource"]))
        can = lesson_of(load(REPO / "docs/v2-phase07d1/content/candidates" / L["candidateFile"]))
        cacts = {a["key"]: a for a in cur["activities"]}
        nacts = {a["key"]: a for a in can["activities"]}
        D = demo[L["lessonId"]]
        w('<section class="card"><h3>%s %s — « %s » <span class="tag cand">candidate non approuvée</span></h3>'
          '<p class="meta"><code>%s</code> · édition actuelle %s → édition candidate %s · raisons %s · source actuelle <code>%s</code> · fichier candidat <code>docs/v2-phase07d1/content/candidates/%s</code></p>'
          % (L["grade"], L["date"], E(L["title"]), L["lessonId"], L["currentEdition"], L["candidateEdition"], ", ".join(L["reasons"]),
             E(L["currentSource"]), E(L["candidateFile"])))
        for c in L["changes"]:
            if c["field"].endswith("Fr"):
                dat = p07d.get((L["lessonId"], c["activity"], c["field"].replace("Fr", "")))
                reason = "<br>".join(E(x) for x in dat["reasonsFr"]) if dat else ""
                r = rend[c["newAudio"]]
                aold = cacts[c["activity"]]
                w('<div class="chg"><h4>%s · <code>%s</code></h4>%s<div class="cmp"><div class="side old"><div class="lbl">Actuel (jouable)</div><p class="text">%s</p>%s</div>'
                  '<div class="side new"><div class="lbl">Candidate non approuvée</div><p class="text">%s</p>%s<div class="meta"><span class="tag">nouvelle écoute requise</span> voix B <code>%s</code>, échelle %s ; balisage <code>%s</code>%s ; plan <span class="hash">%s</span> ; provenance <code>%s</code></div>'
                  '<div class="meta">Rendu 05-B (référence, jamais adopté, non rejoué ici) : <code>%s</code> sha256 <span class="hash">%s</span></div></div></div></div>'
                  % (E(FIELD_FR[c["field"]]), E(c["activity"]), ('<p class="meta">Défaut documenté : %s</p>' % reason) if reason else "",
                     E(c["oldText"]), audio(M, {"mediaId": c["oldAudio"].rsplit("@", 1)[0], "version": int(c["oldAudio"].rsplit("@", 1)[1])}),
                     E(c["newText"]), audio(M, {"mediaId": c["newAudio"].rsplit("@", 1)[0], "version": 3}),
                     E(r["voice"]), r["lengthScale"], E(r["narrationMarkup"]), "" if r["narrationMarkup"] == r["transcriptFr"] else " (balisage ≠ texte)",
                     r["planSha256"], E("audio-render/run-2/" + r["provenance"]), E(c["phase05bAudio"]), c["phase05bAudioSha256"]))
            else:
                def split(x):
                    m, v = x.rsplit("@", 1)
                    return {"mediaId": m, "version": int(v)}
                w('<div class="chg"><h4>%s · <code>%s</code>%s</h4><div class="cmp"><div class="side old"><div class="lbl">Actuel</div>%s</div><div class="side new"><div class="lbl">Candidate non approuvée</div>%s<div class="meta">Origine : %s</div></div></div>%s</div>'
                  % (E(FIELD_FR[c["field"]] if c["field"] in FIELD_FR else "Image du groupe « %s »" % c["field"].split(":")[1]), E(c["activity"]),
                     " — ajout 07-D.1" if c.get("addedIn") else "", img(M, split(c["old"]), "pic"), img(M, split(c["new"]), "pic"), E(c["newFrom"]),
                     ('<p class="meta">%s</p>' % E(c["why"])) if c.get("why") else ""))
        # answers of changed activities
        for key in sorted({c["activity"] for c in L["changes"]}, key=lambda k: list(nacts).index(k)):
            w('<details><summary>Réponses de <code>%s</code> (inchangées sauf mention)</summary>%s</details>' % (E(key), answers(M, nacts[key])))
        # demo check
        def fl(fs):
            if not fs:
                return "<em>aucun</em>"
            return "<ul>" + "".join("<li>%s</li>" % E(json.dumps({k: v for k, v in f.items()}, ensure_ascii=False)) for f in fs) + "</ul>"
        spec = lambda ss: "".join('<li class="%s">%s : %s</li>' % ("ok" if s["ok"] else "ko", E(s["check"]), "oui" if s["ok"] else "<strong>non</strong>") for s in ss)
        w('<details open><summary>Contrôle des démonstrations (texte et identifiants d’images ; pas une revue éducatrice)</summary><div class="cmp"><div class="side old"><div class="lbl">Actuel</div>Défauts : %s%s<div class="meta">Notes : %s</div></div><div class="side new"><div class="lbl">Candidate</div>Défauts : %s%s<div class="meta">Notes : %s</div></div></div></details>'
          % (fl(D["current"]["leaks"]), ("<ul>%s</ul>" % spec(D["current"]["specific"])) if D["current"]["specific"] else "", fl(D["current"]["notes"]),
             fl(D["candidate"]["leaks"]), ("<ul>%s</ul>" % spec(D["candidate"]["specific"])) if D["candidate"]["specific"] else "", fl(D["candidate"]["notes"])))
        w('<div class="obs"><strong>Observations de l’agent (lecture, pas une revue) :</strong><ul>%s</ul></div></section>' % "".join("<li>%s</li>" % x for x in NOTES.get(L["lessonId"], [])))
    # triage
    cnt = {k: sum(1 for i in triage["items"] if i["class"] == k) for k in "abc"}
    w('<h2 id="tri">Les 30 autres propositions : classement (proposition)</h2><div class="card"><p>%s</p><p>%s</p><p class="meta">%s</p><ul>%s</ul></div>'
      % (E(triage["principleFr"]), E(triage["contextFr"]), E(triage["statusFr"]),
         "".join("<li><strong>(%s) %s</strong> : %d — %s</li>" % (k, E(triage["classes"][k]), cnt[k], E(triage["recommendationsFr"][k])) for k in "abc")))
    for it in triage["items"]:
        dat = [v for (lid, act, f), v in p07d.items() if act == it["activity"]][0]
        w('<div class="card tri"><h3>n° %d · %s %s <code>%s</code> — classe (%s) %s</h3><div class="cmp"><div class="side old"><div class="lbl">Actuel</div><p class="text">%s</p></div><div class="side new"><div class="lbl">Proposition 05-B (non adoptée)</div><p class="text">%s</p></div></div><p>%s</p><p class="meta">Recommandation (proposition) : %s</p></div>'
          % (it["n"], dat["grade"], dat["date"], E(it["activity"]), it["class"], E(triage["classes"][it["class"]]), E(dat["currentTextFr"]),
             E(dat["correctedTextFr"]), E(it["whyFr"]), E(triage["recommendationsFr"][it["class"]])))
    # ps1202-3
    dec = load(REPO / "content/v2/december/2026-12-02/PS.json")
    acts = {a["key"]: a for a in lesson_of(dec)["activities"]}
    a3 = acts["ps1202-3"]
    w('<h2 id="ps1202">ps1202-3 (PS 2026-12-02, « Une feuille pour chaque tortue ») : cohérence du thème</h2><div class="card">'
      '<p>La comparaison est gardée. Activités 1 et 2 : une feuille pour chaque tortue. Activité 3 (<code>compare_quantities</code>) : des bananes, avec une démonstration aux tasses.</p>'
      '<div class="cmp"><div class="side old"><div class="lbl">Introduction précédente (édition 1, seule présente dans l’aperçu propriétaire)</div><p class="text">%s</p>%s</div>'
      '<div class="side new"><div class="lbl">Introduction corrigée 07-C (candidate non approuvée)</div><p class="text">%s</p>%s<div class="meta"><span class="tag">nouvelle écoute requise</span></div></div></div>'
      % (E(M.get("MED2-DEC-V-PS-1202-3-INTRO@1")[0]["transcriptFr"]), audio(M, {"mediaId": "MED2-DEC-V-PS-1202-3-INTRO", "version": 1}),
         E(a3["introFr"]), audio(M, a3["introAudio"])))
    w('<div class="cmp"><div>%s</div><div>%s</div></div>' % (img(M, a3["introIllustration"], "pic"), answers_cq(M, a3)))
    for role in ("prompt", "help", "positive", "retry"):
        w('<p><strong>%s</strong> : %s</p>%s' % ({"prompt": "Consigne", "help": "Aide", "positive": "Bravo", "retry": "Pas encore"}[role], E(a3[role + "Fr"]), audio(M, a3[role + "Audio"])))
    w('<div class="obs"><strong>Constat (lecture texte, images et transcriptions ; pas d’écoute) :</strong><ul>'
      '<li>Consigne, aide, bravo, « pas encore » et les deux images de groupes parlent de bananes ; la bonne réponse (le premier groupe, 3 bananes serrées, contre 1 banane espacée, cible « le plus ») correspond à la consigne et au « même serrées » du bravo.</li>'
      '<li>L’introduction corrigée fait le pont : « Les tortues ont mangé leurs feuilles. Maintenant, Oka cueille des bananes… ». Les tasses ne sont que l’objet de la démonstration annoncée (« Regarde comment je fais avec des tasses ») et l’image d’introduction montre des tasses (« En haut trois tasses, en bas une tasse ») : la démonstration ne montre pas les bananes notées.</li>'
      '<li>Chaque transcription de clip est identique au texte affiché (INTRO@2, PROMPT, HELP, POS, RETRY @1).</li>'
      '<li>Point à juger par une éducatrice : trois thèmes dans une même introduction (tortues, bananes, tasses), et la démonstration utilise les mêmes quantités (3 contre 1). Sur un téléphone (largeur ≤ 560 px), la feuille de style empile les deux groupes : la bonne réponse (premier groupe) apparaît <em>en haut</em>, là où la démonstration conclut « en haut, il y en a plus » (lecture de <code>phase01.css</code>, non vérifié dans un navigateur).</li>'
      '<li>L’aperçu propriétaire n’a que l’édition 1 (requête en lecture seule du 2026-12-09) ; rien n’y a été publié.</li></ul></div></div>')
    # edition 2
    w('<h2 id="ed2">Les trois leçons du 2026-09-03, édition 2 : base technique</h2><div class="card">'
      '<p>Le propriétaire accepte les sources de l’édition 2 comme <strong>base technique</strong>. Revérifié le 2026-12-09 en lecture seule (base <code>%s</code>, port %s, identifiant système <code>%s</code>, OID %s) : %d éditions comparées, <strong>%d écart</strong> (empreinte en base recalculée, export 07-C, JSON publié commis, épingle du générateur, source repinglée). Provenance enregistrée (scripts récupérés, reçus) : sommes <code>SHA256SUMS-final</code> toutes justes.</p>'
      '<p class="notice">Acceptation <strong>technique seulement</strong> : ni approbation pédagogique, ni approbation des médias, ni droits (images générées par IA, G4 ouvert). La raison enregistrée en base reste « Validation technique de la fixture fictive locale. Avis pédagogique et média en attente. »</p></div>'
      % (E(ident["database"]), E(ident["server_port"]), E(ident["system_identifier"]), E(str(ident["database_oid"])), len(verify["results"]), verify["failures"]))
    w('<h2 id="f54">Les 54 fichiers inutilisés de septembre</h2><div class="card"><p>Gardés dans l’inventaire, rien n’est supprimé : %d fichiers revérifiés (empreinte recalculée), %s ; problèmes : %d.</p></div>'
      % (p54["count"], ", ".join("%s %d" % (k, v) for k, v in p54["categories"].items()), p54["problems"]))
    # builder
    w('<h2 id="build">Générateur de paquets : essai à blanc (magasin jetable, rien de publié)</h2><div class="card"><ul class="plain">%s</ul>'
      '<p>Paquet candidat (septembre) : %d nouvelles éditions, statut <code>%s</code> ; %d nouveaux clips épinglés, tous égaux aux rendus. '
      'Paquet édition 3 (A1, A2) : %d éditions (%s), statut <code>%s</code> ; %d nouveaux clips épinglés, égaux aux rendus : %s. Racine média candidate <code>%s</code>.</p></div>'
      % ("".join("<li><code>%s</code> — attendu %s %s, obtenu %s %s : <strong>%s</strong></li>" % (E(s[0]), s[1], E(s[3]), s[2], E(s[4]), s[5]) for s in steps),
         len(dry["editions"]), E(dry["releaseStatus"]), dry["newAudioPinned"],
         len(dry3["editions"]), E(", ".join("%s@%d" % (e["lessonKey"], e["versionNo"]) for e in dry3["editions"])), E(dry3["status"]), dry3["newAudioPinned"],
         "oui" if dry3["newAudioPinsEqualRender"] else "NON", E(dry["inputs"]["mediaRootManifestSha256"])))
    w('<h2 id="nonfait">Ce qui n’est pas vérifié</h2><div class="card"><ul>'
      '<li>Aucune écoute : personne n’a écouté les 16 nouveaux fichiers ni l’intro corrigée de ps1202-3. Les contrôles automatiques (volume, crêtes) ne remplacent pas l’écoute.</li>'
      '<li>Aucune revue éducatrice ; le contrôle des démonstrations lit les textes et les identifiants d’images, il ne regarde pas le contenu des images.</li>'
      '<li>Images 05-B : pas de revue artistique, éducatrice ni de droits (G4).</li>'
      '<li>Aucun essai sur l’application (lecteur), aucun essai avec des enfants.</li>'
      '<li>Le chemin « édition 3 » du générateur est vérifié par des tests et cet essai à blanc ; la relecture indépendante de ce changement est à faire séparément.</li></ul></div>')
    w('</main><footer class="meta">Page statique générée par <code>docs/v2-phase07d1/content/tools/render-site.py</code> ; aucun script, aucun accès réseau.</footer></body></html>')
    (SITE / "index.html").write_text("".join(h), encoding="utf-8")
    sums = ["%s  %s" % (sha(p.read_bytes()), p.relative_to(SITE)) for p in sorted(SITE.rglob("*")) if p.is_file()]
    (SITE / "SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8")
    (SITE / "media-sources.json").write_text(json.dumps(M.copied, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("site", SITE, "media", len(M.copied))


def answers_cq(M, a):
    p = a["params"]
    out = []
    for g in p["groups"]:
        qs = [x["quantity"] for x in p["groups"]]
        ok = g["quantity"] == (max(qs) if p["target"] == "most" else min(qs))
        out.append('<li class="%s">%s<span>%s : %d banane(s), %s%s</span></li>' % ("ok" if ok else "", img(M, g["illustration"], "mini", False), E(g["labelFr"]),
                                                                              g["quantity"], E(g.get("distribution", "")), " — <strong>bonne réponse</strong>" if ok else ""))
    return '<p class="meta">Groupes (cible « le plus ») :</p><ul class="ans">%s</ul>' % "".join(out)


CSS = """
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;font:16px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#f6f4ec;color:#23301f;overflow-wrap:anywhere}
header,main,footer{max-width:1100px;margin:0 auto;padding:12px 14px}
h1{font-size:1.3rem;margin:.4em 0}h2{font-size:1.15rem;margin:1.4em 0 .5em;border-bottom:2px solid #8fb36a;padding-bottom:4px}
h3{font-size:1rem;margin:0 0 .4em}h4{font-size:.95rem;margin:.6em 0 .3em}
.notice{background:#fff3cd;border:1px solid #e0c766;border-radius:10px;padding:10px 12px}
.card{background:#fff;border:1px solid #d9dccb;border-radius:12px;padding:12px;margin:12px 0;min-width:0}
.chg{border-top:1px dashed #d9dccb;padding-top:6px;margin-top:8px}
.meta{color:#55624c;font-size:.88rem}
.cmp{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;margin-top:8px}
@media (min-width:760px){.cmp{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
.side{border-radius:10px;padding:10px;min-width:0}
.old{background:#f1f1ee;border:1px solid #d0d0c8}.new{background:#eef6e6;border:1px solid #a9c98b}
.lbl{font-weight:700;font-size:.85rem;text-transform:uppercase;letter-spacing:.02em}
.text{margin:.3em 0;font-size:1.02rem}
audio{width:100%;max-width:100%;margin:6px 0}
img{max-width:100%;height:auto;border-radius:8px;background:#fafaf6}
figure{margin:4px 0}figure.pic img{max-width:260px;width:100%}figcaption{font-size:.85rem;color:#55624c}
figure.mini{display:inline-block;margin:0 8px 0 0;vertical-align:middle}figure.mini img{width:56px;height:56px;object-fit:contain}
ul.ans{list-style:none;padding:0}ul.ans li{display:flex;align-items:center;margin:4px 0}ul.ans li.ok span{font-weight:600}
code,.hash{font:12px/1.3 ui-monospace,Menlo,monospace;overflow-wrap:anywhere;word-break:break-all}
details{margin-top:8px}summary{cursor:pointer;color:#3b5d24}
.tag{display:inline-block;border-radius:999px;padding:1px 9px;font-size:.8rem;font-weight:600;background:#f6e2c4;color:#5a3a06}
.tag.cand{background:#fde0dc;color:#7a1d10}
li.ko{color:#7a1d10}.obs{background:#f3f0ff;border:1px solid #cfc6f0;border-radius:10px;padding:8px 10px;margin-top:10px}
ul.plain{padding-left:1.1em}
nav a{display:inline-block;margin:2px 8px 2px 0}
"""

if __name__ == "__main__":
    main()
