#!/usr/bin/env python3
"""TEKA-V2-P07B.1 QA: per-edition ledger of a run-318.sh output dir. usage: ledger.py <out-dir> <engine>
Writes ledger.tsv (one row per visible edition: date, grade, edition id, version, activities played, result, media ok)
and summary.json. Exit 0 only when every edition of the requested days passed; a full run must cover all of them."""
import json, sys, pathlib
out = pathlib.Path(sys.argv[1]); engine = sys.argv[2]
sfx = "" if engine == "chromium" else f"-{engine}"
expected = json.loads((out / "expected.json").read_text())
played = {}
for f in sorted((out / "days").glob(f"*{sfx}.json")):
    if sfx == "" and not f.stem.count("-") == 2:
        continue
    r = json.loads(f.read_text())
    for e in r.get("editions", []):
        played[(e["date"], e["grade"])] = e
rows, passed, failed, missing = [], 0, 0, 0
for e in expected:
    p = played.get((e["date"], e["grade"]))
    if p is None:
        result, acts, media, path, reason = "not-run", "", "", "", ""
        missing += 1
    else:
        result = p["result"]; acts = p.get("activitiesPlayed", ""); path = p.get("path", ""); reason = p.get("reason", "")
        media = "" if "assetsChecked" not in p else f"{p['assetsChecked']}/{p['assetsServed']} assets ok; page {p.get('pageMediaRequests', 0)} req, {p.get('pageMediaFailed', 0)} failed"
        ok_ed = p["editionId"] == e["edition_id"] and p["version"] == e["version_no"]
        if result == "passed" and ok_ed: passed += 1
        else: failed += 1
    rows.append([e["date"], e["grade"], e["edition_id"], e["lesson_key"], str(e["version_no"]), f"{acts}/{e['activity_count']}" if acts != "" else f"-/{e['activity_count']}", result, media, path, reason])
hdr = ["date", "grade", "edition_id", "lesson_key", "version", "activities_played", "result", "media", "path", "reason"]
(out / f"ledger{sfx}.tsv").write_text("\t".join(hdr) + "\n" + "".join("\t".join(map(str, r)) + "\n" for r in rows))
run = [r for r in rows if r[6] != "not-run"]
summary = {"engine": engine, "expected_editions": len(expected), "run": len(run), "passed": passed, "failed": failed, "not_run": missing,
           "dates": len({r[0] for r in run}), "paths": {k: sum(1 for r in run if r[8] == k) for k in sorted({r[8] for r in run})},
           "activities_played": sum(int(r[5].split("/")[0]) for r in run if r[5][0].isdigit())}
(out / f"summary{sfx}.json").write_text(json.dumps(summary, indent=1) + "\n")
print(json.dumps(summary))
sys.exit(0 if failed == 0 and len(run) > 0 else 1)
