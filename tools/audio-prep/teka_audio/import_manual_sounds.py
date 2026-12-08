"""Import real sounds the owner downloaded by hand (Freesound / Pixabay). Standard library only; run on the host:

    python3 -I tools/audio-prep/teka_audio/import_manual_sounds.py [--dry-run]

For every entry of <EV>/phase07c/audio/real-sounds/manual-download-list.json whose `requiredFilename` is present in
`manual-inbox/`: hash it and COPY it unmodified into a new folder `originals/<animal>-m<n>/` with a `source.json`
(page, author, licence as listed, sha256, bytes). Never overwrites or deletes: an existing folder with the same bytes is
reported as already imported, with other bytes as a conflict (exit 1). The inbox file is left in place.
Then rebuild the listening package (README). The owner still confirms licence and suitability per file (G4).
"""
import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import sys

ROOT = Path(os.environ.get("TEKA_EVIDENCE_ROOT", "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")) \
    / "phase07c/audio/real-sounds"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    entries = json.loads((ROOT / "manual-download-list.json").read_text(encoding="utf-8"))
    inbox = ROOT / "manual-inbox"
    rc, done = 0, 0
    for e in entries:
        src = inbox / e["requiredFilename"]
        if not src.is_file():
            continue
        data = src.read_bytes()
        digest = sha256(data).hexdigest()
        folder = ROOT / "originals" / e["requiredFilename"].split("__", 1)[0]
        dst = folder / e["requiredFilename"]
        if folder.exists():
            same = dst.exists() and sha256(dst.read_bytes()).hexdigest() == digest
            print(("already imported " if same else "CONFLICT (different bytes, nothing changed) ") + str(folder))
            rc = rc if same else 1
            continue
        meta = {"sound": e["animal"], "sourcePage": e["pageUrl"], "title": e["title"], "author": e["author"],
                "site": e["site"], "licenseShortName": e["licenceAsShownOnPage"],
                "licenceVerifiedOnPageByAgent": e["licenceVerifiedOnPage"],
                "attribution": "« %s » par %s, %s, %s" % (e["title"], e["author"], e["licenceAsShownOnPage"], e["pageUrl"]),
                "sha256": digest, "bytes": len(data), "originalFilename": e["requiredFilename"],
                "importedAtUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "downloadedBy": "owner (manual download; no automated access)", "suitability": e["suitabilityNotes"],
                "agentListened": False, "ownerToConfirm": "licence text on the page, real animal, suitability (G4)"}
        print("import %s  %s  sha256 %s" % (e["requiredFilename"], folder, digest))
        if not a.dry_run:
            folder.mkdir(parents=True)
            shutil.copyfile(src, dst)
            if sha256(dst.read_bytes()).hexdigest() != digest:
                print("copy check failed", dst)
                return 1
            (folder / "source.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        done += 1
    print("imported", done, "(dry run)" if a.dry_run else "")
    return rc


if __name__ == "__main__":
    sys.exit(main())
