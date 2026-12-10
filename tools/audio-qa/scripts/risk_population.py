#!/usr/bin/env python3
"""Phase 08.3: build the Sept 2026 – Jan 2027 audio population and classify every item into risk category A/B/C/D.

    python3 tools/audio-qa/scripts/risk_population.py --out <EV>/phase083/review/population \
        --ledger /Users/Apple/.codex/worktrees/teka-v2-p083-speech/teka_edu/docs/v2-phase08.3/audio/decisions-ledger.json [--no-hash]

Population (nothing dropped):
  * every audio media referenced by the 318 lesson editions (``phase08/readiness/lessons-318.json``, 4,710 slots), at the
    version the edition references (``kind = current``);
  * every bound 08.2 regenerated version (``phase082/speech/regen-combined-r3/bind/binding.json``, 225 slots,
    ``kind = regen_bound``). The current version a bound version replaces stays in the population, marked
    ``superseded_by_regen`` (category C): it ships only if the regenerated version is refused and the fallback is
    listened.
Items not referenced by any edition (08.1 ``candidate-07d1`` renders, unbound regenerated candidates) are listed in
``out-of-population.json`` with the reason, never silently dropped.

Facts come from: 08.1 re-decided QA results (findings, status), the 08.2 « plus » verifier policy run, the speech regen
decision records + r3 binding, the owner decision ledger given with --ledger (explicit, recorded in inputs.json; no fallback), plus the
speech-stream adoption and routing fixes, plus any later owner export given with --export
(default: the 2026-12-10 12:04 export), the lesson content (objective, activity kind) and the sound registry.
Every audio file is re-hashed (sha256 must equal the declared one) unless --no-hash. Durations are read from the WAV
header (stdlib ``wave``) or ffprobe for MP3. Output: population.jsonl, counts.json, out-of-population.json,
inputs.json, SHA256SUMS. No audio is listened to, changed or copied.
"""
import argparse
import hashlib
import json
import re
import subprocess
import sys
import wave
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "audio-qa"))
from teka_audio_qa import risk  # noqa: E402

EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
DEFAULTS = {
    "lessons": EV / "phase08/readiness/lessons-318.json",
    "results": EV / "phase082/verifier/batch-redecide/results.json",
    "plus": EV / "phase082/verifier/plus-batch-policy/plus-batch-decisions.jsonl",
    "binding": EV / "phase082/speech/regen-combined-r3/bind/binding.json",
    # "ledger": given explicitly with --ledger (review #3 MINOR-D: no silent default, no fallback)
    "adoption": EV / "phase083/speech/adoption/adoption.json",
    "routingFixes": EV / "phase083/speech/routing-fixes/routing-fixes.json",
}
REGEN_DECISIONS = ["phase082/speech/regen/decisions-a1.jsonl", "phase082/speech/regen/decisions-a2.jsonl",
                   "phase082/speech/regen-delta/decisions-a1.jsonl", "phase082/speech/regen-unresolved/decisions-a1.jsonl",
                   "phase082/speech/regen-1103-2/decisions-a1.jsonl"]
EXPORTS = [EV / "phase083/owner-export/teka-verif-082-003c3bb8c3d1f432-2026-12-10T12-04-48-395Z.json"]
CODE_RE = re.compile(r"(LR-[A-Z0-9-]+)")


def sha_file(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def duration(p):
    p = Path(p)
    if p.suffix.lower() == ".wav":
        try:
            with wave.open(str(p), "rb") as w:
                return round(w.getnframes() / float(w.getframerate()), 3)
        except Exception:
            pass
    try:
        out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)],
                             capture_output=True, text=True, timeout=30).stdout.strip()
        return round(float(out), 3)
    except Exception:
        return None


def finding_view(f):
    meas = f.get("measurements") if isinstance(f.get("measurements"), dict) else {}
    codes = CODE_RE.findall(f.get("reason") or "")
    if f.get("category") == "human_form":
        codes += CODE_RE.findall(json.dumps(f.get("observed"), ensure_ascii=False))
    return {"category": f.get("category"), "severity": f.get("severity"), "reason": f.get("reason"),
            "subcats": list(meas.get("categories") or []), "codes": sorted(set(codes)),
            "time": f.get("time"), "expected": f.get("expected") if isinstance(f.get("expected"), str) else None}


def owner_decisions(ledger_path, exports):
    """sha256 -> chronological list of {decision, at, from, comment}; only rows with a decision."""
    hist = defaultdict(list)
    led = json.load(open(ledger_path, encoding="utf-8"))
    for x in led["decisions"]:
        if x.get("sha256") and x.get("decision"):
            hist[x["sha256"]].append({"decision": x["decision"], "at": x.get("updatedAt"), "from": x.get("import"),
                                      "comment": x.get("comment", "")})
    for e in exports:
        d = json.load(open(e, encoding="utf-8"))
        tag = "%s %s (%s)" % (d.get("schema", "?").split("/")[0].replace("teka-v2-listening-", ""), d.get("page", ""),
                              d.get("exportedAt", "?")[:16])
        rows = list(d.get("files", []))
        for it in d.get("items", []):
            rows += it.get("samples", [])
        for f in rows:
            if f.get("sha256") and f.get("decision"):
                x = {"decision": f["decision"], "at": f.get("updatedAt"), "from": tag, "comment": f.get("comment", "")}
                if x not in hist[f["sha256"]]:
                    hist[f["sha256"]].append(x)
    for sha in hist:
        hist[sha].sort(key=lambda x: x["at"] or "")
    return hist


def content_index(lessons):
    """mediaId@version -> {objective, activityKind, slot} from the lesson sources referenced by lessons-318."""
    idx = {}
    for les in lessons:
        p = ROOT / les["source"]["path"]
        d = json.load(open(p, encoding="utf-8"))
        body = d.get("fixture", {}).get("lesson") if isinstance(d.get("fixture"), dict) else None
        body = body or (d.get("lesson") if isinstance(d.get("lesson"), dict) else d)
        for a in body.get("activities", []):
            for k, v in a.items():
                if k.endswith("Audio") and isinstance(v, dict) and "mediaId" in v:
                    idx["%s@%s" % (v["mediaId"], v["version"])] = {"objective": a.get("objectiveId", ""),
                                                                   "activityKind": a.get("kind", ""), "slot": k}
    return idx


def plus_facts(rec):
    occ = rec.get("occurrences") or []
    verdicts = [o.get("verdict") for o in occ]
    worst = "FAIL" if "FAIL" in verdicts else "UNCERTAIN" if ("UNCERTAIN" in verdicts or None in verdicts) else "PASS"
    return {"acoustic": rec["state"].get("acousticPlus") or worst,
            "owner_question": any(o.get("ownerQuestion") for o in occ),
            "liaison_context": any((o.get("context") or {}).get("kind") == "vowel" or "plyz" in (o.get("expected") or [])
                                   for o in occ)}


def spans_of(findings, plus_occ):
    out = []
    for f in findings:
        t = f.get("time")
        if t and len(t) == 2 and t[1] >= t[0]:
            out.append({"t": [t[0], t[1]], "what": f["category"], "detail": (f.get("expected") or f.get("reason") or "")[:90]})
    for o in plus_occ or []:
        if o.get("time"):
            out.append({"t": o["time"], "what": "plus", "detail": "« plus » %s : mesuré [%s], attendu %s" % (
                o.get("verdict"), o.get("decided") or "?", "/".join("[%s]" % x for x in o.get("expected") or []))})
    out.sort(key=lambda s: (s["t"][0], s["what"]))
    return out[:12]


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--export", action="append", help="later owner export(s) (default: the 2026-12-10 12:04 export)")
    ap.add_argument("--no-hash", action="store_true")
    ap.add_argument("--ledger", required=True,
                    help="owner decisions ledger (explicit; recorded in inputs.json). 08.3: the speech worktree ledger /5")
    a = ap.parse_args(argv)
    lp = Path(a.ledger).resolve()
    if not lp.is_file():
        raise SystemExit("REFUSED: ledger not found: %s (no fallback)" % lp)
    led = json.load(open(lp, encoding="utf-8"))
    DEFAULTS["ledger"] = lp
    print("WARNING: owner decisions are read ONLY from ledger %s (schema %s, %d decision rows, imports %s) plus the "
          "export(s); no other ledger is consulted. Check it is the latest ledger." % (
              lp, led.get("schema"), len(led.get("decisions", [])), [i.get("id") for i in led.get("imports", [])][-2:]),
          file=sys.stderr)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    exports = [Path(x) for x in a.export] if a.export else EXPORTS
    inputs = {k: str(v) for k, v in DEFAULTS.items()}
    inputs.update({"regenDecisions": [str(EV / x) for x in REGEN_DECISIONS], "exports": [str(x) for x in exports]})
    in_sha = {p: sha_file(p) for p in [str(v) for v in DEFAULTS.values()] + inputs["regenDecisions"] + inputs["exports"]}

    L = json.load(open(DEFAULTS["lessons"], encoding="utf-8"))["lessons"]
    res = json.load(open(DEFAULTS["results"], encoding="utf-8"))["items"]
    by_id = {i["id"]: i for i in res}
    plus = {}
    for line in open(DEFAULTS["plus"], encoding="utf-8"):
        r = json.loads(line)
        plus[r["sha256"]] = r
    bind = json.load(open(DEFAULTS["binding"], encoding="utf-8"))
    regen_recs = {}
    for rel in REGEN_DECISIONS:
        for line in open(EV / rel, encoding="utf-8"):
            r = json.loads(line)
            r["_path"] = str((EV / rel).parent / r["file"])
            regen_recs[(r["newRef"], r["sha256"])] = r
    owner = owner_decisions(DEFAULTS["ledger"], exports)
    # 08.3 speech stream: owner-accepted test renders adopted byte-identical as new versions (decided bytes), and
    # regen routing fixes (AUTO_PASS -> FOCUSED_REVIEW). A pinned pilot slot cannot take a new version without an
    # owner-authorized new edition, so an adoption there does not supersede the current version.
    adoption = json.load(open(DEFAULTS["adoption"], encoding="utf-8"))
    pinned = {r["mediaId"] for r in json.load(open(DEFAULTS["binding"], encoding="utf-8"))["refused"] if "byte-pinned" in r.get("reason", "")}
    adopted = {}
    for r in adoption["rows"]:
        if r.get("adoptedVersion"):
            adopted[r["mediaId"]] = {"ref": r["adoptedVersion"], "sha256": r["candidateSha256"], "renderId": r["renderId"],
                                     "file": str(DEFAULTS["adoption"].parent / "audio" / (r["candidateSha256"] + ".wav")),
                                     "bindable": r["mediaId"] not in pinned, "antihissDeviation": r.get("antihissDeviation")}
    fixes = {(f["newRef"], f["sha256"]): f for f in json.load(open(DEFAULTS["routingFixes"], encoding="utf-8"))["statusFixes"]}
    cidx = content_index(L)

    bound_by_media = {b["mediaId"]: b for b in bind["bindings"]}
    failed_media = {r["mediaId"] for r in bind["refused"] if "FAIL on every attempt" in r.get("reason", "")}
    items, seen_ref = [], set()
    for les in L:
        for m in les["media"]:
            if m["kind"] != "audio":
                continue
            ref = "%s@%s" % (m["id"], m["version"])
            it = by_id[ref]
            if it["sha256"] != m["sha256"]:
                raise SystemExit("sha mismatch lessons-318 vs results for " + ref)
            seen_ref.add(ref)
            reg = m.get("registry") or {}
            ci = cidx.get(ref, {})
            fnd = [finding_view(f) for f in it["findings"]]
            pr = plus.get(it["sha256"])
            oh = owner.get(it["sha256"], [])
            ad = adopted.get(m["id"]) if (adopted.get(m["id"]) or {}).get("bindable") else None
            facts = {"kind": "current", "superseded_by_regen": m["id"] in bound_by_media and not ad,
                     "superseded_by_adopted": bool(ad),
                     "regen_failed_all": m["id"] in failed_media,
                     "registry_category": reg.get("category"),
                     "registry_flags": [x for x in (reg.get("flags") or "").split(",") if x],
                     "sound_sensitive": bool(it.get("soundSensitive")), "objective": ci.get("objective", ""),
                     "activity_kind": ci.get("activityKind", (it.get("activityKinds") or [""])[0]), "role": it["role"],
                     "qa_status": it["status"], "findings": fnd, "plus": plus_facts(pr) if pr else None,
                     "owner_current": oh[-1]["decision"] if oh else None, "regen": None}
            c = risk.classify(facts)
            items.append({"key": ref, "kind": "current", "mediaId": m["id"], "version": m["version"], "sha256": it["sha256"],
                          "file": it["file"], "grade": les["grade"], "month": les["month"], "date": les["date"],
                          "lessonKey": les["lessonKey"], "lessonTitle": les.get("titleFr"), "role": it["role"],
                          "objective": facts["objective"], "activityKind": facts["activity_kind"], "text": it["text"],
                          "registry": reg.get("category"), "qaStatus": it["status"],
                          "supersededBy": ad["ref"] if ad else (bound_by_media[m["id"]]["candidate"] if m["id"] in bound_by_media else None),
                          "plus": [{"verdict": o.get("verdict"), "decided": o.get("decided"), "expected": o.get("expected"),
                                    "time": o.get("time"), "next": (o.get("context") or {}).get("next")}
                                   for o in (pr or {}).get("occurrences", [])],
                          "spans": spans_of(fnd, (pr or {}).get("occurrences")),
                          "ownerHistory": oh, "ownerCurrent": facts["owner_current"], **c})
    by_slot = {it["mediaId"]: it for it in items}
    for b in bind["bindings"]:
        base = by_slot[b["mediaId"]]
        rec = regen_recs.get((b["candidate"], b["sha256"]))
        if rec is None:
            raise SystemExit("no regen decision record for bound " + b["candidate"])
        occ = rec.get("plusOccurrences") or []
        verdicts = [o["verdict"] for o in occ]
        pl = None
        if occ:
            pl = {"acoustic": "FAIL" if "FAIL" in verdicts else "UNCERTAIN" if "UNCERTAIN" in verdicts else "PASS",
                  "owner_question": False,
                  "liaison_context": any(o["context"]["kind"] == "vowel" or "plyz" in o["expected"] for o in occ)}
        states = [s.get("state") for s in rec.get("occurrenceStates") or []]
        intended = None
        if states:
            intended = all(any(h["state"] == "intended_phonemes_verified" for h in s.get("history", []))
                           for s in rec["occurrenceStates"])
        oh = owner.get(b["sha256"], [])
        src = next(x for x in res if x["id"] == base["key"])
        fx = fixes.get((b["candidate"], b["sha256"]))
        regen_decision = fx["to"] if fx else rec["decision"]
        ad = adopted.get(b["mediaId"]) if (adopted.get(b["mediaId"]) or {}).get("bindable") else None
        facts = {"kind": "regen_bound", "superseded_by_regen": False, "regen_failed_all": False,
                 "superseded_by_adopted": bool(ad),
                 "registry_category": base["registry"],
                 "registry_flags": [],
                 "sound_sensitive": bool(src.get("soundSensitive")), "objective": base["objective"],
                 "activity_kind": base["activityKind"], "role": base["role"], "qa_status": rec["qaStatus"],
                 "findings": [{"category": "qa_critical", "severity": "critical", "reason": x, "subcats": [], "codes": []}
                              for x in rec.get("qaFindingsCritical") or []],
                 "plus": pl, "owner_current": oh[-1]["decision"] if oh else None,
                 "regen": {"decision": regen_decision, "plus_verdicts": verdicts, "intended_verified": intended}}
        lm = next(m for les in L for m in les["media"] if m["id"] == b["mediaId"] and m["kind"] == "audio")
        facts["registry_flags"] = [x for x in ((lm.get("registry") or {}).get("flags") or "").split(",") if x]
        c = risk.classify(facts)
        if "A.no_finding" in c["reasons"]:   # a regen record carries no full finding list: never claim « no finding »
            c["reasons"].remove("A.no_finding")
        items.append({"key": b["candidate"], "kind": "regen_bound", "mediaId": b["mediaId"],
                      "version": int(b["candidate"].split("@")[1]), "sha256": b["sha256"], "file": rec["_path"],
                      "grade": base["grade"], "month": base["month"], "date": base["date"], "lessonKey": base["lessonKey"],
                      "lessonTitle": base["lessonTitle"], "role": base["role"], "objective": base["objective"],
                      "activityKind": base["activityKind"], "text": rec["text"], "textChanged": rec["text"] != base["text"],
                      "registry": base["registry"], "qaStatus": rec["qaStatus"], "replaces": base["key"],
                      "replacesSha256": base["sha256"], "regenLoop": b["loop"], "regenDecision": regen_decision,
                      "routingFix": fx["why"] if fx else None, "supersededBy": ad["ref"] if ad else None,
                      "regenReasons": rec.get("reason"),
                      "plus": [{"verdict": o["verdict"], "decided": o["decided"], "expected": o["expected"],
                                "time": o.get("time"), "next": o["context"].get("next")} for o in occ],
                      "spans": spans_of([], occ), "ownerHistory": oh, "ownerCurrent": facts["owner_current"], **c})

    for mid, ad in sorted(adopted.items()):
        base = by_slot[mid]
        oh = owner.get(ad["sha256"], [])
        lm = next(m for les in L for m in les["media"] if m["id"] == mid and m["kind"] == "audio")
        src = next(x for x in res if x["id"] == base["key"])
        facts = {"kind": "adopted", "superseded_by_regen": False, "regen_failed_all": False,
                 "registry_category": base["registry"],
                 "registry_flags": [x for x in ((lm.get("registry") or {}).get("flags") or "").split(",") if x],
                 "sound_sensitive": bool(src.get("soundSensitive")), "objective": base["objective"],
                 "activity_kind": base["activityKind"], "role": base["role"], "qa_status": None, "findings": [],
                 "plus": None, "owner_current": oh[-1]["decision"] if oh else None, "regen": None}
        c = risk.classify(facts)
        if "A.no_finding" in c["reasons"]:
            c["reasons"].remove("A.no_finding")
        items.append({"key": ad["ref"], "kind": "adopted", "mediaId": mid, "version": int(ad["ref"].split("@")[1]),
                      "sha256": ad["sha256"], "file": ad["file"], "grade": base["grade"], "month": base["month"],
                      "date": base["date"], "lessonKey": base["lessonKey"], "lessonTitle": base["lessonTitle"],
                      "role": base["role"], "objective": base["objective"], "activityKind": base["activityKind"],
                      "text": base["text"], "registry": base["registry"], "qaStatus": None, "replaces": base["key"],
                      "replacesSha256": base["sha256"], "renderId": ad["renderId"], "adoptionBindable": ad["bindable"],
                      "antihissDeviation": ad["antihissDeviation"],
                      "supersededBy": None if ad["bindable"] else "NOT BINDABLE (byte-pinned pilot lesson; new edition needed)",
                      "plus": [], "spans": [], "ownerHistory": oh, "ownerCurrent": facts["owner_current"], **c})

    raised = risk.unify_shared_bytes(items)   # 1.2.0: one category per sha256
    # files: verify bytes + durations (per unique sha)
    dur, bad = {}, []
    for it in items:
        if it["sha256"] in dur:
            continue
        if not a.no_hash:
            got = sha_file(it["file"])
            if got != it["sha256"]:
                bad.append((it["key"], it["file"]))
        dur[it["sha256"]] = duration(it["file"])
    if bad:
        raise SystemExit("REFUSED: %d files differ from their declared sha256: %s" % (len(bad), bad[:3]))
    for it in items:
        it["durationS"] = dur[it["sha256"]]

    oop = []
    for i in res:
        if i["id"] not in seen_ref:
            oop.append({"key": i["id"], "sha256": i["sha256"], "source": i["source"],
                        "reason": "not referenced by any of the 318 lesson editions (08.1 %s render)" % i["source"]})
    for r in bind["refused"]:
        oop.append({"key": r["candidate"] if isinstance(r["candidate"], str) else ",".join(r["candidate"]),
                    "mediaId": r["mediaId"], "reason": "regenerated candidate not bound: " + r["reason"]})

    with open(out / "population.jsonl", "w", encoding="utf-8") as f:
        for it in items:
            f.write(json.dumps(it, ensure_ascii=False, sort_keys=True) + "\n")
    counts = summarize(items)
    counts["itemsRaisedBySharedBytes"] = raised
    counts.update({"classifier": risk.VERSION, "inputsSha256": in_sha, "outOfPopulation": len(oop),
                   "hashVerified": not a.no_hash})
    json.dump(counts, open(out / "counts.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(oop, open(out / "out-of-population.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(inputs, open(out / "inputs.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    sums = ["%s  %s" % (sha_file(out / n), n) for n in ("population.jsonl", "counts.json", "out-of-population.json", "inputs.json")]
    (out / "SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8")
    print(json.dumps(counts["byCategory"], ensure_ascii=False), "items", len(items), "out-of-population", len(oop))


def summarize(items):
    c = {"items": len(items), "uniqueSha256": len({i["sha256"] for i in items}),
         "byKind": dict(Counter(i["kind"] for i in items))}
    c["byCategory"] = {k: {"items": 0, "uniqueSha256": 0} for k in risk.CATEGORY_ORDER}
    shas = defaultdict(set)
    for i in items:
        c["byCategory"][i["category"]]["items"] += 1
        shas[i["category"]].add(i["sha256"])
    for k in shas:
        c["byCategory"][k]["uniqueSha256"] = len(shas[k])
    c["byGroup"] = dict(sorted(Counter(i["group"] for i in items).items()))
    gm = defaultdict(lambda: defaultdict(Counter))
    for i in items:
        gm[i["month"]][i["grade"]][i["category"]] += 1
    c["byMonthGrade"] = {m: {g: dict(gm[m][g]) for g in sorted(gm[m])} for m in gm}
    c["byKindCategory"] = {k: dict(Counter(i["category"] for i in items if i["kind"] == k)) for k in ("current", "regen_bound", "adopted")}
    c["reasonCounts"] = dict(Counter(r for i in items for r in i["reasons"]).most_common())
    c["anyReasonByCategory"] = {k: dict(Counter(r for i in items if i["category"] == k for r in i["reasons"]
                                                if r[0] in "ABCD").most_common()) for k in risk.CATEGORY_ORDER}
    sha_cats = defaultdict(set)
    for i in items:
        sha_cats[i["sha256"]].add(i["category"])
    c["sha256InSeveralCategories"] = sum(1 for v in sha_cats.values() if len(v) > 1)
    c["ownerDecided"] = dict(Counter((i["category"], i["ownerCurrent"]) and "%s:%s" % (i["category"], i["ownerCurrent"])
                                     for i in items if i["ownerCurrent"]))
    c["durationMissing"] = sum(1 for i in items if i["durationS"] is None)
    return c


if __name__ == "__main__":
    sys.exit(main())
