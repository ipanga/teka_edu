"""Apply the second fresh-context review fixes (2026-12-06) to the December lessons. Every edit asserts its target."""
import json, sys
from pathlib import Path
BASE = Path(sys.argv[1])
docs = {}
def doc(f):
    if f not in docs: docs[f] = json.loads((BASE / (f + ".json")).read_text(encoding="utf-8"))
    return docs[f]
def act(f, key):
    for a in doc(f)["fixture"]["lesson"]["activities"]:
        if a["key"] == key: return a
    raise SystemExit("no activity %s %s" % (f, key))
def setf(f, key, **kw):
    a = act(f, key)
    for k, (old, new) in kw.items():
        assert a[k] == old, (f, key, k, a[k]); a[k] = new
def choice(f, key, ckey, new_key, mid):
    p = act(f, key)["params"]
    ch = [c for c in p["choices"] if c["key"] == ckey]; assert len(ch) == 1, (f, key, ckey)
    assert ckey != p["correctKey"] or new_key == ckey
    ch[0]["key"] = new_key; ch[0]["illustration"] = {"mediaId": mid, "version": 1}
def summary(f, old, new):
    L = doc(f)["fixture"]["lesson"]; assert old in L["parentSummaryFr"], (f, old); L["parentSummaryFr"] = L["parentSummaryFr"].replace(old, new)

# BLOCKER ms1211-3: the answer was the only blue and the only big shape.
p = act("2026-12-11/MS", "ms1211-3")["params"]
ok = [c for c in p["choices"] if c["key"] == "triangle-haut"][0]
assert ok["illustration"]["mediaId"] == "MED2-DEC-ART-SHAPE-TRIANGLE-BLUE-BIG"; ok["illustration"] = {"mediaId": "MED2-DEC-ART-SHAPE-TRIANGLE-GREEN", "version": 1}
summary("2026-12-11/MS", "il choisit la pièce qui fait le toit de la maison d’Oka, imagine une tour quand on ajoute un cube, puis choisit",
        "il choisit la pièce qui fait le toit de la maison d’Oka, puis choisit")
# MAJOR ps1218-1: the touching child also looks (at the cat).
setf("2026-12-18/PS", "ps1218-1", promptFr=("Qui regarde avec ses yeux ?", "Qui regarde l’oiseau avec ses yeux ?"),
     helpFr=("Les yeux voient. Cherche l’enfant qui regarde quelque chose.", "Les yeux voient. Cherche l’oiseau, puis l’enfant qui le regarde."),
     retryFr=("Pas encore. Cherche l’enfant qui ouvre bien les yeux pour regarder.", "Pas encore. Cherche l’enfant qui regarde l’oiseau."))
# MINOR ps1218-2 (same file): the looking child stands next to a bird; use the smelling child instead.
choice("2026-12-18/PS", "ps1218-2", "regarde", "sent", "MED2-DEC-ART-CHILD-SMELLS")
# MAJOR ps1229-3: spoken « il n’y en a plus » is ambiguous and contradicted the picture.
setf("2026-12-29/PS", "ps1229-3", introFr=("Au goûter, il y a aussi des pommes. Regarde comment je fais avec des tasses : une du haut avec la tasse du bas. En bas, il n’y en a plus : en bas, il y en a moins.",
     "Au goûter, il y a aussi des pommes. Regarde comment je fais avec des tasses : une tasse du haut avec la tasse du bas. En haut, d’autres tasses restent seules : en bas, il y a moins de tasses."))
# MAJOR ps1230-3: the old picture with a child was still a distractor.
choice("2026-12-30/PS", "ps1230-3", "sur", "sur", "MED2-DEC-ART-BALL-ON-STOOL")
# MAJOR ms1216-3: « compte jusqu’à quatre sur tes doigts » leads to four fingers; count on from one.
setf("2026-12-16/MS", "ms1216-3", helpFr=("Pars de un et compte jusqu’à quatre. Combien de fleurs ajoutes-tu ?", "Malia a déjà une fleur. Continue à compter : deux, trois, quatre. Combien de fleurs ajoutes-tu ?"),
     retryFr=("Pas encore. Pars de un, et compte jusqu’à quatre sur tes doigts.", "Pas encore. Une fleur est déjà là. Compte celles que tu ajoutes : deux, trois, quatre."))
# MAJOR stale parent summaries.
summary("2026-12-30/MS", "puis complète une file qui se répète et une file de tours qui grandissent", "puis complète deux files qui se répètent")
summary("2026-12-31/GS", "sous le chiffre qui dit", "sous le nombre qui dit")
# MINOR gs1221-3: STORY-DANCE shows grand-père clapping, no drum.
setf("2026-12-21/GS", "gs1221-3",
     introFr=("Le soir, il ne pleut plus. Les étoiles brillent. Grand-père sort son tam-tam. Il appelle : « Venez tous dans la cour ! » Malia et sa maman arrivent en souriant.",
              "Le soir, il ne pleut plus. Les étoiles brillent. Grand-père frappe dans ses mains. Il appelle : « Venez tous dans la cour ! » Malia et sa maman arrivent en souriant."),
     helpFr=("Écoute encore : Grand-père sort son tam-tam. Que fait-on avec un tam-tam, le soir, tous ensemble ?",
             "Écoute encore : Grand-père frappe dans ses mains et appelle tout le monde. Que fait-on, le soir, tous ensemble dans la cour ?"),
     retryFr=("Pas encore. Il fait nuit : on ne va pas au marché. Pense au tam-tam de Grand-père.",
              "Pas encore. Il fait nuit : on ne va pas au marché. Grand-père frappe dans ses mains : pourquoi ?"))
# MAJOR (human safeguarding decision pending) GS 12-29: one line for the adult if the child confides something.
summary("2026-12-29/GS", "L’écran guide seulement",
        "Si votre enfant vous confie quelque chose qui l’inquiète : écoutez-le calmement, croyez-le, remerciez-le de vous l’avoir dit, ne le questionnez pas avec insistance et demandez conseil à un professionnel. L’écran guide seulement")
for f, d in docs.items():
    (BASE / (f + ".json")).write_text(json.dumps(d, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print("edited", sorted(docs))
