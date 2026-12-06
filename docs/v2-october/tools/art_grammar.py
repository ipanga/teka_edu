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

Everything else (AI pictures) is described by hand in a grade fragment. Nothing here approves anything.
"""
import re

PREFIX = "MED2-OCT-ART-"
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
}
ROW_ANIMALS = {"CAT", "DOG", "GOAT", "HEN", "TURTLE", "CHICK", "BIRD", "FISH", "OKA"}
SIL_OBJECTS = {"CUP", "BALL", "BUCKET", "CHAIR", "BANANA", "FISH", "LEAF", "BOOK", "BOWL", "SPOON", "MANGO", "TURTLE",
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
LANDMARKS = {"HOUSE": "la maison", "TREE": "le manguier", "TAP": "le robinet", "GATE": "le portail",
             "GARDEN": "le potager", "HENHOUSE": "le poulailler"}
PLAN_ID = PREFIX + "GS-COURTYARD-PLAN"
STYLE = ("Le jardin d'Oka local card: plain warm cream background (#FCF6EF), thick brown outlines, flat colours, no text "
         "except the letter or numerals of the card itself.")


def name_of(mid):
    if not mid.startswith(PREFIX):
        raise ValueError("not an October art id: %s" % mid)
    return mid[len(PREFIX):]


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
        if p["missing"] is None:
            return (whole, "Configuration %s made of flat shapes (complete)." % p["name"].lower(), "square", "local_geometric")
        return (parts[p["missing"]], "Configuration %s with the %s missing: its place is a dashed outline." % (p["name"].lower(), p["missing"].lower()), "square", "local_geometric")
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
