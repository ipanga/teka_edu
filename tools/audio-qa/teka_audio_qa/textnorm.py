"""French text normalisation for WORD comparison only (the canonical text is never changed).

Both sides (canonical text, ASR output) go through the same function: lower case, typographic apostrophes/quotes
unified, elided articles split (« l’enfant » -> « l enfant »), hyphens split, punctuation removed, œ/æ expanded,
digits and ordinals spelled out with teka_audio.numbers (the same rules the narration pipeline speaks).
"""
import re
import sys
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "audio-prep"))
from teka_audio.numbers import spoken_number  # noqa: E402

NUM_RE = re.compile(r"^\d+(er|ers|re|res|ère|ères|e|es|ème|èmes)?$")
# whisper writes « ch », « sss », « mmm » or interjections in many ways; letter/phoneme cues are not word evidence
FILLERS = {"euh", "hum", "hmm", "mmh", "ah", "oh"}


def strip_accents(w):
    return "".join(c for c in unicodedata.normalize("NFD", w) if unicodedata.category(c) != "Mn")


def words(text):
    t = unicodedata.normalize("NFC", text or "").lower()
    t = t.replace("’", "'").replace("‘", "'").replace("ʼ", "'").replace("œ", "oe").replace("æ", "ae")
    t = re.sub(r"(\d)[\s  ](\d{3})\b", r"\1\2", t)  # 1 000 -> 1000
    t = re.sub(r"\b(l|d|j|m|n|s|t|c|qu|jusqu|lorsqu|puisqu)'", r"\1 ", t)
    t = re.sub(r"[-‑–—]", " ", t)
    t = re.sub(r"[«»\"“”()\[\]{}…:;,.!?¿¡/*_]", " ", t)
    out = []
    for w in t.split():
        w = w.strip("'")
        if not w:
            continue
        if NUM_RE.match(w):
            for x in re.split(r"[\s-]+", spoken_number(w)):
                if x:
                    out.append(x)
            continue
        out.append(w)
    return [w for w in out if w and w not in FILLERS]
