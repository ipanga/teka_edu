"""Phase 09-A.2 audio TASK 3, host side: attempt re-use, targeted corrections, final outputs (policy 2.0).

    python3 scripts/task3_09a2.py select   <task3-plan> <regen-dir> <owner-policy> <out-dir> --priority P
    python3 scripts/task3_09a2.py adopt    <out-dir>/reuse                     # after the container rerender
    python3 scripts/task3_09a2.py spec     <task3-plan> <attempt-dir> --priority P --round K --open <open.json>
    python3 scripts/task3_09a2.py decide   <attempt-dir> <task3-plan> <owner-policy>
    python3 scripts/task3_09a2.py finalize <out-dir> <task3-plan> <regen-dir> <owner-policy> [--delete-failed]

Policy record (built as in acceptance_state_09a1.py): kind « regen_bound », items = population items of the replaced
bytes (by sha256, else by media id), no human decision (new bytes are never heard), ownerGeneralApproval = the owner
policy decision record {id, file, sha256}, regenExhausted = True for a row whose bounded regeneration (09-A.1) is
exhausted, False for a row never regenerated (until its own 3 rounds are done, then every attempt is decided again with
regenExhausted True). Eligible = AUTO_ACCEPTED or OWNER_POLICY_ACCEPTED (autoaccept.ELIGIBLE minus HUMAN_ACCEPTED).

1 re-use: the first eligible recorded 09-A.1 attempt of a unit (AUTO_ACCEPTED preferred) is re-synthesized exactly; equal
  bytes keep the recorded version and the recorded QA evidence; different bytes are QA'd afresh (never assumed).
2/3 corrections, round K (1..3), on the words of the unit's actionable findings (latest evidence):
  number word      -> pauseAfter 150 ms (K=1,3), pauseBefore 100 ms + pauseAfter 150 ms (K=2)
  other word       -> {ipa:<first lingref-accepted variant, final stress>|word}; K=2 adds pauseBefore 100 ms
  variation        K=1 seed +303; K=2 seed +404, length x1.06; K=3 seed +505, length x0.95  (bounds 0.94..1.08)
  a word that occurs more than once, or not at all, is not overridden (recorded as refused).
"""
from collections import Counter, defaultdict
from hashlib import sha256
import importlib.util
import json
import os
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from teka_audio_qa import autoaccept as AA  # noqa: E402

_s = importlib.util.spec_from_file_location("regen_09a1_host", HERE / "regen_09a1.py")
RG = importlib.util.module_from_spec(_s)
_s.loader.exec_module(RG)

ELIGIBLE = ("AUTO_ACCEPTED", "OWNER_POLICY_ACCEPTED")
NUMBER_WORDS = {"un", "une", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze",
                "treize", "quatorze", "quinze", "seize", "vingt", "zéro", "premier", "première", "deuxième", "troisième"}
ROUNDS = {1: {"seedOffset": 303, "lengthScaleFactor": 1.0}, 2: {"seedOffset": 404, "lengthScaleFactor": 1.06},
          3: {"seedOffset": 505, "lengthScaleFactor": 0.95}}
jl, wjl = RG.jl, RG.wjl


def owner_policy(path):
    b = Path(path).read_bytes()
    d = json.loads(b)
    if d.get("schema") != "teka-v2-owner-policy-decision/1" or d.get("decidedBy") != "owner":
        raise SystemExit("refused: not an owner policy decision record")
    return {"id": d["id"], "file": str(path), "sha256": sha256(b).hexdigest()}


def pop_index():
    by_sha, by_mid = defaultdict(list), defaultdict(list)
    for it in jl(RG.POPULATION):
        by_sha[it["sha256"]].append(it)
        by_mid[it["mediaId"]].append(it)
    return by_sha, by_mid


def items_for(row, by_sha, by_mid):
    return by_sha.get(row["sha256"]) or [x for r in row["refs"] for x in by_mid.get(r.rsplit("@", 1)[0], [])]


def rec_for(path, sha, ev, plus, items, row, oga, exhausted, check_file=True, name_forms=None):
    r = RG.build_rec(path, sha, ev, plus, items, "human:refused" in (row.get("reasons") or []) or
                     "human:refused" in ((row.get("regen") or {}).get("originalReasons") or []), name_forms or [])
    if not check_file:     # recorded attempt whose WAV was deleted after 09-A.1: integrity checked at re-render
        r["integrity"] = {"exists": True, "hashOk": True, "durationS": 1.0}
    r["ownerGeneralApproval"] = oga
    r["regenExhausted"] = exhausted
    return r


def _rank(d):
    return (0 if d["state"] == "AUTO_ACCEPTED" else 1)


# ------------------------------------------------------------------ 1 re-use
def select(plan, regen, op, out, priority):
    oga, nf = owner_policy(op), RG._name_forms()
    by_sha, by_mid = pop_index()
    regen = Path(regen)
    res = {o["sha256"]: o for o in json.load(open(regen / "results.json", encoding="utf-8"))["items"]}
    plus = {r["sha256"]: r["occurrences"] for r in jl(regen / "plus-decisions.jsonl")}
    dec, grp = defaultdict(list), {}
    for f in sorted(regen.glob("*/a[1-3]/decisions.jsonl")):
        for d in jl(f):
            dec[d["row"]].append(d)
    for f in sorted(regen.glob("*/a[1-3]/renders.jsonl")):
        for g in jl(f):
            grp[g["sha256"]] = g
    chosen, evals, rerender, open_units = [], [], {}, []
    for row in jl(plan):
        if row["priority"] != priority:
            continue
        items = items_for(row, by_sha, by_mid)
        units = defaultdict(list)
        for d in dec.get(row["sha256"], []):
            units[d["ref"]].append(d)
        for ref in row["refs"]:
            uds = sorted(units.get(ref, []), key=lambda d: d["attempt"])
            best = None
            for d in uds:
                e = res.get(d["sha256"])
                st = AA.decide(rec_for(d["file"], d["sha256"], e, plus.get(d["sha256"], []), items, row, oga, True,
                                       check_file=False, name_forms=nf))
                ev = dict(row=row["sha256"], ref=ref, attempt=d["attempt"], sha256=d["sha256"], newRef=d["newRef"],
                          state=st["state"], reasons=st["reasons"], notes=st["notes"])
                evals.append(ev)
                if st["state"] in ELIGIBLE and (best is None or _rank(ev) < _rank(best)):
                    best = ev
            if best:
                chosen.append(best)
                rerender[best["sha256"]] = grp[best["sha256"]]
            else:
                open_units.append({"row": row["sha256"], "ref": ref, "hadAttempts": bool(uds),
                                   "exhausted09a1": bool((row.get("regen") or {}).get("exhausted")),
                                   "lastAttemptSha256": uds[-1]["sha256"] if uds else None})
    os.makedirs(Path(out, "reuse"), exist_ok=True)
    wjl(Path(out, "reuse", "attempt-evals.jsonl"), evals)
    wjl(Path(out, "reuse", "selected.jsonl"), chosen)
    wjl(Path(out, "reuse", "rerender-in.jsonl"), rerender.values())
    Path(out, "open.json").write_text(json.dumps({"open": open_units}, indent=1) + "\n", encoding="utf-8")
    print("units selected", len(chosen), "files to re-render", len(rerender), "open units", len(open_units),
          Counter(c["state"] for c in chosen))


def adopt(rdir):
    """rerender.jsonl -> adopted.jsonl (equal bytes) / different.jsonl (fresh QA needed)."""
    rr = {r["recordedSha256"]: r for r in jl(Path(rdir, "rerender.jsonl"))}
    sel = jl(Path(rdir, "selected.jsonl"))
    adopted, diff = [], []
    for s in sel:
        r = rr.get(s["sha256"])
        if r is None:
            raise SystemExit("not re-rendered: %s" % s["sha256"])
        f = str(Path(rdir, r["file"]))
        if r["equal"] and RG.file_sha(f) == s["sha256"]:
            adopted.append(dict(s, file=f, rerender="byte-identical re-synthesis of the recorded 09-A.1 attempt"))
        else:
            diff.append(dict(s, newSha256=r["sha256"], file=f))
    wjl(Path(rdir, "adopted.jsonl"), adopted)
    wjl(Path(rdir, "different.jsonl"), diff)
    print("adopted", len(adopted), "different bytes", len(diff))
    return adopted, diff


# ------------------------------------------------------------------ 2/3 corrections
def _expected_word(f):
    e = f.get("expected")
    if not isinstance(e, str):
        return None, []
    w, _, ipa = e.partition(" /")
    return w.strip(), [x for x in ipa.rstrip("/").split("|") if x]


def problem_words(findings, name_forms):
    """Words of the actionable findings: {word_lower: [accepted variants]} (defect classes + word-level findings)."""
    out = {}
    for f in findings or []:
        k, code = AA.classify_finding(f, name_forms=set(name_forms))
        w, vs = _expected_word(f)
        if not w:
            continue
        if k == "defect" or str(f.get("category", "")).startswith("word_"):
            out.setdefault(w.lower(), [])
            for v in vs:
                if v not in out[w.lower()]:
                    out[w.lower()].append(v)
    return out


VOWELS = set("aeiouyɛɔøœəɑ")


def stressed(ipa):
    """Primary stress before the last vowel (French final stress) when absent; same as teka_audio.task3_09a2."""
    if "ˈ" in ipa:
        return ipa
    idx = [k for k, c in enumerate(ipa) if c in VOWELS]
    if not idx:
        return ipa
    k = idx[-1]
    while k > 0 and ipa[k - 1] in VOWELS:
        k -= 1
    return ipa[:k] + "ˈ" + ipa[k:]


def _surface(text, word):
    hits = [m.group(0) for m in re.finditer(r"(?<![\w’'-])%s(?![\w’'-])" % re.escape(word), text, re.I)]
    return hits[0] if len(hits) == 1 else None


def corrections_for(text, words, k):
    corr = {"ipa": [], "pauseAfter": [], "pauseBefore": []}
    refused = []
    for w, vs in words.items():
        s = _surface(text, w)
        if not s:
            refused.append({"word": w, "why": "word absent or not unique in the text: no targeted override"})
            continue
        if w in NUMBER_WORDS:
            corr["pauseAfter"].append({"surface": s, "ms": 150, "why": "counted number: explicit short pause"})
            if k == 2:
                corr["pauseBefore"].append({"surface": s, "ms": 100, "why": "counted number: explicit short pause"})
        elif vs:
            corr["ipa"].append({"surface": s, "ipa": stressed(vs[0]), "why": "lingref-accepted variant %s" % vs[0]})
            if k == 2:
                corr["pauseBefore"].append({"surface": s, "ms": 100, "why": "isolate the corrected word"})
        else:
            refused.append({"word": w, "why": "no lingref variant recorded for the word"})
    return corr, refused


def lingref_variants(roots):
    """{display word lower: [variants]} from the recorded lingref expectations (current rules) of 09-A.1."""
    out = {}
    for r in roots:
        for f in sorted(Path(r).glob("**/expect-out-lingref.jsonl")):
            for e in jl(f):
                for w in (e.get("expect") or {}).get("words") or []:
                    d = (w.get("display") or "").lower()
                    if d and w.get("variants") and not w.get("humanReview"):
                        out.setdefault(d, [])
                        for v in w["variants"]:
                            v = "".join(v) if isinstance(v, list) else v
                            if v not in out[d]:
                                out[d].append(v)
    return out


def spec(plan, adir, priority, k, open_path, regen=None):
    rows = {r["sha256"]: r for r in jl(plan)}
    by_sha, by_mid = pop_index()
    nf = RG._name_forms()
    opens = json.loads(Path(open_path).read_text())["open"]
    ev_by_sha = {}
    for p in [Path(regen, "results.json") if regen else None] + sorted(Path(adir).parent.glob("c[1-3]/results.json")):
        if p and p.exists():
            for o in json.load(open(p, encoding="utf-8"))["items"]:
                ev_by_sha[o["sha256"]] = o
    for p in (RG.EV / "phase09a1/audio/qa-evidence/results.json", RG.EV / "phase082/verifier/batch-redecide/results.json"):
        for o in json.load(open(p, encoding="utf-8"))["items"]:
            ev_by_sha.setdefault(o["sha256"], o)
    lv = lingref_variants([Path(regen) if regen else RG.EV / "phase09a1/audio/regen", Path(adir).parent])
    items = []
    for u in opens:
        row = rows[u["row"]]
        if row["priority"] != priority:
            continue
        p = next((x for x in by_sha.get(row["sha256"], []) if x["key"] == u["ref"]), None) or \
            next(iter(by_mid.get(u["ref"].rsplit("@", 1)[0], [])), None) or {}
        g, ro = RG.infer(u["ref"])
        src = u.get("lastAttemptSha256") or row["sha256"]
        e = ev_by_sha.get(src)
        words = problem_words((e or {}).get("findings"), nf)
        for w in words:
            if not words[w]:
                words[w] = list(lv.get(w, []))
        corr, refused = corrections_for(row["text"], words, k)
        items.append({"row": row["sha256"], "ref": u["ref"], "mediaId": u["ref"].rsplit("@", 1)[0], "text": row["text"],
                      "grade": p.get("grade") or g, "role": p.get("role") or ro, "date": p.get("date"),
                      "month": p.get("month"), "priority": row["priority"], "reasons": row.get("reasons", []),
                      "corrections": corr, "correctionsRefused": refused, "variation": ROUNDS[k],
                      "evidenceSource": src, "problemWords": words, "exhausted09a1": u.get("exhausted09a1", False)})
    os.makedirs(adir, exist_ok=True)
    Path(adir, "spec.json").write_text(json.dumps({"items": items}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("round", k, "units", len(items), "with corrections",
          sum(1 for i in items if any(i["corrections"].values())))


def final_decide(pdir, plan, op):
    """After the 3 rounds of a never-regenerated row: its bounded regeneration is now exhausted; every one of its
    attempts is decided again with regenExhausted True (decisions-final.jsonl, final=True)."""
    for k in (1, 2, 3):
        adir = Path(pdir, "c%d" % k)
        if not Path(adir, "renders.jsonl").exists():
            continue
        sp = json.loads(Path(adir, "spec.json").read_text())["items"]
        fresh = {(i["row"], i["ref"]) for i in sp if not i.get("exhausted09a1")}
        if not fresh:
            continue
        out = [dict(d, final=True) for d in decide(adir, plan, op, True, write=False)
               if (d["row"], d["ref"]) in fresh]
        wjl(Path(adir, "decisions-final.jsonl"), out)
        print("c%d final" % k, len(out), "eligible", sum(o["eligible"] for o in out))


def textchange_spec(plan, adir, ref, new_text, reason, k):
    """Coordinator-requested minimal rewording of one media id (marked for the educator gate, not decided here):
    same media id, new text, fresh auto markup + current-rule request fix, ROUNDS[k] variation, no other override."""
    by_sha, by_mid = pop_index()
    row = next(r for r in jl(plan) if ref in r["refs"])
    p = next((x for x in by_sha.get(row["sha256"], []) if x["key"] == ref), None) or {}
    g, ro = RG.infer(ref)
    item = {"row": row["sha256"], "ref": ref, "mediaId": ref.rsplit("@", 1)[0], "text": new_text,
            "grade": p.get("grade") or g, "role": p.get("role") or ro, "date": p.get("date"), "month": p.get("month"),
            "priority": row["priority"], "reasons": row.get("reasons", []),
            "corrections": {"ipa": [], "pauseAfter": [], "pauseBefore": []}, "correctionsRefused": [],
            "variation": ROUNDS[k], "evidenceSource": None, "problemWords": {},
            "exhausted09a1": bool((row.get("regen") or {}).get("exhausted")),
            "textChange": {"from": row["text"], "to": new_text, "reason": reason, "needsEducator": True}}
    os.makedirs(adir, exist_ok=True)
    Path(adir, "spec.json").write_text(json.dumps({"items": [item]}, ensure_ascii=False, indent=1) + "\n",
                                       encoding="utf-8")
    print("textchange round", k, ref)


def decide(adir, plan, op, exhausted_override=None, write=True):
    rows = {r["sha256"]: r for r in jl(plan)}
    by_sha, by_mid = pop_index()
    nf, oga = RG._name_forms(), owner_policy(op)
    sp = {(i["row"], i["ref"]): i for i in json.loads(Path(adir, "spec.json").read_text())["items"]}
    res = {o["sha256"]: o for o in json.load(open(Path(adir, "results.json"), encoding="utf-8"))["items"]}
    pp = Path(adir, "plus-policy", "plus-batch-decisions.jsonl")
    plus = {r["sha256"]: r["occurrences"] for r in jl(pp)} if pp.exists() else {}
    out = []
    for g in jl(Path(adir, "renders.jsonl")):
        for it, nref in zip(g["items"], g["refs"]):
            row = rows[it["row"]]
            s = sp[(it["row"], it["ref"])]
            exh = s.get("exhausted09a1", False) if exhausted_override is None else exhausted_override
            e = res.get(g["sha256"])
            d = AA.decide(rec_for(Path(adir, g["file"]), g["sha256"], e, plus.get(g["sha256"], []),
                                  items_for(row, by_sha, by_mid), row, oga, exh, name_forms=nf))
            out.append({"row": it["row"], "ref": it["ref"], "newRef": nref, "attempt": g["attempt"],
                        "sha256": g["sha256"], "file": str(Path(adir, g["file"])), "state": d["state"],
                        "reasons": d["reasons"], "notes": d["notes"], "critical": d["critical"],
                        "eligible": d["state"] in ELIGIBLE, "regenExhaustedInDecision": exh,
                        "qaStatus": e["status"] if e else None, "asrText": e.get("asrText") if e else None,
                        "criticalFinding": bool(e and any(f["severity"] == "critical" for f in e["findings"])),
                        "corrections": g.get("corrections"), "correctionsRefused": s.get("correctionsRefused"),
                        "requestFixes": g.get("requestFixes"), "problemWords": s.get("problemWords"),
                        "variation": g.get("variation"), "seedBase": g.get("seedBase"), "settings": g.get("settings"),
                        "text": g.get("text"), "textChange": s.get("textChange")})
    if not write:
        return out
    wjl(Path(adir, "decisions.jsonl"), out)
    todo = [{"row": o["row"], "ref": o["ref"], "exhausted09a1": sp[(o["row"], o["ref"])].get("exhausted09a1", False),
             "lastAttemptSha256": o["sha256"]} for o in out if not o["eligible"]]
    Path(adir, "todo-next.json").write_text(json.dumps({"open": todo}, indent=1) + "\n", encoding="utf-8")
    print("units", len(out), "eligible", sum(o["eligible"] for o in out), Counter(o["state"] for o in out))
    return out


# ------------------------------------------------------------------ final
def bindings(roots, known_files=()):
    """id@version -> {sha256} over every attempt registry (versions.jsonl) under roots; max version per media id
    over those plus the known-ref lists."""
    bind, max_v = defaultdict(set), defaultdict(int)
    for r in roots:
        for f in sorted(Path(r).glob("**/versions.jsonl")):
            for v in jl(f):
                bind[v["ref"]].add(v["sha256"])
    for k in known_files:
        for line in Path(k).read_text(encoding="utf-8").split():
            if RG.REF_RE.fullmatch(line):
                bind.setdefault(line, set())
    for ref in bind:
        mid, v = ref.rsplit("@", 1)
        max_v[mid] = max(max_v[mid], int(v))
    return bind, max_v


def reversion(rows, bind, max_v, note):
    """A shipped ref must name exactly its bytes. 09-A.1 attempt registries were per attempt folder, so one
    id@version could name different (failed, deleted) bytes in another attempt: such rows get a fresh version above
    every known one. -> (rows, allocations)."""
    alloc, seen = [], set()
    for m in rows:
        ref = m["ref"]
        if bind.get(ref, {m["sha256"]}) == {m["sha256"]} and ref not in seen:
            seen.add(ref)
            continue
        mid = m["mediaId"]
        max_v[mid] += 1
        new = "%s@%d" % (mid, max_v[mid])
        bind[new] = {m["sha256"]}
        seen.add(new)
        alloc.append({"ref": new, "sha256": m["sha256"], "note": "%s: %s also names %d other file(s)" % (
            note, ref, len(bind.get(ref, set()) - {m["sha256"]}))})
        m.update(recordedRef=ref, ref=new, version=max_v[mid],
                 reversioned="recorded ref was bound to other bytes in another 09-A.1 attempt registry")
    return rows, alloc


FR_PROPOSAL = {
    "defect:word_confirmed": "forcer la prononciation du mot ({ipa:…}) ou réécrire la consigne avec l'éducatrice ; sinon exclure l'activité",
    "defect:number_final": "forcer la consonne finale du nombre ({ipa:…}) avec une courte pause ; sinon exclure l'activité",
    "defect:number_vowel": "forcer la voyelle du nombre ({ipa:…}) ; sinon exclure l'activité",
    "defect:letter_name": "forcer le nom de lettre ({lettre:…}) ou enregistrement humain autorisé ; sinon exclure l'activité",
    "defect:liaison_forbidden_added": "pause explicite après le mot (liaison interdite) ; sinon exclure l'activité",
    "defect:liaison_obligatory_missing": "forcer la liaison ({ipa:…‿z}) ; sinon exclure l'activité",
    "defect:name_phone_gap": "utiliser la référence de prénom approuvée ({ipa:…}) ; sinon exclure l'activité",
    "defect:homograph_reading": "forcer la lecture correcte de l'homographe ({ipa:…}) ; sinon exclure l'activité",
    "defect:phones_many": "réécrire ou découper la phrase ; sinon exclure l'activité",
    "defect:signal": "régénérer (défaut de signal) ; sinon exclure l'activité",
    "defect:request_wrong": "corriger la demande ({ipa:…} + pause) ; sinon exclure l'activité",
}


def finalize(out, plan, regen, op, delete_failed=False):
    out = Path(out)
    rows = {r["sha256"]: r for r in jl(plan)}
    oga = owner_policy(op)
    regen = Path(regen)
    shipping = {}     # original sha256 -> (ref, sha256) of the bytes regen/media-add made ship
    for m in jl(regen / "media-add.jsonl"):
        shipping[(m["replacesSha256"], m["replacesRef"])] = (m["ref"], m["sha256"])
    rstate = json.loads((regen / "regen-state.json").read_text(encoding="utf-8"))
    # chosen per unit: re-use, else the first eligible correction attempt
    chosen, all_dec = {}, []
    for pr in sorted(out.glob("p*/reuse/adopted.jsonl")):
        for a in jl(pr):
            chosen[(a["row"], a["ref"])] = dict(a, origin="reuse")
    for f in (sorted(out.glob("p*/c[1-3]/decisions.jsonl")) + sorted(out.glob("p*/c[1-3]/decisions-final.jsonl")) +
              sorted(out.glob("p*/textchange/c[1-3]/decisions.jsonl"))):
        for d in jl(f):
            all_dec.append(d)
    for d in sorted(all_dec, key=lambda d: (d["attempt"], 0 if d.get("final") else 1)):
        u = (d["row"], d["ref"])
        if u not in chosen and d["eligible"]:
            chosen[u] = dict(d, origin="correction")
    media_add, state, register, exceptions = [], {}, [], []
    by_sha, by_mid = pop_index()
    for d in all_dec:
        if d.get("final"):
            continue
        register.append({"originalSha256": d["row"], "ref": d["ref"], "attempt": d["attempt"],
                         "words": sorted((d.get("problemWords") or {}).keys()),
                         "expected": d.get("problemWords"), "problem": [r for r in rows[d["row"]].get("reasons", [])],
                         "correction": {"overrides": d.get("corrections"), "refused": d.get("correctionsRefused"),
                                        "requestFixes": d.get("requestFixes"), "variation": d.get("variation"),
                                        "seedBase": d.get("seedBase"), "settings": d.get("settings")},
                         "textChange": d.get("textChange"),
                         "newSha256": d["sha256"], "newRef": d["newRef"], "qaStatus": d["qaStatus"],
                         "policy20State": d["state"], "policy20Reasons": d["reasons"]})
    units_by_row = defaultdict(list)
    for row in rows.values():
        for ref in row["refs"]:
            units_by_row[row["sha256"]].append((row["sha256"], ref))
    touched = {d["row"] for d in all_dec} | {u[0] for u in chosen}
    for pr in sorted(out.glob("p*/open-initial.json")):
        touched |= {u["row"] for u in json.loads(pr.read_text())["open"]}
    for sha in sorted(touched):
        row = rows[sha]
        units = units_by_row[sha]
        ok = all(u in chosen for u in units)
        mine = [d for d in all_dec if d["row"] == sha and not d.get("final")]
        prev = rstate.get(sha) or {}
        crit_all = bool(mine) and all(any(x["criticalFinding"] for x in mine if x["attempt"] == a)
                                      for a in {x["attempt"] for x in mine})
        prev_crit = bool(prev.get("failedAllAttempts"))
        state[sha] = dict(prev, sha256=sha, refs=row["refs"], priority=row["priority"],
                          task3={"attempts": sorted({(d["attempt"], d["sha256"], d["state"]) for d in mine}),
                                 "reused": [chosen[u]["sha256"] for u in units if u in chosen and chosen[u]["origin"] == "reuse"],
                                 "corrected": [chosen[u]["sha256"] for u in units if u in chosen and chosen[u]["origin"] == "correction"]},
                          cleared=ok, exhausted=not ok,
                          failedAllAttempts=bool((not ok) and crit_all and (prev_crit or not prev.get("attempts"))),
                          chosenSha256=(chosen[units[0]]["sha256"] if ok and len({chosen[u]["sha256"] for u in units}) == 1 else None),
                          chosenSha256s=sorted({chosen[u]["sha256"] for u in units if u in chosen}), inProgress=False)
        for u in units:
            c = chosen.get(u)
            if not c:
                continue
            ref, rsha = shipping.get(u, (u[1], sha))
            p = next((x for x in by_sha.get(sha, []) if x["key"] == u[1]), {})
            g, ro = RG.infer(u[1])
            mid, v = c["newRef"].rsplit("@", 1)
            media_add.append({"ref": c["newRef"], "mediaId": mid, "version": int(v), "sha256": c["sha256"],
                              "file": c["file"], "replacesRef": ref, "replacesSha256": rsha,
                              "text": c.get("text") or row["text"],
                              "grade": p.get("grade") or g, "role": p.get("role") or ro, "origin": c["origin"],
                              "attempt": c["attempt"], "state": c["state"], "reasons": c["reasons"],
                              "ownerPolicy": oga["id"] if c["state"] == "OWNER_POLICY_ACCEPTED" else None,
                              **({"textChange": c["textChange"]} if c.get("textChange") else {})})
        if not ok:
            fin = [d for d in all_dec if d["row"] == sha and d.get("final")]
            last = (sorted(fin, key=lambda d: d["attempt"]) or sorted(mine, key=lambda d: d["attempt"]) or [None])[-1]
            reasons = (last or {}).get("reasons") or row.get("reasons", [])
            words = (last or {}).get("problemWords") or {}
            defects = [r for r in reasons if r.startswith("defect:")]
            exceptions.append({
                "sha256": sha, "refs": row["refs"], "priority": row["priority"], "text": row["text"],
                "reasons": reasons, "reasonsFr": AA.reasons_fr(reasons),
                "expectedPronunciation": words or None,
                "automaticEvidence": {"attemptSha256": (last or {}).get("sha256"), "qaStatus": (last or {}).get("qaStatus"),
                                      "asrText": (last or {}).get("asrText"),
                                      "notRegenerable": prev.get("notRegenerable")},
                "proposedCorrection": ("enregistrement humain autorisé (piste humaine) ; sinon exclure l'activité"
                                       if prev.get("notRegenerable") else
                                       "; ".join(FR_PROPOSAL.get(x, "exclure l'activité") for x in defects) or
                                       "exclure l'activité"),
                "attemptsThisTask": len({d["attempt"] for d in mine}),
                "failedAllAttempts": state[sha]["failedAllAttempts"]})
    bind, max_v = bindings([regen] + sorted(out.glob("p*")), [regen / "known-refs.txt", out / "known-refs.txt"]
                           if (out / "known-refs.txt").exists() else [regen / "known-refs.txt"])
    media_add, alloc = reversion(media_add, bind, max_v, "p09a2 task3 reversion")
    reg2 = [dict(m) for m in jl(regen / "media-add.jsonl")]
    reg2, alloc2 = reversion(reg2, bind, max_v, "p09a2 task3 reversion of a 09-A.1 media-add row")
    wjl(out / "versions.jsonl", alloc + alloc2)
    wjl(out / "regen-media-add-reversioned.jsonl", reg2)
    wjl(out / "media-add.jsonl", media_add)
    merged = dict(rstate)
    merged.update(state)
    (out / "regen-state.json").write_text(json.dumps(merged, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    wjl(out / "correction-register.jsonl", register)
    wjl(out / "exceptions.jsonl", exceptions)
    # results / plus for new bytes: correction attempts (fresh QA) + re-used attempts (recorded 09-A.1 evidence)
    items, plus = [], []
    for p in sorted(out.glob("p*/c[1-3]/results.json")) + sorted(out.glob("p*/textchange/c[1-3]/results.json")):
        items += json.load(open(p, encoding="utf-8"))["items"]
        pp = p.parent / "plus-policy" / "plus-batch-decisions.jsonl"
        if pp.exists():
            plus += jl(pp)
    rres = {o["sha256"]: o for o in json.load(open(regen / "results.json", encoding="utf-8"))["items"]}
    rplus = {r["sha256"]: r for r in jl(regen / "plus-decisions.jsonl")}
    seen = {o["sha256"] for o in items}
    for m in media_add:
        if m["origin"] == "reuse" and m["sha256"] not in seen and m["sha256"] in rres:
            items.append(dict(rres[m["sha256"]], evidenceOrigin="recorded 09-A.1 QA of these exact bytes"))
            seen.add(m["sha256"])
            if m["sha256"] in rplus:
                plus.append(rplus[m["sha256"]])
    tot = Counter(o["status"] for o in items)
    (out / "results.json").write_text(json.dumps({
        "schema": "teka-audioqa-08-results/1", "thresholdsSha256": AA.__name__ and json.load(open(
            regen / "results.json", encoding="utf-8")).get("thresholdsSha256"),
        "totals": {"analysed": len(items), **{k: tot[k] for k in ("AUTO_PASS", "AUTO_FAIL", "HUMAN_REVIEW_REQUIRED",
                                                                   "UNVERIFIED")}},
        "notice": "AUTO_PASS n'est jamais une validation humaine.", "items": items}, ensure_ascii=False) + "\n",
        encoding="utf-8")
    wjl(out / "plus-decisions.jsonl", plus)
    keep = {m["sha256"] for m in media_add}
    deleted = []
    if delete_failed:
        for d in all_dec:
            if d["sha256"] in keep:
                continue
            for q in (Path(d["file"]), Path(d["file"]).parent.parent / "store" / "audio" / Path(d["file"]).name):
                if q.is_file():
                    q.unlink()
                    deleted.append({"sha256": d["sha256"], "file": str(q)})
        for f in out.glob("p*/reuse/audio/*.wav"):
            if f.stem not in keep:
                f.unlink()
                deleted.append({"sha256": f.stem, "file": str(f)})
        with open(out / "deleted-failed-wavs.jsonl", "a", encoding="utf-8") as fo:
            for x in deleted:
                fo.write(json.dumps(x) + "\n")
    print("rows", len(state), "cleared", sum(s["cleared"] for s in state.values()), "exceptions", len(exceptions),
          "failedAll", sum(s["failedAllAttempts"] for s in state.values()), "media-add", len(media_add),
          Counter((m["origin"], m["state"]) for m in media_add), "register", len(register), "deleted", len(deleted))
    return state, media_add


if __name__ == "__main__":
    a = sys.argv[1:]
    sys.path.insert(0, str(HERE.parents[1] / "audio-prep"))
    if a[0] == "select":
        select(a[1], a[2], a[3], a[4], int(a[a.index("--priority") + 1]))
    elif a[0] == "adopt":
        adopt(a[1])
    elif a[0] == "spec":
        spec(a[1], a[2], int(a[a.index("--priority") + 1]), int(a[a.index("--round") + 1]), a[a.index("--open") + 1],
             a[a.index("--regen") + 1] if "--regen" in a else None)
    elif a[0] == "decide":
        decide(a[1], a[2], a[3], True if "--exhausted" in a else None)
    elif a[0] == "textchange-spec":
        textchange_spec(a[1], a[2], a[3], a[4], a[5], int(a[6]))
    elif a[0] == "final-decide":
        final_decide(a[1], a[2], a[3])
    elif a[0] == "finalize":
        finalize(a[1], a[2], a[3], a[4], "--delete-failed" in a)
    else:
        raise SystemExit(__doc__)
