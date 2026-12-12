#!/usr/bin/env python3
"""Phase 09-A.1: audio acceptance state of every Sept 2026 – Jan 2027 audio file under the risk-based policy
(owner directive 2026-12-11; rules in teka_audio_qa/autoaccept.py). Host python3, stdlib only; reads, never writes media.

    python3 -I tools/audio-qa/scripts/acceptance_state_09a1.py --out <EV>/phase09a1/acceptance \
        [--evidence <EV>/phase09a1/audio/qa-evidence/results.json ...] [--regen <regen-state.json>] \
        [--pilot-manifest <frozen pilot candidate manifest>]

Population = the 08.3 frozen population (every current lesson version, bound regenerated and adopted versions; shipping
= not superseded) + every file of the pilot candidate manifest (intended + alternatives). Each file is re-hashed.
Human evidence = owner exports through the shared « played » rule (tools/audio-prep/teka_audio/playback.py); unplayed
rows are reported, never counted. Automated evidence = the 08.1 re-decided results + any --evidence file (same schema).
"""
import argparse
import hashlib
import importlib.util
import json
import sys
import wave
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve()
ROOT = HERE.parents[3]
sys.path.insert(0, str(HERE.parents[1]))
from teka_audio_qa import autoaccept as AA  # noqa: E402

_s = importlib.util.spec_from_file_location("pm09a", HERE.with_name("pilot_manifest_09a.py"))
PM = importlib.util.module_from_spec(_s)
_s.loader.exec_module(PM)

EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
SCHEMA = "teka-v2-audio-acceptance/1"
EXPORTS_09A1 = [
    ("09a-pilote-comparaison-2026-12-11T06:56", "phase09a1/owner-export/teka-ecoute-09a-5370d5696942b7db-2026-12-11T06-56-39-592Z.json",
     "651d86fad896ac42954b2015cb66543412a83255e27abc018dd4ab98fc558e8c"),
    ("09a-references-2026-12-11T06:58", "phase09a1/owner-export/teka-ecoute-09a-5370d5696942b7db-2026-12-11T06-58-32-907Z.json",
     "bbf1c994a83d7a8c300eaad44a92e5f4c03faf4c103cf2801f247f867de6570d"),
]
EXPORTS = list(PM.EXPORTS) + EXPORTS_09A1
RESULTS_081 = ("phase082/verifier/batch-redecide/results.json", None)
REGEN_DECISIONS = ["phase082/speech/regen/decisions-a1.jsonl", "phase082/speech/regen/decisions-a2.jsonl",
                   "phase082/speech/regen-delta/decisions-a1.jsonl", "phase082/speech/regen-unresolved/decisions-a1.jsonl",
                   "phase082/speech/regen-1103-2/decisions-a1.jsonl"]
NAME_FORMS = ["oka", "sara", "nino", "malia", "moïse", "lisa", "d'oka", "d’oka", "qu'oka", "qu’oka"]
PRIORITY = {"critical:phoneme_standin": 0, "critical:letter_name": 1, "critical:registry": 2, "critical:sound_form": 3,
            "critical:phonics_target": 4}


def sha_file(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def duration(p):
    try:
        with wave.open(str(p), "rb") as w:
            return w.getnframes() / float(w.getframerate())
    except Exception:  # noqa: BLE001 - not PCM wav
        return None


def load_evidence(ev, extra):
    by = {}
    srcs = [ev / RESULTS_081[0]] + [Path(x) for x in extra]
    meta = []
    for p in srcs:
        b = p.read_bytes()
        d = json.loads(b)
        n = 0
        for it in d["items"]:
            by[it["sha256"]] = dict(it, _source=str(p))      # later sources win (fresh runs on the same bytes)
            n += 1
        meta.append({"file": str(p), "sha256": hashlib.sha256(b).hexdigest(), "items": n, "schema": d.get("schema")})
    return by, meta


def load_plus_extra(paths):
    """sha256 -> verifier occurrences from fresh plus-verifier runs (jsonl rows with sha256 + occurrences/verdicts)."""
    out = {}
    for p in paths:
        for line in Path(p).read_text().splitlines():
            if line.strip():
                r = json.loads(line)
                occ = r.get("occurrences") or r.get("plusOccurrences") or []
                out[r["sha256"]] = occ
    return out


def load_reports(path):
    """corrections-ledger.json (schema teka-v2-audio-corrections-ledger/1, written by corrections_09a1.py):
    sha256 -> [report rows]."""
    if not path:
        return {}, None
    b = Path(path).read_bytes()
    if json.loads(b).get("schema") != "teka-v2-audio-corrections-ledger/1":
        raise SystemExit("refused: corrections ledger schema is not teka-v2-audio-corrections-ledger/1")
    out = {}
    for r in json.loads(b).get("reports") or []:
        out.setdefault(r["sha256"], []).append(r)
    return out, {"file": str(path), "sha256": hashlib.sha256(b).hexdigest()}


def run(out, evidence=(), plus_extra=(), regen_state=None, pilot_manifest=None, ev=EV, corrections=None, media_add=(),
        owner_policy=None, owner_counting=None, generation_index=None, asr_tokens=None, asr_phones=None):
    ev = Path(ev)
    oga = None
    oc, gen_idx, gen_meta = None, {}, None
    if owner_counting:
        # 2.4: owner counting-voice listening ledger (teka-v2-owner-counting-decision/1 rows). The policy checks the
        # pinned sha256, rows, page and coverage; here: schema + owner rows only, refused otherwise.
        cb = Path(owner_counting).read_bytes()
        rows = [json.loads(l) for l in cb.decode("utf-8").splitlines() if l.strip()]
        if not rows or any(r.get("schema") != "teka-v2-owner-counting-decision/1"
                           or not str(r.get("decidedBy", "")).startswith("owner") for r in rows):
            raise SystemExit("refused: --owner-counting is not an owner counting decision ledger")
        oc = {"file": str(owner_counting), "sha256": hashlib.sha256(cb).hexdigest(), "rows": rows}
        if AA.valid_owner_counting(oc) is None:
            raise SystemExit("refused: --owner-counting does not match the ledger pinned by policy %s" % AA.POLICY_VERSION)
    if generation_index:
        gb = Path(generation_index).read_bytes()
        gen_idx = {r["sha256"]: r for r in (json.loads(l) for l in gb.decode("utf-8").splitlines() if l.strip())}
        gen_meta = {"file": str(generation_index), "sha256": hashlib.sha256(gb).hexdigest()}
    asr_idx, asr_meta = {}, None
    if asr_tokens:   # 2.5: transcriber tokens (asr_tokens_09a2.py), keyed by sha256 + evidenceKey
        ab = Path(asr_tokens).read_bytes()
        for l in ab.decode("utf-8").splitlines():
            if l.strip():
                r = json.loads(l)
                asr_idx[(r["sha256"], r["evidenceKey"])] = r
        asr_meta = {"file": str(asr_tokens), "sha256": hashlib.sha256(ab).hexdigest()}
    lex, lex_meta = None, None
    if asr_phones:   # 2.6 (TD-86): espeak-ng pronunciations of the words of every transcriber divergence
        lb = Path(asr_phones).read_bytes()
        ld = json.loads(lb)
        if ld.get("schema") != "teka-v2-asr-phones/1" or not isinstance(ld.get("words"), dict):
            raise SystemExit("refused: --asr-phones is not a teka-v2-asr-phones/1 lexicon")
        lex = ld["words"]
        lex_meta = {"file": str(asr_phones), "sha256": hashlib.sha256(lb).hexdigest(), "words": len(lex),
                    "phonemizer": ld.get("phonemizer")}
    if owner_policy:
        ob = Path(owner_policy).read_bytes()
        od = json.loads(ob)
        if od.get("schema") != "teka-v2-owner-policy-decision/1" or od.get("decidedBy") != "owner":
            raise SystemExit("refused: --owner-policy is not an owner policy decision record")
        oga = {"id": od["id"], "file": str(owner_policy), "sha256": hashlib.sha256(ob).hexdigest()}
    reports, rep_meta = load_reports(corrections)
    if rep_meta is None:
        rep_meta = {"file": None, "note": "no corrections ledger given (explicit --no-corrections)"}
    pop = [json.loads(l) for l in (ev / "phase083/review/population/population.jsonl").read_text().splitlines() if l.strip()]
    evid, ev_meta = load_evidence(ev, evidence)
    plus_x = load_plus_extra(plus_extra)
    regen_plus = {}
    for rel in REGEN_DECISIONS:
        p = ev / rel
        if p.is_file():
            for line in p.read_text().splitlines():
                if line.strip():
                    r = json.loads(line)
                    regen_plus[r["sha256"]] = r.get("plusOccurrences") or []
    decisions, export_meta = PM.load_decisions(ev, EXPORTS)
    rstate = json.loads(Path(regen_state).read_text()) if regen_state else {}
    if oga:   # 2.x only: without the owner record the 1.2.1 behaviour is unchanged (review 09A2 minor)
        rstate = AA.inherit_exhaustion(rstate)
    pm = json.loads(Path(pilot_manifest).read_text()) if pilot_manifest else None

    files = {}
    by_key = {i["key"]: i for i in pop}

    def frec(sha, path, text):
        if sha not in files:
            files[sha] = {"sha256": sha, "file": path, "text": text, "items": [], "refs": [], "kinds": set(),
                          "shipping": False, "pilot": False, "pilotAlternative": False, "months": set(), "slots": set()}
        return files[sha]

    for it in pop:
        f = frec(it["sha256"], it["file"], it["text"])
        f["items"].append(it)
        f["refs"].append(it["key"])
        f["kinds"].add(it["kind"])
        f["months"].add(it["month"])
        f["slots"].add("%s-%s" % (it["date"], it["grade"]))
        if not it.get("supersededBy"):
            f["shipping"] = True
    if pm:
        for fi in pm["files"]:
            f = frec(fi["sha256"], fi.get("file"), fi.get("text"))
            for r in fi["refs"]:
                if r not in f["refs"]:
                    f["refs"].append(r)
            f["kinds"].add("pilot_manifest")
            f["months"].add("september")
            for s in fi.get("slots") or []:
                f["slots"].add(s)
        for s in pm["slots"]:
            for a in s["audio"]:
                files[a["sha256"]]["pilot"] = True
                files[a["sha256"]]["shipping"] = True
            for a in (s.get("alternative") or {}).get("newAudio", []):
                files[a["sha256"]]["pilotAlternative"] = True
    # review m1: a pilot-manifest-only version (no population row) takes the pedagogical context (objective, registry,
    # activity kind, role, 08.3 reasons) of the population items of the SAME mediaId, so the critical rules apply
    by_mid = defaultdict(list)
    for it in pop:
        by_mid[it["mediaId"]].append(it)
    for f in files.values():
        if not f["items"]:
            mids = {r.rsplit("@", 1)[0] for r in f["refs"]}
            for mid in sorted(mids):
                for it in by_mid.get(mid, []):
                    f["items"].append(dict(it, kind="pm_version", sha256=f["sha256"], supersededBy=None))
    # 09-A.1 bounded-regeneration versions (media-add rows of the AUDIO stream): the new bytes inherit the population
    # items of the bytes they replace (review m1: critical / refused-replacement rules must apply to them) and take over
    # their shipping role; the replaced bytes stay listed as superseded (history), never deleted.
    added = []
    for pth in media_add or ():
        for line in Path(pth).read_text().splitlines():
            if line.strip():
                added.append(json.loads(line))
    for r in added:
        old = files.get(r["replacesSha256"])
        f = frec(r["sha256"], r.get("file"), r.get("text"))
        if r["ref"] not in f["refs"]:
            f["refs"].append(r["ref"])
        f["kinds"].add("regen_09a1")
        if old:
            for it in old["items"]:
                f["items"].append(dict(it, replacesSha256=r["replacesSha256"], kind="regen_09a1"))
            f["months"] |= old["months"]
            f["slots"] |= old["slots"]
            if old["shipping"]:
                f["shipping"] = True
                old["shipping"] = False
                old["supersededBy09a1"] = r["sha256"]
    # integrity: re-hash every file
    out_files = []
    for sha, f in sorted(files.items()):
        p = f["file"]
        exists = bool(p and Path(p).is_file())
        hash_ok = exists and sha_file(p) == sha
        dur = duration(p) if exists else None
        if dur is None and f["items"]:
            dur = f["items"][0].get("durationS")
        kind = ("regen_bound" if "regen_09a1" in f["kinds"] else "adopted" if "adopted" in f["kinds"]
                else "regen_bound" if "regen_bound" in f["kinds"]
                else "current" if "current" in f["kinds"] else "other")
        e = evid.get(sha)
        plus = plus_x.get(sha)
        if plus is None:
            if kind == "current":
                plus = [x for it in f["items"] for x in (it.get("plus") or [])]
            else:
                plus = regen_plus.get(sha, [])
        # a replacement of refused bytes
        rr = None
        for it in f["items"]:
            if it.get("replacesSha256"):
                rd, why = PM.disposition(decisions.get(it["replacesSha256"], []))
                if rd == "blocked":
                    orig = [x for x in pop if x["sha256"] == it["replacesSha256"]]
                    cause = "plus" if any(r.startswith("C.plus") for x in orig for r in x["reasons"]) or \
                        any("PLUS" in str(x) for x in (it.get("regenReasons") or [])) else "other"
                    rr = {"refusalCause": cause, "original": it["replacesSha256"], "why": why}
        hum = {s: PM.disposition(decisions.get(sha, []), s) for s in ("owner", "reviewer")}
        rows = decisions.get(sha, [])
        unplayed = any(r["decision"] in PM.POS and not r["played"] for r in rows)
        rs = rstate.get(sha) or {}
        rec = {"integrity": {"exists": exists, "hashOk": hash_ok, "durationS": dur},
               "human": hum, "items": f["items"], "kind": kind,
               "evidence": ({"status": e["status"], "findings": e["findings"], "asrText": e.get("asrText")} if e else None),
               "text": f["text"],
               "plus": plus, "replacesRefused": rr,
               "regenFailedAllAttempts": (any("C.regen_failed_all_attempts" in it["reasons"] for it in f["items"]
                                               if it.get("kind") not in ("regen_09a1", "pm_version")) or bool(rs.get("failedAllAttempts"))),
               "regenExhausted": bool(rs.get("exhausted")), "nameForms": NAME_FORMS,
               "reports": reports.get(sha, []), "ownerGeneralApproval": oga,
               "sha256": sha, "ownerCounting": oc, "generation": gen_idx.get(sha),
               "asr": asr_idx.get((sha, e.get("evidenceKey"))) if e else None, "asrPhones": lex}
        d = AA.decide(rec)
        prio = min([PRIORITY.get(c, 9) for c in d["critical"]] or [9])
        out_files.append({
            "sha256": sha, "refs": sorted(f["refs"]), "file": p, "text": f["text"], "durationS": round(dur, 3) if dur else None,
            "months": sorted(f["months"]), "slots": sorted(f["slots"]), "kind": kind,
            "shipping": f["shipping"], "pilot": f["pilot"], "pilotAlternative": f["pilotAlternative"],
            "state": d["state"], "reasons": d["reasons"], "reasonsFr": AA.reasons_fr(d["reasons"]),
            "notes": d["notes"], "critical": d["critical"], "humanSlot": d.get("humanSlot"),
            "ownerDisposition": hum["owner"][0], "reviewerDisposition": hum["reviewer"][0],
            "unplayedOwnerAccept": unplayed and hum["owner"][0] != "heard_accepted",
            "automatedEvidence": ({"status": e["status"], "source": e["_source"], "evidenceKey": e.get("evidenceKey"),
                                   "decisionKey": e.get("decisionKey")} if e else None),
            "plusVerdicts": [o.get("verdict") for o in plus], "replacesRefused": rr,
            "regen": rs or None, "priority": prio,
            "openReports": [r for r in reports.get(sha, []) if r.get("status", "open") == "open"]})
        if d.get("countingEvidence"):
            out_files[-1]["countingEvidence"] = d["countingEvidence"]
        if d.get("asrDivergence"):   # 2.6: transcriber divergences and their class (no audio played)
            out_files[-1]["asrDivergence"] = d["asrDivergence"]
    def _m(p):
        return {"file": str(p), "sha256": hashlib.sha256(Path(p).read_bytes()).hexdigest()}
    rep_meta = dict(rep_meta or {}, buildInputs={      # fix check N2: every input that changes the result, hashed
        "regenState": _m(regen_state) if regen_state else None,
        "mediaAdd": [_m(p) for p in media_add or ()], "plus": [_m(p) for p in plus_extra or ()],
        "evidence": [_m(p) for p in evidence or ()], "ownerPolicy": oga})
    if oc:   # 2.4 (absent keys keep pre-2.4 builds byte-identical)
        rep_meta["buildInputs"]["ownerCounting"] = {"file": oc["file"], "sha256": oc["sha256"],
                                                    "decided": sorted(AA.OWNER_COUNTING_DECIDED)}
        rep_meta["buildInputs"]["generationIndex"] = gen_meta
        if asr_meta:
            rep_meta["buildInputs"]["asrTokens"] = asr_meta
    if lex_meta:
        rep_meta["buildInputs"]["asrPhones"] = lex_meta
    return finish(out, out_files, ev_meta, export_meta, pm, pilot_manifest, rep_meta)


def finish(out, fs, ev_meta, export_meta, pm, pm_path, rep_meta=None):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)

    def tally(sel):
        c = Counter(f["state"] for f in sel)
        hr = [f for f in sel if f["state"] == "HUMAN_REVIEW_REQUIRED"]
        dur = sum(f["durationS"] or 0 for f in hr)
        return {"files": len(sel), "byState": {s: c.get(s, 0) for s in AA.STATES},
                "eligible": sum(c.get(s, 0) for s in AA.ELIGIBLE),
                "unplayedOwnerAcceptNowAuto": sum(1 for f in sel if f["unplayedOwnerAccept"] and f["state"] == "AUTO_ACCEPTED"),
                "humanReviewAudioSeconds": round(dur, 1), "humanReviewHoursAt51s": round(len(hr) * 51 / 3600, 2),
                "humanReviewHoursAt29s": round(len(hr) * 29 / 3600, 2)}
    ship = [f for f in fs if f["shipping"]]
    by_month = defaultdict(list)
    for f in ship:
        by_month[min(f["months"], key=["september", "october", "november", "december", "january"].index)].append(f)
    reason_c = Counter(r for f in ship for r in f["reasons"])
    note_c = Counter(n for f in ship for n in f["notes"])
    queue = sorted([f for f in fs if f["state"] == "HUMAN_REVIEW_REQUIRED" and (f["shipping"] or f["pilotAlternative"])],
                   key=lambda f: (not (f["pilot"] or f["pilotAlternative"]), min(f["slots"] or ["~"]), f["priority"], f["refs"][0]))
    doc = {"schema": SCHEMA, "policy": AA.POLICY_VERSION,
           "notice": ("States are publication-eligibility states for audio only. AUTO_ACCEPTED is automated evidence, never a "
                      "listening event, never pedagogical approval, rights clearance or deployment authorization. "
                      "HUMAN_ACCEPTED requires recorded in-page playback (shared played() rule). Unplayed owner accepts are "
                      "reported as unplayedOwnerAccept and never counted as human. No agent listened to any audio."),
           "inputs": {"evidence": ev_meta, "ownerExports": export_meta, "pilotManifest": pm_path, "corrections": rep_meta,
                      "pilotManifestSha256": hashlib.sha256(Path(pm_path).read_bytes()).hexdigest() if pm_path else None},
           "totals": {"septJanShipping": tally(ship), "pilot": tally([f for f in fs if f["pilot"]]),
                      "pilotAlternatives": tally([f for f in fs if f["pilotAlternative"] and not f["pilot"]]),
                      "allIncludingSuperseded": tally(fs)},
           "byMonthShipping": {m: tally(v) for m, v in by_month.items()},
           "reasonCountsShipping": dict(reason_c.most_common()), "noteCountsShipping": dict(note_c.most_common()),
           "files": fs}
    b = (json.dumps(doc, ensure_ascii=False, indent=1) + "\n").encode()
    (out / "acceptance-state.json").write_bytes(b)
    q = {"schema": "teka-v2-critical-queue/1", "policy": AA.POLICY_VERSION,
         "acceptanceStateSha256": hashlib.sha256(b).hexdigest(),
         "notice": "Deduplicated by sha256; pilot first, then by date. Each item states why a person is needed.",
         "items": [{"rank": i + 1, "sha256": f["sha256"], "refs": f["refs"], "slots": f["slots"], "text": f["text"],
                    "durationS": f["durationS"], "file": f["file"], "pilot": f["pilot"] or f["pilotAlternative"],
                    "reasons": f["reasons"], "reasonsFr": f["reasonsFr"]} for i, f in enumerate(queue)]}
    qb = (json.dumps(q, ensure_ascii=False, indent=1) + "\n").encode()
    (out / "critical-queue.json").write_bytes(qb)
    (out / "SHA256SUMS").write_text("%s  acceptance-state.json\n%s  critical-queue.json\n" % (
        hashlib.sha256(b).hexdigest(), hashlib.sha256(qb).hexdigest()))
    return doc, q


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--evidence", action="append", default=[])
    ap.add_argument("--plus", action="append", default=[])
    ap.add_argument("--regen")
    ap.add_argument("--pilot-manifest")
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--corrections", help="corrections-ledger.json (teka-v2-audio-corrections-ledger/1)")
    g.add_argument("--no-corrections", action="store_true", help="explicitly: no ledger exists yet (recorded)")
    ap.add_argument("--media-add", action="append", default=[])
    ap.add_argument("--owner-policy", help="owner policy decision record (teka-v2-owner-policy-decision/1); policy 2.x")
    ap.add_argument("--owner-counting", help="owner counting-voice decisions.jsonl (policy 2.4, pinned sha256)")
    ap.add_argument("--generation-index", help="generation_index_09a2.py output (voice/model/settings per sha256)")
    ap.add_argument("--asr-tokens", help="asr_tokens_09a2.py output (policy 2.5: confirmation at other length scales)")
    ap.add_argument("--asr-phones", required=True,
                    help="asr_phones_10a.py lexicon (policy 2.6, TD-86: credible transcriber substitutions); required")
    a = ap.parse_args(argv)
    if a.asr_tokens and not a.owner_counting:
        raise SystemExit("refused: --asr-tokens needs --owner-counting")
    if a.owner_counting and not (a.owner_policy and a.generation_index):
        raise SystemExit("refused: --owner-counting needs --owner-policy and --generation-index")
    doc, q = run(a.out, a.evidence, a.plus, a.regen, a.pilot_manifest, corrections=a.corrections, media_add=a.media_add,
                 owner_policy=a.owner_policy, owner_counting=a.owner_counting, generation_index=a.generation_index,
                 asr_tokens=a.asr_tokens, asr_phones=a.asr_phones)
    print(json.dumps({"totals": doc["totals"], "reasons": doc["reasonCountsShipping"], "queue": len(q["items"])},
                     ensure_ascii=False, indent=1))


if __name__ == "__main__":
    sys.exit(main())
