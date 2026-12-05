#!/usr/bin/env python3
"""Build a portable, offline media review folder. Local files only; approves nothing.

    python3 -I -B docs/v2-phase05/build-media-catalog.py --archive PATH/docs/v2-phase04 --out NEW_DIR

--archive            accepted Phase 04 archive (batch-*/{audio,illustrations}, tutorial-media). Read only.
--manifest           baseline/restored manifest, repeatable. Replaces the defaults found beside the archive.
--runtime-manifest   separate Phase 04 runtime manifest (teka-v2-pilot-media/1), repeatable.
--decisions          prior decision receipt or export, repeatable. Replaces the defaults.
--content            lesson content root (default: this worktree's content/v2).
--edition-use        optional pinned edition use. Replaces every candidate lesson use from --content:
                     {"schema": "teka-edition-use/1", "records": [66 x {"grade": "PS|MS|GS",
                      "date": "YYYY-MM-DD", "title": str,
                      "refs": [{"mediaId": str, "version": int, "sha256": hex, "role": str}]}]}
                     22 dates, each with PS, MS and GS. A use attaches to the exact sha256 only.

Output: NEW_DIR/media-review.html, catalog.js and media/<sha256>.<ext>; open the HTML directly.
Media are identified by the SHA-256 of the bytes actually read. A file whose bytes differ from its
declared digest is listed under its new digest and inherits no earlier decision.
"""
import argparse
import hashlib
import json
import re
import shutil
import sys
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
SHA = re.compile(r"[0-9a-f]{64}")
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,199}")
KINDS = {".webp": "illustration", ".png": "illustration", ".jpg": "illustration",
         ".wav": "audio", ".mp3": "audio", ".ogg": "audio"}
ACCEPTED_TEXT = "Owner accepted this exact candidate hash."
STATUSES = {"accepted": "accepted", "rejected": "rejected", "reject": "rejected", "regenerate": "regenerate"}
DEFAULT_MANIFESTS = (
    "v2-phase03/isolated-pilot-media/manifest.json",
    "v2-phase03-restore/illustrations/manifest.json",
    "v2-phase03/audio-followup/manifest.json",
)
DEFAULT_DECISIONS = (
    "v2-readiness/listening-followup-receipt.json",
    "v2-phase01-r2/evidence/completion/owner-audio-import.json",
)


def read_json(path):
    if path.stat().st_size > 8_000_000:
        raise ValueError(f"too large: {path}")
    return json.loads(path.read_text(encoding="utf-8"))


def text(value):
    return value if isinstance(value, str) else ""


def strings(value):
    return [v for v in value if isinstance(v, str)] if isinstance(value, list) else []


def walk(node, trail=()):
    """Every object in a JSON tree, with the keys leading to it."""
    if isinstance(node, dict):
        yield node, trail
        for key, child in node.items():
            yield from walk(child, trail + (key,))
    elif isinstance(node, list):
        for child in node:
            label = child.get("key") if isinstance(child, dict) else None
            yield from walk(child, trail + ((label,) if isinstance(label, str) else ()))


def lesson_uses(content, warnings):
    """{(mediaId, version): [use]} from every lesson file; authoring request lists are not lessons."""
    uses = {}
    for path in sorted(content.rglob("*.json")):
        doc = read_json(path)
        if not isinstance(doc, dict):
            continue
        fixture = doc["fixture"] if isinstance(doc.get("fixture"), dict) else doc
        lesson = fixture.get("lesson")
        if not isinstance(lesson, dict):
            continue
        base = {"grade": text(fixture.get("grade")), "date": text(fixture.get("plannedDate")),
                "title": text(lesson.get("titleFr")), "file": path.relative_to(content).as_posix()}
        for node, trail in walk(lesson):
            media_id, version = node.get("mediaId"), node.get("version")
            if isinstance(media_id, str) and type(version) is int:
                use = dict(base, role=" · ".join(t for t in trail if t not in ("activities", "params", "choices")))
                found = uses.setdefault((media_id, version), [])
                if use not in found:
                    found.append(use)
    if not uses:
        warnings.append(f"no lesson media reference found under {content}")
    return uses


def edition_uses(path):
    """{(mediaId, version, sha256): [use]} from a pinned edition use file; any defect is fatal."""
    data = read_json(path)
    records = data.get("records") if isinstance(data, dict) else None
    if not isinstance(records, list) or data.get("schema") != "teka-edition-use/1":
        raise ValueError("edition use: expected schema teka-edition-use/1 with a records list")
    if len(records) != 66:
        raise ValueError(f"edition use: expected 66 grade/date records, found {len(records)}")
    uses, slots, pins = {}, set(), {}
    for index, record in enumerate(records):
        where = f"edition use: record {index}"
        if not isinstance(record, dict):
            raise ValueError(f"{where} is not an object")
        grade, day, title, refs = (record.get(k) for k in ("grade", "date", "title", "refs"))
        if grade not in ("PS", "MS", "GS") or not isinstance(day, str) or not text(title):
            raise ValueError(f"{where}: invalid grade, date or title")
        if date.fromisoformat(day).isoformat() != day:
            raise ValueError(f"{where}: date is not YYYY-MM-DD")
        if (grade, day) in slots:
            raise ValueError(f"{where}: duplicate {grade} {day}")
        slots.add((grade, day))
        if not isinstance(refs, list) or not refs:
            raise ValueError(f"{where}: refs must be a non-empty list")
        for ref in refs:
            if not (isinstance(ref, dict) and text(ref.get("mediaId")) and type(ref.get("version")) is int
                    and ref["version"] > 0 and SHA.fullmatch(text(ref.get("sha256"))) and text(ref.get("role"))):
                raise ValueError(f"{where}: ref needs mediaId, version, sha256 and role")
            name = (ref["mediaId"], ref["version"])
            if pins.setdefault(name, ref["sha256"]) != ref["sha256"]:
                raise ValueError(f"{where}: {name[0]}@{name[1]} is pinned to two different digests")
            use = {"grade": grade, "date": day, "title": title, "file": "edition-use", "role": ref["role"]}
            found = uses.setdefault((*name, ref["sha256"]), [])
            if use not in found:
                found.append(use)
    # 66 unique (grade, date) over exactly 22 dates means every date has all three grades.
    days = {day for _, day in slots}
    if len(days) != 22:
        raise ValueError(f"edition use: expected 22 dates with PS, MS and GS, found {len(days)} dates")
    return uses


def locate(folder, entry, digest):
    """The media file of one manifest entry: a plain name inside the manifest's own folder."""
    names = [entry.get("file")] + [f"{digest}{ext}" for ext in KINDS]
    for name in names:
        if not isinstance(name, str) or not NAME.fullmatch(name) or Path(name).suffix not in KINDS:
            continue
        for path in (folder / name, folder / "illustrations" / name, folder / "audio" / name):
            if path.is_file() and not path.is_symlink() and path.resolve().is_relative_to(folder.resolve()):
                return path
    return None


def add_decision(decisions, digest, status, source, node):
    record = {"status": status, "source": source, "date": text(node.get("date")),
              "notes": text(node.get("notes")), "tags": strings(node.get("tags"))}
    found = decisions.setdefault(digest, [])
    if record not in found:
        found.append(record)


def add_manifest(path, source, items, uses, decisions, warnings, pinned=None, tutorial=False):
    data = read_json(path)
    entries = data
    if isinstance(data, dict):
        entries = next((data[k] for k in ("assets", "clips", "audio", "illustrations")
                        if isinstance(data.get(k), list)), None)
    if not isinstance(entries, list):
        warnings.append(f"{source}: unrecognised manifest")
        return
    for entry in entries:
        if not isinstance(entry, dict):
            warnings.append(f"{source}: entry is not an object")
            continue
        media_id = text(entry.get("mediaId") or entry.get("id"))
        declared = text(entry.get("sha256"))
        version = entry.get("version") if type(entry.get("version")) is int else 1
        if not media_id or not SHA.fullmatch(declared):
            warnings.append(f"{source}: entry without id or sha256")
            continue
        file = locate(path.parent, entry, declared)
        if file is None:
            warnings.append(f"{source}: missing file for {media_id}@{version}")
            continue
        digest = hashlib.sha256(file.read_bytes()).hexdigest()
        item = items.setdefault(digest, {
            "sha256": digest, "kind": KINDS[file.suffix], "src": f"media/{digest}{file.suffix}", "path": file,
            "ids": [], "transcripts": [], "alts": [], "tags": [], "sources": [], "uses": [], "modifiedFrom": [],
        })
        if digest != declared and declared not in item["modifiedFrom"]:
            item["modifiedFrom"].append(declared)
            warnings.append(f"{source}: {media_id}@{version} bytes differ from the declared digest")
        for field, value in (("ids", f"{media_id}@{version}"), ("sources", source),
                             ("transcripts", text(entry.get("transcriptFr") or entry.get("transcript"))),
                             ("alts", text(entry.get("altFr")))):
            if value and value not in item[field]:
                item[field].append(value)
        item["tags"] += [t for t in strings(entry.get("tags")) if t not in item["tags"]]
        found = uses.get((media_id, version), []) if pinned is None else pinned.get((media_id, version, digest), [])
        if tutorial and item["kind"] == "audio":
            found = found + [{"grade": "", "date": "", "title": "Tutoriel souris",
                              "file": "tutorial-media/receipt.json", "role": "audio du tutoriel"}]
        item["uses"] += [u for u in found if u not in item["uses"]]
        # Written acceptance applies to the declared bytes only.
        review = entry.get("review")
        if isinstance(review, str) and review.startswith(ACCEPTED_TEXT):
            add_decision(decisions, declared, "accepted", source, {"notes": review})


def add_receipt(path, source, decisions):
    """Any object with an exact digest and a decision; some receipts name the decision by list."""
    for node, trail in walk(read_json(path)):
        digest = node.get("sha256")
        if not isinstance(digest, str) or not SHA.fullmatch(digest):
            continue
        raw = node.get("status", node.get("decision"))
        if raw is None and trail:
            raw = trail[-1]
        if isinstance(raw, str) and raw in STATUSES:
            add_decision(decisions, digest, STATUSES[raw], source, node)


def main():
    parser = argparse.ArgumentParser(description="Build the offline media review folder.")
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--content", type=Path, default=HERE.parents[1] / "content" / "v2")
    parser.add_argument("--manifest", type=Path, action="append")
    parser.add_argument("--runtime-manifest", type=Path, action="append", default=[])
    parser.add_argument("--decisions", type=Path, action="append")
    parser.add_argument("--edition-use", type=Path)
    args = parser.parse_args()

    archive, out = args.archive.resolve(), args.out.resolve()
    if not archive.is_dir() or not args.content.is_dir():
        parser.error("--archive and --content must be directories")
    if out.is_relative_to(archive) or archive.is_relative_to(out):
        parser.error("--out must be separate from the read-only archive")
    if out.exists() and any(out.iterdir()) and not (out / "catalog.js").is_file():
        parser.error("--out must be new, empty, or a previous output of this tool")

    warnings, items, decisions = [], {}, {}
    pinned = edition_uses(args.edition_use.resolve()) if args.edition_use else None
    uses = lesson_uses(args.content.resolve(), warnings) if pinned is None else {}

    def defaults(names):
        found = []
        for name in names:
            path = archive.parent / name
            if path.is_file():
                found.append(path)
            else:
                warnings.append(f"default input absent: {name}")
        return found

    manifests = sorted(archive.glob("batch-*/*/manifest.json"))
    tutorial = archive / "tutorial-media" / "receipt.json"
    manifests += [p for p in (tutorial,) if p.is_file()]
    manifests += args.manifest if args.manifest is not None else defaults(DEFAULT_MANIFESTS)
    manifests += args.runtime_manifest
    for path in manifests:
        path = path.resolve()
        add_manifest(path, "/".join(path.parts[-3:]), items, uses, decisions, warnings,
                     pinned, path == tutorial.resolve())
    for path in args.decisions if args.decisions is not None else defaults(DEFAULT_DECISIONS):
        path = path.resolve()
        add_receipt(path, "/".join(path.parts[-3:]), decisions)
    if not items:
        parser.error("no media found")

    (out / "media").mkdir(parents=True, exist_ok=True)
    for item in items.values():
        target = out / item["src"]
        data = item.pop("path").read_bytes()
        if hashlib.sha256(data).hexdigest() != item["sha256"]:
            raise ValueError("a media file changed during the build")
        target.write_bytes(data)
        # Newest dated decision wins; an undated written acceptance ranks oldest.
        item["history"] = sorted(decisions.get(item["sha256"], []), key=lambda d: d["date"])

    seen = {i.rsplit("@", 1)[0] + "@" + i.rsplit("@", 1)[1] for item in items.values() for i in item["ids"]}
    if pinned is None:
        unresolved = sorted(f"{m}@{v}" for m, v in uses if f"{m}@{v}" not in seen)
    else:
        unresolved = sorted(f"{m}@{v} sha256:{h}" for m, v, h in pinned
                            if h not in items or f"{m}@{v}" not in items[h]["ids"])
    catalog = {"schema": "teka-media-catalog/1", "warnings": warnings, "unresolved": unresolved,
               "items": sorted(items.values(), key=lambda i: (i["kind"], i["ids"][0], i["sha256"]))}
    payload = json.dumps(catalog, ensure_ascii=True, sort_keys=True).replace("<", "\\u003c")
    shutil.copyfile(HERE / "media-review.html", out / "media-review.html")
    (out / "catalog.js").write_text(f"window.TEKA_CATALOG = {payload};\n", encoding="utf-8")

    locked = sum(1 for i in items.values() if i["history"] and i["history"][-1]["status"] == "accepted")
    unused = sum(1 for i in items.values() if not i["uses"])
    print(f"{len(items)} unique media; {locked} previously accepted; {unused} without lesson use; "
          f"{len(unresolved)} unresolved lesson references; {len(warnings)} warnings.")
    for message in warnings:
        print(f"warning: {message}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError) as error:
        print(f"failed: {error}", file=sys.stderr)
        sys.exit(1)
