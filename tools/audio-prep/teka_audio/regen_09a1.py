"""Phase 09-A.1 bounded regeneration (owner directive 2026-12-11 §5/§7): REGENERATION_REQUIRED files -> NEW versions.

    run-module.sh <OUT> teka_audio.regen_09a1 plan   --spec /out/spec.json --attempt K --out /out/aK
    run-module.sh <OUT> teka_audio.regen_09a1 render --plan /out/aK/plan.json --known /out/known-refs.txt --out /out/aK

Spec (host, scripts/regen_09a1.py): {"items": [{"row": <original sha256>, "ref": "<id@v>", "mediaId", "text", "grade",
"role", "reasons": [...]}]}.

Attempt K (at most 3; every attempt is a NEW id@version per media id, never an overwrite):
  * request = the CURRENT rules (teka_audio at this commit: synthesis rules + « plus » context rule through the planner
    with antihiss_ply=True as in 08.2, approved NAME-REF references) on the reviewed markup (lingref.corpus
    markup_overrides) or auto markup;
  * request fix: a word whose current request lingref marks request_ok False (the request itself is wrong) gets lingref's
    first expected variant as an {ipa:…|word} override (as the Phase 08 correction loop); an ambiguous word (several
    untagged occurrences) is not overridden and is recorded;
  * synthesis variation (documented, voice profile siwis-07b-poc, 08 standard): K=1 base; K=2 seedBase+101;
    K=3 seedBase+202 and lengthScale x1.06. If the bytes already exist in a historical store (an identical request
    re-rendered with the same seed), the seed is moved by +7 (recorded `historicalCollision`), never reused;
  * identical requests are grouped (request key incl. the variation): one render per group, each media id of the group
    gets its own new version for those bytes.
Outputs: <out>/plan.json, <out>/renders.jsonl (one line per group), <out>/versions.jsonl (allocations), <out>/audio/,
<out>/store/ (append-only store with provenance). Nothing is bound, approved or published here.
"""
import argparse
import copy
from hashlib import sha256
import json
import re
from pathlib import Path

from .selective import assert_new_file, plus_guard_violations, plus_records, request_key
from .store import StoreError

VARIATIONS = {1: {"seedOffset": 0, "lengthScaleFactor": 1.0},
              2: {"seedOffset": 101, "lengthScaleFactor": 1.0},
              3: {"seedOffset": 202, "lengthScaleFactor": 1.06}}
COLLISION_SEED_STEP = 7
MARKS = "ˈˌː-"


def apply_ipa(mk, surface, ipa):
    """Force `ipa` on the ONE untagged occurrence of `surface` (ambiguous -> not applied). Same as Phase 08
    scripts/render_corrections.apply_ipa."""
    parts = re.split(r"(\{[^{}]*\})", mk)
    pat = re.compile(r"(?<![\w’'-])%s(?![\w’'-])" % re.escape(surface))
    hits = [(i, m) for i, p in enumerate(parts) if not p.startswith("{") for m in pat.finditer(p)]
    if len(hits) != 1:
        return mk, False
    i, m = hits[0]
    parts[i] = parts[i][:m.start()] + "{ipa:%s|%s}" % (ipa, surface) + parts[i][m.end():]
    return "".join(parts), True


def variation_profile(prof, attempt, extra_seed=0):
    v = VARIATIONS[attempt]
    p = copy.deepcopy(prof)
    p["seedBase"] = prof["seedBase"] + v["seedOffset"] + extra_seed
    if v["lengthScaleFactor"] != 1.0:
        p["lengthScale"] = {k: round(x * v["lengthScaleFactor"], 4) for k, x in prof["lengthScale"].items()}
    return p


def request_fixes(text, grade, mk, planner):
    """lingref on the CURRENT request: words with request_ok False -> {surface, ipa (first expected variant), rule}."""
    from . import lingref
    ref = lingref.expect(text, grade, {"planner": planner, "markup": mk})
    out = []
    for w in ref["words"]:
        if w.get("request_ok") is False and not w.get("slot"):
            vs = w.get("variants") or []
            if vs:
                out.append({"surface": w.get("surface"), "wordIndex": w.get("index"), "ipa": "".join(vs[0]),
                            "requested": "".join(w.get("requested") or []),
                            "rule": ",".join(w.get("rule_hits") or []) or None})
    return out


def make_plan(spec_path, out, attempt, ev="/ev", content="/content/v2"):
    from .lingref.corpus import markup_overrides
    from .markup import auto_markup, strip, versions
    from .plan import Planner
    from .profiles import load_profile, make_provider
    if attempt not in VARIATIONS:
        raise ValueError("at most 3 attempts")
    spec = json.loads(Path(spec_path).read_text(encoding="utf-8"))
    prof = load_profile("siwis-07b-poc")
    pv = variation_profile(prof, attempt)
    pl = Planner(make_provider(prof), antihiss_ply=True)
    over, _s, _c = markup_overrides(content, ev)
    groups, rows, errors = {}, [], []
    for it in spec["items"]:
        mk = over.get(it["mediaId"], (None,))[0]
        origin = "reviewed markup" if mk is not None and strip(mk) == it["text"] else "auto markup"
        if origin == "auto markup":
            mk = auto_markup(it["text"])
        fixes, skipped = [], []
        for fx in request_fixes(it["text"], it["grade"], mk, pl):
            mk2, ok = apply_ipa(mk, fx["surface"], fx["ipa"])
            if ok:
                mk = mk2
                fixes.append(fx)
            else:
                skipped.append(fx)
        if strip(mk) != it["text"]:
            errors.append({"ref": it["ref"], "error": "markup does not strip to the text"})
            continue
        plan = pl.build_markup(it["ref"], mk, it["grade"], {"mediaRef": it["ref"]})
        if plan["needsRecording"]:
            errors.append({"ref": it["ref"], "error": "needs a recording slot (human track)"})
            continue
        bad = plus_guard_violations(plan, it["text"])
        if bad:
            errors.append({"ref": it["ref"], "error": "plus guard: %s" % bad})
            continue
        key = request_key(plan, pv)
        g = groups.setdefault(key, {"key": key, "planSha256": plan["planSha256"], "grade": it["grade"], "markup": mk,
                                    "text": it["text"], "items": [], "attempt": attempt,
                                    "variation": VARIATIONS[attempt], "requestFixes": fixes,
                                    "requestFixesSkipped": skipped, "markupOrigin": origin,
                                    "requestedPhonemes": [s["phonemes"] for s in plan["segments"] if s["type"] == "speech"]})
        g["items"].append({"row": it["row"], "ref": it["ref"], "mediaId": it["mediaId"], "role": it.get("role")})
        rows.append({"row": it["row"], "ref": it["ref"], "group": key})
    doc = {"schema": "teka-v2-regen-09a1-plan/1", "attempt": attempt, "versions": versions(),
           "profile": "siwis-07b-poc", "variation": VARIATIONS[attempt], "antihissPly": True,
           "items": rows, "groups": list(groups.values()), "errors": errors}
    Path(out).mkdir(parents=True, exist_ok=True)
    (Path(out) / "plan.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return doc


def render_plan(plan_path, out, known, ev="/ev"):
    from .plan import Planner
    from .profiles import load_profile, make_provider
    from .render import check_provenance, render
    from .store import AppendOnlyStore
    from .versions import VersionRegistry, load_legacy, split_ref
    out = Path(out)
    (out / "audio").mkdir(parents=True, exist_ok=True)
    doc = json.loads(Path(plan_path).read_text(encoding="utf-8"))
    attempt = doc["attempt"]
    prof = load_profile("siwis-07b-poc")
    prov = make_provider(prof)
    prov.enable_alignments()
    pl = Planner(prov, antihiss_ply=True)
    store = AppendOnlyStore(out / "store")
    reg = VersionRegistry(out / "versions.jsonl")
    load_legacy(reg, ev)
    for k in known:  # every id@version seen anywhere (evidence, content, docs, earlier attempts): never reused
        for line in Path(k).read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and "@" in line:
                try:
                    mid, v = split_ref(line)
                except ValueError:
                    continue
                reg.max_v[mid] = max(reg.max_v[mid], v)
    ck = out / "renders.jsonl"
    done = set()
    if ck.exists():
        done = {json.loads(l)["key"] for l in ck.read_text(encoding="utf-8").splitlines() if l.strip()}
    n = 0
    for g in doc["groups"]:
        if g["key"] in done:
            continue
        plan = pl.build_markup(g["items"][0]["ref"], g["markup"], g["grade"], {"mediaRef": g["items"][0]["ref"]})
        if plan["planSha256"] != g["planSha256"]:
            raise RuntimeError("plan drift for %s" % g["key"])
        extra, collisions = 0, []
        while True:
            p = variation_profile(prof, attempt, extra)
            data, pv = render(plan, prov, p, g["items"][0]["ref"], "regen-09a1-a%d" % attempt)
            sha = sha256(data).hexdigest()
            try:
                assert_new_file(sha, ev)
                break
            except StoreError as e:
                collisions.append({"seedBase": p["seedBase"], "sha256": sha, "why": str(e)[:200]})
                if len(collisions) >= 3:
                    raise
                extra += COLLISION_SEED_STEP
        problems = check_provenance(pv, data)
        if problems:
            raise RuntimeError("provenance incomplete for %s: %s" % (g["key"], problems))
        store.put(data, pv)
        (out / "audio" / (sha + ".wav")).write_bytes(data)
        occ, oproblems = plus_records(plan, pv, data, prov, g["text"])
        refs = [reg.allocate(i["mediaId"], sha, "p09a1 regen attempt %d (replaces %s)" % (attempt, i["ref"]))
                for i in g["items"]]
        rec = {"key": g["key"], "attempt": attempt, "sha256": sha, "file": "audio/%s.wav" % sha,
               "items": g["items"], "refs": refs, "grade": g["grade"], "text": g["text"], "markup": g["markup"],
               "markupOrigin": g["markupOrigin"], "requestFixes": g["requestFixes"],
               "requestFixesSkipped": g["requestFixesSkipped"], "planSha256": plan["planSha256"],
               "variation": g["variation"], "historicalCollision": collisions,
               "seed": pv["settings"]["seed"], "seedBase": p["seedBase"],
               "settings": {k: pv["settings"][k] for k in ("lengthScale", "noiseScale", "noiseWScale")},
               "durationMs": pv["output"].get("durationMs"), "rulesVersions": doc["versions"],
               "requestedPhonemes": [s["phonemes"] for s in plan["segments"] if s["type"] == "speech"],
               "plusOccurrencesRequested": occ, "plusProblems": oproblems,
               "status": "candidate, not approved, not published"}
        with open(ck, "a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        n += 1
        print("rendered a%d %s %s" % (attempt, refs[0], sha[:12]), flush=True)
    return n


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["plan", "render"])
    ap.add_argument("--spec")
    ap.add_argument("--plan")
    ap.add_argument("--attempt", type=int)
    ap.add_argument("--known", action="append", default=[])
    ap.add_argument("--out", default="/out")
    a = ap.parse_args(argv)
    if a.cmd == "plan":
        d = make_plan(a.spec, a.out, a.attempt)
        print("items %d groups %d errors %d fixes %d" % (len(d["items"]), len(d["groups"]), len(d["errors"]),
                                                       sum(len(g["requestFixes"]) for g in d["groups"])))
    else:
        print("rendered", render_plan(a.plan, a.out, a.known))


if __name__ == "__main__":
    main()
