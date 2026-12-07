"""October 2026 local-art id grammar: one id = one deterministic picture. Shared by add-art.py (alt text, brief)
and make-local-art.py (rendering). Ids are MED2-OCT-ART-<NAME>; NAME is one of:

  ROW-<A>-<B>[-…]          3–6 animals in a row starting at a pennant on the left (wide)
  STRIP<N>-OKA-<k>         N empty boxes (4–7) from a pennant; Oka stands in box k (wide)
  NUMSTRIP<N>-GAP-<k>      numerals 1..N (5–10) in boxes; box k is empty (dashed) (wide)
  NUMSTRIP<N>-OKA-<k>      numerals 1..N; Oka stands above box k (wide)
  COLL-<SPRITE>-<n>        exactly n copies (1–10) of one library sprite (square)
  SIL-<OBJ>[-SMALL]        the silhouette of a library object, plain dark colour (square)
  SHAPE-<KIND>-<COL>[-BIG|-SMALL][-TURNED|-SIDE]   flat shape card (square)
  LETTER-<X>-CAP | LETTER-<X>-LOW                   typographic letter card (square)
  CONFIG-<NAME>[-NO-<PART>]                         shape configuration, a missing part dashed (square)
  MAP-MARK-<P> / MAP-ROUTE-<P>-<Q>                  overlays on the AI courtyard plan GS-COURTYARD-PLAN (wide)

Added for November 2026 (ids MED2-NOV-ART-<NAME>; October ids never use them, so October output is unchanged):
  PAT-<LETTERS>-<A>-<B>[-<C>]  a pattern strip: LETTERS (A/B/C, X = empty dashed place), 3–8 places, tokens A, B, C
                               are sprite codes (wide)
  DOTS-<n>                     a dot card with n dots (1–10), dice layout up to 6, two rows above (square)
  SPLIT-<SPRITE>-<a>-<b>       a copies on the left and b on the right of a dashed line (square)
  POS-<ITEM>-<ON|UNDER|NEXT|IN>-<SUPPORT>  a sprite placed on / under / next to / in a support sprite (square)
  SEQ-<S1>-<S2>[-<S3>[-<S4>]]  2–4 library scenes side by side, left to right (wide)

Added for January 2027 (ids MED2-JAN-ART-<NAME>; earlier months never use them, so their output is unchanged):
  RIBBON-<COL>-<n>             one ribbon on a 10-case track, starting at the start line, covering n cases (1–10) (wide)
  RIBBONS-<C><n>[S<s>]-…       2–3 ribbons stacked on their own tracks, each starting s cases after the start line
                               (default 0), e.g. RIBBONS-RED6-BLUE4S2 (wide)
  CONFIG-<NAME>-WRONG-<PART>   the complete configuration with one part in the wrong colour (only ROCKET-NOSE,
                               ROCKET-FINS) (square)
  sprite GRAIN                 maize grains (library MED2-P04-ART-B2-PS-GRAIN), usable in COLL-GRAIN-<n>
  POS-…-NEXT-TABLE             in a January id the NEXT item sits clear of the table edge (earlier ids unchanged)

Everything else (AI pictures) is described by hand in a grade fragment. Nothing here approves anything.
"""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from month_cfg import ART_PREFIXES  # noqa: E402

PREFIX = "MED2-OCT-ART-"  # October: the courtyard plan below is an October picture, reused by later months
NUM_M = ["", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix"]
NUM_F = ["", "une"] + NUM_M[2:]
ORD = ["", "première", "deuxième", "troisième", "quatrième", "cinquième", "sixième", "septième"]

# code: (library mediaId, version, singular with article, plural noun, feminine)
SPRITES = {
    "CAT": ("MED2-PILOT-ART-CAT", 2, "un chat", "chats", False),
    "DOG": ("MED2-P04-ART-B3-PS-DOG", 1, "un chien", "chiens", False),
    "GOAT": ("MED2-P04-ART-B3-PS-GOAT", 1, "une chèvre", "chèvres", True),
    "HEN": ("MED2-PILOT-ART-HEN", 2, "une poule", "poules", True),
    "TURTLE": ("MED2-PILOT-ART-TURTLE", 2, "une tortue", "tortues", True),
    "CHICK": ("MED2-P04-ART-B2-PS-CHICK", 1, "un poussin", "poussins", False),
    "BIRD": ("MED2-PILOT-ART-BIRD", 2, "un oiseau", "oiseaux", False),
    "FISH": ("MED2-P04-ART-B2-MS-FISH", 1, "un poisson", "poissons", False),
    "OKA": ("MED2-PILOT-ART-OKA-WAVE", 1, "Oka", "Oka", False),
    "BANANA": ("MED2-P04-ART-B3-PS-BANANA-SPRITE", 1, "une banane", "bananes", True),
    "MANGO": ("MED2-PILOT-ART-MANGO", 2, "une mangue", "mangues", True),
    "APPLE": ("MED2-PILOT-ART-APPLE", 2, "une pomme", "pommes", True),
    "ORANGE": ("MED2-P04-ART-B3-PS-ORANGE", 1, "une orange", "oranges", True),
    "LEMON": ("MED2-P04-ART-B2-PS-LEMON", 1, "un citron", "citrons", False),
    "TOMATO": ("MED2-P04-ART-B2-PS-TOMATO", 1, "une tomate", "tomates", True),
    "LEAF": ("MED2-PILOT-ART-LEAF", 2, "une feuille", "feuilles", True),
    "FLOWER": ("MED2-PILOT-ART-FLOWER", 2, "une fleur", "fleurs", True),
    "SHELL": ("MED2-PILOT-ART-SHELL", 2, "un coquillage", "coquillages", False),
    "PEBBLE": ("MED2-P04-ART-B2-GS-PEBBLE", 1, "un caillou", "cailloux", False),
    "SEED": ("MED2-P04-ART-B2-GS-SEED", 1, "une graine", "graines", True),
    "BEAD": ("MED2-P04-ART-B4-GS-BEAD", 1, "une perle rouge", "perles rouges", True),
    "ANT": ("MED2-P04-ART-B3-GS-ANT-SPRITE", 1, "une fourmi", "fourmis", True),
    "BOUCHON": ("MED2-P04-ART-B5-MS-BOUCHON", 1, "un bouchon", "bouchons", False),
    "POMPON": ("MED2-P04-ART-B5-MS-POMPON", 1, "un pompon", "pompons", False),
    "EPONGE": ("MED2-P04-ART-B5-MS-EPONGE", 1, "une éponge", "éponges", True),
    "ANNEAU": ("MED2-P04-ART-B5-MS-ANNEAU", 1, "un anneau", "anneaux", False),
    "PENNANT": ("MED2-P04-ART-B5-GS-PENNANT", 1, "un fanion", "fanions", False),
    "CUP": ("MED2-P04-ART-CUP", 1, "une tasse", "tasses", True),
    "BALL": ("MED2-P04-ART-BALL", 1, "une balle", "balles", True),
    "BUCKET": ("MED2-P04-ART-B3-PS-BUCKET", 1, "un seau", "seaux", False),
    "CHAIR": ("MED2-P04-ART-CHAIR", 1, "une chaise", "chaises", True),
    "BOWL": ("MED2-P04-ART-BOWL", 1, "un bol", "bols", False),
    "SPOON": ("MED2-P04-ART-SPOON", 1, "une cuillère", "cuillères", True),
    "BOOK": ("MED2-P04-ART-BOOK", 1, "un livre", "livres", False),
    "BROOM": ("MED2-P04-ART-B3-PS-BROOM", 1, "un balai", "balais", False),
    "BASKET": ("MED2-PILOT-ART-BASKET", 2, "un panier", "paniers", False),
    "UMBRELLA": ("MED2-P04-ART-B2-GS-UMBRELLA", 1, "un parapluie", "parapluies", False),
    "WATERING-CAN": ("MED2-P04-ART-B3-GS-WATERING-CAN", 1, "un arrosoir", "arrosoirs", False),
    "POT": ("MED2-P04-ART-B2-MS-POT", 1, "une marmite", "marmites", True),
    "HAMMER": ("MED2-P04-ART-B2-GS-HAMMER", 1, "un marteau", "marteaux", False),
    "SHOVEL": ("MED2-P04-ART-B2-GS-SHOVEL", 1, "une pelle", "pelles", True),
    "SCHOOL-BAG": ("MED2-P04-ART-B4-MS-SCHOOL-BAG", 1, "un sac", "sacs", False),
    "PINEAPPLE": ("MED2-P04-ART-B3-PS-PINEAPPLE", 1, "un ananas", "ananas", False),
    "DOLL": ("MED2-P04-ART-B2-PS-DOLL", 1, "une poupée", "poupées", True),
    # November additions (sprites for patterns, positions and collections)
    "TABLE": ("MED2-P04-ART-B3-MS-TABLE", 1, "une table", "tables", True),
    "REDBALL": ("MED2-P04-ART-B4-PS-BALL-RED", 1, "une balle rouge", "balles rouges", True),
    "BLUEBALL": ("MED2-P04-ART-B4-PS-BALL-BLUE", 1, "une balle bleue", "balles bleues", True),
    "YELLOWBALL": ("MED2-P04-ART-B4-PS-BALL-YELLOW", 1, "une balle jaune", "balles jaunes", True),
    "STARHAT": ("MED2-P04-ART-B4-PS-HAT-STAR", 1, "un chapeau à étoiles", "chapeaux à étoiles", False),
    "ROUNDHAT": ("MED2-P04-ART-B4-PS-HAT-ROUND", 1, "un chapeau à ronds", "chapeaux à ronds", False),
    "BUTTON": ("MED2-P04-ART-B4-GS-SHIRT-BUTTON", 1, "un bouton", "boutons", False),
    "PEPPER": ("MED2-P04-ART-B2-PS-PEPPER", 1, "un poivron", "poivrons", False),
    "BREAD": ("MED2-P05B-ART-GS-BREAD", 1, "un pain", "pains", False),
    # January 2027 addition: maize grains for the chicks (AI review round 1, J1-44: kidney beans are not chick food)
    "GRAIN": ("MED2-P04-ART-B2-PS-GRAIN", 1, "un grain de maïs", "grains de maïs", False),
    "DRUM": None, "BELL": None,  # placeholders never rendered: DEC instruments are not library pictures
}
SPRITES = {k: v for k, v in SPRITES.items() if v is not None}
ROW_ANIMALS = {"CAT", "DOG", "GOAT", "HEN", "TURTLE", "CHICK", "BIRD", "FISH", "OKA"}
SIL_OBJECTS = {"CUP", "BALL", "BUCKET", "CHAIR", "BANANA", "LEAF", "BOOK", "BOWL", "SPOON", "MANGO", "TURTLE",
               "CAT", "UMBRELLA", "WATERING-CAN", "BROOM", "HAMMER", "SHOVEL", "SHELL", "BASKET", "BIRD", "APPLE", "POT",
               "PINEAPPLE", "DOLL", "SCHOOL-BAG", "HEN", "GOAT", "DOG", "FLOWER"}
SHAPES = {"CIRCLE": ("un rond", "rond", False), "SQUARE": ("un carré", "carré", False),
          "TRIANGLE": ("un triangle", "triangle", False), "RECTANGLE": ("un rectangle", "rectangle", False)}
COLOURS = {"RED": "rouge", "BLUE": "bleu", "YELLOW": "jaune", "GREEN": "vert", "ORANGE": "orange", "PURPLE": "violet"}
CONFIGS = {
    # name: (alt of the whole, parts {PART: alt of the picture with that part missing})
    "TREE": ("Un arbre fait d’un rond vert posé sur un rectangle marron.",
             {"TOP": "Un rectangle marron : il manque le haut de l’arbre.", "TRUNK": "Un rond vert : il manque le tronc de l’arbre."}),
    "CART": ("Un chariot fait d’un rectangle bleu et de deux ronds jaunes.",
             {"WHEEL": "Un chariot bleu avec une seule roue : il manque une roue.", "BODY": "Deux ronds jaunes : il manque la caisse du chariot."}),
    "BOAT": ("Un bateau fait d’un rectangle bleu et d’un triangle rouge.",
             {"SAIL": "Un rectangle bleu sur l’eau : il manque la voile du bateau.", "HULL": "Un triangle rouge : il manque la coque du bateau."}),
    "ROCKET": ("Une fusée faite d’un rectangle jaune, d’un triangle rouge en haut et de deux petits triangles bleus en bas.",
               {"NOSE": "Une fusée sans pointe : il manque le triangle du haut.", "FINS": "Une fusée sans ailerons : il manque les deux petits triangles du bas."}),
    "SNAIL": ("Un escargot fait d’un rond orange posé sur un long rectangle vert.",
              {"SHELL": "Un long rectangle vert : il manque la coquille ronde de l’escargot."}),
}
# January 2027: complete configurations with one part of the wrong colour (AI review round 1, J1-47: complete but
# wrong distractors, so the spoken recipe has to be checked). (name, part): alt text.
CONFIG_WRONG = {
    ("ROCKET", "NOSE"): "Une fusée faite d’un rectangle jaune, d’un triangle bleu en haut et de deux petits triangles bleus en bas.",
    ("ROCKET", "FINS"): "Une fusée faite d’un rectangle jaune, d’un triangle rouge en haut et de deux petits triangles rouges en bas.",
}
LANDMARKS = {"HOUSE": "la maison", "TREE": "le manguier", "TAP": "le robinet", "GATE": "le portail",
             "GARDEN": "le potager", "HENHOUSE": "le poulailler"}
PLAN_ID = PREFIX + "GS-COURTYARD-PLAN"
POS_SUPPORTS = {"ON": {"CHAIR", "TABLE", "BASKET", "BUCKET", "BOWL", "BOOK"}, "UNDER": {"CHAIR", "TABLE"},
                "NEXT": {"CHAIR", "TABLE", "BASKET", "BUCKET", "BOWL"}, "IN": {"BASKET", "BUCKET", "BOWL"}}
POS_WORDS = {"ON": "sur", "UNDER": "sous", "NEXT": "à côté de", "IN": "dans"}
# Library scenes for SEQ strips: code -> (mediaId, version, short French description).
SCENES = {
    "WAKE": ("MED2-P04-ART-WAKE", 1, "Oka se réveille"),
    "BREAKFAST": ("MED2-P04-ART-B3-PS-OKA-BREAKFAST", 1, "Oka prend le petit déjeuner"),
    "SWEEP": ("MED2-P04-ART-B3-PS-OKA-SWEEP", 1, "Oka balaie"),
    "SNACK": ("MED2-P04-ART-SNACK", 1, "Oka mange à table"),
    "HOMEDUSK": ("MED2-P04-ART-HOME-DUSK", 1, "Oka rentre le soir"),
    "SLEEP": ("MED2-P04-ART-SLEEP", 1, "Oka dort"),
    "TAKE": ("MED2-P04-ART-B3-GS-BUCKET-TAKE", 1, "la fille prend le seau"),
    "FILL": ("MED2-P04-ART-B3-GS-BUCKET-FILL", 1, "elle remplit le seau"),
    "CARRY": ("MED2-P04-ART-B3-GS-BUCKET-CARRY", 1, "elle rapporte le seau"),
    "POUR": ("MED2-P04-ART-B3-GS-BUCKET-POUR", 1, "elle verse l’eau"),
    "WASH": ("MED2-P04-ART-B2-MS-MEAL-CHILD-WASH", 1, "l’enfant se lave les mains"),
    "EAT": ("MED2-P04-ART-B2-MS-MEAL-CHILD-EAT", 1, "l’enfant mange"),
    "CLEAR": ("MED2-P04-ART-B2-MS-MEAL-CHILD-CLEAR", 1, "l’enfant range son bol"),
    "SCHOOL": ("MED2-P04-ART-SCHOOL-MORNING", 1, "l’enfant part à l’école"),
    "SUPPER": ("MED2-P04-ART-SUPPER-LAMP", 1, "l’enfant dîne le soir"),
    "PYJAMA": ("MED2-P04-ART-PYJAMA-DUSK", 1, "l’enfant met son pyjama"),
    "CHILDWAKE": ("MED2-P04-ART-B3-PS-CHILD-WAKE", 1, "l’enfant se réveille"),
    "CHILDSLEEP": ("MED2-P04-ART-B4-PS-CHILD-SLEEP", 1, "l’enfant dort"),
}
STYLE = ("Le jardin d'Oka local card: plain warm cream background (#FCF6EF), thick brown outlines, flat colours, no text "
         "except the letter or numerals of the card itself.")


def name_of(mid):
    for pre in ART_PREFIXES:
        if mid.startswith(pre):
            return mid[len(pre):]
    raise ValueError("not an October art id: %s" % mid)


def definite(code):
    """« le chat », « la poule », « l’oiseau » from the sprite's indefinite article form."""
    art, _, noun = SPRITES[code][2].partition(" ")
    if not noun:
        return SPRITES[code][2]
    if noun[0] in "aeéèêiouh":
        return "l’" + noun
    return ("la " if art == "une" else "le ") + noun


def _de(phrase):
    """« à côté de » + definite article: du / de la / de l’."""
    if phrase.startswith("le "):
        return "du " + phrase[3:]
    return "de " + phrase


def ordinal(k):
    return ORD[k] if k < len(ORD) else "%d-ième" % k


def _count(n, code):
    s = SPRITES[code]
    if n == 1:
        return s[2][0].upper() + s[2][1:]
    w = (NUM_F if s[4] else NUM_M)[n]
    return "%s %s" % (w[0].upper() + w[1:], s[3])


def parse(mid):
    """Return a dict(kind, …) for a local id, or None for an id that is not local (AI or hand-described)."""
    n = name_of(mid)
    m = re.fullmatch(r"ROW-((?:[A-Z]+-){2,5}[A-Z]+)", n)
    if m:
        animals = m.group(1).split("-")
        if not all(a in ROW_ANIMALS for a in animals) or len(set(animals)) != len(animals):
            raise ValueError("%s: row animals must be distinct codes of %s" % (mid, sorted(ROW_ANIMALS)))
        return {"kind": "row", "animals": animals}
    m = re.fullmatch(r"STRIP([4-7])-OKA-([1-7])", n)
    if m:
        N, k = int(m.group(1)), int(m.group(2))
        if k > N:
            raise ValueError(mid)
        return {"kind": "strip", "n": N, "k": k}
    m = re.fullmatch(r"NUMSTRIP(5|6|7|8|9|10)-(GAP|OKA)-([1-9]|10)", n)
    if m:
        N, k = int(m.group(1)), int(m.group(3))
        if k > N:
            raise ValueError(mid)
        return {"kind": "numstrip", "n": N, "k": k, "mode": m.group(2)}
    m = re.fullmatch(r"COLL-([A-Z-]+?)-([1-9]|10)", n)
    if m and m.group(1) in SPRITES and m.group(1) != "OKA":
        return {"kind": "coll", "sprite": m.group(1), "n": int(m.group(2))}
    m = re.fullmatch(r"SIL-([A-Z-]+?)(-SMALL)?", n)
    if m and m.group(1) in SIL_OBJECTS:
        return {"kind": "sil", "obj": m.group(1), "small": bool(m.group(2))}
    m = re.fullmatch(r"SHAPE-(CIRCLE|SQUARE|TRIANGLE|RECTANGLE)-(RED|BLUE|YELLOW|GREEN|ORANGE|PURPLE)(-BIG|-SMALL)?(-TURNED|-SIDE)?", n)
    if m:
        if m.group(1) == "CIRCLE" and m.group(4):
            raise ValueError("%s: a circle cannot be turned" % mid)
        if m.group(4) == "-SIDE" and m.group(1) != "TRIANGLE":
            raise ValueError("%s: -SIDE is for triangles" % mid)
        return {"kind": "shape", "shape": m.group(1), "colour": m.group(2), "size": (m.group(3) or "")[1:] or None,
                "turn": (m.group(4) or "")[1:] or None}
    m = re.fullmatch(r"LETTER-([A-Z])-(CAP|LOW)", n)
    if m:
        return {"kind": "letter", "letter": m.group(1), "case": m.group(2)}
    m = re.fullmatch(r"CONFIG-([A-Z]+)(?:-NO-([A-Z]+))?", n)
    if m and m.group(1) in CONFIGS and (m.group(2) is None or m.group(2) in CONFIGS[m.group(1)][1]):
        return {"kind": "config", "name": m.group(1), "missing": m.group(2)}
    m = re.fullmatch(r"CONFIG-([A-Z]+)-WRONG-([A-Z]+)", n)
    if m and (m.group(1), m.group(2)) in CONFIG_WRONG:
        return {"kind": "config", "name": m.group(1), "missing": None, "wrong": m.group(2)}
    m = re.fullmatch(r"PAT-([ABCX]{3,8})-([A-Z]+)-([A-Z]+)(?:-([A-Z]+))?", n)
    if m:
        letters, toks = m.group(1), [t for t in m.group(2, 3, 4) if t]
        used = sorted(set(letters) - {"X"})
        if used != ["A", "B", "C"][:len(toks)] or not all(t in SPRITES and t != "OKA" for t in toks) or len(set(toks)) != len(toks):
            raise ValueError("%s: pattern letters must use exactly the given distinct sprite tokens" % mid)
        return {"kind": "pat", "letters": letters, "tokens": toks}
    m = re.fullmatch(r"DOTS-([1-9]|10)", n)
    if m:
        return {"kind": "dots", "n": int(m.group(1))}
    m = re.fullmatch(r"SPLIT-([A-Z-]+?)-([1-9])-([1-9])", n)
    if m and m.group(1) in SPRITES and m.group(1) != "OKA":
        a, b = int(m.group(2)), int(m.group(3))
        if a + b > 10:
            raise ValueError(mid)
        return {"kind": "split", "sprite": m.group(1), "a": a, "b": b}
    m = re.fullmatch(r"POS-([A-Z]+)-(ON|UNDER|NEXT|IN)-([A-Z]+)", n)
    if m:
        item, rel, sup = m.group(1, 2, 3)
        if item not in SPRITES or sup not in SPRITES or sup not in POS_SUPPORTS[rel] or item == sup:
            raise ValueError("%s: item/support/relation not allowed (%s)" % (mid, POS_SUPPORTS))
        return {"kind": "pos", "item": item, "rel": rel, "support": sup}
    m = re.fullmatch(r"SEQ-((?:[A-Z]+-){1,3}[A-Z]+)", n)
    if m:
        scenes = m.group(1).split("-")
        if not all(x in SCENES for x in scenes) or len(set(scenes)) != len(scenes):
            raise ValueError("%s: scenes must be distinct codes of %s" % (mid, sorted(SCENES)))
        return {"kind": "seq", "scenes": scenes}
    m = re.fullmatch(r"RIBBON-(RED|BLUE|YELLOW|GREEN|ORANGE|PURPLE)-([1-9]|10)", n)
    if m:
        return {"kind": "ribbon", "ribbons": [(m.group(1), int(m.group(2)), 0)]}
    m = re.fullmatch(r"RIBBONS-((?:(?:RED|BLUE|YELLOW|GREEN|ORANGE|PURPLE)(?:10|[1-9])(?:S[1-9])?-){1,2}(?:RED|BLUE|YELLOW|GREEN|ORANGE|PURPLE)(?:10|[1-9])(?:S[1-9])?)", n)
    if m:
        rs = []
        for tok in m.group(1).split("-"):
            t = re.fullmatch(r"([A-Z]+?)(10|[1-9])(?:S([1-9]))?", tok)
            rs.append((t.group(1), int(t.group(2)), int(t.group(3) or 0)))
        if len({c for c, _, _ in rs}) != len(rs) or any(n_ + s_ > 10 for _, n_, s_ in rs):
            raise ValueError("%s: ribbon colours must differ and every ribbon must end within ten cases" % mid)
        return {"kind": "ribbons", "ribbons": rs}
    m = re.fullmatch(r"MAP-MARK-([A-Z]+)", n)
    if m and m.group(1) in LANDMARKS:
        return {"kind": "mapmark", "at": m.group(1)}
    m = re.fullmatch(r"MAP-ROUTE-([A-Z]+)-([A-Z]+)", n)
    if m and m.group(1) in LANDMARKS and m.group(2) in LANDMARKS and m.group(1) != m.group(2):
        return {"kind": "maproute", "src": m.group(1), "dst": m.group(2)}
    return None


def describe(mid):
    """(altFr, English brief, aspect, production) of a local id."""
    p = parse(mid)
    if p is None:
        raise ValueError("%s is not a local-art id (see the grammar in art_grammar.py)" % mid)
    k = p["kind"]
    if k == "row":
        names = ", ".join(SPRITES[a][2] for a in p["animals"])
        return ("Une file d’animaux qui part du fanion, de gauche à droite : %s." % names,
                "Row of %d library animal sprites (%s), same size, evenly spaced on one ground line, starting at a pennant on the far left. No numbers." % (len(p["animals"]), ", ".join(p["animals"])),
                "wide", "local_composite")
    if k == "strip":
        return ("Une bande de %s cases qui part du fanion : Oka est sur la %s case." % (NUM_F[p["n"]], ordinal(p["k"])),
                "Strip of %d empty boxes starting at a pennant on the left; the Oka sprite stands in box %d. No numbers." % (p["n"], p["k"]),
                "wide", "local_composite")
    if k == "numstrip":
        if p["mode"] == "GAP":
            return ("Une bande de nombres de un à %s : la case du %s est vide." % (NUM_M[p["n"]], NUM_M[p["k"]]),
                    "Number strip 1..%d in boxes (Geist font); box %d is an empty dashed box." % (p["n"], p["k"]), "wide", "local_typographic")
        return ("Une bande de nombres de un à %s : Oka est au-dessus du %s." % (NUM_M[p["n"]], NUM_M[p["k"]]),
                "Number strip 1..%d in boxes (Geist font); the Oka sprite stands above box %d." % (p["n"], p["k"]), "wide", "local_composite")
    if k == "coll":
        return ("%s." % _count(p["n"], p["sprite"]),
                "Exactly %d copies of the library sprite %s, same size, no overlap, in tidy rows." % (p["n"], SPRITES[p["sprite"]][0]),
                "square", "local_composite")
    if k == "sil":
        art = SPRITES[p["obj"]][2]
        return (("La petite silhouette d’%s." if p["small"] else "La silhouette d’%s.") % art,
                "Silhouette of the library picture %s: its outline filled with one flat dark slate colour, no inner detail%s." % (SPRITES[p["obj"]][0], ", drawn at 55 % of the normal size" if p["small"] else ""),
                "square", "local_composite")
    if k == "shape":
        art, noun, _ = SHAPES[p["shape"]]
        col = COLOURS[p["colour"]]
        size = {"BIG": "grand ", "SMALL": "petit ", None: ""}[p["size"]]
        turn = {None: "", "TURNED": {"SQUARE": ", posé sur une pointe", "TRIANGLE": ", la pointe en bas", "RECTANGLE": ", debout"}.get(p["shape"], ""),
                "SIDE": ", la pointe sur le côté"}[p["turn"]]
        return ("Un %s%s %s%s." % (size, noun, col, turn),
                "Flat %s %s%s%s card." % (p["colour"].lower(), p["shape"].lower(), " (%s)" % p["size"].lower() if p["size"] else "", " (%s)" % p["turn"].lower() if p["turn"] else ""),
                "square", "local_geometric")
    if k == "letter":
        L = p["letter"]
        if p["case"] == "CAP":
            return ("La lettre %s en capitale d’imprimerie." % L, "Typographic capital %s, Geist, heavy stroke, centred." % L, "square", "local_typographic")
        return ("La lettre %s en minuscule d’imprimerie." % L.lower(), "Typographic lower-case %s, Geist, heavy stroke, centred." % L.lower(), "square", "local_typographic")
    if k == "config":
        whole, parts = CONFIGS[p["name"]]
        if p.get("wrong"):
            return (CONFIG_WRONG[(p["name"], p["wrong"])], "Configuration %s made of flat shapes (complete), the %s drawn in the wrong colour." % (p["name"].lower(), p["wrong"].lower()), "square", "local_geometric")
        if p["missing"] is None:
            return (whole, "Configuration %s made of flat shapes (complete)." % p["name"].lower(), "square", "local_geometric")
        return (parts[p["missing"]], "Configuration %s with the %s missing: its place is a dashed outline." % (p["name"].lower(), p["missing"].lower()), "square", "local_geometric")
    if k == "pat":
        names = [("une place vide" if L == "X" else SPRITES[p["tokens"]["ABC".index(L)]][2].split(" ", 1)[1]) for L in p["letters"]]
        tail = " puis une place vide" if p["letters"].endswith("X") and "X" not in p["letters"][:-1] else None
        body = ", ".join(names[:-1]) + "," + (tail if tail else " " + names[-1]) if len(names) > 1 else names[0]
        return ("Une file : %s." % body,
                "Pattern strip of %d places, left to right: %s (X = empty dashed place). Library sprites %s, same size, evenly spaced on one line. No numbers." % (len(p["letters"]), p["letters"], ", ".join(p["tokens"])),
                "wide", "local_composite")
    if k == "dots":
        w = NUM_M[p["n"]]
        return ("Une carte avec %s point%s." % ("un" if p["n"] == 1 else w, "" if p["n"] == 1 else "s"),
                "Dot card: %d identical dark dots, dice layout (1–6) or two rows of five (7–10), same dot size on every card." % p["n"], "square", "local_geometric")
    if k == "split":
        s_ = SPRITES[p["sprite"]]
        def part(n):
            return "%s %s" % ((NUM_F if s_[4] else NUM_M)[n] if n > 1 else s_[2].split(" ")[0], s_[3] if n > 1 else s_[2].split(" ", 1)[1])
        return ("%s à gauche et %s à droite." % (part(p["a"])[0].upper() + part(p["a"])[1:], part(p["b"])),
                "Two groups of the library sprite %s separated by a vertical dashed line: %d on the left, %d on the right, same item size." % (s_[0], p["a"], p["b"]),
                "square", "local_composite")
    if k == "pos":
        it, sup = definite(p["item"]), definite(p["support"])
        where = ("à côté " + _de(sup)) if p["rel"] == "NEXT" else "%s %s" % (POS_WORDS[p["rel"]], sup)
        return ("%s est %s." % (it[0].upper() + it[1:], where),
                "Library sprite %s placed %s the library sprite %s, on one ground line; same sizes in the whole POS series." % (p["item"], p["rel"].lower(), p["support"]),
                "square", "local_composite")
    if k == "seq":
        d = [SCENES[x][2] for x in p["scenes"]]
        return ("%s images dans l’ordre : %s." % (NUM_F[len(d)].capitalize(), ", puis ".join(d)),
                "Strip of %d library scenes side by side, left to right: %s; same panel size, thin brown frames, no numbers or arrows." % (len(d), ", ".join(SCENES[x][0] for x in p["scenes"])),
                "wide", "local_composite")
    if k in ("ribbon", "ribbons"):
        def one(c, n_, s_):
            start = "part du trait" if s_ == 0 else "part de la %s case" % ORD[s_ + 1] if s_ + 1 < len(ORD) else "part plus loin"
            return "le %s %s et couvre %s case%s" % (COLOURS[c], start, NUM_F[n_], "" if n_ == 1 else "s")
        rs = p["ribbons"]
        if k == "ribbon":
            c, n_, s_ = rs[0]
            return ("Un ruban %s sur une piste de dix cases : il part du trait et couvre %s case%s." % (COLOURS[c], NUM_F[n_], "" if n_ == 1 else "s"),
                    "One flat %s ribbon (thick band, rounded ends) on a faint track of 10 equal cases that starts at a vertical start line on the left; the ribbon starts at the line and covers exactly %d cases. Same case size and ribbon thickness on every RIBBON card. No numbers." % (c.lower(), n_),
                    "wide", "local_geometric")
        return ("%s rubans sur des pistes de dix cases, l’un sous l’autre : %s." % (NUM_M[len(rs)].capitalize(), " ; ".join(one(*r) for r in rs)),
                "%d flat ribbons stacked one under the other, each on its own faint track of 10 equal cases that starts at one shared vertical start line on the left: %s. Same case size and ribbon thickness as the RIBBON cards. No numbers." % (len(rs), ", ".join("%s covers %d cases starting %d cases after the line" % (c.lower(), n_, s_) for c, n_, s_ in rs)),
                "wide", "local_geometric")
    if k == "mapmark":
        return ("Sur le plan de la cour, un rond rouge entoure %s." % LANDMARKS[p["at"]],
                "Courtyard plan %s with a thick red ring around the %s landmark." % (PLAN_ID, p["at"].lower()), "wide", "local_composite")
    if k == "maproute":
        a, b = LANDMARKS[p["src"]], LANDMARKS[p["dst"]]
        de = ("du " + a[3:]) if a.startswith("le ") else ("de " + a)
        to = ("au " + b[3:]) if b.startswith("le ") else ("à " + b)
        return ("Sur le plan de la cour, un chemin rouge va %s %s." % (de, to),
                "Courtyard plan %s with a red dotted route from the %s to the %s." % (PLAN_ID, p["src"].lower(), p["dst"].lower()), "wide", "local_composite")
    raise AssertionError(k)
