"""Digits -> French number words, for the spoken plan only (the displayed digits stay as written).

Cardinals 0-999 in standard France French (soixante-dix, quatre-vingts). Out-of-range numbers raise: a person must
write the intended oral reading (date, ordinal, price ...) in the narration override instead of guessing.
"""
UNITS = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze",
         "treize", "quatorze", "quinze", "seize"]
TENS = {20: "vingt", 30: "trente", 40: "quarante", 50: "cinquante", 60: "soixante"}

# Every French number word, used to recognise counting sequences and the « deux plus trois » addition context.
NUMBER_WORDS = set(UNITS) | set(TENS.values()) | {"dix-sept", "dix-huit", "dix-neuf", "cent", "cents", "mille",
                                                  "une", "soixante-dix", "quatre-vingts", "quatre-vingt"}


def _below_100(n):
    if n <= 16:
        return UNITS[n]
    if n < 20:
        return "dix-" + UNITS[n - 10]
    if n < 70:
        t, u = divmod(n, 10)
        base = TENS[t * 10]
        if u == 0:
            return base
        return base + (" et un" if u == 1 else "-" + UNITS[u])
    if n < 80:
        return "soixante" + (" et onze" if n == 71 else "-" + _below_100(n - 60))
    if n == 80:
        return "quatre-vingts"
    return "quatre-vingt-" + _below_100(n - 80)


def number_to_words(n):
    if not 0 <= n <= 999:
        raise ValueError("number outside 0-999 needs an explicit spoken form: %d" % n)
    if n < 100:
        return _below_100(n)
    h, r = divmod(n, 100)
    head = "cent" if h == 1 else UNITS[h] + (" cents" if r == 0 else " cent")
    return head if r == 0 else head + " " + _below_100(r)


def is_number_word(w):
    w = w.lower()
    return w in NUMBER_WORDS or all(p in NUMBER_WORDS or p == "et" for p in w.replace("-", " ").split())


# 07-D.1: ordinal digits (« le 1er », « la 2e », « la 3ème ») were tokenized as « 1 » + « er » and read « un er ».
# They are now one NUMBER token read as the ordinal (« premier », « deuxième »). Spelling of the suffix: « 1er »,
# « 1re/1ère », « 2e/2ème/2è » (plural s allowed); the tokenizer only accepts these exact suffixes.
ORDINAL_SUFFIXES = ("er", "ers", "re", "res", "ère", "ères", "e", "es", "ème", "èmes", "è")


def _ordinal_word(w):
    if w == "cinq":
        return "cinquième"
    if w == "neuf":
        return "neuvième"
    if w == "un":
        return "unième"            # only inside compounds (vingt et unième)
    if w in ("cents", "vingts"):
        w = w[:-1]
    if w.endswith("e"):
        return w[:-1] + "ième"     # quatre, onze, douze, treize, quatorze, quinze, seize, trente ... mille
    return w + "ième"


def ordinal_to_words(n, suffix):
    s = suffix.lower()
    plural = s.endswith("s")
    s = s[:-1] if plural else s
    if n == 1:
        if s == "er":
            return "premier" + ("s" if plural else "")
        if s in ("re", "ère"):
            return "première" + ("s" if plural else "")
        raise ValueError("ordinal 1%s: write « 1er » or « 1re »" % suffix)
    if s not in ("e", "ème", "è"):
        raise ValueError("ordinal suffix %r not valid for %d" % (suffix, n))
    words = number_to_words(n).split(" ")
    last = words[-1].split("-")
    last[-1] = _ordinal_word(last[-1])
    words[-1] = "-".join(last)
    return " ".join(words) + ("s" if plural else "")


def spoken_number(token_text):
    """Spoken words for a NUMBER token: cardinal digits (« 5 ») or ordinal digits (« 1er », « 2e »)."""
    i = 0
    while i < len(token_text) and token_text[i].isdigit():
        i += 1
    n, suffix = int(token_text[:i]), token_text[i:]
    return number_to_words(n) if not suffix else ordinal_to_words(n, suffix)
