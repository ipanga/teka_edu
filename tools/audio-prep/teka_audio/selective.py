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
                   "HOMOGRAPH-FILS", "LIAISON-BEFORE-ET", "LIAISON-FORBIDDEN-SCOPED", "LIAISON-OPTIONAL-MADE-SCOPED",
                   "LEX-WORD"}
HISTORICAL_CONFIG = Path(__file__).resolve().parent.parent / "config/historical-stores.json"
LAYOUTS = ("flat", "store", "builder-store")
MARKS = "ˈˌː-"


def base(ph):
    return "".join(c for c in (ph or "") if c not in MARKS and c not in ".,;:!?")


class HistoricalIndex:
    """sha256 set of every file in the configured historical roots (config/historical-stores.json). Fails closed: a
    configured root that is missing / not a directory, or an unknown layout, raises StoreError."""

    def __init__(self, ev="/ev", config=HISTORICAL_CONFIG):
        cfg = json.loads(Path(config).read_text(encoding="utf-8"))
        self.version = cfg["version"]
        self.shas, self.roots = {}, []
        for r in cfg["roots"]:
            root = Path(ev) / r["path"]
            if r["layout"] not in LAYOUTS:
                raise StoreError("unknown layout %r for historical root %s" % (r["layout"], r["path"]))
            if not root.is_dir():
                raise StoreError("configured historical root %s is missing: refusing to render (fail closed)" % root)
            if r["layout"] == "flat":
                dirs = [root]
            elif r["layout"] == "store":
                dirs = [root / "audio"]
            else:
                dirs = [d for d in root.iterdir() if d.is_dir()]
            n = 0
            for d in dirs:
                if not d.is_dir():
                    raise StoreError("historical root %s has no %s" % (root, d.name))
                for f in d.iterdir():
                    stem = f.name.split(".")[0]
                    if len(stem) == 64:
                        self.shas.setdefault(stem, str(f))
                        n += 1
            self.roots.append({"path": r["path"], "files": n})

    def check(self, sha):
        if sha in self.shas:
            raise StoreError("%s already exists in a historical store (%s): never overwritten, never reused as new"
                             % (sha, self.shas[sha]))
        return True


_INDEX = {}


def assert_new_file(sha, ev="/ev", config=HISTORICAL_CONFIG):
    """Refuse a render whose bytes already exist in ANY configured historical store (see HistoricalIndex)."""
    key = (str(ev), str(config))
    if key not in _INDEX:
        _INDEX[key] = HistoricalIndex(ev, config)
    return _INDEX[key].check(sha)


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


def make_plan(out, ev="/ev", content="/content/v2", only_owner=False, acoustic_fail=None):
    """acoustic_fail: optional JSON file {"source": ..., "items": [{"id": "<item@v>", "why": ...}]} of STORED files the
    verifier found acoustically wrong against the policy although the request was right (e.g. an added [s]); they are
    regenerated too (with the anti-[s] form), never when the owner accepted that file."""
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
    accepted_any = {}
    # container: /app has no docs/; the ledger is copied next to the plan inputs (evidence), same bytes
    pp = Path(__file__).resolve().parents
    led = pp[3] / "docs/v2-phase08.2/audio/decisions-ledger.json" if len(pp) > 3 else Path("/nonexistent")
    led = led if led.exists() else Path(ev) / "phase082/speech/decisions-ledger.json"
    if not led.exists():
        raise FileNotFoundError("decisions ledger needed: owner-accepted files are never regenerated")
    if led.exists():
        for d in json.loads(led.read_text(encoding="utf-8"))["decisions"]:
            if d.get("decision") == "accepter":
                accepted_any.setdefault(d["itemId"].split("@")[0], []).append(d.get("candidateRef") or d["itemId"])
    afail = {}
    if acoustic_fail:
        af = json.loads(Path(acoustic_fail).read_text(encoding="utf-8"))
        # keyed by MEDIA id: a refused candidate (…@2) is regenerated from the original's text, as a new version
        afail = {x["id"].split("@")[0]: "%s (%s)" % (x.get("why") or af.get("source"), x["id"]) for x in af["items"]}
    prof = load_profile("siwis-07b-poc")
    pl = Planner(make_provider(prof), antihiss_ply=True)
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
        acfail = afail.get(mid)
        if not ch and not owner_regen and not acfail:
            continue
        if it["id"] in accepted_orig and not owner_regen:  # accepted file: never regenerated, whatever the reason
            questions.append({"id": it["id"], "text": it["text"], "changedWords": ch,
                              "question": "Fichier accepté par le propriétaire (ce fichier exact), mais sa demande de "
                                          "prononciation diffère des règles p082.1 : le garder, ou le régénérer ?"})
            continue
        if mid in accepted_any and it["id"] not in accepted_orig:
            questions.append({"id": it["id"], "text": it["text"], "changedWords": ch, "acceptedFiles": accepted_any[mid],
                              "question": "Le propriétaire a accepté un fichier corrigé de ce média ; la demande de "
                                          "l'original diffère des règles p082.1 : faut-il un nouveau fichier ?"})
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
        bad = plus_guard_violations(plan, it["text"])
        if bad:
            errors.append({"id": it["id"], "error": "plus guard: %s" % bad})
            continue
        key = request_key(plan, prof)
        g = groups.setdefault(key, {"key": key, "planSha256": plan["planSha256"], "grade": it["grade"],
                                    "markup": mk, "text": it["text"], "items": [], "tier": None})
        g["items"].append(it["id"])
        rows.append({"id": it["id"], "mediaId": mid, "sha256": it["sha256"], "text": it["text"], "grade": it["grade"],
                     "role": it["role"], "month": it["month"], "lessons": it.get("lessons"), "batchStatus": it["status"],
                     "ownerRegenerate": owner_regen, "ownerRefusedOriginal": it["id"] in refused_orig,
                     "changedWords": ch, "requestKey": key,
                     "tier": "P0-plus" if any(w["rule"].startswith("PLUS-") for w in ch) or owner_regen or acfail
                     else "P1-other", "verifierAcousticFail": acfail,
                     "p081Candidate": it["id"] in cand, "in07dSet": mid in set07d, "in07d1Candidates": mid in cands,
                     "plannedRef": reg.allocate(mid, "planned:" + key + ":a1"),
                     "note": "planned version only (dry run): the real version is allocated when the bytes exist"})
    tiers = {r["id"]: r["tier"] for r in rows}
    for g in groups.values():
        g["tier"] = "P0-plus" if any(tiers[i] == "P0-plus" for i in g["items"]) else "P1-other"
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
           "verifierAcousticFail": sum(bool(r["verifierAcousticFail"]) for r in rows), "antihissPly": True,
           "coveredByP081Candidate": covered,
           "ownerQuestions": questions, "errors": errors, "items": rows, "groups": list(groups.values())}
    (out / "selective-plan.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return doc


def render_reason(item):
    """Why an item was regenerated (p083, review m3: the 8 unresolved Phase 08 AUTO_FAIL items were labelled « owner
    a_regenerer »). Rules changed > owner « à régénérer » > verifier / QA failure > explicit plan reason."""
    rules = sorted({w["rule"] for w in item.get("changedWords") or []})
    if rules:
        return rules
    if item.get("ownerRegenerate"):
        return ["owner a_regenerer"]
    if item.get("verifierAcousticFail"):
        return ["targeted failure: %s" % item["verifierAcousticFail"]]
    if item.get("explicitReason"):
        return ["explicit: %s" % item["explicitReason"]]
    return ["unlabelled"]


def plus_guard_violations(plan, text):
    """Coordinator conditions (2026-12-10): a phrase-final [ply] is always written plyː (never bare ply / plˈy); [plyz]
    is never requested before a consonant or a pause. Returns the violations (empty = OK)."""
    from . import plusctx as PC
    feats = {}
    for k, n, ctx in PC.occurrences(text):
        feats[ctx.tokens[k].start] = PC.classify(ctx, k)["features"]
    bad = []
    for s in plan["segments"]:
        if s["type"] != "speech":
            continue
        for w in s["words"]:
            if w["display"].lower() != "plus" or w.get("offset") not in feats:
                continue
            f, ph = feats[w["offset"]], w["final"]
            b = base(ph)
            if f["beforePause"] and b == "ply" and "ː" not in ph:
                bad.append("phrase-final bare [%s] at %d" % (ph, w["offset"]))
            if b == "plyz" and f["nextOnset"] in ("consonant", "pause"):
                bad.append("[plyz] before %s at %d" % (f["nextOnset"], w["offset"]))
    return bad


def plus_records(plan, prov_doc, data, prov, text):
    """« plus » occurrences of one render in the challenge-manifest format (requested form = label; not realization)."""
    from . import plusctx as PC
    from .audio import read_wav_bytes
    from .challenge import post_vowel_sibilant_ms
    from .phonctl import encode_ids, occurrence_id_spans
    info = {}
    for k, n, ctx in PC.occurrences(text):
        cl = PC.classify(ctx, k)
        info[ctx.tokens[k].start] = {"occurrence": n, "contextClass": cl["class"], "features": cl["features"],
                                     "policyForm": PC.expected(cl["class"], cl["features"])}
    y16, rate = read_wav_bytes(data)
    ymap = prov.cfg.phoneme_id_map["y"][0]
    tl = {t["segment"]: t for t in prov_doc["timeline"]}
    out, problems = [], []
    for si, seg in enumerate(plan["segments"]):
        if seg["type"] != "speech":
            continue
        ids, _u, owner = encode_ids(seg["phonemes"], prov.cfg.phoneme_id_map, prov.cfg.vowel_clusters)
        t = tl[si]
        if ids != t.get("phonemeIds"):
            problems.append("recorded ids differ from re-encoding (segment %d)" % si)
        spi = t.get("samplesPerId") or []
        for sp in occurrence_id_spans(seg, owner, prov.cfg.vowel_clusters, lambda w: w["display"].lower() == "plus"):
            o = info.get(sp["offset"])
            yend = tm = None
            if spi and sp["idFirst"] is not None:
                s0 = sum(spi[:sp["idFirst"]]) - t["trimCutSamples"]
                s1 = sum(spi[:sp["idLast"] + 1]) - t["trimCutSamples"]
                tm = [round(t["startMs"] + s0 * 1000 / rate), round(t["startMs"] + s1 * 1000 / rate)]
                yk = [kk for kk in range(sp["idFirst"], sp["idLast"] + 1) if t["phonemeIds"][kk] == ymap]
                if yk:
                    yend = t["startMs"] + (sum(spi[:yk[0] + 1]) - t["trimCutSamples"]) * 1000 / rate
            sib = post_vowel_sibilant_ms(y16, rate, yend)
            form = sp["final"].replace("ˈ", "")
            out.append({"occurrence": o["occurrence"] if o else None, "offset": sp["offset"],
                        "contextClass": o["contextClass"] if o else None, "intendedForm": form,
                        "labelSource": "requested phonemes (p082.1 rules); NOT proof of realization",
                        "labelUncertain": False, "uncertainReasons": [], "postVowelSibilantMs": sib,
                        "vowelEndMsApprox": round(yend) if yend else None, "requestedPhonemes": sp["final"],
                        "policyForm": o["policyForm"] if o else None,
                        "requestEqualsPolicy": (base(form) == o["policyForm"]) if o else None,
                        "segment": si, "idSpan": [sp["idFirst"], sp["idLast"]], "timeMsApprox": tm})
    if len(out) != len(info):
        problems.append("occurrences located %d / %d" % (len(out), len(info)))
    return out, problems


def render_plan(plan_path, out, attempt=1, ev="/ev", max_n=None, only=None, registries=(), skip_checkpoints=()):
    """Render the groups of a plan into a NEW store with a unique version per attempt; resumable (checkpoint).
    attempt 1: every group (or `only` keys); attempt 2: the groups listed in `only` (attempt-1 failures), documented
    variation seed +101, length x1.06. Writes renders.jsonl (one line per item) and manifest-a<attempt>.json
    (challenge-manifest format, one render per group) for the verifier."""
    import copy
    from .plan import Planner
    from .profiles import load_profile, make_provider
    from .render import render
    from .store import AppendOnlyStore
    from .versions import VersionRegistry, load_legacy
    if attempt not in (1, 2):
        raise ValueError("at most 2 attempts")
    out = Path(out)
    (out / "audio").mkdir(parents=True, exist_ok=True)
    doc = json.loads(Path(plan_path).read_text(encoding="utf-8"))
    prof = load_profile("siwis-07b-poc")
    p = copy.deepcopy(prof)
    if attempt == 2:
        p["seedBase"] = prof["seedBase"] + 101
        p["lengthScale"] = {k: round(v * 1.06, 4) for k, v in prof["lengthScale"].items()}
    prov = make_provider(prof)
    prov.enable_alignments()
    pl = Planner(prov, antihiss_ply=True)
    store = AppendOnlyStore(out / "store")
    reg = VersionRegistry(out / "versions.jsonl")
    load_legacy(reg, ev)
    for rp in registries:  # other 08.2 allocation files (e.g. the attempt-1 run): never reuse their versions
        for l in Path(rp).read_text(encoding="utf-8").splitlines():
            if l.strip():
                x = json.loads(l)
                reg.observe(x["ref"], x["sha256"], "08.2 registry %s" % rp)
    skip = {}
    for cp in skip_checkpoints:  # groups already rendered elsewhere (dedupe by request key)
        for l in Path(cp).read_text(encoding="utf-8").splitlines():
            if l.strip():
                x = json.loads(l)
                skip[x["key"]] = dict(x, dir=str(Path(cp).parent))
    ck = out / ("checkpoint-a%d.jsonl" % attempt)
    done = {}
    if ck.exists():
        for l in ck.read_text(encoding="utf-8").splitlines():
            if l.strip():
                x = json.loads(l)
                done[x["key"]] = x
    items = {r["id"]: r for r in doc["items"]}
    n = 0
    for g in doc["groups"]:
        if only is not None and g["key"] not in only:
            continue
        if g["key"] in done:
            continue
        if g["key"] in skip:
            prev = skip[g["key"]]
            new_items = [i for i in g["items"] if i not in prev["items"]]
            if not new_items:
                continue
            # same request already rendered: the new items reuse those exact bytes (content-addressed) under their
            # OWN new version; nothing is re-synthesized
            data = (Path(prev["dir"]) / prev["file"]).read_bytes()
            assert sha256(data).hexdigest() == prev["sha256"]
            (out / "audio" / (prev["sha256"] + ".wav")).write_bytes(data)
            refs = [reg.allocate(i.split("@")[0], prev["sha256"], "p082 selective delta: reuse of %s" % prev["refs"][0])
                    for i in new_items]
            rec = dict({k: v for k, v in prev.items() if k != "dir"}, items=new_items, refs=refs, attempt=attempt,
                       reusedFrom=prev["refs"][0])
            with open(ck, "a", encoding="utf-8") as f:
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")
            done[g["key"]] = rec
            n += 1
            continue
        if max_n is not None and n >= max_n:
            break
        plan = pl.build_markup(g["items"][0], g["markup"], g["grade"], {"mediaRef": g["items"][0]})
        if plan["planSha256"] != g["planSha256"]:
            raise RuntimeError("plan drift for %s: rules changed since the dry run" % g["key"])
        bad = plus_guard_violations(plan, g["text"])
        if bad:
            raise RuntimeError("plus guard %s: %s" % (g["key"], bad))
        data, prov_doc = render(plan, prov, p, g["items"][0], "selective-p082-a%d" % attempt)
        sha = sha256(data).hexdigest()
        assert_new_file(sha, ev)
        store.put(data, prov_doc)
        (out / "audio" / (sha + ".wav")).write_bytes(data)
        occ, problems = plus_records(plan, prov_doc, data, prov, g["text"])
        refs = [reg.allocate(i.split("@")[0], sha, "p082 selective attempt %d" % attempt) for i in g["items"]]
        rec = {"key": g["key"], "attempt": attempt, "sha256": sha, "file": "audio/%s.wav" % sha, "refs": refs,
               "items": g["items"], "tier": g["tier"], "grade": g["grade"], "text": g["text"], "markup": g["markup"],
               "planSha256": plan["planSha256"], "seed": prov_doc["settings"]["seed"],
               "settings": {k: prov_doc["settings"][k] for k in ("lengthScale", "noiseScale", "noiseWScale")},
               "durationMs": prov_doc["output"].get("durationMs"), "pronunciation": plan["pronunciation"],
               "segments": [{"phonemes": s["phonemes"]} for s in plan["segments"] if s["type"] == "speech"],
               "occurrences": occ, "problems": problems}
        with open(ck, "a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        done[g["key"]] = rec
        n += 1
    # derived files (rewritten from the checkpoint each time: resumable)
    recs = [done[g["key"]] for g in doc["groups"] if g["key"] in done]
    with open(out / ("renders-a%d.jsonl" % attempt), "w", encoding="utf-8") as f:
        for r in recs:
            for i, ref in zip(r["items"], r["refs"]):
                f.write(json.dumps({"ref": i, "newRef": ref, "attempt": attempt, "sha256": r["sha256"], "file": r["file"],
                                    "text": r["text"], "grade": r["grade"], "role": items[i]["role"],
                                    "lessons": items[i]["lessons"], "tier": r["tier"],
                                    "reason": render_reason(items[i]), "durationMs": r["durationMs"]},
                                   ensure_ascii=False) + "\n")
    man = {"schema": "teka-v2-plus-challenge/1", "kind": "selective-regeneration", "attempt": attempt,
           "notForProduction": True, "warning": "built_unapproved candidates; requested phonemes are not proof of "
           "realization; acoustic PASS is never human approval", "heldoutTextIds": [],
           "labelMethod": "intendedForm = the p082.1 request (not a label of realization)",
           "renders": [{"renderId": r["refs"][0], "textId": r["key"][:16], "split": "regen", "grade": r["grade"],
                        "text": r["text"], "pickClass": r["tier"], "forcedForm": "p082.1", "file": r["file"],
                        "sha256": r["sha256"], "items": r["items"], "refs": r["refs"], "occurrences": r["occurrences"]}
                       for r in recs],
           "problems": [{"key": r["key"], "problems": r["problems"]} for r in recs if r["problems"]]}
    (out / ("manifest-a%d.json" % attempt)).write_text(json.dumps(man, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return n, len(recs)


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["plan", "render"])
    ap.add_argument("--out", default="/out")
    ap.add_argument("--plan")
    ap.add_argument("--max", type=int)
    ap.add_argument("--only-owner", action="store_true")
    ap.add_argument("--attempt", type=int, default=1)
    ap.add_argument("--acoustic-fail")
    ap.add_argument("--registry", action="append", default=[])
    ap.add_argument("--skip-checkpoint", action="append", default=[])
    ap.add_argument("--only", help="file with one group key per line")
    a = ap.parse_args(argv)
    if a.cmd == "plan":
        d = make_plan(a.out, only_owner=a.only_owner, acoustic_fail=a.acoustic_fail)
        print("scanned %d affected %d tiers %s covered %d groups %d ownerRegen %d byRule %s questions %d errors %d 07d %d 07d1 %d" % (
            d["itemsScanned"], d["affectedItems"], d["tiers"], len(d["coveredByP081Candidate"]), d["requestGroups"], d["ownerRegenerate"], d["changedWordsByRule"],
            len(d["ownerQuestions"]), len(d["errors"]), d["in07dSet"], d["in07d1Candidates"]))
    else:
        only = set(Path(a.only).read_text().split()) if a.only else None
        print("rendered now %d, total %d" % render_plan(a.plan, a.out, a.attempt, max_n=a.max, only=only,
                                                         registries=a.registry, skip_checkpoints=a.skip_checkpoint))


if __name__ == "__main__":
    main()
