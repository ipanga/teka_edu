#!/usr/bin/env python3
"""Deterministic smoke check of the consolidated review. No network, no browser, nothing approved.

    python3 -I -B docs/v2-phase05c/consolidated-review-smoke.py

Builds the review twice into temporary folders (repo inputs only, no --previous-catalog) and checks:
52 new assets (6 illustrations, 46 WAV), exact SHA-256 of every copied file, identical output on both builds,
every right pending, no earlier decision invented for new bytes, no external URL or network API in the page,
and that the page keeps the Phase 05 gallery's store key and export schema so earlier decisions stay valid.
"""
import hashlib
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
failures = []


def check(name, ok, detail=""):
    print(("pass  " if ok else "FAIL  ") + name + (f" — {detail}" if detail and not ok else ""))
    if not ok:
        failures.append(name)


def build(out):
    run = subprocess.run([sys.executable, "-I", "-B", str(HERE / "build-consolidated-review.py"), "--out", str(out)],
                         capture_output=True, text=True)
    return run


def main():
    with tempfile.TemporaryDirectory() as a, tempfile.TemporaryDirectory() as b:
        first, second = Path(a) / "o", Path(b) / "o"
        r1, r2 = build(first), build(second)
        check("build succeeds twice", r1.returncode == 0 and r2.returncode == 0, r1.stderr + r2.stderr)
        if failures:
            return
        raw = (first / "catalog.js").read_text(encoding="utf-8")
        catalog = json.loads(raw[raw.index("{"):raw.rindex("}") + 1])
        items = catalog["items"]
        new = [i for i in items if "nouveau" in i["scope"]]
        check("52 new assets: 6 illustrations, 46 audio",
              len(new) == 52 and sum(i["kind"] == "illustration" for i in new) == 6 and sum(i["kind"] == "audio" for i in new) == 46)
        check("deterministic: same catalog bytes", raw == (second / "catalog.js").read_text(encoding="utf-8"))
        check("deterministic: same media tree",
              sorted(p.name for p in (first / "media").iterdir()) == sorted(p.name for p in (second / "media").iterdir()))
        bad = [i["sha256"] for i in items if i["hasBytes"]
               and hashlib.sha256((first / i["src"]).read_bytes()).hexdigest() != i["sha256"]]
        check("every copied file matches its SHA-256", not bad, str(bad[:2]))
        check("every new asset passed the automated technical check", all(i["technical"]["automated"] for i in new))
        check("every right is pending", all(i["rights"]["status"] == "pending" for i in items))
        check("global approvals are none", catalog["releaseApproval"] == "none" and catalog["rightsApproval"] == "none")
        check("no decision invented for new bytes", all(i["history"] == [] for i in new))
        check("every new asset has a use", all(i["uses"] for i in new), str([i["ids"][0] for i in new if not i["uses"]][:3]))
        piper = [i for i in new if i["kind"] == "audio"]
        check("new audio names the exact voice", all(i["provenance"].get("voice") == "piper.fr_FR-siwis-medium.hifi92-ft.cf910fb" for i in piper))
        check("new art says generated", all("OpenAI" in i["provenance"].get("renderer", "") for i in new if i["kind"] == "illustration"))
        check("no catalog warning", not catalog["warnings"], str(catalog["warnings"][:2]))

        # Corrected edition index: exactly the 22 version-2 editions over 15 dates, against the repository files.
        gen = json.loads((ROOT / "content/v2/phase05b/generated/lessons.json").read_text(encoding="utf-8"))["editions"]
        overlay = json.loads((ROOT / "content/v2/phase05b/editions.json").read_text(encoding="utf-8"))["editions"]
        index = catalog.get("editionIndex", [])
        check("golden holds 22 editions over 15 dates", len(gen) == 22 and len(overlay) == 22 and len({e["plannedDate"] for e in gen}) == 15)
        check("index ids equal golden ids", sorted(e["lessonId"] for e in index) == sorted(e["lessonId"] for e in gen) == sorted(e["lessonId"] for e in overlay))
        want = {e["lessonId"]: (e["version"], e["grade"], e["plannedDate"], e["lesson"]["titleFr"]) for e in gen}
        check("index version/grade/date/title equal golden",
              all(want[e["lessonId"]] == (e["version"], e["grade"], e["date"], e["title"]) for e in index))
        check("grade counts PS 5, MS 10, GS 7", [sum(e["grade"] == g for e in index) for g in ("PS", "MS", "GS")] == [5, 10, 7])
        check("counts say 22 editions, 15 dates", catalog["counts"].get("editions") == 22 and catalog["counts"].get("editionDates") == 15)
        shas = {i["sha256"] for i in items}
        check("every edition has pins and every pin is a catalog digest",
              all(e["pins"] and all(p["sha256"] in shas for p in e["pins"]) for e in index))
        check("every new asset is pinned by an edition", all(any(p["sha256"] == i["sha256"] for e in index for p in e["pins"]) for i in new))

        page = (first / "consolidated-review.html").read_text(encoding="utf-8")
        code = page + raw
        check("no external URL in page or catalog", not re.search(r"(?:https?:)?//[A-Za-z0-9]", re.sub(r"https?://www\.w3\.org\S*", "", code)))
        check("CSP forbids network", "connect-src 'none'" in page and "default-src 'none'" in page)
        check("no network API", not re.search(r"\b(fetch|XMLHttpRequest|WebSocket|sendBeacon|EventSource)\b", page))
        check("no innerHTML", "innerHTML" not in page)
        old = (ROOT / "docs/v2-phase05/media-review.html").read_text(encoding="utf-8")
        for token in ('"teka-media-validator/1"', '"teka-media-validation/1"', '"teka-media-review-opinions/1"'):
            check(f"keeps Phase 05 token {token}", token in page and token in old)
        check("page is French", '<html lang="fr">' in page)
        check("page never offers a rights approval control", "rightsApproval: \"none\"" in page)
    print("FAILED" if failures else "ALL PASSED")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
