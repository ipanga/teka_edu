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
