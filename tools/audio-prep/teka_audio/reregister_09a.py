#!/usr/bin/env python3
"""Phase 09-A (audio stream, order §4): re-register owner-accepted bytes blocked by TD-52 under fresh versions.

    python3 -I tools/audio-prep/teka_audio/reregister_09a.py --out <EV>/phase09a/audio/reregister [--repo <worktree>]

PS-0915-A1-INTRO@2 and MS-0921-1-POS@3 are TD-52 legacy refs: each names several byte sets (one refused, one accepted).
The owner accepted specific BYTES, with recorded playback, in the 08 export (2026-12-10T07:12). Here those exact bytes
get a NEW, never-used id@version (teka_audio.versions: allocated above every version ever observed — Phase 08 legacy
bindings, every 08.2 / 08.3 registry, the adoption registry, both ambiguity lists, lessons-318 pins, the 08.3
population, the 07-D.1 candidates), are COPIED unchanged (sha256 verified before and after), and carry their acceptance
evidence (export file + export sha256 + the decision row). Nothing is overwritten: the output folder must not exist.
The bytes are rebound in copies of the r5 candidate lesson sources (only that media version changes, checked on the
parsed documents). Status: owner-accepted listening of these bytes; NOT production approved; nothing published.
"""
import argparse
import hashlib
import json
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
from teka_audio.versions import VersionRegistry, load_legacy, split_ref  # noqa: E402

EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
EXPORT = ("phase082/owner-export/teka-controle-08-2c0955fa8f60c0b5-2026-12-10T07-12-38-033Z.json",
          "a62edbfbd07e7ad9ecdb7f4589c7ebe206a52a8b31bb584d5e25bf1bf478ab32")
# (media id, accepted sha256, source file under EV, lesson date, grade, bind into the candidate?)
TARGETS = [
    ("MED2-P04-VOICE-PS-0915-A1-INTRO", "8dc57e0f89a661c0794c6ef39cffe53d5b6b673c23446aa477f26051360c4e78",
     "phase08/audioqa/corrections/store/audio/8dc57e0f89a661c0794c6ef39cffe53d5b6b673c23446aa477f26051360c4e78.wav",
     "2026-09-15", "PS", True),
    ("MED2-P04-VOICE-MS-0921-1-POS", "026fb4aa15340148d129e5cf464b25609eea39542b47a46de457cca569bd3f57",
     "phase08/audioqa/liaison-forbidden/store/audio/026fb4aa15340148d129e5cf464b25609eea39542b47a46de457cca569bd3f57.wav",
     "2026-09-21", "MS", True),
    # the owner ALSO accepted, with playback, the 08 « corrige#2 » render of MS-0921-1-POS (@2, other bytes): registered
    # so that the owner can choose; not bound (owner choice)
    ("MED2-P04-VOICE-MS-0921-1-POS", "e62a49d3d24f9c6bbaec1fb64bfa3d5844aa34bc0095b51695c371b65042d17e",
     "phase08/audioqa/corrections/store/audio/e62a49d3d24f9c6bbaec1fb64bfa3d5844aa34bc0095b51695c371b65042d17e.wav",
     "2026-09-21", "MS", False),
]
REGISTRIES = ["phase082/speech/regen/versions.jsonl", "phase082/speech/regen-delta/versions.jsonl",
              "phase082/speech/regen-unresolved/versions.jsonl", "phase082/speech/regen-1103-2/versions.jsonl",
              "phase083/speech/regen-p083/versions.jsonl", "phase083/speech/adoption/versions.jsonl"]
R5C = "phase083/release/r5-candidates/september/content/v2/september"


def h(b):
    return hashlib.sha256(b).hexdigest()


class Refused(SystemExit):
    pass


def refuse(m):
    raise Refused("reregister_09a: REFUSED: " + m)


def observe_everything(reg, ev, repo):
    """Every id@version binding known anywhere, so that the allocation is above all of them."""
    n = 0
    for rp in REGISTRIES:
        for line in (ev / rp).read_text(encoding="utf-8").splitlines():
            if line.strip():
                x = json.loads(line)
                reg.observe(x["ref"], x["sha256"], rp)
                n += 1
    for lp in ("scripts/v2/release-candidate/legacy-ambiguous-refs.json", "scripts/v2/release-candidate/historical-ambiguous-refs.json"):
        for ref, shas in json.loads((repo / lp).read_text(encoding="utf-8"))["refs"].items():
            for s in shas:
                reg.observe(ref, s, lp)
                n += 1
    for L in json.loads((ev / "phase08/readiness/lessons-318.json").read_text(encoding="utf-8"))["lessons"]:
        for m in L["media"]:
            reg.observe("%s@%d" % (m["id"], m["version"]), m["sha256"], "lessons-318")
            n += 1
    for line in (ev / "phase083/review/population/population.jsonl").read_text(encoding="utf-8").splitlines():
        x = json.loads(line)
        reg.observe(x["key"], x["sha256"], "population 08.3")
        n += 1
    for x in json.loads((ev / "phase083/review/population/out-of-population.json").read_text(encoding="utf-8")):
        if x.get("key") and x.get("sha256"):
            reg.observe(x["key"], x["sha256"], "out-of-population 08.3")
            n += 1
    for f in json.loads((ev / "phase07d1/content/audio-render/run-2/render-manifest.json").read_text(encoding="utf-8"))["files"]:
        reg.observe(f["mediaRef"], f["sha256"], "07-D.1 run-2")
        n += 1
    return n


def evidence_rows(ev):
    p = ev / EXPORT[0]
    b = p.read_bytes()
    if h(b) != EXPORT[1]:
        refuse("owner export sha256 changed: %s" % p)
    return p, json.loads(b)["files"]


def rebind(src, media_id, old_v, new_v):
    """Copy of a lesson source with ONLY media_id's version changed (textual, then checked on the parsed documents)."""
    txt = src.read_text(encoding="utf-8")
    needle = '"mediaId": "%s", "version": %d' % (media_id, old_v)
    if txt.count(needle) < 1:
        refuse("%s: %s@%d not found" % (src, media_id, old_v))
    new = txt.replace(needle, '"mediaId": "%s", "version": %d' % (media_id, new_v))
    a, b = json.loads(txt), json.loads(new)

    def strip(o):
        if isinstance(o, dict):
            return {k: (None if (k == "version" and o.get("mediaId") == media_id) else strip(v)) for k, v in o.items()}
        if isinstance(o, list):
            return [strip(v) for v in o]
        return o
    if strip(a) != strip(b):
        refuse("rebind changed more than the version of %s in %s" % (media_id, src))
    return new


def run(out, ev=EV, repo=None):
    out, ev = Path(out), Path(ev)
    repo = Path(repo) if repo else HERE.parent.parent
    if out.exists():
        refuse("output exists (never overwritten): %s" % out)
    tmp = out.with_name(out.name + ".tmp")
    if tmp.exists():
        shutil.rmtree(tmp)
    (tmp / "audio").mkdir(parents=True)
    (tmp / "provenance").mkdir()
    reg = load_legacy(VersionRegistry(tmp / "versions.jsonl"), ev)
    observed = observe_everything(reg, ev, repo)
    export_path, rows = evidence_rows(ev)
    legacy = set(json.loads((repo / "scripts/v2/release-candidate/legacy-ambiguous-refs.json").read_text())["refs"])
    hist = set(json.loads((repo / "scripts/v2/release-candidate/historical-ambiguous-refs.json").read_text())["refs"])
    results, media_add, bound = [], [], []
    for mid, sha, rel, date, grade, bind in TARGETS:
        src = ev / rel
        b = src.read_bytes()
        if h(b) != sha:
            refuse("source bytes differ from the accepted sha256: %s" % src)
        ev_rows = [r for r in rows if r.get("sha256") == sha and r.get("decision")]
        if not ev_rows or any(r["decision"] != "accepter" for r in ev_rows):
            refuse("%s: not (only) accepted in the owner export" % sha)
        if not any(int(r.get("plays") or 0) + int(r.get("passagePlays") or 0) > 0 for r in ev_rows):
            refuse("%s: accepted WITHOUT recorded playback: not listening evidence" % sha)
        old_refs = sorted({r["ref"] for r in ev_rows})
        ref = reg.allocate(mid, sha, "p09a re-registration of owner-accepted bytes (TD-52 ref %s), byte-identical" % ", ".join(old_refs))
        if ref in old_refs or ref in legacy or ref in hist or len(reg.bind[ref]) != 1:
            refuse("allocated %s is not fresh and unambiguous" % ref)
        dst = tmp / "audio" / (sha + ".wav")
        shutil.copyfile(src, dst)
        if h(dst.read_bytes()) != sha:
            refuse("copy changed the bytes: %s" % sha)
        dst.chmod(0o444)
        text = None
        for rp in ("phase08/audioqa/corrections/renders.jsonl", "phase08/audioqa/liaison-forbidden/renders.jsonl"):
            for line in (ev / rp).read_text(encoding="utf-8").splitlines():
                x = json.loads(line) if line.strip() else {}
                if x.get("sha256") == sha:
                    text = x.get("text")
        prov = {"schema": "teka-v2-p09a-reregistered-version/1", "ref": ref, "sha256": sha, "bytes": len(b),
                "sourceFile": str(src), "previousAmbiguousRefs": old_refs, "text": text,
                "acceptanceEvidence": {"exportFile": str(export_path), "exportSha256": EXPORT[1],
                                       "decisionRows": ev_rows},
                "status": {"listening": "owner accepted these exact bytes with recorded playback (08 export)",
                           "productionApproved": False, "release": "built_unapproved; nothing published"},
                "boundInCandidate": bind}
        (tmp / "provenance" / (sha + ".json")).write_text(json.dumps(prov, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        results.append({"mediaId": mid, "ref": ref, "sha256": sha, "previousAmbiguousRefs": old_refs, "bound": bind,
                        "plays": [r.get("plays") for r in ev_rows], "text": text})
        if bind:
            lsrc = ev / R5C / date / (grade + ".json")
            doc = json.loads(lsrc.read_text(encoding="utf-8"))
            cur = [m for m in doc["media"]["requests"] if m["mediaId"] == mid]
            if len(cur) != 1:
                refuse("%s: media request for %s not unique" % (lsrc, mid))
            if text is not None and cur[0].get("transcriptFr") != text:
                refuse("%s: lesson text differs from the accepted render's text" % mid)
            new_txt = rebind(lsrc, mid, cur[0]["version"], split_ref(ref)[1])
            outp = tmp / "candidates/content/v2/september" / date / (grade + ".json")
            outp.parent.mkdir(parents=True, exist_ok=True)
            outp.write_text(new_txt, encoding="utf-8")
            bound.append({"lesson": "%s %s" % (date, grade), "from": "%s@%d" % (mid, cur[0]["version"]), "to": ref,
                          "baseSource": str(lsrc), "baseSha256": h(lsrc.read_bytes()), "candidateSha256": h(new_txt.encode())})
            media_add.append({"mediaId": mid, "version": split_ref(ref)[1], "kind": "audio", "mime": "audio/wav",
                              "sha256": sha, "bytes": len(b), "releaseEligibility": "isolated_evaluation_only",
                              "transcriptFr": text, "source": str(out / "audio" / (sha + ".wav"))})
    (tmp / "candidates/media-add.json").parent.mkdir(parents=True, exist_ok=True)
    (tmp / "candidates/media-add.json").write_text(json.dumps(media_add, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    doc = {"schema": "teka-v2-p09a-reregistration/1",
           "rule": "Exact owner-accepted bytes (recorded playback) under a fresh unambiguous version; copied unchanged; "
                   "acceptance carried by sha256 only; nothing overwritten; productionApproved false.",
           "observedBindings": observed, "registry": str(out / "versions.jsonl"), "results": results, "rebound": bound,
           "ownerChoice": "MS-0921-1-POS: the owner accepted two different byte sets with playback (08 « corrige#2 » of "
                          "@2 and of @3). The @3 one (026fb4aa…, as named by the order) is bound; the other is registered "
                          "and not bound. The owner may choose."}
    (tmp / "reregistration.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    files = sorted(p for p in tmp.rglob("*") if p.is_file())
    (tmp / "SHA256SUMS").write_text("".join("%s  %s\n" % (h(p.read_bytes()), p.relative_to(tmp)) for p in files))
    tmp.rename(out)
    return doc


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--ev", default=str(EV))
    ap.add_argument("--repo")
    a = ap.parse_args(argv)
    d = run(a.out, a.ev, a.repo)
    print(json.dumps({"results": d["results"], "rebound": d["rebound"]}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    sys.exit(main())
