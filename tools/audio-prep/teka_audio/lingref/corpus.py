"""Run the linguistic reference engine over every narration text of September 2026 - January 2027.

    python -m teka_audio.lingref.corpus --content /content/v2 --out /out [--rules-only]

Narration texts = every `<role>Fr` field that has a sibling `<role>Audio.mediaId` in content/v2/<month>/<date>/<grade>.json
(roles intro, prompt, help, positive, retry). The synthesis request is the current planner on the reviewed narration
markup where one exists (07-D listening set: listening/samples-07d.json; 07-D.1 content candidates: their render
manifest), else auto_markup(text) (what the pipeline would request today). Nothing is rendered.

Writes <out>/corpus-expectations.jsonl (one line per media id), <out>/corpus-summary.json, <out>/SUMMARY.md.
"""
import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
import sys

from . import REG, default_planner, expect

MONTHS = ("september", "october", "november", "december", "january")
ROLES = ("intro", "prompt", "help", "positive", "retry")
APP = Path(__file__).resolve().parent.parent.parent


def narration_texts(content):
    out = []
    for m in MONTHS:
        for f in sorted((Path(content) / m).glob("*/*.json")):
            d = json.loads(f.read_text(encoding="utf-8"))
            fx = d["fixture"]
            for a in fx["lesson"]["activities"]:
                for r in ROLES:
                    if r + "Audio" in a and r + "Fr" in a:
                        out.append({"mediaId": a[r + "Audio"]["mediaId"], "version": a[r + "Audio"].get("version"),
                                    "text": a[r + "Fr"], "grade": fx["grade"], "month": m, "date": fx.get("plannedDate"),
                                    "file": str(f.relative_to(content)), "activity": a["key"], "role": r})
    return out


def markup_overrides(content, ev):
    """mediaId -> (markup, origin) for texts that have a reviewed narration markup."""
    over = {}
    spec = json.loads((APP / "listening" / "samples-07d.json").read_text(encoding="utf-8"))
    set07d = set()
    for ac in spec["activities"]:
        d = json.loads((Path(content) / ac["file"]).read_text(encoding="utf-8"))
        a = [x for x in d["fixture"]["lesson"]["activities"] if x["key"] == ac["activity"]][0]
        for r in ROLES:
            mid = a[r + "Audio"]["mediaId"]
            set07d.add(mid)
            mk = ac.get("markup", {}).get(r)
            if mk:
                over[mid] = (mk, "07-D listening set markup (listening/samples-07d.json)")
    cands = set()
    man = Path(ev) / "phase07d1/content/audio-render/run-2/render-manifest.json"
    if man.exists():
        for f in json.loads(man.read_text(encoding="utf-8"))["files"]:
            mid = f["mediaRef"].split("@")[0]
            cands.add(mid)
            if f["narrationMarkup"] != f["transcriptFr"]:
                over[mid] = (f["narrationMarkup"], "07-D.1 content candidate render manifest")
            else:
                over.setdefault(mid, (f["narrationMarkup"], "07-D.1 content candidate render manifest"))
    return over, set07d, cands


def run(content, out, ev, rules_only=False):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    texts = narration_texts(content)
    over, set07d, cands = markup_overrides(content, ev)
    planner = None if rules_only else default_planner()
    hits = Counter()
    hits_texts = Counter()
    conflicts, human, issues = [], defaultdict(list), []
    errors = []
    n = 0
    with open(out / "corpus-expectations.jsonl", "w", encoding="utf-8") as fo:
        for t in texts:
            mk, origin = over.get(t["mediaId"], (None, "auto_markup(text)"))
            try:
                ex = expect(t["text"], t["grade"], {"markup": mk, "planner": planner})
            except Exception as e:  # noqa: BLE001 - recorded, never hidden
                errors.append({"mediaId": t["mediaId"], "error": repr(e)})
                continue
            rec = dict(t, markupOrigin=origin, in07dSet=t["mediaId"] in set07d, in07d1Candidates=t["mediaId"] in cands,
                       expectation=ex, fingerprint=ex["fingerprint"])
            fo.write(json.dumps(rec, ensure_ascii=False) + "\n")
            n += 1
            seen = set()
            for h in ex["rule_hits"]:
                hits[h["rule_id"]] += 1
                seen.add(h["rule_id"])
            for r in seen:
                hits_texts[r] += 1
            for c in ex["conflicts"]:
                conflicts.append(dict(c, mediaId=t["mediaId"], grade=t["grade"], text=t["text"], file=t["file"],
                                      in07dSet=rec["in07dSet"], in07d1Candidates=rec["in07d1Candidates"]))
            for hr in ex["humanReview"]:
                form = hr["surface"].lower().replace("’", "'").split("'")[-1]
                human[(hr["rule_id"], form)].append(t["mediaId"])
            for ti in ex["textIssues"]:
                issues.append(dict(ti, mediaId=t["mediaId"], text=t["text"]))
    by_cat = Counter()
    for r, c in hits.items():
        by_cat[REG["rules"][r]["category"]] += c
    summary = {
        "schema": "teka-v2-lingref-corpus-summary/1", "mode": "rules-only" if planner is None else "planner",
        "versions": json.loads(json.dumps(expect("Oka.", "PS", {"planner": None})["versions"])),
        "texts": len(texts), "expectations": n, "errors": errors,
        "byMonth": Counter(t["month"] for t in texts), "byGrade": Counter(t["grade"] for t in texts),
        "markupOverrides": len(over), "in07dSet": len(set07d), "in07d1Candidates": len(cands),
        "ruleHits": dict(sorted(hits.items())), "ruleHitsTexts": dict(sorted(hits_texts.items())),
        "ruleHitsByCategory": dict(sorted(by_cat.items())), "rulesNeverHit": sorted(set(REG["rules"]) - set(hits)),
        "conflicts": conflicts, "conflictCount": len(conflicts),
        "conflictsByRule": dict(Counter(c["rule_id"] for c in conflicts)),
        "humanReview": [{"rule_id": k[0], "surface": k[1], "count": len(v), "mediaIds": v} for k, v in
                        sorted(human.items(), key=lambda kv: -len(kv[1]))],
        "textIssues": issues,
    }
    used = Counter()
    with open(out / "corpus-expectations.jsonl", encoding="utf-8") as fi:
        for line in fi:
            ex = json.loads(line)["expectation"]
            for w in ex["words"]:
                for v in w["variants"] + ([w["requested"]] if w["requested"] else []):
                    used.update(v)
    summary["phonesUsed"] = dict(sorted(used.items(), key=lambda kv: -kv[1]))
    (out / "corpus-summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")
    (out / "suspected-defects.json").write_text(json.dumps(conflicts, ensure_ascii=False, indent=1), encoding="utf-8")
    (out / "SUMMARY.md").write_text(render_md(summary), encoding="utf-8")
    return summary


def _ph(v):
    return "[" + "".join(v) + "]" if v else "—"


def render_md(s):
    L = ["# Phase 08 linguistic reference: corpus September 2026 – January 2027", "",
         "Automated reference check only: **nobody listened**; no audio was rendered or changed. Mode: `%s`." % s["mode"],
         "Versions: %s." % ", ".join("%s `%s`" % (k, v) for k, v in s["versions"].items() if not k.endswith("Sha256")), "",
         "## Coverage", "",
         "- narration texts (media ids): %d; expectations written: %d; engine errors: %d" % (
             s["texts"], s["expectations"], len(s["errors"])),
         "- by month: %s" % ", ".join("%s %d" % kv for kv in s["byMonth"].items()),
         "- by grade: %s" % ", ".join("%s %d" % kv for kv in s["byGrade"].items()),
         "- reviewed narration markup used: %d texts; 07-D listening set: %d media ids; 07-D.1 candidates: %d" % (
             s["markupOverrides"], s["in07dSet"], s["in07d1Candidates"]),
         "", "## Rule hits by category", "", "| category | hits |", "|---|---|"]
    L += ["| %s | %d |" % kv for kv in s["ruleHitsByCategory"].items()]
    L += ["", "## Rule hits (occurrences / texts)", "", "| rule | hits | texts |", "|---|---|---|"]
    L += ["| %s | %d | %d |" % (r, c, s["ruleHitsTexts"].get(r, 0)) for r, c in s["ruleHits"].items()]
    L += ["", "Rules never hit by this corpus (covered by unit tests only): %s" % ", ".join(s["rulesNeverHit"]), ""]
    L += ["## Suspected existing defects (synthesis request outside the acceptable variants): %d" % s["conflictCount"],
          "", "By rule: %s" % ", ".join("%s %d" % kv for kv in sorted(s["conflictsByRule"].items())), "",
          "| media id | grade | 07-D / cand. | word | requested | expected (any of) | rule | source |", "|---|---|---|---|---|---|---|---|"]
    for c in s["conflicts"]:
        L.append("| %s | %s | %s | %s | %s | %s | %s | %s |" % (
            c["mediaId"], c["grade"], ("07-D" if c["in07dSet"] else "") + ("cand." if c["in07d1Candidates"] else ""),
            c["surface"], _ph(c["requested"]), " ".join(_ph(v) for v in c["expected"]) or "(French reading: see rule)",
            c["rule_id"], c["source_url"]))
    L += ["", "## Human review (pronunciation not decidable by the engine): %d items" % len(s["humanReview"]), "",
          "| rule | form | occurrences | first media ids |", "|---|---|---|---|"]
    for h in s["humanReview"]:
        L.append("| %s | %s | %d | %s |" % (h["rule_id"], h["surface"], h["count"], ", ".join(h["mediaIds"][:3])))
    L += ["", "## Text issues: %d" % len(s["textIssues"]), ""]
    L += ["- %s %s: %s" % (t["mediaId"], t["surface"], t["issue"]) for t in s["textIssues"]]
    L += ["", "## Phones used (requested + variants)", "", " ".join("%s %d" % kv for kv in s["phonesUsed"].items()), ""]
    return "\n".join(L) + "\n"


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--content", default="/content/v2")
    ap.add_argument("--out", default="/out")
    ap.add_argument("--ev", default="/ev")
    ap.add_argument("--rules-only", action="store_true")
    a = ap.parse_args(argv)
    s = run(a.content, a.out, a.ev, a.rules_only)
    print("texts=%d expectations=%d errors=%d conflicts=%d humanReview=%d textIssues=%d mode=%s" % (
        s["texts"], s["expectations"], len(s["errors"]), s["conflictCount"], len(s["humanReview"]),
        len(s["textIssues"]), s["mode"]))
    return 1 if s["errors"] else 0


if __name__ == "__main__":
    sys.exit(main())
