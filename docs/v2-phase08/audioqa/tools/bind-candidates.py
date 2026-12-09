#!/usr/bin/env python3
"""LOCAL DRY RUN ONLY (Phase 08 audio-QA, item 3): bind regenerated narration candidates into candidate lesson editions.

    python3 -I bind-candidates.py <worktree> <audioqa evidence dir> <out dir (new)>

Eligibility: a candidate render whose CURRENT decision (evaluated-v2.jsonl) is AUTO_PASS or HUMAN_REVIEW_REQUIRED;
AUTO_FAIL is never bound. One render per original media id:
  * the forbidden-liaison loop (liaison-forbidden/, rules teka-rules/2026.12.09-p08.1) supersedes the earlier correction
    candidate of the same media id (it is a higher version);
  * attempt 1 (the versioned plan) is preferred; attempt 2 only when attempt 1 is AUTO_FAIL. Both attempts of one loop
    share the id@version, so only one byte set can ever be bound for it.
Writes <out>/<month>/content/v2/<month>/<date>/<grade>.json (lesson files with the audio reference moved to the new
version; nothing else changed), <out>/<month>/media-add.json (entries for the month media root) and <out>/binding.json
(bound, refused, lessons affected). The worktree is only read. Status of every bound file: built_unapproved.
"""
import hashlib
import json
import sys
from collections import defaultdict
from pathlib import Path

RANK = {"AUTO_PASS": 0, "HUMAN_REVIEW_REQUIRED": 1, "AUTO_FAIL": 9, "UNVERIFIED": 9}


def load(p):
    return [json.loads(l) for l in open(p, encoding="utf-8") if l.strip()]


def main(wt, ev, out):
    wt, ev, out = Path(wt), Path(ev), Path(out)
    if out.exists():
        sys.exit("out exists")
    loops = []
    for loop in ("corrections", "liaison-forbidden"):
        rend = {(r["newRef"], r["attempt"]): r for r in load(ev / loop / "renders.jsonl") if r.get("sha256")}
        for e in load(ev / loop / "evaluated-v2.jsonl"):
            r = rend[(e["newRef"], e["attempt"])]
            loops.append(dict(e, loop=loop, renderFile=str(ev / loop / r["file"]), durationMs=r["durationMs"],
                              text=r["text"], grade=r["grade"]))
    by = defaultdict(list)
    for c in loops:
        by[c["ref"].rsplit("@", 1)[0]].append(c)
    bound, refused = {}, []
    for mid, cs in sorted(by.items()):
        top = max(int(c["newRef"].rsplit("@", 1)[1]) for c in cs)
        latest = [c for c in cs if int(c["newRef"].rsplit("@", 1)[1]) == top]
        ok = sorted([c for c in latest if RANK[c["status"]] < 9], key=lambda c: c["attempt"])
        if ok:
            bound[mid] = ok[0]
        else:
            refused.append({"mediaId": mid, "candidate": latest[0]["newRef"], "reason": "AUTO_FAIL on every attempt "
                            "of the latest candidate version (never bound)",
                            "statuses": {"a%d" % c["attempt"]: c["status"] for c in latest}})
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
    for mid in sorted(set(bound) - found):
        if not any(r["mediaId"] == mid for r in refused):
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
    rep = {"schema": "teka-p08-audioqa-binding/1", "status": "built_unapproved (dry run; nothing published)",
           "eligibility": "AUTO_PASS or HUMAN_REVIEW_REQUIRED (AUTO_FAIL never bound); HRR files still need listening",
           "originalsWithCandidates": len(by), "bound": len(found),
           "boundByStatus": dict(sorted(__import__("collections").Counter(bound[m]["status"] for m in found).items())),
           "boundByLoop": dict(__import__("collections").Counter(bound[m]["loop"] for m in found)),
           "refused": refused, "lessonsAffected": len(lessons),
           "lessonsByMonth": dict(__import__("collections").Counter(l["month"] for l in lessons)), "lessons": lessons,
           "bindings": [{"mediaId": m, "candidate": bound[m]["newRef"], "attempt": bound[m]["attempt"], "loop": bound[m]["loop"],
                         "status": bound[m]["status"], "sha256": bound[m]["sha256"]} for m in sorted(found)]}
    (out / "binding.json").write_text(json.dumps(rep, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps({k: rep[k] for k in ("originalsWithCandidates", "bound", "boundByStatus", "boundByLoop",
                                          "lessonsAffected", "lessonsByMonth")}), "refused", len(refused))


if __name__ == "__main__":
    main(*sys.argv[1:4])
