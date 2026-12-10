#!/usr/bin/env python3
"""Phase 08.3 (review M1): id@version refs that name more than one sha256 ACROSS ALL HISTORICAL MANIFESTS.

    python3 -I scan_historical_refs.py --root <dir> [--root <dir> ...] --content <repo content/v2> --out <new file>
    python3 -I scan_historical_refs.py ... --check <committed file>          (exit 1 when it differs)

teka_audio/versions.py load_legacy (TD-52) only sees the Phase 08 batch and its two correction loops. Media roots,
fixture stores and release manifests of earlier phases also re-used an id@version for other bytes (audio and art).
This scanner reads every `manifest.json` (schema teka-v2-pilot-media/1 or release, `assets[{mediaId, version,
sha256}]`, or a bare list of such entries as in content/v2/phase05b/generated) under the given roots and lists every ref with two or more sha256, with the manifests that state each one.
Output schema teka-v2-ambiguous-refs/1 with `scope: historical-manifests` and `usedByContent` (refs that lesson sources
under --content name). Consumers (reconcile_candidate.py --historical-refs, package builder): such a ref is accepted
ONLY where it is pinned by sha256 (a pinned lesson, a sha-keyed decision) and never resolved by id@version alone.
"""
import argparse
import collections
import glob
import hashlib
import json
import os
import re
import sys

SCHEMA = "teka-v2-ambiguous-refs/1"


RECORD_DIR = re.compile(r"^(media-root|local-art|audio-ws)[^/]*$")


def record_file(dirpath, name):
    """A JSON record file outside manifest.json (review #6 MINOR-1): any *.json directly inside a media-root*,
    local-art* or audio-ws* directory (or its out/ subdirectory). The Python environment under audio-ws/py is ignored."""
    if not name.endswith(".json") or name == "manifest.json":
        return False
    parts = dirpath.replace(os.sep, "/").split("/")
    if "py" in parts or "node_modules" in parts:
        return False
    return bool(RECORD_DIR.match(parts[-1]) or (parts[-1] == "out" and len(parts) > 1 and RECORD_DIR.match(parts[-2])))


def entries(doc):
    if isinstance(doc, list):
        return doc
    if isinstance(doc, dict):
        for key in ("assets", "records"):
            if isinstance(doc.get(key), list):
                return doc[key]
    return None


def scan(roots, records=True):
    """ref -> sha256 -> {file digest}; ref -> kind; manifest digests; record-file digests; (ref, sha) -> eligibilities.

    manifest.json files anywhere under the roots (assets[] or a bare list), plus, with records=True, JSON record files
    in media-root*/local-art*/audio-ws* directories (assets[], records[] or a bare list of {mediaId, version, sha256})."""
    shas = collections.defaultdict(lambda: collections.defaultdict(set))
    kinds, manifests, record_files = {}, [], []
    elig = collections.defaultdict(set)
    for root in roots:
        for dirpath, _dirs, files in os.walk(root):
            for name in files:
                is_manifest = name == "manifest.json"
                if not is_manifest and not (records and record_file(dirpath, name)):
                    continue
                p = os.path.join(dirpath, name)
                if os.path.getsize(p) > 20 * 1024 * 1024:
                    continue
                try:
                    with open(p, "rb") as handle:
                        raw = handle.read()
                    doc = json.loads(raw)
                except (OSError, ValueError):
                    continue
                assets = entries(doc) if not is_manifest else (doc.get("assets") if isinstance(doc, dict) else (doc if isinstance(doc, list) else None))
                if not isinstance(assets, list):
                    continue
                digest = hashlib.sha256(raw).hexdigest()
                used = False
                for a in assets:
                    if isinstance(a, dict) and isinstance(a.get("mediaId"), str) and isinstance(a.get("version"), int) and isinstance(a.get("sha256"), str):
                        ref = "%s@%d" % (a["mediaId"], a["version"])
                        shas[ref][a["sha256"]].add(digest)
                        if a.get("kind"):
                            kinds[ref] = a.get("kind")
                        elig[(ref, a["sha256"])].add(a.get("releaseEligibility") or ("manifest" if is_manifest else "unstated"))
                        used = True
                if used:
                    (manifests if is_manifest else record_files).append(digest)
    return shas, kinds, sorted(set(manifests)), sorted(set(record_files)), elig


def content_refs(content):
    refs = set()
    for f in glob.glob(os.path.join(content, "**", "*.json"), recursive=True):
        with open(f, encoding="utf-8") as handle:
            t = handle.read()
        for m in re.finditer(r'"mediaId":\s*"([^"]+)"[^{}]*?"version":\s*(\d+)', t):
            refs.add("%s@%s" % (m.group(1), m.group(2)))
    return refs


def build_pins(used_amb, build_roots, lessons):
    """ref -> the ONE sha256 the reviewed build roots give it, cross-checked with the lessons-318 inventory pins."""
    if not build_roots:
        return {}
    root_shas = scan(build_roots, records=False)[0]
    inv = collections.defaultdict(set)
    if lessons:
        with open(lessons) as handle:
            for les in json.load(handle)["lessons"]:
                for m in les.get("media") or []:
                    inv["%s@%s" % (m["id"], m["version"])].add(m["sha256"])
    pins = {}
    for r in used_amb:
        got = set(root_shas.get(r, {}))
        if not got:
            continue  # not in any release month root: no pin, so the package builder refuses it outright
        if len(got) != 1:
            raise SystemExit("REFUSED: %s has %d sha256 in the build roots" % (r, len(got)))
        sha = next(iter(got))
        if r in inv and inv[r] != {sha}:
            raise SystemExit("REFUSED: %s build-root sha differs from the lessons inventory" % r)
        pins[r] = sha
    return pins


def build(roots, content, build_roots=(), lessons=None):
    shas, kinds, manifests, record_files, elig = scan(roots)
    amb = {r: s for r, s in shas.items() if len(s) > 1}
    used = content_refs(content)
    used_amb = sorted(r for r in amb if r in used)
    pins = build_pins(used_amb, build_roots, lessons)
    # refs with at least one sha256 seen ONLY in isolated_evaluation_only records (never release-eligible bytes)
    isolated = sorted(r for r in amb if any(elig[(r, x)] == {"isolated_evaluation_only"} for x in amb[r]))
    return {"pins": pins,
            "pinsNote": "ref -> the sha256 accepted for it: the single sha of the reviewed month build roots (the Phase "
                        "08 readiness roots), equal to the lessons-318 inventory pin where present. The package builder "
                        "refuses an edition that pins a listed ref to any other sha (historical_ambiguous_ref).",
            "schema": SCHEMA, "scope": "historical-manifests",
            "note": "Review M1 (Phase 08.3), extended by review #6 MINOR-1: refs naming two or more sha256 across "
                    "historical manifest.json files AND media-root/local-art/audio-ws JSON records. Accepted only where "
                    "pinned by sha256; never resolved by id@version alone. NOT HERMETIC: the list depends on the "
                    "evidence tree scanned; --check fails (exit 1) when new records change it, so the build gate "
                    "fails closed until the list is regenerated and reviewed.",
            "manifestsScanned": len(manifests), "manifestSha256": manifests,
            "recordFilesScanned": len(record_files), "recordFileSha256": record_files,
            "count": len(amb),
            "usedByContent": used_amb,
            "usedByContentByKind": dict(sorted(collections.Counter(kinds.get(r) or "unknown" for r in used_amb).items())),
            "refusedUnpinned": sorted(r for r in used_amb if r not in pins),
            "withIsolatedEvaluationOnlyBytes": isolated,
            "refs": {r: sorted(amb[r]) for r in sorted(amb)}}


def text(doc):
    return json.dumps(doc, indent=1, sort_keys=True) + "\n"


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--root", action="append", required=True)
    p.add_argument("--content", required=True)
    p.add_argument("--build-root", action="append", default=[])
    p.add_argument("--lessons")
    g = p.add_mutually_exclusive_group(required=True)
    g.add_argument("--out")
    g.add_argument("--check")
    a = p.parse_args(argv)
    doc = build(a.root, a.content, a.build_root, a.lessons)
    if a.out:
        fd = os.open(a.out, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644)
        with os.fdopen(fd, "w") as handle:
            handle.write(text(doc))
        print(json.dumps({"out": a.out, "count": doc["count"], "usedByContent": len(doc["usedByContent"]),
                          "byKind": doc["usedByContentByKind"], "manifests": doc["manifestsScanned"],
                          "recordFiles": doc["recordFilesScanned"], "pins": len(doc["pins"]),
                          "refusedUnpinned": len(doc["refusedUnpinned"])}))
        return 0
    with open(a.check) as handle:
        old = json.load(handle)
    same = all(old.get(k) == doc[k] for k in ("refs", "usedByContent", "pins", "refusedUnpinned", "withIsolatedEvaluationOnlyBytes"))
    print(json.dumps({"check": a.check, "identical": same, "count": doc["count"]}))
    return 0 if same else 1


if __name__ == "__main__":
    sys.exit(main())
