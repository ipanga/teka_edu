#!/usr/bin/env python3
"""Phase 07-C (decision 15): HEURISTIC scan of Sep 2026 - Jan 2027 lessons for intro / title / task mismatches.
Read-only; prints candidates (TSV) for a human reviewer, never fixes anything. Not a pedagogical judgement.

    python3 -I scan-intro-coherence.py [CONTENT_ROOT] > candidates.tsv   (default: <repo>/content/v2)

Signals per activity (content words = lowercase words of >= 4 letters minus a French stop list, crude singularization):
  A  intro_vs_task   : the intro shares no content word with the task (prompt, help, feedback, choice labels)
  B  intro_new_topic : the intro names a concrete object that appears neither in the title, the task, nor any
                       earlier activity of the lesson, AND the task has no word from the title (topic jump; the ps1202-3
                       pattern: bananas/cups under « Une feuille pour chaque tortue »)
  D  demo_object   : the intro demonstrates with an object (« … avec des tasses ») that the task never names
  C  title_orphan    : the lesson title shares no content word with any activity text (lesson level)
"""
import json, re, sys, unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
STOP = set("""avec dans pour sans plus moins tout tous toute toutes chaque cette cela celle celui ceux elle elles nous vous leur
leurs mais donc puis aussi encore très bien même comme quand alors voici voilà regarde regardez touche touchez écoute
écoutez montre montrez trouve choisis donne donner fais faire fait faut peut veut sont sera était avoir être ici là
deux trois quatre cinq quatre sept huit neuf autre autres petit petite petits petites grand grande grands grandes
celui laquelle lequel lesquels quel quelle quels quelles combien parce oui pas encore doucement tranquillement
maintenant ensuite après avant comment bravo super essaie essaye recommence cherche compte compter oka jardin
premier première deuxième troisième groupe groupes côté côtés haut bas reste restent""".split())


def norm(w):
    w = w.lower().replace("’", "'")
    w = w.split("'")[-1]
    if len(w) > 4 and w.endswith(("s", "x")):
        w = w[:-1]
    return w


def words(t):
    return {norm(w) for w in re.findall(r"[A-Za-zÀ-ÿ’']{4,}", t or "")} - {norm(s) for s in STOP}


def strings(v):
    if isinstance(v, str):
        yield v
    elif isinstance(v, dict):
        for k, x in v.items():
            if k not in ("mediaId", "key", "kind", "objectiveId", "sha256", "distribution", "target"):
                yield from strings(x)
    elif isinstance(v, list):
        for x in v:
            yield from strings(x)


BASE = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "content/v2"
DEMO = re.compile(r"(?:je fais|je compare|je compte|je range)[^.:]*? avec (?:des|les|mes) ([A-Za-zÀ-ÿ]+)", re.I)


def main():
    print("signal\tmonth\tdate\tgrade\tactivity\ttitle\tintro\tprompt\tdetail")
    n = 0
    for month in ("september", "october", "november", "december", "january"):
        for f in sorted((BASE / month).glob("*/*.json")):
            d = json.loads(f.read_text(encoding="utf-8"))
            les = (d.get("fixture") or d).get("lesson")
            if not les or "activities" not in les:
                continue
            date, grade = f.parent.name, f.stem
            title = les.get("titleFr", "")
            tw = words(title)
            seen = set(tw)
            alltext = set()
            for a in les["activities"]:
                intro = a.get("introFr", "")
                task = " ".join([a.get("promptFr", ""), a.get("helpFr", ""), a.get("positiveFr", ""), a.get("retryFr", "")]
                                + list(strings(a.get("params", {}))))
                iw, kw = words(intro), words(task)
                alltext |= iw | kw
                row = lambda s, det: print("\t".join([s, month, date, grade, a["key"], title, intro, a.get("promptFr", ""), det]))
                if iw and kw and not (iw & kw):
                    row("A", "intro words: " + ",".join(sorted(iw)))
                    n += 1
                fresh = iw - seen - kw
                if fresh and not (kw & tw) and (iw & kw) and not (iw & seen):
                    row("B", "new in intro: " + ",".join(sorted(fresh)))
                    n += 1
                for m in DEMO.finditer(intro):
                    if norm(m.group(1)) not in kw:
                        row("D", "demo object: " + m.group(1))
                        n += 1
                seen |= iw | kw
            if tw and not (tw & alltext):
                print("\t".join(["C", month, date, grade, "-", title, "", "", "title words: " + ",".join(sorted(tw))]))
                n += 1
    print("candidates: %d" % n, file=sys.stderr)


main()
