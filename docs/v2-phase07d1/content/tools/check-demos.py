#!/usr/bin/env python3
"""Phase 07-D.1 content §5.1: does each candidate fix its documented defect, and does no demonstration give away an
assessed answer? Deterministic text/data check of the CURRENT edition and the CANDIDATE, side by side.

    python3 -I check-demos.py <repo> <candidates dir> > demo-check.json

Generic rule (educator-corrections.md rubric 1): a demonstration (intro text, intro picture, and for sort_by_group the
group pictures shown while sorting) must not show a picture, word or sentence that is SCORED in the same or a later
activity of the lesson. Scored = the correct choice of listen_and_choose, every item of sort_by_group.
  * picture leak: demo picture mediaId == a scored picture's mediaId (any version);
  * word leak: a scored item's noun label (article removed), or a 05-B leak term, appears as a word in the intro text;
  * sentence leak: the intro contains the scored prompt sentence (listen_and_choose with ordinal labels);
  * note (not a leak): the demo picture is a distractor (non-correct choice) of a later activity; or the picture was
    already scored in an EARLIER activity before being shown (05 audit convention: not listed as a defect).
Specific checks per documented reason: B2 order of mention, B3 the cue « Touche Moïse », C-MS10 agreement and need of
both clues. Text checks cannot judge pictures beyond their ids/alt texts; an educator must still look.
"""
import json, re, sys, unicodedata
from pathlib import Path

REPO, CAND = Path(sys.argv[1]), Path(sys.argv[2])
ARTICLES = r"^(le |la |les |l’|l'|un |une |des |du )"


def norm(s):
    s = unicodedata.normalize("NFC", s).lower().replace("'", "’")
    return re.sub(r"\s+", " ", s)


def words(s):
    return set(re.findall(r"[a-zàâçéèêëîïôûùüÿœæ]+", norm(s)))


def noun(label):
    return re.sub(ARTICLES, "", norm(label)).strip()


def lesson_of(doc):
    return doc["fixture"]["lesson"] if isinstance(doc.get("fixture"), dict) else doc["lesson"]


def scored(a):
    p = a.get("params", {})
    if a["kind"] == "listen_and_choose":
        return [c for c in p["choices"] if c["key"] == p["correctKey"]], [c for c in p["choices"] if c["key"] != p["correctKey"]]
    if a["kind"] == "sort_by_group":
        return p["items"], []
    return [], []


def first_sentence(prompt):
    s = re.split(r"(?<=[.!?])\s", prompt.strip())
    return norm(s[0]).rstrip(".!? ")


def check_lesson(les, leak_terms):
    acts = les["activities"]
    out = []
    for i, a in enumerate(acts):
        demo_pics = []
        if a.get("introIllustration"):
            demo_pics.append(("intro", a["introIllustration"]["mediaId"]))
        if a["kind"] == "sort_by_group":
            demo_pics += [("group:" + g["key"], g["illustration"]["mediaId"]) for g in a["params"]["groups"]]
        intro = a.get("introFr", "")
        # pictures already scored before this demonstration (05 audit convention: reuse after a first assessment is
        # not a leak; reported as a note)
        before = {c["illustration"]["mediaId"] for b in acts[:i] for c in scored(b)[0]}
        for j in range(i, len(acts)):
            b = acts[j]
            good, distract = scored(b)
            for where, mid in demo_pics:
                for c in good:
                    if c["illustration"]["mediaId"] == mid:
                        out.append({"kind": "note_rescored_after_first_assessment" if mid in before else "picture_leak", "demo": a["key"], "demoWhere": where, "scoredIn": b["key"],
                                    "item": c["key"], "mediaId": mid})
                for c in distract:
                    if c["illustration"]["mediaId"] == mid and where == "intro":
                        out.append({"kind": "note_distractor_shown", "demo": a["key"], "scoredIn": b["key"],
                                    "item": c["key"], "mediaId": mid})
            for c in good:
                lab = noun(c.get("labelFr", ""))
                if lab and not re.search(r"(première|deuxième|troisième|quatrième) image", lab) and \
                        re.search(r"(?<![a-zàâçéèêëîïôûùüÿœ])" + re.escape(lab) + r"(?![a-zàâçéèêëîïôûùüÿœ])", norm(intro)):
                    out.append({"kind": "word_leak", "demo": a["key"], "scoredIn": b["key"], "item": c["key"], "word": lab})
            if b["kind"] == "listen_and_choose" and b.get("promptFr"):
                fs = first_sentence(b["promptFr"])
                if len(fs.split()) >= 4 and fs in norm(intro):
                    out.append({"kind": "sentence_leak", "demo": a["key"], "scoredIn": b["key"], "sentence": fs})
        for t in leak_terms.get(a["key"], []):
            if t in words(intro):
                out.append({"kind": "leak_term_05b", "demo": a["key"], "term": t})
    return out


def specific(lid, les):
    acts = {a["key"]: a for a in les["activities"]}
    res = []
    if lid == "LSN2-GS-9018":
        pos = {"laver": ["lave"], "manger": ["manger", "repas"], "ranger": ["range"]}
        for k in ("gs-b3-0916-1", "gs-b3-0916-2"):
            a = acts[k]
            first, second = a["params"]["correctKey"].split("-")
            t = norm(a["promptFr"])
            at = lambda w: min(t.find(x) for x in pos[w] if t.find(x) >= 0)
            reversed_ = at(first) > at(second)
            res.append({"check": "B2 order of mention reversed vs the correct picture order", "activity": k,
                        "prompt": a["promptFr"], "correct": a["params"]["correctKey"], "ok": reversed_})
            help_ = norm(a.get("helpFr", ""))
            res.append({"check": "B2 help does not say « first in the sentence »", "activity": k,
                        "help": a.get("helpFr"), "ok": "dans la phrase" not in help_})
    if lid == "LSN2-GS-9014":
        a = acts["gs-b2-0910-3"]
        res.append({"check": "B3 the prompt no longer asks to touch Moïse (every picture is Moïse)", "activity": a["key"],
                    "prompt": a["promptFr"], "ok": "touche moïse" not in norm(a["promptFr"])})
        res.append({"check": "B3 retry no longer says « chaque enfant »", "activity": a["key"], "retry": a["retryFr"],
                    "ok": "chaque enfant" not in norm(a["retryFr"])})
    if lid == "LSN2-MS-9014":
        a = acts["ms0910-1"]
        keys = [c["key"] for c in a["params"]["choices"]]
        big = lambda k: k.endswith(("grand", "grande"))
        round_ = lambda k: k.startswith("ballon")
        need_both = any(big(k) and not round_(k) for k in keys) and any(round_(k) and not big(k) for k in keys)
        res.append({"check": "C-MS10 agreement: no « la boîte qui est grand »", "activity": a["key"], "prompt": a["promptFr"],
                    "ok": "boîte qui est grand " not in norm(a["promptFr"]) + " "})
        res.append({"check": "C-MS10 both clues needed (a big non-round and a round non-big distractor)", "activity": a["key"],
                    "choices": keys, "ok": need_both})
    return res


def main():
    idx = json.loads((CAND / "index.json").read_text(encoding="utf-8"))
    report = []
    for L in idx["lessons"]:
        cur = lesson_of(json.loads((REPO / L["currentSource"]).read_text(encoding="utf-8")))
        can = lesson_of(json.loads((CAND / L["candidateFile"]).read_text(encoding="utf-8")))
        lt = L.get("leakTerms", {})
        c_f, n_f = check_lesson(cur, lt), check_lesson(can, lt)
        leak = lambda fs: [f for f in fs if not f["kind"].startswith("note")]
        report.append({"lessonId": L["lessonId"], "reasons": L["reasons"],
                       "current": {"leaks": leak(c_f), "notes": [f for f in c_f if f["kind"].startswith("note")],
                                   "specific": specific(L["lessonId"], cur)},
                       "candidate": {"leaks": leak(n_f), "notes": [f for f in n_f if f["kind"].startswith("note")],
                                     "specific": specific(L["lessonId"], can)}})
    summary = {"lessons": len(report),
               "currentLeaks": sum(len(r["current"]["leaks"]) for r in report),
               "candidateLeaks": sum(len(r["candidate"]["leaks"]) for r in report),
               "candidateSpecificFailed": sum(1 for r in report for s in r["candidate"]["specific"] if not s["ok"]),
               "currentSpecificFailed": sum(1 for r in report for s in r["current"]["specific"] if not s["ok"])}
    print(json.dumps({"schema": "teka-v2-p07d1-demo-check/1", "summary": summary, "lessons": report}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
