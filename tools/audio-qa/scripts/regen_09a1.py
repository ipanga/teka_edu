"""Phase 09-A.1 bounded regeneration, host side (inputs, QA wiring, policy decision, final outputs).

    python3 scripts/regen_09a1.py known  <out-known-refs.txt> <root> [<root> ...]
    python3 scripts/regen_09a1.py spec   <regen-plan.jsonl> <attempt-dir> --priority P [--todo <todo.json>]
    python3 scripts/regen_09a1.py qa-items <attempt-dir>
    python3 scripts/regen_09a1.py decide <attempt-dir> <regen-plan.jsonl>
    python3 scripts/regen_09a1.py finalize <regen-dir> <regen-plan.jsonl> [--delete-failed]

Unit = (original row sha256, original ref). Each attempt renders (container, teka_audio.regen_09a1) the units still
open, QAs every new file with the 08.1 pipeline + the « plus » verifier (expectations on the CURRENT rules, with the
markup the file was requested with), then decides each unit with the acceptance policy (autoaccept.decide) on a record
built as in acceptance_state_09a1.py with kind « regen_bound » and no human decision (new bytes are never heard).

Cleared (stop) = AUTO_ACCEPTED, or HUMAN_REVIEW_REQUIRED whose reasons are only critical-content codes (critical:*) or
« replacement:refused_original » (a human gate that no further render can remove; reported separately).
A row (original sha256) is cleared when all its units are; after the last attempt an uncleared row is exhausted;
failedAllAttempts = every attempt of the row had a finding of severity « critical » (08.1 checker).
"""
from collections import Counter, defaultdict
from hashlib import sha256
import importlib.util
import json
import os
import re
import sys
import wave
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from teka_audio_qa import autoaccept as AA  # noqa: E402

EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
POPULATION = EV / "phase083/review/population/population.jsonl"
REF_RE = re.compile(r"MED2-[A-Za-z0-9_-]+@[0-9]+")
ROLE = {"INTRO": "intro", "POS": "positive", "RETRY": "retry", "HELP": "help", "PROMPT": "prompt"}
MONTHS = {"09": "september", "10": "october", "11": "november", "12": "december", "01": "january"}
CLEAR_EXTRA = {"replacement:refused_original"}
MAX_ATTEMPTS = 3


def _name_forms():
    p = HERE / "acceptance_state_09a1.py"
    s = importlib.util.spec_from_file_location("as09a1", p)
    m = importlib.util.module_from_spec(s)
    s.loader.exec_module(m)
    return list(m.NAME_FORMS)


def file_sha(p):
    h = sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def duration(p):
    try:
        with wave.open(str(p), "rb") as w:
            return w.getnframes() / float(w.getframerate())
    except Exception:  # noqa: BLE001
        return None


def jl(p):
    return [json.loads(l) for l in Path(p).read_text(encoding="utf-8").splitlines() if l.strip()]


def wjl(p, rows):
    with open(p, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")


# ------------------------------------------------------------------ known refs
def known(out, roots):
    """Every MED2 id@version string in any .json/.jsonl/.txt under the roots (evidence, content, docs, worktrees):
    the container registry allocates above every version ever written anywhere."""
    seen = set()
    for r in roots:
        for dp, dn, fn in os.walk(r):
            dn[:] = [d for d in dn if d not in ("audio", "wav16", "emissions", "node_modules", ".git")]
            for f in fn:
                if f.endswith((".json", ".jsonl", ".txt")):
                    try:
                        seen.update(REF_RE.findall(Path(dp, f).read_text(encoding="utf-8", errors="ignore")))
                    except OSError:
                        pass
    Path(out).write_text("\n".join(sorted(seen)) + "\n", encoding="utf-8")
    print("known refs", len(seen))


# ------------------------------------------------------------------ spec
def infer(ref):
    base = ref.rsplit("@", 1)[0]
    g = re.search(r"-(PS|MS|GS)-", base)
    return (g.group(1) if g else None), ROLE.get(base.rsplit("-", 1)[-1])


def population():
    by_key, by_sha = {}, defaultdict(list)
    for it in jl(POPULATION):
        by_key[it["key"]] = it
        by_sha[it["sha256"]].append(it)
    return by_key, by_sha


def spec(plan, adir, priority=None, todo=None):
    rows = jl(plan)
    by_key, _ = population()
    open_units = None
    if todo:
        open_units = {(u["row"], u["ref"]) for u in json.loads(Path(todo).read_text())["open"]}
    items = []
    for r in rows:
        if priority is not None and r["priority"] != priority:
            continue
        for ref in r["refs"]:
            if open_units is not None and (r["sha256"], ref) not in open_units:
                continue
            p = by_key.get(ref)
            g, ro = infer(ref)
            items.append({"row": r["sha256"], "ref": ref, "mediaId": ref.rsplit("@", 1)[0], "text": r["text"],
                          "grade": (p or {}).get("grade") or g, "role": (p or {}).get("role") or ro,
                          "date": (p or {}).get("date"), "month": (p or {}).get("month"),
                          "reasons": r.get("reasons", []), "priority": r["priority"]})
    bad = [i["ref"] for i in items if not i["grade"]]
    if bad:
        raise SystemExit("no grade for %s" % bad)
    os.makedirs(adir, exist_ok=True)
    Path(adir, "spec.json").write_text(json.dumps({"items": items}, ensure_ascii=False, indent=1) + "\n",
                                       encoding="utf-8")
    print("units", len(items), "rows", len({i["row"] for i in items}))


# ------------------------------------------------------------------ QA inputs
def qa_items(adir):
    from teka_audio_qa.batch import expect_key
    sp = {(i["row"], i["ref"]): i for i in json.loads(Path(adir, "spec.json").read_text())["items"]}
    items, exps, refused = [], {}, []
    for g in jl(Path(adir, "renders.jsonl")):
        f = str(Path(adir, g["file"]))
        if file_sha(f) != g["sha256"]:
            refused.append(g["sha256"])
            continue
        first = sp[(g["items"][0]["row"], g["items"][0]["ref"])]
        k = expect_key(g["text"], g["grade"])
        if k in exps and exps[k]["markup"] != g["markup"]:
            raise SystemExit("same text+grade with two markups in one attempt (%s): split the attempt" % g["text"][:60])
        exps[k] = {"key": k, "text": g["text"], "grade": g["grade"], "markup": g["markup"]}
        items.append({"id": g["refs"][0], "refs": g["refs"], "sha256": g["sha256"], "file": f,
                      "canonicalText": g["text"], "grade": g["grade"], "track": "narration",
                      "month": first.get("month") or MONTHS.get((first.get("date") or "")[5:7]), "date": first.get("date"),
                      "role": first.get("role"), "assessmentClass": None, "priority": first.get("priority", 1),
                      "lessons": [], "activities": [], "source": "regen-09a1-a%d" % g["attempt"],
                      "replaces": [i["ref"] for i in g["items"]], "lingrefSuspected": []})
    if refused:
        raise SystemExit("sha256 mismatch on rendered files: %s" % refused)
    wjl(Path(adir, "items.jsonl"), items)
    wjl(Path(adir, "expect-in.jsonl"), exps.values())
    print("qa items", len(items), "texts", len(exps))


# ------------------------------------------------------------------ decision
def build_rec(path, sha, ev_item, plus_occ, pop_items, refused_original, name_forms):
    exists = Path(path).is_file()
    rr = None
    if refused_original:
        plus_cause = any(r.startswith("C.plus") for it in pop_items for r in it.get("reasons") or [])
        rr = {"refusalCause": "plus" if plus_cause else "other"}
    return {"integrity": {"exists": exists, "hashOk": exists and file_sha(path) == sha,
                          "durationS": duration(path) if exists else None},
            "human": {}, "items": pop_items, "kind": "regen_bound",
            "evidence": ({"status": ev_item["status"], "findings": ev_item["findings"]} if ev_item else None),
            "plus": plus_occ, "replacesRefused": rr, "regenFailedAllAttempts": False, "regenExhausted": False,
            "nameForms": name_forms, "reports": []}


def cleared(d):
    if d["state"] == "AUTO_ACCEPTED":
        return True
    return d["state"] == "HUMAN_REVIEW_REQUIRED" and all(r.startswith("critical:") or r in CLEAR_EXTRA
                                                         for r in d["reasons"])


def decide(adir, plan):
    rows = {r["sha256"]: r for r in jl(plan)}
    _, by_sha = population()
    nf = _name_forms()
    res = {o["sha256"]: o for o in json.load(open(Path(adir, "results.json"), encoding="utf-8"))["items"]}
    pp = Path(adir, "plus-policy", "plus-batch-decisions.jsonl")
    plus = {r["sha256"]: r["occurrences"] for r in jl(pp)} if pp.exists() else {}
    out = []
    for g in jl(Path(adir, "renders.jsonl")):
        for it, nref in zip(g["items"], g["refs"]):
            row = rows[it["row"]]
            e = res.get(g["sha256"])
            rec = build_rec(Path(adir, g["file"]), g["sha256"], e, plus.get(g["sha256"], []), by_sha.get(it["row"], []),
                            "human:refused" in row.get("reasons", []), nf)
            d = AA.decide(rec)
            out.append({"row": it["row"], "ref": it["ref"], "newRef": nref, "attempt": g["attempt"],
                        "sha256": g["sha256"], "file": str(Path(adir, g["file"])), "state": d["state"],
                        "reasons": d["reasons"], "critical": d["critical"], "notes": d["notes"],
                        "cleared": cleared(d), "qaStatus": e["status"] if e else None,
                        "criticalFinding": bool(e and any(f["severity"] == "critical" for f in e["findings"])),
                        "plusVerdicts": [o.get("verdict") for o in plus.get(g["sha256"], [])],
                        "originalReasons": row.get("reasons", []), "requestFixes": g.get("requestFixes", []),
                        "seedBase": g.get("seedBase"), "settings": g.get("settings")})
    wjl(Path(adir, "decisions.jsonl"), out)
    todo = [{"row": o["row"], "ref": o["ref"]} for o in out if not o["cleared"]]
    Path(adir, "todo-next.json").write_text(json.dumps({"open": todo}, indent=1) + "\n", encoding="utf-8")
    print("units", len(out), "cleared", sum(o["cleared"] for o in out), Counter(o["state"] for o in out))
    return out


# ------------------------------------------------------------------ final outputs
def finalize(rdir, plan, delete_failed=False):
    rdir = Path(rdir)
    rows = {r["sha256"]: r for r in jl(plan)}
    dec = []
    for a in sorted(rdir.glob("*/a[1-3]/decisions.jsonl")):
        dec += jl(a)
    by_unit = defaultdict(list)
    for d in dec:
        by_unit[(d["row"], d["ref"])].append(d)
    chosen_units = {}
    for u, ds in by_unit.items():
        ds.sort(key=lambda d: d["attempt"])
        c = next((d for d in ds if d["cleared"]), None)
        if c:
            chosen_units[u] = c
    state, media_add = {}, []
    by_row = defaultdict(list)
    for u in by_unit:
        by_row[u[0]].append(u)
    _, by_sha = population()
    for row, units in sorted(by_row.items()):
        r = rows[row]
        ds = [d for u in units for d in by_unit[u]]
        attempts = sorted({(d["attempt"], d["sha256"]) for d in ds})
        ok = all(u in chosen_units for u in units)
        last = max(d["attempt"] for d in ds)
        exhausted = (not ok) and last >= MAX_ATTEMPTS
        per_attempt = defaultdict(list)
        for d in ds:
            per_attempt[d["attempt"]].append(d["criticalFinding"])
        csh = sorted({chosen_units[u]["sha256"] for u in units if u in chosen_units})
        state[row] = {"sha256": row, "refs": r["refs"], "priority": r["priority"], "originalReasons": r.get("reasons"),
                      "attempts": [{"attempt": a, "sha256": s,
                                    "state": next(d["state"] for d in ds if d["attempt"] == a and d["sha256"] == s),
                                    "reasons": next(d["reasons"] for d in ds if d["attempt"] == a and d["sha256"] == s),
                                    "qaStatus": next(d["qaStatus"] for d in ds if d["attempt"] == a and d["sha256"] == s)}
                                   for a, s in attempts],
                      "attemptCount": last, "cleared": ok, "exhausted": exhausted,
                      "failedAllAttempts": bool(exhausted and all(any(v) for v in per_attempt.values())),
                      "chosenSha256": csh[0] if len(csh) == 1 and ok else None,
                      "chosenSha256s": csh, "inProgress": (not ok) and not exhausted}
        for u in units:
            c = chosen_units.get(u)
            if not c:
                continue
            p = next((x for x in by_sha.get(row, []) if x["key"] == u[1]), {})
            g, ro = infer(u[1])
            mid, v = c["newRef"].rsplit("@", 1)
            media_add.append({"ref": c["newRef"], "mediaId": mid, "version": int(v), "sha256": c["sha256"],
                              "file": c["file"], "replacesRef": u[1], "replacesSha256": row, "text": r["text"],
                              "grade": p.get("grade") or g, "role": p.get("role") or ro, "attempt": c["attempt"],
                              "state": c["state"], "reasons": c["reasons"]})
    # units the planner refused (e.g. a human recording slot): never rendered, so never regenerable by synthesis;
    # recorded as exhausted with zero attempts so the policy routes them to a person (regen:exhausted)
    for pj in sorted(rdir.glob("*/a1/plan.json")):
        for e in json.loads(pj.read_text(encoding="utf-8")).get("errors", []):
            sp = {i["ref"]: i["row"] for i in json.loads((pj.parent / "spec.json").read_text())["items"]}
            row = sp.get(e["ref"])
            if row is None or (row in state and state[row]["cleared"]):
                continue
            s = state.setdefault(row, {"sha256": row, "refs": rows[row]["refs"], "priority": rows[row]["priority"],
                                       "originalReasons": rows[row].get("reasons"), "attempts": [], "attemptCount": 0,
                                       "cleared": False, "exhausted": True, "failedAllAttempts": False,
                                       "chosenSha256": None, "chosenSha256s": [], "inProgress": False})
            s["exhausted"], s["inProgress"], s["chosenSha256"] = True, False, None
            s.setdefault("notRegenerable", []).append({"ref": e["ref"], "why": e["error"]})
    wjl(rdir / "media-add.jsonl", media_add)
    wjl(rdir / "regen-state.jsonl", state.values())
    # acceptance_state_09a1.py --regen reads ONE JSON object keyed by original sha256 (rstate.get(sha)["exhausted"])
    (rdir / "regen-state.json").write_text(json.dumps(state, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    # merged QA results (every new file of every attempt) and « plus » decisions
    items, plus, totals_src = [], [], []
    base = None
    for a in sorted(rdir.glob("*/a[1-3]/results.json")):
        d = json.load(open(a, encoding="utf-8"))
        base = base or d
        items += d["items"]
        totals_src.append(str(a))
        pp = a.parent / "plus-policy" / "plus-batch-decisions.jsonl"
        if pp.exists():
            plus += jl(pp)
    if base:
        tot = Counter(o["status"] for o in items)
        merged = dict(base, items=items, totals={"analysed": len(items), **{k: tot[k] for k in (
            "AUTO_PASS", "AUTO_FAIL", "HUMAN_REVIEW_REQUIRED", "UNVERIFIED")}, "correctedCandidates": 0,
            "notAnalysed": 0}, sources=totals_src)
        (rdir / "results.json").write_text(json.dumps(merged, ensure_ascii=False) + "\n", encoding="utf-8")
    wjl(rdir / "plus-decisions.jsonl", plus)
    keep = {m["sha256"] for m in media_add}
    deleted = []
    if delete_failed:
        for d in dec:
            p = Path(d["file"])
            if d["sha256"] in keep:
                continue
            for q in (p, p.parent.parent / "store" / "audio" / p.name):
                if q.is_file():
                    q.unlink()
                    deleted.append({"sha256": d["sha256"], "file": str(q)})
        if deleted:
            with open(rdir / "deleted-failed-wavs.jsonl", "a", encoding="utf-8") as f:
                for x in {x["sha256"]: x for x in deleted}.values():
                    f.write(json.dumps(x) + "\n")
    print("rows", len(state), "cleared", sum(s["cleared"] for s in state.values()),
          "exhausted", sum(s["exhausted"] for s in state.values()),
          "failedAll", sum(s["failedAllAttempts"] for s in state.values()), "media-add", len(media_add),
          "deletedWavs", len({x["sha256"] for x in deleted}))
    return state, media_add


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[0] == "known":
        known(a[1], a[2:])
    elif a[0] == "spec":
        spec(a[1], a[2], int(a[a.index("--priority") + 1]) if "--priority" in a else None,
             a[a.index("--todo") + 1] if "--todo" in a else None)
    elif a[0] == "qa-items":
        qa_items(a[1])
    elif a[0] == "decide":
        decide(a[1], a[2])
    elif a[0] == "finalize":
        finalize(a[1], a[2], "--delete-failed" in a)
    else:
        raise SystemExit(__doc__)
