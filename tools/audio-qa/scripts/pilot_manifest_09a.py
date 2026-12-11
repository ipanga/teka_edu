#!/usr/bin/env python3
"""Phase 09-A pilot candidate manifest (audio stream). Host python3, stdlib only; reads, never writes media.

    python3 -I tools/audio-qa/scripts/pilot_manifest_09a.py --out <EV>/phase09a/audio [--repo <worktree>]

For every slot of the first pilot window (2026-09-01 … 2026-09-11, PS / MS / GS) it states the exact intended lesson
version (edition, content sha256, source) and EVERY audio file that version ships, by sha256, with one disposition:

  heard_accepted      a genuine owner decision « accepter » / « correct » on these exact bytes WITH recorded playback
                      (plays + passagePlays > 0 on that export row), and no later refusal of the same bytes
  blocked             the bytes were refused / « à regénérer » / « incertain » / « à corriger » (played or not) and no
                      later PLAYED acceptance exists: a new version is needed (never listened again as-is)
  unplayed_decision   only « accepter » rows WITHOUT recorded playback (e.g. the 1,861 auto-repeat rows of the 08.3
                      export): owner intent is kept, but it is NOT listening evidence -> counts as pending
  pending_listening   no owner decision on these bytes
Files of the current edition that the intended version replaces are listed as `superseded` (not shipped).

Binding policy (BRIEF-COMMON, 2026-12-11): only decisions with recorded playback count. A decision applies to the exact
sha256 only. No agent listened to any file. Counts are MEASURED from the files; hours are PROJECTED.
"""
import argparse
import hashlib
import json
import sys
import wave
from collections import Counter, OrderedDict
from pathlib import Path


def _load_shared_playback():
    """THE shared « played » definition (tools/audio-prep/teka_audio/playback.py, review #9 MINOR-5)."""
    import importlib.util as _u
    _p = Path(__file__).resolve().parents[3] / "tools" / "audio-prep" / "teka_audio" / "playback.py"
    _s = _u.spec_from_file_location("teka_shared_playback", _p)
    _m = _u.module_from_spec(_s)
    _s.loader.exec_module(_m)
    return _m


PB = _load_shared_playback()
ROOT = Path(__file__).resolve().parents[3]
EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
WINDOW = ("2026-09-01", "2026-09-11")
SCHEMA = "teka-v2-p09a-pilot-manifest/1"
POS = {"accepter", "correct"}
NEG = {"refuser", "a_regenerer", "incertain", "a_corriger"}
SEC_PER_DECISION = (51.0, 29.0)     # MEASURED owner pace (08 export / 08.2 export), see OWNER-LISTENING-PLAN §1
PLAYS_PER_FILE = 1.44               # MEASURED plays per decision, 08 export

# Owner exports: every row decides exact bytes; the sha256 of each export file is pinned.
EXPORTS = [
    ("08-2026-12-10T07:12", "phase082/owner-export/teka-controle-08-2c0955fa8f60c0b5-2026-12-10T07-12-38-033Z.json",
     "a62edbfbd07e7ad9ecdb7f4589c7ebe206a52a8b31bb584d5e25bf1bf478ab32"),
    ("082-2026-12-10T12:04", "phase083/owner-export/teka-verif-082-003c3bb8c3d1f432-2026-12-10T12-04-48-395Z.json",
     "0823dbc067ff5cf11e9d7a833f82f7305148c6b81a7f9fa5d3d0429330c026ff"),
    ("083-ecoute-2026-12-10T22:16", "phase09a/owner-export/teka-ecoute-083-ecoute-818806061acbcc83-2026-12-10T22-16-37-757Z.json",
     "0d4312517336a7d3ad6d83fd0555f6f2ee7a3f11292fc505481db8cdecfe6769"),
    ("083-comparaison-2026-12-10T22:07", "phase09a/owner-export/teka-ecoute-083-comparaison-818806061acbcc83-2026-12-10T22-07-58-690Z.json",
     "97de9cbd08b13a8c79c4102572c1b3a3ba127f80d17e31731d2e56dcc6b32558"),
    ("083-references-2026-12-10T18:47", "phase09a/owner-export/teka-ecoute-083-references-818806061acbcc83-2026-12-10T18-47-54-912Z.json",
     "2109f28da480d797d5381babca4faa9ef589a441f1e92973f497f9542071a0ce"),
]
INPUTS = {
    "lessons318": ("phase08/readiness/lessons-318.json", "5bf1d4ede487e9a8a51c7a57ea7eea1ad7f9a07e913b9f4d44f35a05e9d74327"),
    "r5": ("phase083/release/r5/run-5/b/candidate-reconciliation.json",
           "e6fc0ecc771f47156aeb26d40b36962f7ae6d18bb8e198ec663856c7050e3d55"),
    "population": ("phase083/review/population/population.jsonl", None),
    "r5MediaAdd": ("phase083/release/r5-candidates/september/media-add.json", None),
    "e3MediaAdd": ("phase083/release/pilot-e3/media-add-september-pilot.json", None),
    "d1Renders": ("phase07d1/content/audio-render/run-2/render-manifest.json", None),
}
E3_REL = "docs/v2-phase08.3/pilot-edition/gs-les-coquillages-d-oka-edition-3.json"
E3_SHA = "ebee6af360b83bc83f5b67346fe6abbd9c95bb44e686337c48420f30bd592d7a"
D1_INDEX_REL = "docs/v2-phase07d1/content/candidates/index.json"


def h(b):
    return hashlib.sha256(b).hexdigest()


def hfile(p):
    return h(Path(p).read_bytes())


def die(msg):
    raise SystemExit("pilot_manifest_09a: REFUSED: " + msg)


def load_pinned(ev, rel, sha):
    p = Path(ev) / rel
    b = p.read_bytes()
    if sha and h(b) != sha:
        die("%s sha256 %s != pinned %s" % (p, h(b), sha))
    return p, b


def audio_refs(doc):
    """Every {mediaId, version} in a lesson document, in document order (duplicates kept once)."""
    out = OrderedDict()

    def walk(o, path):
        if isinstance(o, dict):
            if "mediaId" in o and "version" in o and not path.startswith("/media/"):
                out.setdefault("%s@%d" % (o["mediaId"], int(o["version"])), path)
            for k, v in o.items():
                walk(v, path + "/" + k)
        elif isinstance(o, list):
            for i, v in enumerate(o):
                walk(v, "%s[%d]" % (path, i))
    walk(doc, "")
    return out


def wav_duration(path):
    try:
        with wave.open(str(path), "rb") as w:
            return round(w.getnframes() / float(w.getframerate()), 3)
    except Exception:  # noqa: BLE001 - not a PCM wav: duration unknown, reported as null
        return None


# ---------------------------------------------------------------- decisions
def load_decisions(ev, exports=EXPORTS):
    """sha256 -> list of decision rows (deduplicated on source-independent identity)."""
    by_sha, seen, meta = {}, set(), []
    for label, rel, sha in exports:
        p, b = load_pinned(ev, rel, sha)
        d = json.loads(b)
        rows = list(d.get("files") or [])
        for it in d.get("items") or []:
            rows += it.get("samples") or []
        n = 0
        for f in rows:
            dec = f.get("decision")
            if not dec or not f.get("sha256"):
                continue
            plays = int(f.get("plays") or 0)
            pplays = int(f.get("passagePlays") or 0)
            by = f.get("decidedBy") or {"listener": d.get("listener"), "role": d.get("role")}
            pok, pwhy, pev = PB.played(f, d.get("exportedAt"), schema=d.get("schema"))
            key = (f["sha256"], dec, f.get("updatedAt"), by.get("listener"), by.get("role"))
            if key in seen:      # the 08.3 pages share one state: comparaison/references rows repeat in the ecoute export
                continue
            seen.add(key)
            n += 1
            by_sha.setdefault(f["sha256"], []).append({
                "export": label, "exportFile": str(p), "exportSha256": sha, "ref": f.get("ref"),
                "decision": dec, "at": f.get("updatedAt"), "plays": plays, "passagePlays": pplays,
                "played": pok, "playedWhy": pwhy, "burstFlag": f.get("burstFlag") is True,
                "provenance": {k: f.get(k) for k in ("imported", "importSource") if f.get(k) is not None},
                "listener": by.get("listener"), "role": by.get("role"), "roleSlot": PB.role_slot(by.get("role")),
                "comment": f.get("comment") or ""})
        meta.append({"label": label, "file": str(p), "sha256": sha, "schema": d.get("schema"),
                     "listener": d.get("listener"), "role": d.get("role"), "decisionRowsKept": n})
    for v in by_sha.values():
        v.sort(key=lambda r: r["at"] or "")
    return by_sha, meta


def disposition(rows, role_slot="owner"):
    """(disposition, reason) for one sha256 from the decision rows of ONE role slot (time-ordered). Review #9 MINOR-5:
    owner and qualified-reviewer decisions are never pooled; rows without a recognised role are ignored here.
    Played = the shared definition (tools/audio-prep/teka_audio/playback.py)."""
    rows = [r for r in rows if r.get("roleSlot", PB.role_slot(r.get("role")) if r.get("role") else "owner") == role_slot]
    if not rows:
        return "pending_listening", "no owner decision on these bytes"
    last_played_pos = max((i for i, r in enumerate(rows) if r["played"] and r["decision"] in POS), default=-1)
    # review #12 NEW-3: an IMPORTED non-accept arriving on bytes this role already accepted with playback (in a
    # non-imported row) never blocks the file by itself: it is reported as a conflict for the owner
    heard_local = any(r["played"] and r["decision"] in POS and not (r.get("provenance") or {}).get("imported") for r in rows)
    conflicts = [i for i, r in enumerate(rows) if r["decision"] in NEG and heard_local and (r.get("provenance") or {}).get("imported")]
    negs = [i for i, r in enumerate(rows) if r["decision"] in NEG and i not in conflicts]
    if negs and negs[-1] > last_played_pos:
        r = rows[negs[-1]]
        return "blocked", "owner « %s » (%s, %s)%s" % (r["decision"], r["export"], "played" if r["played"] else "unplayed",
                                                        " — later unplayed « accepter » ignored" if any(
                                                            x["decision"] in POS for x in rows[negs[-1] + 1:]) else "")
    if last_played_pos >= 0:
        r = rows[last_played_pos]
        return "heard_accepted", "owner « %s » with %d play(s) (%s)" % (r["decision"], r["plays"] + r["passagePlays"], r["export"]) + (
            " — CONFLICT for the owner: imported « %s » not applied" % "/".join(rows[i]["decision"] for i in conflicts) if conflicts else "")
    if any(r["decision"] in POS and r.get("playedWhy") == "burst_flag" for r in rows):
        return "burst_flag", "« accepter » flagged as a burst (decision faster than the file): needs human attention, not counted"
    if any(r["decision"] in POS for r in rows):
        return "unplayed_decision", "owner « accepter » recorded WITHOUT playback: not listening evidence (counts as pending)"
    return "pending_listening", "decision rows without a usable value"


# ---------------------------------------------------------------- media resolution
class Media:
    """id@version -> {sha256, file, durationS, text} from every known source; a ref naming two byte sets is refused."""

    def __init__(self):
        self.ref, self.sha = {}, {}

    def add(self, ref, sha, file=None, dur=None, text=None, source=""):
        old = self.ref.get(ref)
        if old and old["sha256"] != sha:
            die("%s names two byte sets (%s, %s) — key by sha256" % (ref, old["sha256"], sha))
        if not old:
            self.ref[ref] = {"sha256": sha, "file": file, "durationS": dur, "text": text, "source": source}
        s = self.sha.setdefault(sha, {"file": None, "durationS": None, "text": None})
        for k, v in (("file", file), ("durationS", dur), ("text", text)):
            if v and not s[k]:
                s[k] = v

    def get(self, ref):
        if ref not in self.ref:
            die("unresolved audio ref " + ref)
        return self.ref[ref]


def build(ev=EV, repo=ROOT, window=WINDOW):
    ev, repo = Path(ev), Path(repo)
    ins = {}
    for k, (rel, sha) in INPUTS.items():
        p, b = load_pinned(ev, rel, sha)
        ins[k] = (p, b)
    l318 = json.loads(ins["lessons318"][1])
    r5 = json.loads(ins["r5"][1])
    pop = [json.loads(x) for x in ins["population"][1].decode().splitlines() if x.strip()]
    pop_by_sha = {}
    for it in pop:
        pop_by_sha.setdefault(it["sha256"], []).append(it)
    media = Media()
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
    decisions, export_meta = load_decisions(ev)
    e3p = repo / E3_REL
    if hfile(e3p) != E3_SHA:
        die("edition-3 source sha256 changed: " + str(e3p))
    d1 = json.loads((repo / D1_INDEX_REL).read_text(encoding="utf-8"))
    d1_by_key = {(x["date"], x["grade"]): x for x in d1["lessons"]}
    r5_by_key = {(x["date"], x["grade"]): x for x in r5["lessons"]}
    r5c = ev / "phase083/release/r5-candidates/september/content/v2/september"

    files, slots = {}, []

    def file_rec(sha, ref):
        if sha not in files:
            m = media.sha.get(sha, {})
            p = pop_by_sha.get(sha, [{}])[0]
            path = m.get("file")
            dur = m.get("durationS") or (wav_duration(path) if path else None)
            disp, why = disposition(decisions.get(sha, []))
            files[sha] = {"sha256": sha, "refs": [], "slots": [], "text": m.get("text") or p.get("text"),
                          "durationS": dur, "file": path, "fileExists": bool(path and Path(path).is_file()),
                          "category": p.get("category"), "group": p.get("group"), "role": p.get("role"),
                          "kind": "voice", "class": "tts_narration",
                          "disposition": disp, "reason": why, "decisions": decisions.get(sha, []),
                          "reviewerDisposition": disposition(decisions.get(sha, []), "reviewer")[0]}
        if ref not in files[sha]["refs"]:
            files[sha]["refs"].append(ref)
        return files[sha]

    def version_files(doc, slot_id, l318_media, alt=False):
        refs = audio_refs(doc)
        audio = OrderedDict()
        for ref, path in refs.items():
            mid = ref.rsplit("@", 1)[0]
            is_audio = ref in media.ref or any(m["id"] == mid and m["kind"] == "audio" for m in l318_media)
            if not is_audio:
                continue
            m = media.get(ref)
            audio[ref] = {"ref": ref, "sha256": m["sha256"], "field": path}
        return audio

    for L in sorted((x for x in l318["lessons"] if window[0] <= x["date"] <= window[1]), key=lambda x: (x["date"], x["grade"])):
        key = (L["date"], L["grade"])
        rl = r5_by_key[key]
        slot_id = "%s-%s" % key
        cur_path = repo / L["source"]["path"]
        cur_doc = json.loads(cur_path.read_text(encoding="utf-8"))
        if hfile(cur_path) != L["source"]["sha256"]:
            die("current source changed since lessons-318: " + str(cur_path))
        cur_audio = version_files(cur_doc, slot_id, L["media"])
        # the pinned edition must equal the source file's refs (+ sha256)
        pins = {"%s@%d" % (m["id"], m["version"]): m["sha256"] for m in L["media"] if m["kind"] == "audio"}
        if {r: v["sha256"] for r, v in cur_audio.items()} != pins:
            die("lessons-318 audio pins differ from source refs for " + slot_id)
        r5_file = r5c / L["date"] / (L["grade"] + ".json")
        if L["lessonKey"] == "pilot.gs.les-coquillages-d-oka":
            src, ipath = "gs_0903_edition_3", e3p
            ed = 3
        elif r5_file.is_file():
            src, ipath, ed = "r5_corrected_candidate", r5_file, L["edition"]["versionNo"] + 1
        else:
            src, ipath, ed = "current_release", cur_path, L["edition"]["versionNo"]
        idoc = json.loads(ipath.read_text(encoding="utf-8"))
        iaudio = version_files(idoc, slot_id, L["media"])
        superseded = [dict(v, reason="replaced in the intended version") for r, v in cur_audio.items()
                      if v["sha256"] not in {x["sha256"] for x in iaudio.values()}]
        for v in iaudio.values():
            fr = file_rec(v["sha256"], v["ref"])
            if slot_id not in fr["slots"]:
                fr["slots"].append(slot_id)
        disp = Counter(files[v["sha256"]]["disposition"] for v in iaudio.values())
        reasons = []
        blocked_files = [v["ref"] for v in iaudio.values() if files[v["sha256"]]["disposition"] == "blocked"]
        if blocked_files:
            reasons.append({"code": "audio_blocked", "refs": blocked_files})
        n_pend = disp["pending_listening"] + disp["unplayed_decision"]
        if n_pend:
            reasons.append({"code": "audio_pending_listening", "files": n_pend})
        r6 = [r for r in rl["reasons"] if r.get("rule") == "R6"]
        alt = None
        if key in d1_by_key:
            c = d1_by_key[key]
            cpath = repo / "docs/v2-phase07d1/content/candidates" / c["candidateFile"]
            cdoc = json.loads(cpath.read_text(encoding="utf-8"))
            caudio = version_files(cdoc, slot_id, L["media"], alt=True)
            new = [v for v in caudio.values() if v["ref"] not in cur_audio]
            for v in new:
                file_rec(v["sha256"], v["ref"])
            conflicts = []
            if src != "current_release":
                changed_here = {r.rsplit("@", 1)[0] for r in iaudio if r not in cur_audio}
                conflicts = sorted(r for r in changed_here if any(c.rsplit("@", 1)[0] == r for c in caudio))
            alt = {"source": "p07d1_content_defect_candidate", "file": str(cpath), "contentSha256": hfile(cpath),
                   "edition": c["candidateEdition"], "defects": c["reasons"],
                   "status": "candidate_not_approved (owner + educator decision; corrected text, new clips unheard)",
                   "newAudio": [{"ref": v["ref"], "sha256": v["sha256"], "disposition": files[v["sha256"]]["disposition"]} for v in new],
                   "builtOn": "current edition %d (%s)" % (c["currentEdition"], c["currentSource"]),
                   "alsoNeedsIntendedChangesOf": conflicts,
                   "note": ("this candidate was made from the current source; the intended version also changes %s, so "
                            "adopting both needs one combined new edition" % ", ".join(conflicts)) if conflicts else None}
        if r6:
            reasons.append({"code": "content_defect_decision_pending", "detail": [r.get("detail") for r in r6],
                            "what": "07-D.1 documented demonstration-leak defect; corrected candidate edition exists "
                                    "(unapproved): owner + educator choose current edition vs corrected edition"})
        if any(r.get("code") == "missing_asset" for r in rl["reasons"]):
            reasons.append({"code": "missing_asset"})
        reasons.append({"code": "global_human_gates_open", "detail": "G4 rights, G5a educator, G5b listening (all lessons)"})
        audio_ready = not blocked_files and not n_pend
        slots.append({
            "slot": slot_id, "date": L["date"], "grade": L["grade"], "lessonKey": L["lessonKey"], "lessonId": L["lessonId"],
            "titleFr": L["titleFr"],
            "intended": {"source": src, "file": str(ipath), "contentSha256": hfile(ipath), "edition": ed,
                         "currentEdition": L["edition"]["versionNo"], "currentContentPin": L["edition"]["contentPin"],
                         "currentSourceSha256": L["source"]["sha256"],
                         "builtEditionPin": L["edition"]["contentPin"] if src == "current_release" else None,
                         "note": {"current_release": "built edition of lessons-318 (unchanged source)",
                                  "r5_corrected_candidate": "r5 candidate source (bound regenerated/adopted version); "
                                  "a new edition must be built from it",
                                  "gs_0903_edition_3": "local edition-3 candidate (COMPARE-1-POS@3, -2-RETRY@2, -3-INTRO@2, "
                                  "-3-POS@2); built_unapproved"}[src]},
            "r5": {"disposition": rl["disposition"], "inCandidateSet": rl["inCandidateSet"], "reasons": rl["reasons"]},
            "audio": [dict(v, disposition=files[v["sha256"]]["disposition"]) for v in iaudio.values()],
            "superseded": superseded,
            "audioCounts": dict(disp), "audioReady": audio_ready,
            "status": "audio_ready_global_gates_open" if (audio_ready and not r6) else "blocked",
            "statusReasons": reasons, "alternative": alt})
    return finish(files, slots, export_meta, ins, decisions, pop, window)


def hours(n, sec):
    return round(n * sec / 3600, 2)


def finish(files, slots, export_meta, ins, decisions, pop, window):
    intended = {}
    for s in slots:
        for a in s["audio"]:
            intended[a["sha256"]] = files[a["sha256"]]
    alt_only = {}
    for s in slots:
        for a in (s["alternative"] or {}).get("newAudio", []):
            if a["sha256"] not in intended:
                alt_only[a["sha256"]] = files[a["sha256"]]
    sup = {}
    for s in slots:
        for x in s["superseded"]:
            sup[x["sha256"]] = x["ref"]

    def tally(fs):
        c = Counter(f["disposition"] for f in fs.values())
        rem = [f for f in fs.values() if f["disposition"] in ("pending_listening", "unplayed_decision", "burst_flag")]
        dur = sum(f["durationS"] or 0 for f in rem)
        return {"distinctFiles": len(fs), "byDisposition": dict(c),
                "alreadyApproved_heardAccepted": c["heard_accepted"], "blocked": c["blocked"],
                "remainingToListen": len(rem), "remainingUnplayedDecisions": c["unplayed_decision"],
                "remainingAudioSeconds": round(dur, 1),
                "hoursAt51s": hours(len(rem), 51), "hoursAt29s": hours(len(rem), 29),
                "audioOnlyHoursOnePass": round(dur / 3600, 2), "audioOnlyHoursAt1.44Plays": round(dur * PLAYS_PER_FILE / 3600, 2),
                "missingDurations": sum(1 for f in rem if not f["durationS"])}
    # population comparison (08.3 figures 27 / 373 / 351)
    pship = {i["sha256"] for i in pop if not i.get("supersededBy") and window[0] <= i["date"] <= window[1]}
    totals = tally(intended)
    totals["lessons"] = len(slots)
    totals["lessonsByGrade"] = dict(Counter(s["grade"] for s in slots))
    totals["lessonsAudioReady"] = sum(s["audioReady"] for s in slots)
    # review #9 NOTE-10: no slot can be « ready » while the global human gates are open; say so instead of a silent 0
    totals["lessonsReady"] = 0
    totals["lessonsReadyRule"] = ("0 by construction: educator, French listening, rights, supervised child tests and owner "
                                  "acceptance are open for every lesson; lessonsAudioReady counts audio only")
    totals["lessonsAudioReadyNoContentDefect"] = sum(s["status"] == "audio_ready_global_gates_open" for s in slots)
    totals["nonVoiceFiles"] = sum(1 for f in intended.values() if f["kind"] != "voice")
    diff = {"population083PilotDistinct": len(pship), "manifestDistinct": len(intended),
            "inPopulationNotInManifest": sorted(pship - set(intended)), "inManifestNotInPopulation": sorted(set(intended) - pship)}
    slot_status = Counter(s["status"] for s in slots)
    return {
        "schema": SCHEMA,
        "notice": "MEASURED counts from local files; hours PROJECTED from the measured owner pace. No agent listened to any "
                  "audio. Only owner decisions WITH recorded playback count as listening evidence; unplayed decisions "
                  "(e.g. the 1,861 auto-repeat rows of the 08.3 export) are kept as owner intent and count as pending. "
                  "Nothing here is approved, published or activated.",
        "window": list(window), "inputs": {k: {"file": str(p), "sha256": h(b)} for k, (p, b) in ins.items()},
        "ownerExports": export_meta,
        "secondsPerDecision": list(SEC_PER_DECISION), "playsPerFile": PLAYS_PER_FILE,
        "totals": totals, "slotStatus": dict(slot_status),
        "alternativeContentDefectEditions": dict(tally(alt_only), note="extra distinct files ONLY if the owner + educator "
                                                 "adopt the 07-D.1 corrected editions (they replace files of the intended set)"),
        "supersededDistinct": len(sup),
        "comparisonWith083": diff,
        "slots": slots,
        "files": sorted(list(intended.values()) + list(alt_only.values()), key=lambda f: (min(f["slots"] or ["~"]), f["refs"][0])),
    }


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--ev", default=str(EV))
    ap.add_argument("--repo", default=str(ROOT))
    a = ap.parse_args(argv)
    m = build(a.ev, a.repo)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    b = (json.dumps(m, ensure_ascii=False, indent=1) + "\n").encode()
    (out / "pilot-manifest.json").write_bytes(b)
    print(json.dumps({"totals": m["totals"], "slotStatus": m["slotStatus"], "alt": m["alternativeContentDefectEditions"],
                      "cmp083": {k: (v if not isinstance(v, list) else len(v)) for k, v in m["comparisonWith083"].items()},
                      "sha256": h(b)}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    sys.exit(main())
