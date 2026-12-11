"""Phase 09-A.2 audio TASK 4: one bounded correction round (<= 3 attempts) for the 6 pilot files that policy 2.2 holds.

    python3 scripts/task4_09a2.py plan     <freeze-state.json> <out>/task4-plan.jsonl REF...
    python3 scripts/task4_09a2.py spec     <out>/task4-plan.jsonl <attempt-dir> <corrections.json> K [--open <prev-dir>]
    python3 scripts/task4_09a2.py decide   <attempt-dir> <out>/task4-plan.jsonl <owner-policy>
    python3 scripts/task4_09a2.py finalize <out> <owner-policy> [--delete-failed]

Container side is teka_audio.task3_09a2 plan/render (same narrator, current rules, explicit documented corrections).
Texts are never changed. Success = policy 2.2 decision on the fresh QA evidence: AUTO_ACCEPTED, or
OWNER_POLICY_ACCEPTED with no consequential finding on a number/quantity word (checked again here, independently of
the policy's own exclusion). The rows are keyed by the sha256 of the bytes each one replaces (the shipping bytes).
"""
from collections import Counter
import importlib.util
import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from teka_audio_qa import autoaccept as AA  # noqa: E402

_s = importlib.util.spec_from_file_location("task3_09a2_host", HERE / "task3_09a2.py")
T3 = importlib.util.module_from_spec(_s)
_s.loader.exec_module(T3)
RG, jl, wjl = T3.RG, T3.jl, T3.wjl


def plan(state_path, out, refs):
    st = json.load(open(state_path, encoding="utf-8"))
    rows = []
    for ref in refs:
        f = next(x for x in st["files"] if ref in (x.get("refs") or []))
        rows.append({"priority": 0, "sha256": f["sha256"], "refs": [ref], "slots": f.get("slots"), "text": f["text"],
                     "file": f["file"], "state": f["state"], "reasons": f["reasons"],
                     "regen": dict(f.get("regen") or {}, exhausted=True), "policyBefore": st.get("policy")})
    wjl(out, rows)
    print("rows", len(rows))


def number_defects(ev, name_forms):
    """Consequential findings on a number/quantity word in this evidence (expected word of the finding)."""
    out = []
    for f in (ev or {}).get("findings") or []:
        k, code = AA.classify_finding(f, name_forms=set(name_forms))
        w, _ = T3._expected_word(f)
        if k == "defect" and w and AA._is_number_word(w):
            out.append({"word": w, "code": code, "category": f.get("category"), "observed": f.get("observed")})
    return out


def success(d, ev, name_forms):
    if d["state"] == "AUTO_ACCEPTED":
        return True
    return d["state"] == "OWNER_POLICY_ACCEPTED" and not number_defects(ev, name_forms)


def spec(plan_path, adir, corr_path, k, prev=None):
    corr = json.load(open(corr_path, encoding="utf-8"))["files"]
    rows = jl(plan_path)
    open_refs = None
    if prev:
        open_refs = {d["ref"] for d in jl(Path(prev, "decisions.jsonl")) if not d["success"]}
    by_sha, by_mid = T3.pop_index()
    items = []
    for row in rows:
        ref = row["refs"][0]
        if open_refs is not None and ref not in open_refs:
            continue
        p = next(iter(by_mid.get(ref.rsplit("@", 1)[0], [])), {})
        g, ro = RG.infer(ref)
        c = corr[ref][str(k)]
        items.append({"row": row["sha256"], "ref": ref, "mediaId": ref.rsplit("@", 1)[0], "text": row["text"],
                      "grade": p.get("grade") or g, "role": p.get("role") or ro, "date": p.get("date"),
                      "month": p.get("month"), "priority": 0, "reasons": row["reasons"],
                      "corrections": {"ipa": c.get("ipa", []), "pauseAfter": c.get("pauseAfter", []),
                                      "pauseBefore": c.get("pauseBefore", [])},
                      "correctionsRefused": [], "variation": T3.ROUNDS[k], "evidenceSource": row["sha256"],
                      "problemWords": {}, "exhausted09a1": True})
    os.makedirs(adir, exist_ok=True)
    Path(adir, "spec.json").write_text(json.dumps({"items": items}, ensure_ascii=False, indent=1) + "\n",
                                       encoding="utf-8")
    print("round", k, "items", len(items))
    return items


def decide(adir, plan_path, op):
    out = T3.decide(adir, plan_path, op, True, write=False)
    res = {o["sha256"]: o for o in json.load(open(Path(adir, "results.json"), encoding="utf-8"))["items"]}
    nf = RG._name_forms()
    for d in out:
        ev = res.get(d["sha256"])
        d["numberDefects"] = number_defects(ev, nf)
        d["success"] = success(d, ev, nf)
        d["findings"] = [{k: f.get(k) for k in ("category", "severity", "expected", "observed")}
                         for f in (ev or {}).get("findings") or [] if f.get("category") != "unreliable_category"]
    wjl(Path(adir, "decisions.jsonl"), out)
    print("units", len(out), "success", sum(d["success"] for d in out), Counter(d["state"] for d in out))
    return out


def finalize(out, op, delete_failed=False):
    out = Path(out)
    oga = T3.owner_policy(op)
    rows = {r["sha256"]: r for r in jl(out / "task4-plan.jsonl")}
    decs = []
    for k in (1, 2, 3):
        p = out / ("a%d" % k) / "decisions.jsonl"
        if p.exists():
            decs += jl(p)
    chosen = {}
    for d in sorted(decs, key=lambda d: d["attempt"]):
        if d["success"] and d["row"] not in chosen:
            chosen[d["row"]] = d
    media, state, register, exceptions, items, plus = [], {}, [], [], [], []
    for k in (1, 2, 3):
        p = out / ("a%d" % k) / "results.json"
        if p.exists():
            items += json.load(open(p, encoding="utf-8"))["items"]
            pp = out / ("a%d" % k) / "plus-policy" / "plus-batch-decisions.jsonl"
            if pp.exists():
                plus += jl(pp)
    for d in decs:
        register.append({"originalSha256": d["row"], "ref": d["ref"], "attempt": d["attempt"],
                         "problem": rows[d["row"]]["reasons"],
                         "correction": {"overrides": d.get("corrections"), "requestFixes": d.get("requestFixes"),
                                        "variation": d.get("variation"), "seedBase": d.get("seedBase"),
                                        "settings": d.get("settings")},
                         "newSha256": d["sha256"], "newRef": d["newRef"], "qaStatus": d["qaStatus"],
                         "asrText": d.get("asrText"), "policy22State": d["state"], "policy22Reasons": d["reasons"],
                         "numberDefects": d["numberDefects"], "success": d["success"]})
    for sha, row in rows.items():
        mine = sorted([d for d in decs if d["row"] == sha], key=lambda d: d["attempt"])
        c = chosen.get(sha)
        state[sha] = {"sha256": sha, "refs": row["refs"], "priority": 0,
                      "originalReasons": row["reasons"],
                      "attempts": [{"attempt": d["attempt"], "sha256": d["sha256"], "ref": d["newRef"], "state": d["state"],
                                    "reasons": d["reasons"], "qaStatus": d["qaStatus"], "success": d["success"]}
                                   for d in mine],
                      "attemptCount": len(mine), "cleared": bool(c), "exhausted": not c,
                      "failedAllAttempts": bool(mine) and not c and all(d["criticalFinding"] for d in mine),
                      "chosenSha256": c["sha256"] if c else None, "inProgress": False}
        if c:
            mid, v = c["newRef"].rsplit("@", 1)
            g, ro = RG.infer(row["refs"][0])
            media.append({"ref": c["newRef"], "mediaId": mid, "version": int(v), "sha256": c["sha256"],
                          "file": c["file"], "replacesRef": row["refs"][0], "replacesSha256": sha, "text": row["text"],
                          "grade": g, "role": ro, "origin": "task4-correction", "attempt": c["attempt"],
                          "state": c["state"], "reasons": c["reasons"],
                          "ownerPolicy": oga["id"] if c["state"] == "OWNER_POLICY_ACCEPTED" else None})
        else:
            last = mine[-1] if mine else {}
            num = any(d["numberDefects"] for d in mine)
            exceptions.append({
                "sha256": sha, "refs": row["refs"], "text": row["text"], "reasons": last.get("reasons") or row["reasons"],
                "reasonsFr": AA.reasons_fr(last.get("reasons") or row["reasons"]),
                "expectedPronunciation": {d["word"]: None for x in mine for d in x["numberDefects"]} or None,
                "automaticEvidence": [{"attempt": d["attempt"], "sha256": d["sha256"], "asrText": d.get("asrText"),
                                       "findings": d.get("findings"), "numberDefects": d["numberDefects"]} for d in mine],
                "correctionsTried": [d.get("corrections") for d in mine],
                "proposedCorrection": ("réécrire avec l'éducateur (le mot-nombre reste mal reconnu après 3 tentatives "
                                       "corrigées) ; sinon exclure l'activité" if num else
                                       "réécrire avec l'éducateur ; sinon exclure l'activité")})
    # expected pronunciation from the recorded lingref expectations of these attempts
    lv = T3.lingref_variants([out])
    for e in exceptions:
        if e["expectedPronunciation"]:
            e["expectedPronunciation"] = {w: lv.get(w.lower()) for w in e["expectedPronunciation"]}
    bind, max_v = T3.bindings([RG.EV / "phase09a1/audio/regen", RG.EV / "phase09a1/audio/task3", out],
                              [RG.EV / "phase09a1/audio/task3/known-refs.txt"])
    media, alloc = T3.reversion(media, bind, max_v, "p09a2 task4 reversion")
    if alloc:
        wjl(out / "versions-reversion.jsonl", alloc)
    wjl(out / "media-add.jsonl", media)
    (out / "regen-state.json").write_text(json.dumps(state, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    wjl(out / "correction-register.jsonl", register)
    wjl(out / "exceptions.jsonl", exceptions)
    tot = Counter(o["status"] for o in items)
    (out / "results.json").write_text(json.dumps({
        "schema": "teka-audioqa-08-results/1",
        "totals": {"analysed": len(items), **{k: tot[k] for k in ("AUTO_PASS", "AUTO_FAIL", "HUMAN_REVIEW_REQUIRED",
                                                                   "UNVERIFIED")}},
        "notice": "AUTO_PASS n'est jamais une validation humaine.", "items": items}, ensure_ascii=False) + "\n",
        encoding="utf-8")
    wjl(out / "plus-decisions.jsonl", plus)
    deleted = []
    if delete_failed:
        keep = {m["sha256"] for m in media}
        for d in decs:
            if d["sha256"] in keep:
                continue
            for q in (Path(d["file"]), Path(d["file"]).parent.parent / "store" / "audio" / Path(d["file"]).name):
                if q.is_file():
                    q.unlink()
                    deleted.append({"sha256": d["sha256"], "file": str(q)})
        wjl(out / "deleted-failed-wavs.jsonl", deleted)
    print("rows", len(rows), "cleared", len(chosen), "exceptions", len(exceptions), "media-add", len(media),
          "reversioned", len(alloc), "deleted", len(deleted))
    return media, exceptions


if __name__ == "__main__":
    a = sys.argv[1:]
    sys.path.insert(0, str(HERE.parents[1] / "audio-prep"))
    if a[0] == "plan":
        plan(a[1], a[2], a[3:])
    elif a[0] == "spec":
        spec(a[1], a[2], a[3], int(a[4]), a[a.index("--open") + 1] if "--open" in a else None)
    elif a[0] == "decide":
        decide(a[1], a[2], a[3])
    elif a[0] == "finalize":
        finalize(a[1], a[2], "--delete-failed" in a)
    else:
        raise SystemExit(__doc__)
