#!/usr/bin/env python3
"""Integrate ONE Codex-generated illustration into a month's draft content (Phase 4).

Claude Code never draws, crops, recolours, composites or retouches an image. This utility only:
  1. verifies the source's SHA-256, byte count, raster format and pixel size against the asset spec;
  2. copies the original BYTE-FOR-BYTE to content/monthly/<month>/assets/originals/<name>.<ext>;
  3. writes proportional, whole-composition RESIZE-ONLY WebP derivatives (one per spec width) to
     content/monthly/<month>/assets/web/<name>-<width>.webp (Pillow LANCZOS, quality 82, method 6, mode kept);
  4. records the spec, tool versions, every hash / size, and the primary import derivative in
     content/monthly/<month>/assets/manifest.json (entries merged by asset name).

Only the PRIMARY derivative is an import asset (one asset per SHA-256, <= 512 KiB; editorial limits: 8 assets,
2 MiB in total, 4 MiB request). The other widths are PREPARED and unreferenced: they are not imported, not served
and not selected by the current API; the existing CSS displays the primary derivative responsively.

Write boundary and immutability (Root finding M01, stage41_native05):
  - every input is validated BEFORE any filesystem mutation (full-string matches, no trailing newline): a real
    calendar YYYY-MM month (year >= 1), a conservative lower-case slug name, positive distinct integer widths (no
    upscaling) with primaryWidth among them, the source hash / size / format / pixel size, and the editorial text
    fields as assetInput accepts them (altFr and provenanceReference 1-300 characters; licence 1-300 or null);
  - provenance / licence pairing (Root finding M35): the accepted SQL import (migration 0022,
    teka_editorial_import_revision) refuses ((provenanceKind = 'licensed') <> (licence IS NOT NULL)). So
    codex_generated REQUIRES licence null and licensed REQUIRES a licence text; any other pair is refused here.
    Descriptive notes about a generator's service terms belong in `review`, never in `licence`;
  - writes stay under <repo>/content/monthly/<month>/assets/: resolved paths are checked against that boundary and
    any existing symlink on the way (or as a target) is refused;
  - an existing original or derivative is NEVER replaced by different bytes: byte-identical re-runs are idempotent,
    changed content needs a new asset name. A manifest entry's identity (name, generator, generatedUtc, prompt,
    provenanceKind, original, derivatives, primary derivative, tool versions) is immutable; only review-status
    metadata (purpose, review, altFr, provenanceReference, licence) may be updated;
  - files are written atomically (temporary file in the same directory, then rename); nothing is written when
    nothing changes.
If the spec's source path is not readable but the repository already holds the byte-exact original (same SHA-256
and size), that original is the verified source. Writes ONLY under content/monthly/<month>/assets/. No network.
Requires Pillow (host Python).
Usage (repository root): python3 tools/content/prepare_monthly_asset.py [--check] <spec.json>
  --check  validate and compare everything, print the planned actions, write nothing.
"""
import datetime
import hashlib
import io
import json
import os
import re
import sys
import tempfile
from pathlib import Path

import PIL
from PIL import Image, features

ROOT = Path(__file__).resolve().parents[2]
MONTHLY = ROOT / "content" / "monthly"
ASSET_MAX_BYTES = 512 * 1024  # src/shared/contracts/editorial.ts ASSET_MAX_BYTES
REQUIRED = ("name", "month", "sourcePath", "sourceSha256", "sourceBytes", "width", "height", "widths", "primaryWidth",
            "altFr", "provenanceKind", "provenanceReference", "licence", "prompt", "generator", "generatedUtc",
            "purpose", "review")
# Always used with re.fullmatch: a trailing newline is refused (``$`` alone would accept one).
MONTH_RE = re.compile(r"(\d{4})-(0[1-9]|1[0-2])")
NAME_RE = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
SHA_RE = re.compile(r"[0-9a-f]{64}")
SOURCE_FORMATS = {".png": "PNG", ".jpg": "JPEG", ".jpeg": "JPEG", ".webp": "WEBP"}
MUTABLE = ("purpose", "review", "altFr", "provenanceReference", "licence")
PROCESSING = ("Originals copied byte-for-byte from Codex's native output; derivatives are proportional resizes of the "
              "whole composition encoded as WebP (Pillow LANCZOS, quality 82, method 6). No crop, recolour, "
              "compositing, retouching, text or redrawing. Claude Code generated no image.")
DERIVATIVE_USE = ("Only each asset's primaryImportDerivative is an import asset; the existing CSS displays it "
                  "responsively. The other WebP widths are PREPARED and unreferenced: not imported, not served and "
                  "not selected by the current API.")


def refuse(message: str) -> "None":
    raise SystemExit(f"refused: {message}")


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def is_int(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def text_field(spec: dict, key: str, low: int = 1, high: int = 300) -> None:
    value = spec[key]
    if not isinstance(value, str) or value != value.strip() or not (low <= len(value) <= high):
        refuse(f"{key} must be a trimmed string of {low}-{high} characters (editorial assetInput)")


def validate_spec(spec) -> None:
    if not isinstance(spec, dict):
        refuse("spec must be a JSON object")
    missing = [k for k in REQUIRED if k not in spec]
    unknown = sorted(set(spec) - set(REQUIRED))
    if missing or unknown:
        refuse(f"spec keys: missing {missing}, unknown {unknown}")
    if not isinstance(spec["name"], str) or not NAME_RE.fullmatch(spec["name"]) or len(spec["name"]) > 64:
        refuse("name must be a lower-case slug (a-z, 0-9, single hyphens), at most 64 characters")
    month = MONTH_RE.fullmatch(spec["month"]) if isinstance(spec["month"], str) else None
    try:
        if month is None or int(month.group(1)) < 1:
            raise ValueError
        datetime.date(int(month.group(1)), int(month.group(2)), 1)
    except ValueError:
        refuse("month must be a real YYYY-MM month")
    if not isinstance(spec["sourceSha256"], str) or not SHA_RE.fullmatch(spec["sourceSha256"]):
        refuse("sourceSha256 must be 64 lower-case hex characters")
    for key in ("sourceBytes", "width", "height"):
        if not is_int(spec[key]) or spec[key] < 1:
            refuse(f"{key} must be a positive integer")
    widths = spec["widths"]
    if not isinstance(widths, list) or not widths or not all(is_int(w) and w > 0 for w in widths):
        refuse("widths must be a non-empty list of positive integers")
    if len(set(widths)) != len(widths):
        refuse("widths must be distinct")
    if any(w > spec["width"] for w in widths):
        refuse("no upscaling: every width must be <= the source width")
    if not is_int(spec["primaryWidth"]) or spec["primaryWidth"] not in widths:
        refuse("primaryWidth must be one of widths")
    if spec["provenanceKind"] not in ("codex_generated", "licensed"):
        refuse("provenanceKind must be codex_generated or licensed")
    for key in ("altFr", "provenanceReference"):
        text_field(spec, key)
    # assetInput.licence is text(300).nullable(): null records "no licence text", never an invented one.
    if spec["licence"] is not None:
        text_field(spec, "licence")
    # M35: the accepted SQL invariant (0022): licensed <=> licence IS NOT NULL. Never coerced, never reclassified.
    if spec["provenanceKind"] == "codex_generated" and spec["licence"] is not None:
        refuse("codex_generated requires licence null (SQL 0022: licensed <=> licence not null); "
               "put service-terms notes in review")
    if spec["provenanceKind"] == "licensed" and spec["licence"] is None:
        refuse("licensed requires a licence text (SQL 0022: licensed <=> licence not null)")
    for key in ("prompt", "generator", "generatedUtc", "purpose"):
        text_field(spec, key, 1, 10000)
    if not isinstance(spec["review"], dict):
        refuse("review must be an object")
    if not isinstance(spec["sourcePath"], str) or not os.path.isabs(spec["sourcePath"]):
        refuse("sourcePath must be an absolute path")
    if Path(spec["sourcePath"]).suffix.lower() not in SOURCE_FORMATS:
        refuse("source must be .png, .jpg, .jpeg or .webp")


def guarded_dir(month: str) -> Path:
    """The month's assets directory, checked against the boundary BEFORE any mutation."""
    monthly_real = MONTHLY.resolve()
    if not str(monthly_real).startswith(str(ROOT.resolve()) + os.sep):
        refuse("content/monthly escapes the repository")
    base = MONTHLY / month / "assets"
    # Every existing component from the repository root down to originals/ and web/ must be a real directory.
    for path in (ROOT / "content", MONTHLY, MONTHLY / month, base, base / "originals", base / "web"):
        if os.path.islink(path):
            refuse(f"symlink on the write path: {path.relative_to(ROOT)}")
        if path.exists() and not path.is_dir():
            refuse(f"not a directory: {path.relative_to(ROOT)}")
    resolved = base.resolve()
    if resolved != monthly_real / month / "assets":
        refuse("assets directory resolves outside content/monthly/<month>/assets")
    return base


def guarded_file(path: Path) -> "bytes | None":
    """Existing bytes of a target file (None if absent); refuses symlinks and non-regular files."""
    if os.path.islink(path):
        refuse(f"symlink target refused: {path.relative_to(ROOT)}")
    if path.exists():
        if not path.is_file():
            refuse(f"not a regular file: {path.relative_to(ROOT)}")
        return path.read_bytes()
    return None


def load_source(spec: dict, original_dest: Path) -> "tuple[bytes, str]":
    candidates = [("spec sourcePath", Path(spec["sourcePath"])), ("existing repository original", original_dest)]
    for label, path in candidates:
        try:
            if os.path.islink(path) or not path.is_file():
                continue
            data = path.read_bytes()
        except OSError:
            continue
        if len(data) == spec["sourceBytes"] and sha256(data) == spec["sourceSha256"]:
            return data, label
        if label == "spec sourcePath":
            refuse("source hash / size mismatch")
    refuse("source not readable and no byte-exact repository original")
    return b"", ""


def atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".tmp-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        if os.path.islink(path):
            refuse(f"symlink appeared at {path.relative_to(ROOT)}")
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def main(spec_path: str, check: bool) -> None:
    spec = json.loads(Path(spec_path).read_text(encoding="utf-8"))
    validate_spec(spec)
    base = guarded_dir(spec["month"])
    suffix = Path(spec["sourcePath"]).suffix.lower()
    original_dest = base / "originals" / f"{spec['name']}{suffix}"
    existing_original = guarded_file(original_dest)
    source, source_label = load_source(spec, original_dest)

    # Decode and check the source BEFORE any copy.
    im = Image.open(io.BytesIO(source))
    if im.format != SOURCE_FORMATS[suffix]:
        refuse(f"raster format {im.format} does not match {suffix}")
    if getattr(im, "n_frames", 1) != 1:
        refuse("animated or multi-frame source refused")
    im.load()
    if im.size != (spec["width"], spec["height"]):
        refuse(f"pixel size mismatch: {im.size}")
    alpha = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
    mode = "RGBA" if alpha else "RGB"

    planned = []  # (path, bytes) to write
    if existing_original is None:
        planned.append((original_dest, source))
    elif existing_original != source:
        refuse(f"existing different original {original_dest.relative_to(ROOT)}: use a new asset name")

    derivatives = []
    for w in spec["widths"]:
        h = round(im.height * w / im.width)
        buf = io.BytesIO()
        im.convert(mode).resize((w, h), Image.LANCZOS).save(buf, "WEBP", quality=82, method=6)
        data = buf.getvalue()
        check_im = Image.open(io.BytesIO(data))
        out = base / "web" / f"{spec['name']}-{w}.webp"
        derivatives.append({"path": str(out.relative_to(ROOT)), "width": check_im.width, "height": check_im.height,
                            "mode": check_im.mode, "bytes": len(data), "sha256": sha256(data), "mediaType": "image/webp"})
        existing = guarded_file(out)
        if existing is None:
            planned.append((out, data))
        elif existing != data:
            refuse(f"existing different derivative {out.relative_to(ROOT)}: use a new asset name")
    primary = next(d for d in derivatives if d["width"] == spec["primaryWidth"])
    if primary["bytes"] > ASSET_MAX_BYTES:
        refuse(f"primary derivative {primary['bytes']} B exceeds {ASSET_MAX_BYTES} B")

    manifest_path = base / "manifest.json"
    manifest_bytes = guarded_file(manifest_path)
    if manifest_bytes is None:
        manifest = {"month": spec["month"], "processing": PROCESSING, "derivativeUse": DERIVATIVE_USE,
                    "tool": "tools/content/prepare_monthly_asset.py", "assets": []}
    else:
        manifest = json.loads(manifest_bytes.decode("utf-8"))
        if not isinstance(manifest, dict) or manifest.get("month") != spec["month"] or not isinstance(manifest.get("assets"), list):
            refuse("existing manifest is not this month's asset manifest")
        if "derivativeUse" not in manifest:
            manifest = {k: manifest[k] for k in ("month", "processing") if k in manifest} | {"derivativeUse": DERIVATIVE_USE} | {
                k: v for k, v in manifest.items() if k not in ("month", "processing")}

    identity = {
        "name": spec["name"], "generator": spec["generator"], "generatedUtc": spec["generatedUtc"],
        "prompt": spec["prompt"], "provenanceKind": spec["provenanceKind"],
        "original": {"path": str(original_dest.relative_to(ROOT)), "codexSourcePath": spec["sourcePath"],
                     "sha256": spec["sourceSha256"], "bytes": len(source), "width": im.width, "height": im.height,
                     "mode": im.mode},
        "derivatives": derivatives,
        "primaryImportDerivative": {"path": primary["path"], "mediaSha256": primary["sha256"], "bytes": primary["bytes"],
                                    "mediaType": "image/webp"},
    }
    previous = [a for a in manifest["assets"] if isinstance(a, dict) and a.get("name") == spec["name"]]
    if len(previous) > 1:
        refuse("duplicate manifest entries for this name")
    if previous:
        for key, value in identity.items():
            if previous[0].get(key) != value:
                refuse(f"immutable manifest field '{key}' differs: use a new asset name")
        tool_versions = previous[0].get("toolVersions")
    else:
        tool_versions = {"python": sys.version.split()[0], "pillow": PIL.__version__, "libwebp": features.version("webp")}
    entry = {
        "name": identity["name"], "generator": identity["generator"], "generatedUtc": identity["generatedUtc"],
        "prompt": identity["prompt"], "purpose": spec["purpose"], "review": spec["review"], "altFr": spec["altFr"],
        "provenanceKind": identity["provenanceKind"], "provenanceReference": spec["provenanceReference"],
        "licence": spec["licence"], "original": identity["original"], "derivatives": identity["derivatives"],
        "primaryImportDerivative": identity["primaryImportDerivative"], "toolVersions": tool_versions,
    }
    manifest["assets"] = [entry if (isinstance(a, dict) and a.get("name") == spec["name"]) else a for a in manifest["assets"]]
    if not previous:
        manifest["assets"].append(entry)
    new_manifest = (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
    manifest_changed = new_manifest != manifest_bytes
    changed_metadata = [k for k in MUTABLE if previous and previous[0].get(k) != entry[k]]

    report = {"mode": "check" if check else "write", "source": source_label,
              "filesToCreate": [str(p.relative_to(ROOT)) for p, _ in planned],
              "manifestChanged": manifest_changed, "metadataFieldsUpdated": changed_metadata,
              "original": identity["original"]["sha256"], "primary": identity["primaryImportDerivative"],
              "derivatives": [{k: d[k] for k in ("path", "bytes", "sha256")} for d in derivatives]}
    if not check:
        for path, data in planned:
            if guarded_file(path) is not None:
                refuse(f"{path.relative_to(ROOT)} appeared during the run")
            atomic_write(path, data)
        if manifest_changed:
            atomic_write(manifest_path, new_manifest)
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    args = sys.argv[1:]
    check_mode = False
    if args and args[0] == "--check":
        check_mode = True
        args = args[1:]
    if len(args) != 1 or args[0].startswith("--"):
        raise SystemExit("usage: python3 tools/content/prepare_monthly_asset.py [--check] <spec.json>")
    main(args[0], check_mode)
