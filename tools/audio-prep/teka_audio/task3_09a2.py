"""Phase 09-A.2 audio TASK 3 (owner directive « final owner acceptance », 2026-12-11), container side.

    run-module.sh <OUT> teka_audio.task3_09a2 rerender --records /out/rerender-in.jsonl --out /out
    run-module.sh <OUT> teka_audio.task3_09a2 plan     --spec /out/spec.json --attempt K --out /out
    run-module.sh <OUT> teka_audio.task3_09a2 render   --plan /out/plan.json --known /out/known-refs.txt --out /out

rerender: re-synthesizes EXACTLY a recorded 09-A.1 attempt (teka_audio.regen_09a1 render record: markup, grade, plan
key, attempt variation, recorded seedBase) and reports whether the bytes equal the recorded sha256. Same rules and voice
(teka_audio unchanged since the 09-A.1 pin), no version is allocated here (identical bytes keep their recorded version).

plan/render: targeted correction attempts. Each spec item carries explicit, documented corrections (all through the
existing markup pipeline; same narrator siwis-07b-poc; no threshold involved):
  corrections.ipa          [{surface, ipa, why}]  {ipa:…|word} with a variant the lingref expectation accepts
  corrections.pauseAfter   [{surface, ms, why}]  explicit short pause after a word (counted number, forbidden liaison)
  corrections.pauseBefore  [{surface, ms, why}]  explicit short pause before a word
  variation                {seedOffset, lengthScaleFactor}  lengthScaleFactor within [0.94, 1.08] (08 standard bounds)
The current-rule request fix of 09-A.1 is kept, and completed: when an {ipa:} override does not remove a forbidden
liaison (the planner appends the liaison consonant after the forced word, e.g. « l’ananas‿z‿est »), a short explicit
pause after the word is added and the request is checked again.
"""
import argparse
import copy
from hashlib import sha256
import json
import re
from pathlib import Path

from .regen_09a1 import VARIATIONS, apply_ipa, request_fixes, variation_profile
from .selective import assert_new_file, plus_guard_violations, plus_records, request_key
from .store import StoreError

LENGTH_BOUNDS = (0.94, 1.08)
LIAISON_PAUSE_MS = 80
VOWELS = set("aeiouyɛɔøœəɑ") | {"ɑ̃", "ɔ̃", "ɛ̃", "œ̃"}


def apply_pause(mk, surface, ms, where="after", every=False, occurrence=None):
    """Explicit {pause:ms} before/after the ONE untagged occurrence of `surface` (or of its {ipa:…|surface} tag);
    every=True: at EVERY occurrence; occurrence=k: only the k-th (0-based) occurrence (09-A.2 TASK 4: a counted number
    word that occurs more than once)."""
    parts = re.split(r"(\{[^{}]*\})", mk)
    hits = []
    pat = re.compile(r"(?<![\w’'-])%s(?![\w’'-])" % re.escape(surface))
    for i, p in enumerate(parts):
        if p.startswith("{"):
            if p.startswith("{ipa:") and p[:-1].split("|", 1)[-1] == surface:
                hits.append((i, None))
            continue
        for m in pat.finditer(p):
            hits.append((i, m))
    if occurrence is not None:
        if occurrence >= len(hits):
            return mk, False
        hits = [hits[occurrence]]
    elif not hits or (len(hits) != 1 and not every):
        return mk, False
    tag = "{pause:%d}" % int(ms)
    for i, m in reversed(hits):          # right to left: earlier offsets in the same part stay valid
        if m is None:
            parts[i] = (parts[i] + tag) if where == "after" else (tag + parts[i])
        else:
            a, b = m.start(), m.end()
            parts[i] = parts[i][:b] + tag + parts[i][b:] if where == "after" else parts[i][:a] + tag + parts[i][a:]
    return "".join(parts), True


def apply_ipa_every(mk, surface, ipa, occurrence=None):
    """{ipa:…|surface} on EVERY untagged occurrence of `surface`, or only the k-th one (counted number words)."""
    parts = re.split(r"(\{[^{}]*\})", mk)
    pat = re.compile(r"(?<![\w’'-])%s(?![\w’'-])" % re.escape(surface))
    hits = [(i, m) for i, p in enumerate(parts) if not p.startswith("{") for m in pat.finditer(p)]
    if occurrence is not None:
        hits = hits[occurrence:occurrence + 1]
    for i, m in reversed(hits):
        parts[i] = parts[i][:m.start()] + "{ipa:%s|%s}" % (ipa, surface) + parts[i][m.end():]
    return "".join(parts), bool(hits)


def stressed(ipa):
    """espeak-style primary stress before the last vowel (French final stress), if absent."""
    if "ˈ" in ipa:
        return ipa
    idx = [k for k, c in enumerate(ipa) if c in VOWELS]
    if not idx:
        return ipa
    k = idx[-1]
    while k > 0 and ipa[k - 1] in VOWELS:   # vowel sequence: stress its start
        k -= 1
    return ipa[:k] + "ˈ" + ipa[k:]


def profile_for(prof, variation, extra_seed=0):
    f = float(variation.get("lengthScaleFactor", 1.0))
    if not (LENGTH_BOUNDS[0] <= f <= LENGTH_BOUNDS[1]):
        raise ValueError("length-scale factor %s outside the 08 standard bounds %s" % (f, LENGTH_BOUNDS))
    p = copy.deepcopy(prof)
    p["seedBase"] = prof["seedBase"] + int(variation.get("seedOffset", 0)) + extra_seed
    if f != 1.0:
        p["lengthScale"] = {k: round(x * f, 4) for k, x in prof["lengthScale"].items()}
    return p


def fix_request(text, grade, mk, planner):
    """09-A.1 request fix + liaison-pause completion. -> (markup, fixes, skipped)."""
    fixes, skipped = [], []
    for fx in request_fixes(text, grade, mk, planner):
        mk2, ok = apply_ipa(mk, fx["surface"], fx["ipa"])
        if ok:
            mk = mk2
            fixes.append(dict(fx, correction="ipa"))
        else:
            skipped.append(fx)
    for fx in request_fixes(text, grade, mk, planner):   # still wrong after the override (planner-added liaison)
        if "LIAISON-FORBIDDEN" in (fx.get("rule") or "") or (fx.get("requested") or "").endswith(("z", "t", "n")):
            mk2, ok = apply_pause(mk, fx["surface"], LIAISON_PAUSE_MS, "after")
            if ok:
                mk = mk2
                fixes.append(dict(fx, correction="pauseAfter %d ms (forbidden liaison kept by the planner)" % LIAISON_PAUSE_MS))
                continue
        skipped.append(dict(fx, why="still wrong after override"))
    return mk, fixes, skipped


def make_plan(spec_path, out, attempt, ev="/ev", content="/content/v2"):
    from .lingref.corpus import markup_overrides
    from .markup import auto_markup, strip, versions
    from .plan import Planner
    from .profiles import load_profile, make_provider
    spec = json.loads(Path(spec_path).read_text(encoding="utf-8"))
    prof = load_profile("siwis-07b-poc")
    pl = Planner(make_provider(prof), antihiss_ply=True)
    over, _s, _c = markup_overrides(content, ev)
    groups, rows, errors = {}, [], []
    for it in spec["items"]:
        mk = over.get(it["mediaId"], (None,))[0]
        origin = "reviewed markup" if mk is not None and strip(mk) == it["text"] else "auto markup"
        if origin == "auto markup":
            mk = auto_markup(it["text"])
        mk, fixes, skipped = fix_request(it["text"], it["grade"], mk, pl)
        corr = it.get("corrections") or {}
        applied, refused = [], []
        for c in corr.get("ipa", []):
            mk2, ok = apply_ipa_every(mk, c["surface"], c["ipa"], c.get("occurrence")) \
                if (c.get("every") or c.get("occurrence") is not None) else apply_ipa(mk, c["surface"], c["ipa"])
            (applied if ok else refused).append(dict(c, kind="ipa"))
            mk = mk2 if ok else mk
        for where in ("Before", "After"):
            for c in corr.get("pause" + where, []):
                mk2, ok = apply_pause(mk, c["surface"], c["ms"], where.lower(), c.get("every", False),
                                      c.get("occurrence"))
                (applied if ok else refused).append(dict(c, kind="pause" + where))
                mk = mk2 if ok else mk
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
        var = it.get("variation") or {"seedOffset": 0, "lengthScaleFactor": 1.0}
        key = request_key(plan, profile_for(prof, var))
        g = groups.setdefault(key, {"key": key, "planSha256": plan["planSha256"], "grade": it["grade"], "markup": mk,
                                    "text": it["text"], "items": [], "attempt": attempt, "variation": var,
                                    "requestFixes": fixes, "requestFixesSkipped": skipped, "markupOrigin": origin,
                                    "corrections": applied, "correctionsRefused": refused,
                                    "requestedPhonemes": [s["phonemes"] for s in plan["segments"] if s["type"] == "speech"]})
        g["items"].append({"row": it["row"], "ref": it["ref"], "mediaId": it["mediaId"], "role": it.get("role")})
        rows.append({"row": it["row"], "ref": it["ref"], "group": key})
    doc = {"schema": "teka-v2-task3-09a2-plan/1", "attempt": attempt, "versions": versions(), "profile": "siwis-07b-poc",
           "antihissPly": True, "items": rows, "groups": list(groups.values()), "errors": errors}
    Path(out).mkdir(parents=True, exist_ok=True)
    (Path(out) / "plan.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return doc


def _registry(out, known, ev):
    from .versions import VersionRegistry, load_legacy, split_ref
    reg = VersionRegistry(Path(out) / "versions.jsonl")
    load_legacy(reg, ev)
    for k in known:
        for line in Path(k).read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and "@" in line:
                try:
                    mid, v = split_ref(line)
                except ValueError:
                    continue
                reg.max_v[mid] = max(reg.max_v[mid], v)
    return reg


def render_plan(plan_path, out, known, ev="/ev"):
    from .plan import Planner
    from .profiles import load_profile, make_provider
    from .render import check_provenance, render
    from .store import AppendOnlyStore
    out = Path(out)
    (out / "audio").mkdir(parents=True, exist_ok=True)
    doc = json.loads(Path(plan_path).read_text(encoding="utf-8"))
    attempt = doc["attempt"]
    prof = load_profile("siwis-07b-poc")
    prov = make_provider(prof)
    prov.enable_alignments()
    pl = Planner(prov, antihiss_ply=True)
    store = AppendOnlyStore(out / "store")
    reg = _registry(out, known, ev)
    ck = out / "renders.jsonl"
    done = {json.loads(l)["key"] for l in ck.read_text(encoding="utf-8").splitlines() if l.strip()} if ck.exists() else set()
    n = 0
    for g in doc["groups"]:
        if g["key"] in done:
            continue
        plan = pl.build_markup(g["items"][0]["ref"], g["markup"], g["grade"], {"mediaRef": g["items"][0]["ref"]})
        if plan["planSha256"] != g["planSha256"]:
            raise RuntimeError("plan drift for %s" % g["key"])
        extra, collisions = 0, []
        while True:
            p = profile_for(prof, g["variation"], extra)
            data, pv = render(plan, prov, p, g["items"][0]["ref"], "task3-09a2-a%d" % attempt)
            sha = sha256(data).hexdigest()
            try:
                assert_new_file(sha, ev)
                break
            except StoreError as e:
                collisions.append({"seedBase": p["seedBase"], "sha256": sha, "why": str(e)[:200]})
                if len(collisions) >= 3:
                    raise
                extra += 7
        problems = check_provenance(pv, data)
        if problems:
            raise RuntimeError("provenance incomplete for %s: %s" % (g["key"], problems))
        store.put(data, pv)
        (out / "audio" / (sha + ".wav")).write_bytes(data)
        occ, oproblems = plus_records(plan, pv, data, prov, g["text"])
        refs = [reg.allocate(i["mediaId"], sha, "p09a2 task3 attempt %d (replaces %s)" % (attempt, i["ref"]))
                for i in g["items"]]
        rec = dict({k: g[k] for k in ("key", "attempt", "grade", "text", "markup", "markupOrigin", "requestFixes",
                                      "requestFixesSkipped", "corrections", "correctionsRefused", "variation",
                                      "planSha256", "items")},
                   sha256=sha, file="audio/%s.wav" % sha, refs=refs, historicalCollision=collisions,
                   seed=pv["settings"]["seed"], seedBase=p["seedBase"],
                   settings={k: pv["settings"][k] for k in ("lengthScale", "noiseScale", "noiseWScale")},
                   durationMs=pv["output"].get("durationMs"), rulesVersions=doc["versions"],
                   requestedPhonemes=[s["phonemes"] for s in plan["segments"] if s["type"] == "speech"],
                   plusOccurrencesRequested=occ, plusProblems=oproblems,
                   status="candidate, not approved, not published")
        with open(ck, "a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        n += 1
        print("rendered t3-a%d %s %s" % (attempt, refs[0], sha[:12]), flush=True)
    return n


def rerender(records_path, out, ev="/ev"):
    """Exact re-synthesis of recorded 09-A.1 attempts; writes rerender.jsonl {recordedSha256, sha256, equal, ...}."""
    from .markup import versions
    from .plan import Planner
    from .profiles import load_profile, make_provider
    from .render import check_provenance, render
    from .store import AppendOnlyStore
    out = Path(out)
    (out / "audio").mkdir(parents=True, exist_ok=True)
    prof = load_profile("siwis-07b-poc")
    prov = make_provider(prof)
    prov.enable_alignments()
    pl = Planner(prov, antihiss_ply=True)
    store = AppendOnlyStore(out / "store")
    ck = out / "rerender.jsonl"
    done = {json.loads(l)["recordedSha256"] for l in ck.read_text(encoding="utf-8").splitlines() if l.strip()} \
        if ck.exists() else set()
    n = 0
    for line in Path(records_path).read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        g = json.loads(line)
        if g["sha256"] in done:
            continue
        a = g["attempt"]
        plan = pl.build_markup(g["items"][0]["ref"], g["markup"], g["grade"], {"mediaRef": g["items"][0]["ref"]})
        drift = plan["planSha256"] != g["planSha256"]
        extra = g["seedBase"] - prof["seedBase"] - VARIATIONS[a]["seedOffset"]
        p = variation_profile(prof, a, extra)
        data, pv = render(plan, prov, p, g["items"][0]["ref"], "regen-09a1-a%d" % a)
        sha = sha256(data).hexdigest()
        problems = check_provenance(pv, data)
        store.put(data, pv)
        (out / "audio" / (sha + ".wav")).write_bytes(data)
        rec = {"recordedSha256": g["sha256"], "sha256": sha, "equal": sha == g["sha256"], "planDrift": drift,
               "file": "audio/%s.wav" % sha, "attempt": a, "seedBase": p["seedBase"], "markup": g["markup"],
               "grade": g["grade"], "text": g["text"], "items": g["items"], "recordedRefs": g["refs"],
               "provenanceProblems": problems, "rulesVersions": versions(),
               "settings": {k: pv["settings"][k] for k in ("lengthScale", "noiseScale", "noiseWScale")}}
        with open(ck, "a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        n += 1
        print("rerender %s %s" % (g["sha256"][:12], "EQUAL" if rec["equal"] else "DIFFERENT " + sha[:12]), flush=True)
    return n


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["plan", "render", "rerender"])
    ap.add_argument("--spec")
    ap.add_argument("--plan")
    ap.add_argument("--records")
    ap.add_argument("--attempt", type=int)
    ap.add_argument("--known", action="append", default=[])
    ap.add_argument("--out", default="/out")
    a = ap.parse_args(argv)
    if a.cmd == "plan":
        d = make_plan(a.spec, a.out, a.attempt)
        print("items %d groups %d errors %d fixes %d corrections %d refused %d" % (
            len(d["items"]), len(d["groups"]), len(d["errors"]), sum(len(g["requestFixes"]) for g in d["groups"]),
            sum(len(g["corrections"]) for g in d["groups"]), sum(len(g["correctionsRefused"]) for g in d["groups"])))
    elif a.cmd == "render":
        print("rendered", render_plan(a.plan, a.out, a.known))
    else:
        print("rerendered", rerender(a.records, a.out))


if __name__ == "__main__":
    main()
