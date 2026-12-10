#!/usr/bin/env python3
"""Phase 08.3 (speech), task 7: the items MANUAL-REVIEW-REDUCTION §5 says move from complete listening (F4) to sampling
(S5) after the recurring-name pronunciations are approved. Host, standard library, read-only inputs.

    python3 -I names433_p083.py <out.json> [--names config/name-references.json]

Inputs (MEASURED, read-only): phase082/verifier/batch-redecide/results.json (3,839 HUMAN_REVIEW_REQUIRED after the
08.1 re-decision) and phase082/verifier/plus-batch-policy/plus-batch-decisions.jsonl (« plus » policy run). The
verifier built coarse-strata.json without a committed script, so the stratum assignment is RECONSTRUCTED here from the
written definitions (MANUAL-REVIEW-REDUCTION §1, §4), in the table order (first match wins):
  F0 « plus » FAIL or owner-refused exact file; F1 « plus » proposed AUTO_PASS; F2 « plus » UNCERTAIN / owner question /
  [plyz]; F3 sensitive sound (item soundSensitive, imitation, soft_word, phoneme_slot, human_track, letter_name); S5 human form whose forms
  are ALL recurring character names and no « écart phonémique » on them; F4 any other human form; S1 number/ordinal;
  S2 obligatory/normative liaison; S3 forbidden liaison; S4 phone mismatch at a liaison; S6 phone/word/glide;
  S7 pause/rate/click/loudness.
The reconstruction is checked against the published counts (coarse-strata.json) and every difference is reported.
"""
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
NAMES5 = {"oka", "sara", "nino", "malia", "moïse"}
SENSITIVE_CATS = {"imitation", "soft_word", "phoneme_slot", "human_track"}
FULL = {"F0", "F1", "F2", "F3", "F4"}


def word_of(obs):
    """'d’Oka (LR-PROPER-NAME)' -> ('oka', 'LR-PROPER-NAME')."""
    w, _, code = obs.partition(" (")
    w = w.split("’")[-1].split("'")[-1]
    return w.lower(), code.rstrip(")")


def reasons(it):
    rs = {"sensitive"} if it.get("soundSensitive") else set()
    hf, gap = [], []
    for f in it["findings"]:
        if f.get("severity") not in ("review", "human", "critical"):
            continue
        c = f["category"]
        if c == "unreliable_category":
            for o in f["observed"]:
                rs.add({"number": "number", "liaison_obligatory": "liaison_obligatory",
                        "liaison_forbidden": "liaison_forbidden", "liaison_normative": "liaison_normative",
                        "plus": "plus", "letter_name": "sensitive"}[o["category"]])
        elif c in SENSITIVE_CATS:
            rs.add("sensitive")
        elif c == "human_form":
            if "écart" in f["reason"]:   # phone gap: expected « Oka /oka/ », observed = edit list
                gap.append(word_of((f.get("expected") or "").split(" /")[0] + " (LR-PROPER-NAME)"))
            else:
                hf += [word_of(o) for o in f["observed"]]
            rs.add("human_form")
        elif c == "liaison":
            rs.add("liaison_phone")
        elif c.startswith("word_"):
            rs.add("word")
        elif c.startswith("phone"):
            rs.add("phone")
        elif c == "glide":
            rs.add("glide")
        elif c == "pause_missing":
            rs.add("pause")
        elif c == "rate":
            rs.add("rate")
        elif c in ("click", "loudness"):
            rs.add("signal")
        else:
            rs.add("other:" + c)
    return rs, hf, gap


def stratum(rs, hf, gap, plus, names):
    if plus == "F0":
        return "F0"
    if plus == "F1":
        return "F1"
    if plus == "F2":
        return "F2"
    if "sensitive" in rs:
        return "F3"
    if "human_form" in rs:
        only_names = hf and all(code == "LR-PROPER-NAME" and w in names for w, code in hf)
        gap_names = [w for w, code in gap]
        if only_names and not gap_names and all(w in names for w, _ in hf):
            return "S5"
        return "F4"
    for s, keys in (("S1", {"number"}), ("S2", {"liaison_obligatory", "liaison_normative"}), ("S3", {"liaison_forbidden"}),
                    ("S4", {"liaison_phone"}), ("S6", {"phone", "word", "glide"}), ("S7", {"pause", "rate", "signal"})):
        if rs & keys:
            return s
    return "S6" if rs else "S7"


def plus_class(row):
    if row is None:
        return None
    w = row["whatIfWhy"]
    if row["whatIfStatus"] == "AUTO_FAIL" and (w.startswith("plus FAIL") or w.startswith("owner refused")):
        return "F0"
    if row["whatIfStatus"] == "AUTO_PASS":
        return "F1"
    if w.startswith("plus UNCERTAIN") or w.startswith("owner question") or w.startswith("liaison / [plyz]"):
        return "F2"
    return None


def after_approval(rs, plus):
    """Stratum of the item once the name forms no longer route it (names approved; request verified)."""
    rest = set(rs) - {"human_form"}
    s = stratum(rest, [], [], plus, set())
    return s if rest or plus else "none"


def main(out, names_file=None):
    items = json.loads((EV / "phase082/verifier/batch-redecide/results.json").read_text(encoding="utf-8"))["items"]
    hrr = [i for i in items if i["status"] == "HUMAN_REVIEW_REQUIRED"]
    plus = {}
    for line in (EV / "phase082/verifier/plus-batch-policy/plus-batch-decisions.jsonl").read_text(encoding="utf-8").splitlines():
        if line.strip():
            r = json.loads(line)
            plus[(r["ref"], r["sha256"])] = r
    published = {k.split(" ")[0]: v for k, v in json.loads((EV / "phase082/verifier/coarse-strata.json").read_text()).items()}
    names = set(NAMES5)
    if names_file:
        names |= {e["form"].lower() for e in json.loads(Path(names_file).read_text(encoding="utf-8"))["entries"]}
    strata, rows = Counter(), []
    for it in hrr:
        rs, hf, gap = reasons(it)
        pc = plus_class(plus.get((it["id"], it["sha256"])))
        s = stratum(rs, hf, gap, pc, NAMES5)
        strata[s] += 1
        if s == "S5":
            a = after_approval(rs, pc)
            rows.append({"id": it["id"], "sha256": it["sha256"], "grade": it["grade"], "month": it["month"],
                         "role": it["role"], "names": sorted({w for w, _ in hf}),
                         "otherReasons": sorted(rs - {"human_form"}), "strataAfterApproval": a,
                         "afterApproval": ("no remaining routing reason: would leave human review only if the "
                                           "checker stops raising human_form for approved, request-verified names"
                                           if a == "none" else
                                           "sampling-eligible in %s (still sampled, never auto-approved)" % a
                                           if a not in FULL else "still 100 %% human (%s)" % a),
                         "text": it["text"]})
    recon = {k: strata.get(k, 0) for k in sorted(published)}
    diff = {k: {"published": published[k], "reconstructed": recon[k]} for k in published if published[k] != recon[k]}
    by_after = Counter(r["strataAfterApproval"] for r in rows)
    by_other = Counter(len(r["otherReasons"]) for r in rows)
    reason_freq = Counter(x for r in rows for x in r["otherReasons"])
    doc = {"schema": "teka-v2-p083-names433/1", "kind": "MEASURED (reconstructed strata; see module docstring)",
           "denominator": len(hrr), "publishedS5": published.get("S5"), "measuredS5": len(rows),
           "strataReconstructed": recon, "strataDifferences": diff,
           "afterApproval": dict(by_after), "otherReasonCount": dict(sorted(by_other.items())),
           "otherReasonFrequency": dict(reason_freq.most_common()),
           "byGrade": dict(Counter(r["grade"] for r in rows)), "byMonth": dict(Counter(r["month"] for r in rows)),
           "byNames": dict(Counter(",".join(r["names"]) for r in rows).most_common()),
           "lever_a_caveat": ("All S5 items are STORED library files made by the month tools: no phoneme ids were "
                              "recorded at render time, so intendedPhonemesVerified is null for every one of them "
                              "(plus-batch state model). MANUAL-REVIEW-REDUCTION §4 condition 2: files without that "
                              "proof drop to full listening. Name approval alone therefore moves none of them to "
                              "sampling until the stored request is verified (re-plan + id proof) or the file is "
                              "regenerated through the controlled adapter."),
           "items": rows}
    Path(out).write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps({k: doc[k] for k in ("measuredS5", "publishedS5", "strataDifferences", "afterApproval",
                                          "otherReasonCount", "otherReasonFrequency")}, ensure_ascii=False))


if __name__ == "__main__":
    nf = sys.argv[sys.argv.index("--names") + 1] if "--names" in sys.argv else None
    main(sys.argv[1], nf)
