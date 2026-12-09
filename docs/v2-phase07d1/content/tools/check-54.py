#!/usr/bin/env python3
"""Phase 07-D.1 content §5.5: the 54 unused September audio files stay in the inventory. Read-only: re-hash the first
known copy of each (07-D presence.json), check the 46 are still tracked in Git at this HEAD. usage: check-54.py <repo>"""
import hashlib, json, subprocess, sys
from pathlib import Path
repo = Path(sys.argv[1])
cls = json.loads((repo / "docs/v2-phase07c/content/sept-audio-54-classification.json").read_text())["files"]
pres = json.loads(Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d/content/sept-audio-54/presence.json").read_text())
tracked = set(subprocess.run(["git", "-C", str(repo), "ls-files", "content/v2/phase05b/generated"], capture_output=True, text=True).stdout.split())
MAIN = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu")
rows, bad = [], 0
for f in cls:
    p = pres[f["sha256"]]["first"]
    path = Path(p) if p.startswith("/") else (repo / p if (repo / p).exists() else MAIN / p)
    ok = path.exists() and hashlib.sha256(path.read_bytes()).hexdigest() == f["sha256"]
    git = (p in tracked) if p.startswith("content/") else None
    bad += (not ok) or (git is False)
    rows.append({"sha256": f["sha256"], "mediaRef": f["mediaRef"], "category": f["category"], "path": str(path), "hashOk": ok, "trackedInGit": git})
cats = {}
for r in rows: cats[r["category"]] = cats.get(r["category"], 0) + 1
print(json.dumps({"schema": "teka-v2-p07d1-sept-54-presence/1", "count": len(rows), "categories": cats, "problems": bad, "files": rows}, ensure_ascii=False, indent=1))
sys.exit(1 if bad else 0)
