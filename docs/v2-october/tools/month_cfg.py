"""Month configuration shared by the docs/v2-october/tools/* scripts (October 2026 first; November 2026 and January 2027 reuse them).

Every tool defaults to October, so an October command line behaves exactly as before. Another month is chosen with
`--month <name>` as the FIRST argument (removed before the tool's own argument parsing):

    python3 -I docs/v2-october/tools/fill-media.py --month november content/v2/november/2026-11-02/PS.json

Nothing here approves, publishes or generates anything.
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
EVIDENCE = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
# Media roots that hold reusable picture bytes, by sha256 (read-only): the 05-B fixture root, the committed 05-B
# generated pictures, the old December root (may be gone), the December r3 root and the October root.
MEDIA_ROOTS = [Path("/private/tmp/teka-v2-phase05b.Wl0K8L/media"), ROOT / "content/v2/phase05b/generated",
               Path("/private/tmp/teka-v2-december.4UZ7zd/media-v2"),
               EVIDENCE / "v2-december-2026-r3/media-root", EVIDENCE / "v2-october-2026/media-root-v1",
               EVIDENCE / "v2-november-2026/media-root-v3"]  # January: November pictures as references and reuse

MONTHS = {
    "october": {
        "name": "october", "label": "October", "mm": "10", "code": "OCT", "batch": "OCT-ILLUS-01",
        "days": (1, 2, 5, 6, 7, 8, 9, 12, 13, 14, 15, 16, 19, 20, 21, 22, 23, 26, 27, 28, 29, 30),
        "content": "content/v2/october", "docs": "docs/v2-october", "evidence": EVIDENCE / "v2-october-2026",
        # Earlier months' new-art manifests whose pictures may be reused: (manifest, batch label).
        "reused": (("content/v2/december/illustration-requests.json", "DEC-ILLUS-01"),),
        "note": "Requests only: no bytes, digests or approval. French audio is a local Piper candidate until listening and rights reviews; new pictures are OCT-ILLUS-01 candidates; reused DEC-ILLUS-01 pictures are December candidates.",
    },
    "november": {
        "name": "november", "label": "November", "mm": "11", "code": "NOV", "batch": "NOV-ILLUS-01",
        "days": (2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 16, 17, 18, 19, 20, 23, 24, 25, 26, 27, 30),
        "content": "content/v2/november", "docs": "docs/v2-november", "evidence": EVIDENCE / "v2-november-2026",
        "reused": (("content/v2/december/illustration-requests.json", "DEC-ILLUS-01"),
                   ("content/v2/october/illustration-requests.json", "OCT-ILLUS-01")),
        "note": "Requests only: no bytes, digests or approval. French audio is a local Piper candidate until listening and rights reviews; new pictures are NOV-ILLUS-01 candidates; reused DEC-ILLUS-01 and OCT-ILLUS-01 pictures are December and October candidates.",
    },
    "january": {
        "name": "january", "label": "January", "year": "2027", "mm": "01", "code": "JAN", "batch": "JAN-ILLUS-01",
        "days": (5, 6, 7, 8, 11, 12, 13, 14, 15, 18, 19, 20, 21, 22, 25, 26, 27, 28, 29),
        "content": "content/v2/january", "docs": "docs/v2-january", "evidence": EVIDENCE / "v2-january-2027",
        "reused": (("content/v2/december/illustration-requests.json", "DEC-ILLUS-01"),
                   ("content/v2/october/illustration-requests.json", "OCT-ILLUS-01"),
                   ("content/v2/november/illustration-requests.json", "NOV-ILLUS-01")),
        "note": "Requests only: no bytes, digests or approval. French audio is a local Piper candidate until listening and rights reviews; new pictures are JAN-ILLUS-01 candidates; reused DEC-ILLUS-01, OCT-ILLUS-01 and NOV-ILLUS-01 pictures are December, October and November candidates.",
    },
}
for _m in MONTHS.values():
    _m.setdefault("year", "2026")
    _m["dates"] = ["%s-%s-%02d" % (_m["year"], _m["mm"], d) for d in _m["days"]]
    _m["prefix"] = "MED2-%s-ART-" % _m["code"]

# Local-art prefixes the grammar accepts (each month renders its own ids; earlier months' ids are reused as is).
ART_PREFIXES = tuple(m["prefix"] for m in MONTHS.values())


def pop_month(argv):
    """(month config, remaining argv). `--month NAME` must come first; default october."""
    argv = list(argv)
    name = "october"
    if argv[:1] == ["--month"]:
        if len(argv) < 2 or argv[1] not in MONTHS:
            raise SystemExit("--month must be one of %s" % ", ".join(MONTHS))
        name = argv[1]
        argv = argv[2:]
    return MONTHS[name], argv


def manifest_assets(root):
    """Illustration/audio records of a media root's manifest.json ([] when absent; list or {"assets": [...]})."""
    import json
    f = root / "manifest.json"
    if not f.is_file():
        return []
    d = json.loads(f.read_text(encoding="utf-8"))
    return d.get("assets", []) if isinstance(d, dict) else [x for x in d if isinstance(x, dict) and "mediaId" in x]
