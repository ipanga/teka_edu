"""Phase 09-A.2 audio TASK 5: bounded correction of number words under policy 2.3 (pilot first, then Sept–Jan).

    python3 scripts/task5_09a2.py plan     <freeze-state.json> <dir>/task5-plan.jsonl (--pilot | --sj-number)
    python3 scripts/task5_09a2.py spec     <dir>/task5-plan.jsonl <attempt-dir> K [--open <prev-attempt-dir>]
    python3 scripts/task5_09a2.py decide   <attempt-dir> <dir>/task5-plan.jsonl <owner-policy>
    python3 scripts/task5_09a2.py finalize <dir> <owner-policy> [--delete-failed] [--merge <dir> ...]

Targets: the words of the file's latest QA findings that policy 2.3 classifies defect:number_vowel / number_final.
Corrections are generated, per round K (all through the markup pipeline; texts never changed; same narrator):
  {ipa:<expected variant>|word} on every targeted occurrence: « un/une » only where COUNTED (followed by punctuation,
      « par » or « seul(e) »; if none, every occurrence, as the policy saw a counting context), other cardinals
      everywhere; variant = the finding's first expected variant, final stress for K=1,2,
      unstressed for K=3 (the {ipa:œ̃} alternative)
  pauses around COUNTED occurrences: K=1 after 150 ms; K=2 before 150 + after 200; K=3 before 200 + after 250
  variation = task3 ROUNDS (K=1 seed+303 x1.00, K=2 seed+404 x1.06, K=3 seed+505 x0.95)
Success = policy 2.3 decision on fresh QA evidence is eligible (AUTO_ACCEPTED or OWNER_POLICY_ACCEPTED) and no finding
of that evidence classifies as number_vowel or number_final.
"""
from collections import Counter, defaultdict
import importlib.util
import json
import os
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from teka_audio_qa import autoaccept as AA  # noqa: E402

_s = importlib.util.spec_from_file_location("task3_09a2_host", HERE / "task3_09a2.py")
T3 = importlib.util.module_from_spec(_s)
_s.loader.exec_module(T3)
RG, jl, wjl = T3.RG, T3.jl, T3.wjl
NUMBER_CODES = ("defect:number_vowel", "defect:number_final")
ELIGIBLE = ("AUTO_ACCEPTED", "OWNER_POLICY_ACCEPTED")
PAUSES = {1: (None, 150), 2: (150, 200), 3: (200, 250)}
EV = RG.EV
RESULTS = [EV / "phase09a1/audio/task4/a1/results.json", EV / "phase09a1/audio/task4/a2/results.json",
           EV / "phase09a1/audio/task4/a3/results.json", EV / "phase09a1/audio/task3/results.json",
           EV / "phase09a1/audio/regen/results.json", EV / "phase09a1/audio/qa-evidence/results.json",
           EV / "phase082/verifier/batch-redecide/results.json"]


def ev_index(paths=RESULTS):
    ev = {}
    for p in paths:
        if Path(p).exists():
            for o in json.load(open(p, encoding="utf-8"))["items"]:
                ev.setdefault(o["sha256"], o)
    return ev


def number_targets(findings, name_forms=()):
    """{word lower: [expected variants]} for findings classified number_vowel / number_final."""
    out = {}
    for f in findings or []:
        _k, code = AA.classify_finding(f, name_forms=set(name_forms))
        if code in NUMBER_CODES:
            w, vs = T3._expected_word(f)
            if w:
                cur = out.setdefault(w.lower(), [])
                cur += [v for v in vs if v not in cur]
    return out


def number_codes(ev, name_forms=()):
    return sorted({AA.classify_finding(f, name_forms=set(name_forms))[1] for f in (ev or {}).get("findings") or []}
                  & set(NUMBER_CODES))


def occurrences(text, word, pausable=False):
    """[(surface, k-th occurrence of that surface, counted)] for every whole-word occurrence (case-insensitive).
    pausable=True: counted only where a pause is natural (before punctuation or « par »; not « un seul »)."""
    out, seen = [], Counter()
    for m in re.finditer(r"(?<![\w’'-])%s(?![\w’'-])" % re.escape(word), text, re.I):
        s = m.group(0)
        rest = text[m.end():]
        counted = bool(re.match(r"\s*[,.;:!?…]", rest)) or bool(re.match(
            r"\s+(par)\b" if pausable else r"\s+(par|seule?s?)\b", rest))
        out.append((s, seen[s], counted))
        seen[s] += 1
    return out


def corrections_for(text, targets, k):
    corr = {"ipa": [], "pauseBefore": [], "pauseAfter": []}
    refused = []
    before, after = PAUSES[k]
    for w, vs in targets.items():
        occ = occurrences(text, w)
        if not occ:
            refused.append({"word": w, "why": "not found in the text"})
            continue
        v = vs[0] if vs else None
        if v and "ˈ" not in v and k in (1, 2):
            v = T3.stressed(v)
        sel = [o for o in occ if o[2] or w not in ("un", "une")]
        if not sel:     # the policy judged a counting context the local rule does not see: trust it, ipa only
            sel = [(s, i, False) for s, i, _c in occ]
            refused.append({"word": w, "why": "no counted occurrence found locally: override on every occurrence, "
                                              "no pause"})
        if v:     # descending occurrence: tagging a later one does not shift the index of earlier untagged ones
            for s, i, _c in sorted(sel, key=lambda o: -o[1]):
                corr["ipa"].append({"surface": s, "ipa": v, "occurrence": i,
                                    "why": "expected variant %s of the number word (lingref)" % vs[0]})
        else:
            refused.append({"word": w, "why": "no expected variant: pauses only"})
        pz = {(s, i) for s, i, c in occurrences(text, w, pausable=True) if c}
        for s, i, c in sel:
            if not c or (s, i) not in pz:
                continue
            if before:
                corr["pauseBefore"].append({"surface": s, "ms": before, "occurrence": i, "why": "counted number"})
            corr["pauseAfter"].append({"surface": s, "ms": after, "occurrence": i, "why": "counted number"})
    return corr, refused


def plan(state_path, out, mode):
    st = json.load(open(state_path, encoding="utf-8"))
    rows = []
    for f in st["files"]:
        if not f.get("shipping"):
            continue
        if mode == "--pilot":
            ok = f.get("pilot") and f["state"] not in ("AUTO_ACCEPTED", "OWNER_POLICY_ACCEPTED", "HUMAN_ACCEPTED")
        else:
            ok = (not f.get("pilot") and f["state"] == "REGENERATION_REQUIRED"
                  and any(r in NUMBER_CODES for r in f["reasons"]))
        if ok:
            rows.append({"priority": 0 if f.get("pilot") else 1, "sha256": f["sha256"], "refs": f["refs"],
                         "text": f["text"], "file": f["file"], "state": f["state"], "reasons": f["reasons"],
                         "kind": f["kind"], "months": f.get("months"),
                         "regen": dict(f.get("regen") or {}, exhausted=f["state"] != "REGENERATION_REQUIRED"),
                         "policyBefore": st.get("policy")})
    wjl(out, rows)
    print("rows", len(rows), "units", sum(len(r["refs"]) for r in rows), Counter(r["state"] for r in rows))


def spec(plan_path, adir, k, prev=None):
    rows = jl(plan_path)
    ev = ev_index()
    for p in sorted(Path(adir).parent.glob("a[1-3]/results.json")):
        for o in json.load(open(p, encoding="utf-8"))["items"]:
            ev[o["sha256"]] = o
    nf = RG._name_forms()
    open_units = None
    if prev:
        open_units = {(d["row"], d["ref"]): d for d in jl(Path(prev, "decisions.jsonl")) if not d["success"]}
    by_sha, by_mid = T3.pop_index()
    items = []
    for row in rows:
        for ref in row["refs"]:
            if open_units is not None and (row["sha256"], ref) not in open_units:
                continue
            p = next((x for x in by_sha.get(row["sha256"], []) if x["key"] == ref), None) or \
                next(iter(by_mid.get(ref.rsplit("@", 1)[0], [])), {})
            g, ro = RG.infer(ref)
            # targets: union of the original evidence and the previous attempt (a word may move between rounds)
            targets = number_targets((ev.get(row["sha256"]) or {}).get("findings"), nf)
            if open_units is not None:
                for w, vs in number_targets((ev.get(open_units[(row["sha256"], ref)]["sha256"]) or {})
                                            .get("findings"), nf).items():
                    targets.setdefault(w, vs)
            corr, refused = corrections_for(row["text"], targets, k)
            items.append({"row": row["sha256"], "ref": ref, "mediaId": ref.rsplit("@", 1)[0], "text": row["text"],
                          "grade": p.get("grade") or g, "role": p.get("role") or ro, "date": p.get("date"),
                          "month": p.get("month"), "priority": row["priority"], "reasons": row["reasons"],
                          "corrections": corr, "correctionsRefused": refused, "variation": T3.ROUNDS[k],
                          "evidenceSource": row["sha256"], "problemWords": targets,
                          "exhausted09a1": bool(row["regen"].get("exhausted"))})
    os.makedirs(adir, exist_ok=True)
    Path(adir, "spec.json").write_text(json.dumps({"items": items}, ensure_ascii=False, indent=1) + "\n",
                                       encoding="utf-8")
    print("round", k, "items", len(items), "with corrections", sum(1 for i in items if any(i["corrections"].values())))
    return items


def decide(adir, plan_path, op):
    out = T3.decide(adir, plan_path, op, None, write=False)
    res = {o["sha256"]: o for o in json.load(open(Path(adir, "results.json"), encoding="utf-8"))["items"]}
    nf = RG._name_forms()
    for d in out:
        e = res.get(d["sha256"])
        d["numberCodes"] = number_codes(e, nf)
        d["success"] = d["state"] in ELIGIBLE and not d["numberCodes"]
        d["findings"] = [{k: f.get(k) for k in ("category", "severity", "expected", "observed")}
                         for f in (e or {}).get("findings") or [] if f.get("category") != "unreliable_category"]
    wjl(Path(adir, "decisions.jsonl"), out)
    print("units", len(out), "success", sum(d["success"] for d in out), Counter(d["state"] for d in out))
    return out


def final_decide(d_dir, plan_path, op):
    """Rows never regenerated before (REGENERATION_REQUIRED): after their 3 rounds the bounded regeneration is
    exhausted; every attempt is decided again with regenExhausted True (decisions-final.jsonl)."""
    for k in (1, 2, 3):
        adir = Path(d_dir, "a%d" % k)
        if not Path(adir, "renders.jsonl").exists():
            continue
        fresh = {(i["row"], i["ref"]) for i in json.loads(Path(adir, "spec.json").read_text())["items"]
                 if not i.get("exhausted09a1")}
        if not fresh:
            continue
        out = [dict(x, final=True) for x in T3.decide(adir, plan_path, op, True, write=False)
               if (x["row"], x["ref"]) in fresh]
        res = {o["sha256"]: o for o in json.load(open(Path(adir, "results.json"), encoding="utf-8"))["items"]}
        for x in out:
            x["numberCodes"] = number_codes(res.get(x["sha256"]), RG._name_forms())
            x["success"] = x["state"] in ELIGIBLE and not x["numberCodes"]
        wjl(Path(adir, "decisions-final.jsonl"), out)
        print("a%d final" % k, len(out), "success", sum(x["success"] for x in out))


def finalize(dirs, out, op, delete_failed=False):
    out = Path(out)
    oga = T3.owner_policy(op)
    rows, decs, items, plus = {}, [], [], []
    for d in dirs:
        d = Path(d)
        rows.update({r["sha256"]: r for r in jl(d / "task5-plan.jsonl")})
        for k in (1, 2, 3):
            a = d / ("a%d" % k)
            for name in ("decisions.jsonl", "decisions-final.jsonl"):
                if (a / name).exists():
                    decs += jl(a / name)
            if (a / "results.json").exists():
                items += json.load(open(a / "results.json", encoding="utf-8"))["items"]
            pp = a / "plus-policy" / "plus-batch-decisions.jsonl"
            if pp.exists():
                plus += jl(pp)
    chosen = {}
    for x in sorted(decs, key=lambda x: (x["attempt"], 0 if x.get("final") else 1)):
        if x["success"] and (x["row"], x["ref"]) not in chosen:
            chosen[(x["row"], x["ref"])] = x
    media, state, register, exceptions = [], {}, [], []
    for x in decs:
        if x.get("final"):
            continue
        register.append({"originalSha256": x["row"], "ref": x["ref"], "attempt": x["attempt"],
                         "words": sorted((x.get("problemWords") or {}).keys()), "expected": x.get("problemWords"),
                         "problem": rows[x["row"]]["reasons"],
                         "correction": {"overrides": x.get("corrections"), "refused": x.get("correctionsRefused"),
                                        "requestFixes": x.get("requestFixes"), "variation": x.get("variation"),
                                        "seedBase": x.get("seedBase"), "settings": x.get("settings")},
                         "newSha256": x["sha256"], "newRef": x["newRef"], "qaStatus": x["qaStatus"],
                         "asrText": x.get("asrText"), "policy23State": x["state"], "policy23Reasons": x["reasons"],
                         "numberCodes": x["numberCodes"], "success": x["success"]})
    for sha, row in rows.items():
        mine = sorted([x for x in decs if x["row"] == sha and not x.get("final")], key=lambda x: x["attempt"])
        fin = [x for x in decs if x["row"] == sha and x.get("final")]
        units = [(sha, r) for r in row["refs"]]
        ok = all(u in chosen for u in units)
        state[sha] = {"sha256": sha, "refs": row["refs"], "priority": row["priority"], "originalReasons": row["reasons"],
                      "attempts": [{"attempt": x["attempt"], "ref": x["newRef"], "sha256": x["sha256"],
                                    "state": x["state"], "reasons": x["reasons"], "qaStatus": x["qaStatus"],
                                    "numberCodes": x["numberCodes"], "success": x["success"]} for x in mine],
                      "attemptCount": len({x["attempt"] for x in mine}), "cleared": ok, "exhausted": not ok,
                      "failedAllAttempts": bool(mine) and not ok and all(x["criticalFinding"] for x in mine),
                      "chosenSha256s": sorted({chosen[u]["sha256"] for u in units if u in chosen}), "inProgress": False}
        for u in units:
            c = chosen.get(u)
            if c:
                mid, v = c["newRef"].rsplit("@", 1)
                g, ro = RG.infer(u[1])
                media.append({"ref": c["newRef"], "mediaId": mid, "version": int(v), "sha256": c["sha256"],
                              "file": c["file"], "replacesRef": u[1], "replacesSha256": sha, "text": row["text"],
                              "grade": g, "role": ro, "origin": "task5-number-correction", "attempt": c["attempt"],
                              "state": c["state"], "reasons": c["reasons"],
                              "ownerPolicy": oga["id"] if c["state"] == "OWNER_POLICY_ACCEPTED" else None})
        if not ok:
            last = (sorted(fin, key=lambda x: x["attempt"]) or mine or [{}])[-1]
            words = {}
            for x in mine:
                for w, vs in (x.get("problemWords") or {}).items():
                    words.setdefault(w, vs)
            exceptions.append({
                "sha256": sha, "refs": row["refs"], "priority": row["priority"], "text": row["text"],
                "reasons": last.get("reasons") or row["reasons"],
                "reasonsFr": AA.reasons_fr(last.get("reasons") or row["reasons"]),
                "expectedPronunciation": words or None,
                "automaticEvidence": [{"attempt": x["attempt"], "sha256": x["sha256"], "asrText": x.get("asrText"),
                                       "numberCodes": x["numberCodes"], "findings": x.get("findings")} for x in mine],
                "correctionsTried": [x.get("corrections") for x in mine],
                "proposedCorrection": "réécrire avec l'éducateur (le nombre reste mal prononcé ou mal reconnu après "
                                      "3 tentatives corrigées) ; sinon exclure l'activité"})
    bind, max_v = T3.bindings([EV / "phase09a1/audio/regen", EV / "phase09a1/audio/task3",
                               EV / "phase09a1/audio/task4", out] + [Path(d) for d in dirs],
                              [EV / "phase09a1/audio/task3/known-refs.txt", EV / "phase09a1/audio/task4/known-refs.txt"])
    media, alloc = T3.reversion(media, bind, max_v, "p09a2 task5 reversion")
    os.makedirs(out, exist_ok=True)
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
        for x in decs:
            if x["sha256"] in keep:
                continue
            for q in (Path(x["file"]), Path(x["file"]).parent.parent / "store" / "audio" / Path(x["file"]).name):
                if q.is_file():
                    q.unlink()
                    deleted.append({"sha256": x["sha256"], "file": str(q)})
        wjl(out / "deleted-failed-wavs.jsonl", deleted)
    print("rows", len(rows), "cleared", sum(s["cleared"] for s in state.values()), "exceptions", len(exceptions),
          "media-add", len(media), Counter(m["state"] for m in media), "reversioned", len(alloc),
          "deleted", len(deleted))
    return media, exceptions


if __name__ == "__main__":
    a = sys.argv[1:]
    sys.path.insert(0, str(HERE.parents[1] / "audio-prep"))
    if a[0] == "plan":
        plan(a[1], a[2], a[3])
    elif a[0] == "spec":
        spec(a[1], a[2], int(a[3]), a[a.index("--open") + 1] if "--open" in a else None)
    elif a[0] == "decide":
        decide(a[1], a[2], a[3])
    elif a[0] == "final-decide":
        final_decide(a[1], a[2], a[3])
    elif a[0] == "finalize":
        dirs = [a[1]] + ([a[a.index("--merge") + 1]] if "--merge" in a else [])
        out = a[a.index("--out") + 1] if "--out" in a else a[1]
        finalize(dirs, out, a[2], "--delete-failed" in a)
    else:
        raise SystemExit(__doc__)
