"""Selective correction (Phase 08.2): regenerate ONLY the items a corrected rule affects, as NEW versions.

    run-module.sh <OUT> teka_audio.selective plan   [--only-owner]      # dry run: no audio, writes the plan
    run-module.sh <OUT> teka_audio.selective render --plan <OUT>/selective-plan.json [--max N]   # GATED (see below)

Gate: `render` is run only after the verifier stream's calibration shows that « plus » control works (coordinated by
the Phase 08.2 coordinator). The plan step is safe at any time (no audio, no store write).

Plan
  * source recordings = the 4,726 items of the Phase 08 batch (stored file + sha256 per item);
  * an item is AFFECTED when, for a word governed by a rule corrected in p082.1 (CORRECTED_RULES), the phonemes the
    stored recording requested (library: espeak-ng default in context, i.e. the plan's `espeak` field; no TEKA rule
    was applied by the month tools) differ from the p082.1 request, or when the owner asked to regenerate it;
  * an item the owner ACCEPTED (that exact file) is never regenerated automatically: it is listed for an owner question
    when its request differs from the policy (acceptance is of the file, not of a pronunciation);
  * identical synthesis requests (same plan segments, grade settings, voice, seed base) are grouped: one render serves
    every item of the group (content-addressed cache key);
  * every render gets a NEW id@version from the version registry (teka_audio.versions): above every version ever seen,
    one per attempt; originals, hashes, decisions and history are never touched.
Render
  * NEW append-only store; a file whose sha256 already exists in a historical store is refused (assert_new_file);
  * resumable: checkpoint JSONL, one line per finished render; a rerun skips finished keys;
  * attempts ≤ 2 (attempt 2 = documented variation: seed +101, length ×1.06, as in Phase 08), only when an evaluator
    marks attempt 1 as failed; everything else is escalated to the verifier and to human listening.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path

from .store import StoreError

CORRECTED_RULES = {"PLUS-DAVANTAGE-V", "PLUS-LOCUTION-VAR", "PLUS-LE-DE", "PLUS-DE-QUANTITY", "PLUS-QUE", "PLUS-PAUSE",
                   "PLUS-NEG", "PLUS-NON-NI", "PLUS-ADD", "PLUS-PAS-COMPARATIVE", "PLUS-V", "PLUS-C", "PLUS-OU-MOINS",
                   "PLUS-PROPER-NOUN", "T-INVERSION", "HOMOGRAPH-TOUS", "HOMOGRAPH-SENS", "HOMOGRAPH-EST",
                   "HOMOGRAPH-FILS", "LIAISON-BEFORE-ET", "LIAISON-FORBIDDEN-SCOPED", "LEX-WORD"}
HISTORICAL_STORES = ["/ev/phase08/audioqa/corrections/store", "/ev/phase08/audioqa/liaison-forbidden/store",
                     "/ev/phase07d/audio/store", "/ev/phase07c/audio/store", "/ev/phase07b1/audio/store",
                     "/ev/phase07b-audio/store"]
MARKS = "ˈˌː-"


def base(ph):
    return "".join(c for c in (ph or "") if c not in MARKS and c not in ".,;:!?")


def assert_new_file(sha, roots):
    """Refuse a render whose bytes would land on a name that a historical (immutable) store already holds."""
    for r in roots:
        for sub in ("audio", ""):
            p = Path(r) / sub / (sha + ".wav") if sub else Path(r) / (sha + ".wav")
            if p.exists():
                raise StoreError("%s already exists in historical store %s: never overwritten, never reused as new" % (sha, r))
    return True


def request_key(plan, profile, preset=None):
    body = {"segments": [{k: s.get(k) for k in ("type", "phonemes", "ms", "soundId")} for s in plan["segments"]],
            "grade": plan["grade"], "lead": plan["lead_ms"], "tail": plan["tail_ms"], "voice": profile["voice"],
            "modelSha256": profile["modelSha256"], "lengthScale": profile["lengthScale"][plan["grade"]],
            "noise": [profile["noiseScale"], profile["noiseWScale"]], "seedBase": profile["seedBase"],
            "preset": preset}
    return sha256(json.dumps(body, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def changed_words(plan):
    out = []
    for s in plan["segments"]:
        if s["type"] != "speech":
            continue
        for w in s["words"]:
            if w.get("rule") in CORRECTED_RULES and base(w["final"]) != base(w["espeak"]):
                out.append({"word": w["display"], "rule": w["rule"], "libraryRequest": w["espeak"],
                            "p082Request": w["final"], "offset": w.get("offset")})
    return out


def make_plan(out, ev="/ev", content="/content/v2", only_owner=False):
    from .lingref.corpus import markup_overrides
    from .markup import auto_markup, strip, versions
    from .plan import Planner
    from .profiles import load_profile, make_provider
    from .versions import VersionRegistry, load_legacy
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    items = json.loads((Path(ev) / "phase08/audioqa/batch/results.json").read_text(encoding="utf-8"))["items"]
    stm = json.loads((Path(__file__).resolve().parent.parent / "config/plus-owner-statements.json").read_text(encoding="utf-8"))
    regen = {s["itemId"] for s in stm["statements"] if s["decision"] == "a_regenerer"} | \
            {o["itemId"] for o in stm["otherDecisions"] if o["decision"] == "a_regenerer"}
    accepted_orig = {s["itemId"] for s in stm["acceptedFilesWithPlus"] + stm["otherDecisions"]
                     if s["decision"] == "accepter" and s["where"].endswith(":original")}
    refused_orig = {o["itemId"] for o in stm["otherDecisions"] if o["decision"] == "refuser" and o["where"].endswith(":original")}
    prof = load_profile("siwis-07b-poc")
    pl = Planner(make_provider(prof))
    over, set07d, cands = markup_overrides(content, ev)
    reg = load_legacy(VersionRegistry(), ev)   # in-memory: a dry run never persists an allocation
    cand = {}
    for sub in ("corrections", "liaison-forbidden"):
        f = Path(ev) / "phase08/audioqa" / sub / "renders.jsonl"
        if f.exists():
            for l in f.read_text(encoding="utf-8").splitlines():
                if l.strip():
                    x = json.loads(l)
                    cand.setdefault(x["ref"], set()).update(x.get("reason") or [])
    rows, groups, errors, questions, covered = [], {}, [], [], []
    for it in items:
        mid = it["id"].split("@")[0]
        mk = over.get(mid, (None,))[0]
        if mk is None or strip(mk) != it["text"]:
            mk = auto_markup(it["text"])
        try:
            plan = pl.build_markup(it["id"], mk, it["grade"], {"mediaRef": it["id"]})
        except Exception as e:  # noqa: BLE001 - recorded
            errors.append({"id": it["id"], "error": repr(e)})
            continue
        ch = changed_words(plan) if it["source"] == "library" else []
        owner_regen = it["id"] in regen
        if not ch and not owner_regen:
            continue
        if it["id"] in accepted_orig and not owner_regen:
            questions.append({"id": it["id"], "text": it["text"], "changedWords": ch,
                              "question": "Fichier accepté par le propriétaire (ce fichier exact), mais sa demande de "
                                          "prononciation diffère des règles p082.1 : le garder, ou le régénérer ?"})
            continue
        # a p08.1 correction candidate already exists for these exact rule changes: verify it first, do not re-render
        if it["id"] in cand and ch and not owner_regen and all(
                any(w["rule"] in r for r in cand[it["id"]]) for w in ch):
            covered.append({"id": it["id"], "changedWords": ch, "p081CandidateReasons": sorted(cand[it["id"]])})
            continue
        if only_owner and not owner_regen:
            continue
        if plan["needsRecording"]:
            errors.append({"id": it["id"], "error": "needs a recording slot (human track)"})
            continue
        key = request_key(plan, prof)
        g = groups.setdefault(key, {"key": key, "planSha256": plan["planSha256"], "grade": it["grade"],
                                    "markup": mk, "items": []})
        g["items"].append(it["id"])
        rows.append({"id": it["id"], "mediaId": mid, "sha256": it["sha256"], "text": it["text"], "grade": it["grade"],
                     "role": it["role"], "month": it["month"], "lessons": it.get("lessons"), "batchStatus": it["status"],
                     "ownerRegenerate": owner_regen, "ownerRefusedOriginal": it["id"] in refused_orig,
                     "changedWords": ch, "requestKey": key,
                     "tier": "P0-plus" if any(w["rule"].startswith("PLUS-") for w in ch) or owner_regen else "P1-other",
                     "p081Candidate": it["id"] in cand, "in07dSet": mid in set07d, "in07d1Candidates": mid in cands,
                     "plannedRef": reg.allocate(mid, "planned:" + key + ":a1"),
                     "note": "planned version only (dry run): the real version is allocated when the bytes exist"})
    by_rule = {}
    for r in rows:
        for w in r["changedWords"]:
            by_rule[w["rule"]] = by_rule.get(w["rule"], 0) + 1
    doc = {"schema": "teka-v2-selective-plan/1", "versions": versions(), "profile": "siwis-07b-poc", "dryRun": True,
           "itemsScanned": len(items), "affectedItems": len(rows), "requestGroups": len(groups),
           "ownerRegenerate": sum(r["ownerRegenerate"] for r in rows), "changedWordsByRule": by_rule,
           "lessonsAffected": sorted({l for r in rows for l in (r["lessons"] or [])}),
           "in07dSet": sum(r["in07dSet"] for r in rows), "in07d1Candidates": sum(r["in07d1Candidates"] for r in rows),
           "legacyVersionCollisions": len(reg.legacy_collisions()),
           "tiers": {t: sum(r["tier"] == t for r in rows) for t in ("P0-plus", "P1-other")},
           "coveredByP081Candidate": covered,
           "ownerQuestions": questions, "errors": errors, "items": rows, "groups": list(groups.values())}
    (out / "selective-plan.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return doc


def render_plan(plan_path, out, ev="/ev", max_n=None, evaluator=None):
    """GATED: render the groups of a plan into a NEW store with unique versions, resumable. Not run in 08.2 until the
    verifier's calibration is reported to the coordinator."""
    from .markup import versions  # noqa: F401
    from .plan import Planner
    from .profiles import load_profile, make_provider
    from .render import render
    from .store import AppendOnlyStore
    from .versions import VersionRegistry, load_legacy
    out = Path(out)
    doc = json.loads(Path(plan_path).read_text(encoding="utf-8"))
    prof = load_profile("siwis-07b-poc")
    prov = make_provider(prof)
    pl = Planner(prov)
    store = AppendOnlyStore(out / "store")
    reg = load_legacy(VersionRegistry(out / "versions.jsonl"), ev)
    ck = out / "checkpoint.jsonl"
    done = {json.loads(l)["key"] for l in ck.read_text().splitlines() if l.strip()} if ck.exists() else set()
    n = 0
    for g in doc["groups"]:
        if g["key"] in done:
            continue
        if max_n is not None and n >= max_n:
            break
        plan = pl.build_markup(g["items"][0], g["markup"], g["grade"], {"mediaRef": g["items"][0]})
        result = {"key": g["key"], "attempts": []}
        for attempt in (1, 2):
            p = dict(prof)
            if attempt == 2:
                p["seedBase"] = prof["seedBase"] + 101
                p["lengthScale"] = {k: round(v * 1.06, 4) for k, v in prof["lengthScale"].items()}
            data, prov_doc = render(plan, prov, p, g["items"][0], "selective-p082")
            sha = prov_doc["output"]["sha256"]
            assert_new_file(sha, HISTORICAL_STORES)
            store.put(data, prov_doc)
            refs = [reg.allocate(i.split("@")[0], sha, "p082 selective attempt %d" % attempt) for i in g["items"]]
            verdict = evaluator(sha, g) if evaluator else "ESCALATE"
            result["attempts"].append({"attempt": attempt, "sha256": sha, "refs": refs, "verdict": verdict})
            if verdict != "FAIL":
                break
        result["final"] = result["attempts"][-1]["verdict"]
        with open(ck, "a", encoding="utf-8") as f:
            f.write(json.dumps(result, ensure_ascii=False) + "\n")
        n += 1
    return n


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["plan", "render"])
    ap.add_argument("--out", default="/out")
    ap.add_argument("--plan")
    ap.add_argument("--max", type=int)
    ap.add_argument("--only-owner", action="store_true")
    a = ap.parse_args(argv)
    if a.cmd == "plan":
        d = make_plan(a.out, only_owner=a.only_owner)
        print("scanned %d affected %d tiers %s covered %d groups %d ownerRegen %d byRule %s questions %d errors %d 07d %d 07d1 %d" % (
            d["itemsScanned"], d["affectedItems"], d["tiers"], len(d["coveredByP081Candidate"]), d["requestGroups"], d["ownerRegenerate"], d["changedWordsByRule"],
            len(d["ownerQuestions"]), len(d["errors"]), d["in07dSet"], d["in07d1Candidates"]))
    else:
        print("rendered groups", render_plan(a.plan, a.out, max_n=a.max))


if __name__ == "__main__":
    main()
