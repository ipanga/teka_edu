"""Correction loop driver (owner §7): AUTO_FAIL items with a supported, correctable defect -> new media version rendered
by the existing pipeline -> re-evaluated by the SAME QA -> at most 2 attempts -> otherwise escalated to human review.

    venv/bin/python scripts/corrections.py plan     <batch-work> <corr-work> [--max N]   -> spec-a1.jsonl
    (toolbox) render_corrections.py /out/spec-a1.jsonl ; venv: corrections.py evaluate <batch-work> <corr-work> 1
    venv/bin/python scripts/corrections.py retry    <batch-work> <corr-work>             -> spec-a2.jsonl (failures)
    (toolbox) render_corrections.py /out/spec-a2.jsonl ; corrections.py evaluate <batch-work> <corr-work> 2

Attempt 1: the current versioned narration plan (rules teka-rules/…, pause policy, voice profile siwis-07b-poc), i.e.
the library clip is re-requested with the reviewed pronunciation/pause plan instead of the old plain-text request.
Attempt 2: same plan, documented prosody variation (length scale x1.06, new seed offset). Never a text change.
New ids: mediaId@(highest known version + 1); nothing is published or bound into any lesson.
"""
import json
import os
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import decide as D, inventory as I  # noqa: E402
from teka_audio_qa.batch import run as batch_run  # noqa: E402

CORRECTABLE = {"phone_missing", "phone_added", "phone_substituted", "liaison", "phones_many", "word_missing",
               "word_extra", "word_substituted", "word_repeated", "word_truncated", "pause_missing", "truncation",
               "clipping", "true_peak", "unexpected_silence", "loudness", "rate"}
NOT_AUTOMATIC = {"human_track", "phoneme_slot", "imitation", "soft_word", "integrity"}


def next_versions():
    b, _, _ = I.media_index()
    hi = {}
    for ref in b:
        m, v = ref.rsplit("@", 1)
        hi[m] = max(hi.get(m, 0), int(v))
    for c in I.candidates():
        m, v = c["ref"].rsplit("@", 1)
        hi[m] = max(hi.get(m, 0), int(v))
    return hi


def plan(work, corr, maxn=None):
    res = json.load(open(os.path.join(work, "results.json"), encoding="utf-8"))
    hi = next_versions()
    sel = []
    for o in res["items"]:
        if o["status"] != "AUTO_FAIL" or o["source"] != "library":
            continue
        cats = {f["category"] for f in o["findings"] if f["severity"] == "critical"}
        if cats & NOT_AUTOMATIC or not cats & CORRECTABLE:
            continue
        sel.append(o)
    # coordinator 2026-12-09 (c): lingref suspected defects CONFIRMED acoustically are correction candidates too; the
    # correction forces lingref's expected form on that word only ({ipa:…|word} markup, text unchanged).
    have = {o["id"] for o in sel}
    for o in res["items"]:
        conf = [x for x in o.get("lingrefSuspected", []) if x["acoustic"] == "confirmed" and x.get("expected")]
        if o["source"] == "library" and conf and o["id"] not in have and o["status"] != "AUTO_PASS":
            o = dict(o, ipaOverrides=[{"surface": x["surface"], "wordIndex": x.get("word_index"),
                                       "ipa": "".join(x["expected"][0]), "rule": x.get("rule_id")} for x in conf])
            sel.append(o)
    sel.sort(key=lambda o: (o["priority"], o["date"]))
    if maxn:
        sel = sel[:maxn]
    os.makedirs(corr, exist_ok=True)
    with open(os.path.join(corr, "spec-a1.jsonl"), "w", encoding="utf-8") as f:
        for o in sel:
            mid, v = o["id"].rsplit("@", 1)
            f.write(json.dumps({"ref": o["id"], "newRef": "%s@%d" % (mid, hi.get(mid, int(v)) + 1), "text": o["text"],
                                "grade": o["grade"], "attempt": 1, "lessonId": (o["lessons"] or [None])[0],
                                "role": o["role"], "reason": sorted({f["category"] for f in o["findings"]
                                                                     if f["severity"] == "critical"})
                                or ["lingref-confirmed"], "ipaOverrides": o.get("ipaOverrides", [])},
                               ensure_ascii=False) + "\n")
    print("selected", len(sel), "items for attempt 1 (%d with lingref ipa overrides)" % sum(1 for o in sel if o.get("ipaOverrides")))


def evaluate(work, corr, attempt):
    renders = [json.loads(l) for l in open(os.path.join(corr, "renders.jsonl"), encoding="utf-8")]
    renders = [r for r in renders if r["attempt"] == attempt and r.get("sha256")]
    ew = os.path.join(corr, "eval-a%d" % attempt)
    os.makedirs(ew, exist_ok=True)
    with open(os.path.join(ew, "items.jsonl"), "w", encoding="utf-8") as f:
        for r in renders:
            f.write(json.dumps({"id": "%s#a%d" % (r["newRef"], attempt), "sha256": r["sha256"],
                                "file": os.path.join(corr, r["file"]), "canonicalText": r["text"], "grade": r["grade"],
                                "track": "narration"}, ensure_ascii=False) + "\n")
    # expectations are text-only: reuse the batch's expectation file (same texts)
    batch_run(os.path.join(ew, "items.jsonl"), ew)
    from teka_audio_qa.evaluate import iter_decisions
    dec = {it["id"]: d for it, ev, d in iter_decisions(ew, os.path.join(work, "expect-out-lingref.jsonl"))}
    with open(os.path.join(corr, "evaluated.jsonl"), "a", encoding="utf-8") as fo:
        for r in renders:
            d = dec["%s#a%d" % (r["newRef"], attempt)]
            fo.write(json.dumps({"ref": r["ref"], "newRef": r["newRef"], "attempt": attempt, "sha256": r["sha256"],
                                 "file": os.path.join(corr, r["file"]), "provenance": os.path.join(corr, r["provenance"]),
                                 "status": d["status"], "findings": d["findings"], "reason": r.get("reason"),
                                 "escalated": attempt == 2 and d["status"] != "AUTO_PASS"}, ensure_ascii=False) + "\n")
    print("evaluated attempt", attempt, len(renders))


def redecide(work, corr, out_name="evaluated-v2.jsonl"):
    """Re-decide every evaluated candidate from its CACHED raw evidence with the current thresholds/routing (no model
    run, no audio). Writes a NEW file; the earlier evaluated.jsonl is kept as the historical record."""
    from teka_audio_qa.evaluate import iter_decisions
    old = [json.loads(l) for l in open(os.path.join(corr, "evaluated.jsonl"), encoding="utf-8")]
    dec = {}
    for a in sorted({e["attempt"] for e in old}):
        ew = os.path.join(corr, "eval-a%d" % a)
        for it, ev, d in iter_decisions(ew, os.path.join(work, "expect-out-lingref.jsonl")):
            dec[it["id"]] = d
    with open(os.path.join(corr, out_name), "w", encoding="utf-8") as fo:
        for e in old:
            d = dec["%s#a%d" % (e["newRef"], e["attempt"])]
            fo.write(json.dumps(dict(e, statusV1=e["status"], status=d["status"], findings=d["findings"],
                                     decisionKey=d.get("decisionKey"),
                                     escalated=e["attempt"] == 2 and d["status"] != "AUTO_PASS"),
                                ensure_ascii=False) + "\n")
    print("re-decided", len(old))


def retry(work, corr):
    ev = [json.loads(l) for l in open(os.path.join(corr, "evaluated.jsonl"), encoding="utf-8")]
    a1 = {}
    for l in open(os.path.join(corr, "spec-a1.jsonl"), encoding="utf-8"):
        s = json.loads(l)
        a1[s["newRef"]] = s
    n = 0
    with open(os.path.join(corr, "spec-a2.jsonl"), "w", encoding="utf-8") as f:
        for e in ev:
            if e["attempt"] == 1 and e["status"] != "AUTO_PASS":
                s = dict(a1[e["newRef"]], attempt=2, lengthScaleFactor=1.06, seedOffset=101)
                f.write(json.dumps(s, ensure_ascii=False) + "\n")
                n += 1
    print("attempt 2 for", n)


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[0] == "plan":
        plan(a[1], a[2], int(a[a.index("--max") + 1]) if "--max" in a else None)
    elif a[0] == "evaluate":
        evaluate(a[1], a[2], int(a[3]))
    elif a[0] == "redecide":
        redecide(a[1], a[2])
    elif a[0] == "retry":
        retry(a[1], a[2])
