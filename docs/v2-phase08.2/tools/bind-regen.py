#!/usr/bin/env python3
"""LOCAL DRY RUN ONLY (Phase 08.2 speech): bind the selectively regenerated narration (new versions) into candidate
lesson editions. Adapted from docs/v2-phase08/audioqa/tools/bind-candidates.py (same lesson-file edit and checks).

    python3 -I bind-regen.py <worktree> <regen dir>[,<regen dir>...] <out dir (new)>

Status of every bound file: built_unapproved. The worktree is only read.
"""
import hashlib
import json
import sys
from collections import defaultdict
from pathlib import Path




def load(p):
    return [json.loads(l) for l in open(p, encoding="utf-8") if l.strip()]


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "tools/audio-prep"))
from teka_audio import speech_state as SS  # noqa: E402


def states_ok(c):
    """Every « plus » occurrence record of the candidate is replayed through teka_audio.speech_state (refuses a
    tampered, skipped or wrong-actor history) and must stand in an acoustic state for THESE bytes; never human-reviewed
    or production-approved here (binding = built_unapproved). Returns None if fine, else the reason."""
    for o in c.get("occurrenceStates", []):
        try:
            rec = SS.replay(o.get("history", []))
        except SS.StateError as e:
            return "occurrence %s: %s" % (o.get("occurrence"), e)
        st = SS.current(rec)
        if st not in ("acoustic_pass", "acoustic_uncertain"):
            return "occurrence %s in state %s" % (o.get("occurrence"), st)
        if rec.get("sha256") != c["sha256"]:
            return "occurrence %s: state bound to other bytes" % o.get("occurrence")
    if "occurrenceStates" not in c:
        return "no speech-state records (decided before the state model was wired)"
    return None


def owner_approval(c, approvals, role):
    """p083: an owner « accepter » is attached to a bound candidate only through speech_state.reuse_check: same bytes
    AND same context (text, role, request digest of the speech segments). Returns (approved?, reasons)."""
    a = approvals.get(c["sha256"])
    if a is None:
        return False, ["no owner decision for these bytes"]
    segs = c.get("segments")
    use = {"sha256": c["sha256"], "text": c["text"], "role": role,
           "requestSha256": SS.request_sha256([dict(s, type="speech") for s in segs]) if segs else None,
           "policyVersion": (c.get("pronunciation") or {}).get("rulesVersion")}
    return SS.reuse_check(a, use)


def main(wt, ev, out, approvals_path=None):
    approvals = {}
    if approvals_path:   # [{sha256, decision, text, role, requestSha256, policyVersion}] (owner context per file)
        for a in json.loads(Path(approvals_path).read_text(encoding="utf-8")):
            approvals[a["sha256"]] = a
    evs = [Path(x) for x in ev.split(",")]
    wt, out = Path(wt), Path(out)
    if out.exists():
        sys.exit("out exists")
    # Phase 08.2: regenerated items (decisions-a1/a2.jsonl, regen_decide.py). Eligible: AUTO_PASS or FOCUSED_REVIEW
    # (FAIL never bound). Per media id: the first non-FAIL attempt (each attempt has its own version).
    bound, refused = {}, []
    by = defaultdict(list)
    for evd in evs:  # several regeneration dirs (main run + delta); each item appears in exactly one
        for a in (1, 2):
            p = evd / ("decisions-a%d.jsonl" % a)
            if p.exists():
                for e in load(p):
                    by[e["ref"].rsplit("@", 1)[0]].append(dict(e, renderFile=str(evd / e["file"]), status=e["decision"],
                                                               loop="p082-selective:" + evd.name))
    for mid, cs in sorted(by.items()):
        if len({c["loop"] for c in cs}) > 1:
            # p082.3: a later run with a NEW request may follow a run whose attempts all FAILED; there is nothing to
            # choose when at most one run has a non-FAIL candidate. Two runs with non-FAIL candidates: refused.
            live = {c["loop"] for c in cs if c["status"] != "FAIL"}
            if len(live) > 1:
                sys.exit("media %s has non-FAIL candidates in two runs: refusing to choose" % mid)
        ok = sorted([c for c in cs if c["status"] != "FAIL" and states_ok(c) is None], key=lambda c: c["attempt"])
        for c in cs:
            why = states_ok(c)
            if c["status"] != "FAIL" and why:
                refused.append({"mediaId": mid, "candidate": c["newRef"], "reason": "speech-state model: " + why})
        if ok:
            bound[mid] = ok[0]
        else:
            refused.append({"mediaId": mid, "candidate": [c["newRef"] for c in cs], "reason": "FAIL on every attempt "
                            "(never bound; escalated)", "statuses": {"a%d" % c["attempt"]: c["status"] for c in cs}})
    # lesson files
    edits = defaultdict(dict)   # file -> {mediaId: (role key, new version)}
    found = set()
    for f in sorted((wt / "content/v2").glob("*/*/*.json")):
        month = f.parts[-3]
        if month not in ("september", "october", "november", "december", "january"):
            continue
        d = json.loads(f.read_text(encoding="utf-8"))
        acts = (d.get("fixture") or {}).get("lesson", {}).get("activities", [])
        for a in acts:
            for k, v in a.items():
                if k.endswith("Audio") and isinstance(v, dict) and v.get("mediaId") in bound:
                    c = bound[v["mediaId"]]
                    role = k[:-5]
                    if a.get(role + "Fr") != c["text"]:
                        refused.append({"mediaId": v["mediaId"], "candidate": c["newRef"], "file": str(f.relative_to(wt)),
                                        "reason": "lesson text differs from the candidate transcript (never bound)"})
                        continue
                    if int(c["newRef"].rsplit("@", 1)[1]) <= int(v["version"]):
                        refused.append({"mediaId": v["mediaId"], "candidate": c["newRef"], "reason": "not above the bound version"})
                        continue
                    edits[f][v["mediaId"]] = (k, int(c["newRef"].rsplit("@", 1)[1]), int(v["version"]))
                    found.add(v["mediaId"])
    pilot_refs = defaultdict(list)   # 2026-09-03 baselines: byte-pinned in scripts/v2/september.ts, never edited here
    for f in sorted((wt / "content/v2/pilot").glob("*.json")):
        for mid in set(bound) - found:
            if '"%s"' % mid in f.read_text(encoding="utf-8"):
                pilot_refs[mid].append(str(f.relative_to(wt)))
    for mid in sorted(set(bound) - found):
        if not any(r["mediaId"] == mid for r in refused):
            if pilot_refs.get(mid):
                refused.append({"mediaId": mid, "candidate": bound[mid]["newRef"], "status": bound[mid]["status"],
                                "files": pilot_refs[mid], "reason": "referenced only by a byte-pinned 2026-09-03 pilot "
                                "baseline (scripts/v2/september.ts SEPTEMBER_BASELINE / _EDITION_2 sourceSha256): binding "
                                "needs an owner-authorized new baseline edition; not bound"})
            else:
                refused.append({"mediaId": mid, "candidate": bound[mid]["newRef"], "reason": "media id not referenced by any lesson file"})
    media = defaultdict(dict)
    lessons = []
    for f, ch in sorted(edits.items()):
        month = f.parts[-3]
        raw = f.read_text(encoding="utf-8")
        d = json.loads(raw)
        cnt = defaultdict(int)

        def walk(x):  # every reference of id@old version (activity refs AND a lesson-level « media » list)
            if isinstance(x, dict):
                if x.get("mediaId") in ch and x.get("version") == ch[x["mediaId"]][2]:
                    x["version"] = ch[x["mediaId"]][1]
                    cnt[x["mediaId"]] += 1
                for v in x.values():
                    walk(v)
            elif isinstance(x, list):
                for v in x:
                    walk(v)
        walk(d)
        rel = f.relative_to(wt)
        dst = out / month / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        # textual edit of the version number only (layout kept byte for byte), checked against the parsed edit
        import re
        txt = raw
        for m, (k, v1, v0) in ch.items():
            txt, n = re.subn(r'("mediaId":\s*"%s",\s*"version":\s*)%d\b' % (re.escape(m), v0), r"\g<1>%d" % v1, txt)
            if n != cnt[m]:
                sys.exit("textual edits (%d) differ from parsed references (%d) for %s in %s" % (n, cnt[m], m, rel))
        if json.loads(txt) != d:
            sys.exit("textual edit differs from the parsed edit: %s" % rel)
        dst.write_text(txt, encoding="utf-8")
        lessons.append({"file": str(rel), "month": month, "lessonId": d["fixture"]["lesson"].get("id"),
                        "changes": [{"mediaId": m, "role": k[:-5], "from": v0, "to": v1} for m, (k, v1, v0) in sorted(ch.items())]})
        for m in ch:
            c = bound[m]
            b = Path(c["renderFile"]).read_bytes()
            assert hashlib.sha256(b).hexdigest() == c["sha256"], m
            media[month][m] = {"mediaId": m, "version": ch[m][1], "kind": "audio", "mime": "audio/wav",
                               "sha256": c["sha256"], "bytes": len(b), "releaseEligibility": "isolated_evaluation_only",
                               "transcriptFr": c["text"], "durationMs": c["durationMs"], "source": c["renderFile"]}
    for month, ms in media.items():
        (out / month).mkdir(parents=True, exist_ok=True)
        (out / month / "media-add.json").write_text(json.dumps(sorted(ms.values(), key=lambda x: x["mediaId"]),
                                                               ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    rep = {"schema": "teka-p082-regen-binding/1", "status": "built_unapproved (dry run; nothing published)",
           "eligibility": "AUTO_PASS or FOCUSED_REVIEW (FAIL never bound); every file still needs human listening and owner approval",
           "originalsWithCandidates": len(by), "bound": len(found),
           "boundByStatus": dict(sorted(__import__("collections").Counter(bound[m]["status"] for m in found).items())),
           "boundByLoop": dict(__import__("collections").Counter(bound[m]["loop"] for m in found)),
           "refused": refused, "lessonsAffected": len(lessons),
           "lessonsByMonth": dict(__import__("collections").Counter(l["month"] for l in lessons)), "lessons": lessons,
           "ownerApprovalRule": "speech_state.reuse_check: same bytes AND same text, role, request",
           "bindings": [{"mediaId": m, "candidate": bound[m]["newRef"], "attempt": bound[m]["attempt"], "loop": bound[m]["loop"],
                         "ownerApproval": dict(zip(("applies", "why"), owner_approval(bound[m], approvals, bound[m].get("role")))),
                         "status": bound[m]["status"], "sha256": bound[m]["sha256"]} for m in sorted(found)]}
    (out / "binding.json").write_text(json.dumps(rep, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps({k: rep[k] for k in ("originalsWithCandidates", "bound", "boundByStatus", "boundByLoop",
                                          "lessonsAffected", "lessonsByMonth")}), "refused", len(refused))


if __name__ == "__main__":
    main(*sys.argv[1:5])
