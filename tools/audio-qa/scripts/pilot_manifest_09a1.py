#!/usr/bin/env python3
"""Phase 09-A.1 pilot candidate manifest (owner directive 2026-12-11 §7/§9). Host python3, stdlib only.

    python3 -I tools/audio-qa/scripts/pilot_manifest_09a1.py --out <EV>/phase09a1/pilot [--media-add <jsonl> ...]
        [--source <date>-<grade>=<repo-relative doc> ...]

Same window and slot model as pilot_manifest_09a.py (2026-09-01 … 11, PS / MS / GS, 27 lessons). Changes:
- the eight slots with a documented 07-D.1 content defect use the CORRECTED edition (owner: « prioritize the corrected
  editions, subject to the required pedagogical approval »); where the r5 corrected candidate also changes that lesson,
  the combined source docs/v2-phase09a1/pilot-edition/september/<date>/<grade>.json carries both;
- 2026-09-03 GS uses edition 4 (edition 3 + the four COMPARE [plys] @2 versions the owner accepted with playback on
  2026-12-11; COMPARE-1-INTRO stays @1, see docs/v2-phase09a1/AUDIO-ACCEPTANCE-POLICY.md §5);
- --source overrides a slot's intended source (used after bounded regeneration to point at the final candidate);
- --media-add registers new media versions (jsonl rows {ref, sha256, file, text}).
- --window FROM TO (Phase 10-A): the same model for another September window (pilot-release.ts accepts September slots
  only); every slot outside the 09-A.1 pilot falls through to the r5 corrected candidate when one exists, else the
  current release document, unless a --source override names its approved document.
Never writes into content/; files listed by sha256; nothing is approved, published or activated here.
"""
import argparse
import hashlib
import importlib.util
import json
import sys
from collections import Counter, OrderedDict
from pathlib import Path

HERE = Path(__file__).resolve()
_s = importlib.util.spec_from_file_location("pm09a", HERE.with_name("pilot_manifest_09a.py"))
PM = importlib.util.module_from_spec(_s)
_s.loader.exec_module(PM)

ROOT = HERE.parents[3]
EV = PM.EV
SCHEMA = "teka-v2-p09a1-pilot-manifest/1"
E4_REL = "docs/v2-phase09a1/pilot-edition/gs-les-coquillages-d-oka-edition-4.json"
COMBINED = "docs/v2-phase09a1/pilot-edition/september/%s/%s.json"
D1_DIR = "docs/v2-phase07d1/content/candidates/"
REGEN_P083 = "phase083/speech/regen-p083"


def h(b):
    return hashlib.sha256(b).hexdigest()


def build(ev=EV, repo=PM.ROOT, media_add=(), overrides=None):
    ev, repo = Path(ev), Path(repo)
    overrides = overrides or {}
    ins = {k: PM.load_pinned(ev, rel, sha) for k, (rel, sha) in PM.INPUTS.items()}
    l318 = json.loads(ins["lessons318"][1])
    r5 = json.loads(ins["r5"][1])
    pop = [json.loads(x) for x in ins["population"][1].decode().splitlines() if x.strip()]
    media = PM.Media()
    for it in pop:
        media.add(it["key"], it["sha256"], it["file"], it["durationS"], it["text"], "population 08.3")
    for L in l318["lessons"]:
        for m in L["media"]:
            if m["kind"] == "audio":
                media.add("%s@%d" % (m["id"], m["version"]), m["sha256"], None, None, None, "lessons-318")
    for key in ("r5MediaAdd", "e3MediaAdd"):
        for m in json.loads(ins[key][1]):
            if m["kind"] == "audio":
                media.add("%s@%d" % (m["mediaId"], m["version"]), m["sha256"], m.get("source"),
                          (m.get("durationMs") or 0) / 1000 or None, m.get("transcriptFr"), key)
    d1dir = ins["d1Renders"][0].parent
    for f in json.loads(ins["d1Renders"][1])["files"]:
        media.add(f["mediaRef"], f["sha256"], str(d1dir / f["file"]), f["durationMs"] / 1000, f["transcriptFr"], "07-D.1 run-2")
    # 08.3 selective regeneration versions (COMPARE [plys] candidates, accepted with playback 2026-12-11)
    texts = {}
    for line in (ev / REGEN_P083 / "decisions-a1.jsonl").read_text().splitlines():
        if line.strip():
            r = json.loads(line)
            texts[r["sha256"]] = r.get("text")
    for line in (ev / REGEN_P083 / "versions.jsonl").read_text().splitlines():
        if line.strip():
            r = json.loads(line)
            f = ev / REGEN_P083 / "audio" / (r["sha256"] + ".wav")
            media.add(r["ref"], r["sha256"], str(f), PM.wav_duration(f), texts.get(r["sha256"]), "regen-p083 versions")
    for p in media_add:
        for line in Path(p).read_text().splitlines():
            if line.strip():
                r = json.loads(line)
                media.add(r["ref"], r["sha256"], r.get("file"), PM.wav_duration(r["file"]) if r.get("file") else None,
                          r.get("text"), "media-add " + Path(p).name)
    decisions, export_meta = PM.load_decisions(ev, _exports())
    d1 = json.loads((repo / PM.D1_INDEX_REL).read_text(encoding="utf-8"))
    d1_by_key = {(x["date"], x["grade"]): x for x in d1["lessons"]}
    r5_by_key = {(x["date"], x["grade"]): x for x in r5["lessons"]}
    r5c = ev / "phase083/release/r5-candidates/september/content/v2/september"
    files, slots = {}, []

    def file_rec(sha, ref):
        if sha not in files:
            m = media.sha.get(sha, {})
            path = m.get("file")
            dur = m.get("durationS") or (PM.wav_duration(path) if path else None)
            disp, why = PM.disposition(decisions.get(sha, []))
            files[sha] = {"sha256": sha, "refs": [], "slots": [], "text": m.get("text"), "durationS": dur, "file": path,
                          "fileExists": bool(path and Path(path).is_file()), "kind": "voice",
                          "disposition": disp, "reason": why,
                          "reviewerDisposition": PM.disposition(decisions.get(sha, []), "reviewer")[0]}
        if ref not in files[sha]["refs"]:
            files[sha]["refs"].append(ref)
        return files[sha]

    def vfiles(doc, l318_media):
        out = OrderedDict()
        for ref, path in PM.audio_refs(doc).items():
            mid = ref.rsplit("@", 1)[0]
            if ref in media.ref or any(m["id"] == mid and m["kind"] == "audio" for m in l318_media):
                out[ref] = {"ref": ref, "sha256": media.get(ref)["sha256"], "field": path}
        return out

    for L in sorted((x for x in l318["lessons"] if PM.WINDOW[0] <= x["date"] <= PM.WINDOW[1]), key=lambda x: (x["date"], x["grade"])):
        key = (L["date"], L["grade"])
        slot_id = "%s-%s" % key
        cur_path = repo / L["source"]["path"]
        if PM.hfile(cur_path) != L["source"]["sha256"]:
            PM.die("current source changed since lessons-318: " + str(cur_path))
        cur_audio = vfiles(json.loads(cur_path.read_text(encoding="utf-8")), L["media"])
        r5_file = r5c / L["date"] / (L["grade"] + ".json")
        corrected = key in d1_by_key
        if slot_id in overrides:
            src, ipath = "override", repo / overrides[slot_id]
        elif L["lessonKey"] == "pilot.gs.les-coquillages-d-oka":
            src, ipath = "gs_0903_edition_4", repo / E4_REL
        elif corrected and (repo / (COMBINED % key)).is_file():
            src, ipath = "p07d1_corrected_plus_r5", repo / (COMBINED % key)
        elif corrected:
            src, ipath = "p07d1_corrected", repo / D1_DIR / d1_by_key[key]["candidateFile"]
        elif r5_file.is_file():
            src, ipath = "r5_corrected_candidate", r5_file
        else:
            src, ipath = "current_release", cur_path
        iaudio = vfiles(json.loads(ipath.read_text(encoding="utf-8")), L["media"])
        superseded = [dict(v, reason="replaced in the intended version") for r, v in cur_audio.items()
                      if v["sha256"] not in {x["sha256"] for x in iaudio.values()}]
        for v in iaudio.values():
            fr = file_rec(v["sha256"], v["ref"])
            if slot_id not in fr["slots"]:
                fr["slots"].append(slot_id)
        rl = r5_by_key[key]
        reasons = [{"code": "global_human_gates_open", "detail": "G4 rights, G5a educator, owner acceptance, devices"}]
        if corrected:
            reasons.append({"code": "corrected_edition_needs_pedagogical_approval",
                            "detail": [c["activity"] + ": " + c["field"] for c in d1_by_key[key]["changes"]],
                            "defects": d1_by_key[key].get("reasons") or [x.get("detail") for x in rl["reasons"] if x.get("rule") == "R6"]})
        if any(r.get("code") == "missing_asset" for r in rl["reasons"]):
            reasons.append({"code": "missing_asset"})
        slots.append({"slot": slot_id, "date": L["date"], "grade": L["grade"], "lessonKey": L["lessonKey"],
                      "lessonId": L["lessonId"], "titleFr": L["titleFr"],
                      "intended": {"source": src, "file": str(ipath), "contentSha256": PM.hfile(ipath),
                                   "currentEdition": L["edition"]["versionNo"], "currentContentPin": L["edition"]["contentPin"],
                                   "currentSourceSha256": L["source"]["sha256"], "contentDefectCorrected": corrected},
                      "audio": list(iaudio.values()), "superseded": superseded, "statusReasons": reasons})
    intended = {a["sha256"]: files[a["sha256"]] for s in slots for a in s["audio"]}
    return {"schema": SCHEMA,
            "notice": "Frozen pilot candidate (09-A.1). Files by sha256; dispositions are human-listening evidence only (shared "
                      "played() rule). Acceptance states come from acceptance_state_09a1.py. Nothing approved or published.",
            "window": list(PM.WINDOW), "inputs": {k: {"file": str(p), "sha256": h(b)} for k, (p, b) in ins.items()},
            "ownerExports": export_meta,
            "totals": {"lessons": len(slots), "distinctAudioFiles": len(intended),
                       "sources": dict(Counter(s["intended"]["source"] for s in slots)),
                       "correctedEditions": sum(s["intended"]["contentDefectCorrected"] for s in slots)},
            "slots": slots,
            "files": sorted(intended.values(), key=lambda f: (min(f["slots"]), f["refs"][0]))}


def _exports():
    spec = importlib.util.spec_from_file_location("acc09a1", HERE.with_name("acceptance_state_09a1.py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m.EXPORTS


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--media-add", action="append", default=[])
    ap.add_argument("--source", action="append", default=[])
    ap.add_argument("--window", nargs=2, metavar=("FROM", "TO"),
                    help="Phase 10-A: another September window (default 2026-09-01 2026-09-11, the pilot)")
    a = ap.parse_args(argv)
    if a.window:
        if not all(len(d) == 10 and d.startswith("2026-09-") for d in a.window) or a.window[0] > a.window[1]:
            raise SystemExit("refused: --window must be two 2026-09-DD dates, FROM <= TO (pilot-release.ts SLOT_RE)")
        PM.WINDOW = tuple(a.window)
    ov = dict(x.split("=", 1) for x in a.source)
    m = build(media_add=a.media_add, overrides=ov)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    b = (json.dumps(m, ensure_ascii=False, indent=1) + "\n").encode()
    (out / "pilot-manifest-09a1.json").write_bytes(b)
    (out / "pilot-manifest-09a1.SHA256SUMS").write_text("%s  pilot-manifest-09a1.json\n" % h(b))
    print(json.dumps({"totals": m["totals"], "sha256": h(b)}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    sys.exit(main())
