#!/usr/bin/env python3
"""LOCAL FIXTURE ONLY: stage one batch's candidate media into a private pilot media root.

Usage and guarantees: STAGE-LOCAL-MEDIA.md beside this file. No network, no server, no database,
no credentials. Staging means availability for isolated evaluation; it is not an approval.
Run with `python3 -I`.
"""

import argparse
import fcntl
import hashlib
import json
import os
import re
import stat
import sys
import tempfile
import unicodedata

SCHEMA = "teka-v2-pilot-media/1"
ELIGIBILITY = "isolated_evaluation_only"
# Mirrors of src/server/v2/pilot/media.ts and src/shared/contracts/v2/media.ts.
MANIFEST_MAX_BYTES = 1536 * 1024
MAX_ASSETS = 2048
ILLUSTRATION_MAX_BYTES = 2 * 1024 * 1024
AUDIO_MAX_BYTES = 8 * 1024 * 1024
INPUT_MAX_BYTES = 4 * 1024 * 1024

SCRATCH_RE = re.compile(r"/private/tmp/teka-v2-phase04\.[A-Za-z0-9]{6,}")
MEDIA_ID_RE = re.compile(r"MED2-[A-Z0-9]+(?:-[A-Z0-9]+)*")
SHA_RE = re.compile(r"[0-9a-f]{64}")
EXT = {"image/webp": "webp", "image/png": "png", "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/wav": "wav"}
AUDIO_FIELDS = ("mediaId", "version", "kind", "mime", "sha256", "bytes", "releaseEligibility", "transcriptFr", "durationMs")
UNSAFE_TEXT = re.compile(
    r"<\s*[A-Za-z!/?]|&#?[A-Za-z0-9]+;|[A-Za-z][A-Za-z0-9+.-]*://"
    r"|\b(?:javascript|vbscript|data|file|blob|about):|\bwww\.\S|\{\{|\}\}|\$\{|\{%|%\}",
    re.IGNORECASE,
)


class Refusal(Exception):
    pass


def require(condition, code):
    if not condition:
        raise Refusal(code)


def read_regular(path, label, maximum):
    """Bytes of a regular, non-symlink, non-empty, bounded file."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except OSError:
        raise Refusal(f"{label}:unreadable") from None
    with os.fdopen(fd, "rb") as handle:
        info = os.fstat(handle.fileno())
        require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= maximum, f"{label}:not_a_bounded_regular_file")
        data = handle.read(maximum + 1)
    require(len(data) == info.st_size, f"{label}:changed_while_reading")
    return data


def unique_object(pairs):
    out = dict(pairs)
    require(len(out) == len(pairs), "json:duplicate_key")
    return out


def parse_json(data, label):
    try:
        return json.loads(data.decode("utf-8"), object_pairs_hook=unique_object)
    except (UnicodeDecodeError, ValueError):
        raise Refusal(f"{label}:invalid_json") from None


def is_int(value, low, high):
    return type(value) is int and low <= value <= high


def check_text(value, maximum, label, multiline=False):
    require(isinstance(value, str) and value.strip() != "" and value == value.strip(), f"{label}:empty_or_edge_space")
    # The runtime limit counts UTF-16 code units.
    require(len(value.encode("utf-16-le", "surrogatepass")) // 2 <= maximum, f"{label}:too_long")
    require(unicodedata.is_normalized("NFC", value), f"{label}:not_nfc")
    body = value.replace("\n", "") if multiline else value
    require(
        not any(unicodedata.category(c) in ("Cc", "Cf", "Cs", "Zl", "Zp") for c in body),
        f"{label}:control_character",
    )
    require(not UNSAFE_TEXT.search(value), f"{label}:unsafe_text")


def check_identity(media_id, version, label):
    require(isinstance(media_id, str) and len(media_id) <= 48 and MEDIA_ID_RE.fullmatch(media_id), f"{label}:media_id")
    require(is_int(version, 1, 1_000_000), f"{label}:version")
    return f"{media_id}@{version}"


def webp_size(data):
    """(width, height) of a WebP file, or None."""
    if len(data) < 30 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        return None
    if int.from_bytes(data[4:8], "little") + 8 != len(data):
        return None
    chunk = data[12:16]
    if chunk == b"VP8X":
        return (int.from_bytes(data[24:27], "little") + 1, int.from_bytes(data[27:30], "little") + 1)
    if chunk == b"VP8 " and data[23:26] == b"\x9d\x01\x2a":
        return (int.from_bytes(data[26:28], "little") & 0x3FFF, int.from_bytes(data[28:30], "little") & 0x3FFF)
    if chunk == b"VP8L" and data[20] == 0x2F:
        bits = int.from_bytes(data[21:25], "little")
        return ((bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1)
    return None


def checked_bytes(path, entry, maximum, label):
    require(isinstance(entry["sha256"], str) and SHA_RE.fullmatch(entry["sha256"]), f"{label}:sha256_format")
    require(is_int(entry["bytes"], 1, maximum), f"{label}:declared_size")
    data = read_regular(path, label, maximum)
    require(len(data) == entry["bytes"], f"{label}:size_mismatch")
    require(hashlib.sha256(data).hexdigest() == entry["sha256"], f"{label}:digest_mismatch")
    return data


def load_requests(raw):
    require(isinstance(raw, dict) and isinstance(raw.get("requests"), list) and raw["requests"], "requests:shape")
    out = {}
    for item in raw["requests"]:
        require(isinstance(item, dict) and item.get("kind") in ("audio", "illustration"), "requests:entry")
        key = check_identity(item.get("mediaId"), item.get("version"), "requests")
        require(key not in out, f"requests:duplicate:{key}")
        out[key] = item
    return out


def load_audio(raw, pilot_dir, requests):
    require(isinstance(raw, list), "audio:not_an_array")
    entries, provenance, files = {}, [], {}
    for item in raw:
        require(isinstance(item, dict), "audio:entry")
        key = check_identity(item.get("mediaId"), item.get("version"), "audio")
        require(set(item) - {"provenance"} == set(AUDIO_FIELDS), f"audio:unexpected_fields:{key}")
        require(key not in entries, f"audio:duplicate:{key}")
        request = requests.get(key)
        require(request is not None and request["kind"] == "audio", f"audio:not_requested:{key}")
        require(item["kind"] == "audio" and item["mime"] == "audio/wav", f"audio:kind_or_mime:{key}")
        require(item["releaseEligibility"] == ELIGIBILITY, f"audio:eligibility:{key}")
        require(item["transcriptFr"] == request.get("transcriptFr"), f"audio:transcript_mismatch:{key}")
        check_text(item["transcriptFr"], 2000, f"audio:transcript:{key}", multiline=True)
        require(is_int(item["durationMs"], 200, 600_000), f"audio:duration:{key}")
        require(isinstance(item["sha256"], str) and SHA_RE.fullmatch(item["sha256"]), f"audio:sha256_format:{key}")
        name = f"{item['sha256']}.wav"
        data = checked_bytes(os.path.join(pilot_dir, name), item, AUDIO_MAX_BYTES, f"audio:{key}")
        require(data[:4] == b"RIFF" and data[8:12] == b"WAVE", f"audio:not_wav:{key}")
        entries[key] = {field: item[field] for field in AUDIO_FIELDS}
        files[name] = data
        provenance.append({"mediaId": item["mediaId"], "version": item["version"], "sha256": item["sha256"],
                           "provenance": item.get("provenance")})
    return entries, provenance, files


def load_illustrations(raw, requests):
    require(isinstance(raw, list), "illustrations:not_an_array")
    entries, provenance, files = {}, [], {}
    for item in raw:
        require(isinstance(item, dict), "illustrations:entry")
        key = check_identity(item.get("id"), item.get("version"), "illustrations")
        require(key not in entries, f"illustrations:duplicate:{key}")
        require(item.get("releaseEligibility") == ELIGIBILITY, f"illustrations:eligibility:{key}")
        request = requests.get(key)
        if request is not None:
            require(request["kind"] == "illustration" and request.get("altFr") == item.get("altFr"),
                    f"illustrations:request_mismatch:{key}")
        check_text(item.get("altFr"), 250, f"illustrations:alt:{key}")
        require(len(item["altFr"]) >= 3, f"illustrations:alt_too_short:{key}")
        width, height = item.get("widthPx"), item.get("heightPx")
        require(is_int(width, 64, 4096) and is_int(height, 64, 4096), f"illustrations:dimensions:{key}")
        source = item.get("path")
        require(isinstance(source, str) and os.path.isabs(source) and source.endswith(".webp"),
                f"illustrations:path:{key}")
        require("sha256" in item and "bytes" in item, f"illustrations:missing_digest_or_size:{key}")
        data = checked_bytes(source, item, ILLUSTRATION_MAX_BYTES, f"illustrations:{key}")
        require(webp_size(data) == (width, height), f"illustrations:dimension_mismatch:{key}")
        entries[key] = {
            "mediaId": item["id"], "version": item["version"], "kind": "illustration", "mime": "image/webp",
            "sha256": item["sha256"], "bytes": item["bytes"], "widthPx": width, "heightPx": height,
            "altFr": item["altFr"], "releaseEligibility": ELIGIBILITY,
        }
        files[f"{item['sha256']}.webp"] = data
        provenance.append({"mediaId": item["id"], "version": item["version"], "sha256": item["sha256"],
                           "source": item.get("source"), "status": item.get("status")})
    return entries, provenance, files


def merge(previous, candidates):
    """Previous entries stay untouched and in order; a differing entry for a known ref is refused."""
    by_ref = {}
    for entry in previous:
        require(isinstance(entry, dict) and entry.get("kind") in ("audio", "illustration")
                and entry.get("mime") in EXT and entry.get("releaseEligibility") == ELIGIBILITY,
                "manifest:previous_entry_invalid")
        key = check_identity(entry.get("mediaId"), entry.get("version"), "manifest")
        require(key not in by_ref, f"manifest:duplicate_ref:{key}")
        by_ref[key] = entry
    added = []
    for key, entry in candidates.items():
        if key in by_ref:
            require(by_ref[key] == entry, f"manifest:conflicting_metadata:{key}")
        else:
            by_ref[key] = entry
            added.append(entry)
    assets = list(previous) + added
    require(len(assets) <= MAX_ASSETS, "manifest:too_many_assets")
    fingerprints = {}
    for entry in assets:
        fields = ("kind", "mime", "bytes") + (
            ("widthPx", "heightPx") if entry["kind"] == "illustration" else ("durationMs", "transcriptFr"))
        fingerprint = tuple(entry.get(f) for f in fields)
        require(fingerprints.setdefault(entry.get("sha256"), fingerprint) == fingerprint,
                f"manifest:alias_file_mismatch:{entry.get('mediaId')}")
    return by_ref, assets, len(added)


def write_atomic(path, data, replace):
    """Temporary file in the same directory, fsync, then replace, or link so nothing is overwritten."""
    fd, temporary = tempfile.mkstemp(prefix=".stage-", dir=os.path.dirname(path))
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        if replace:
            os.replace(temporary, path)
        else:
            os.link(temporary, path)
    finally:
        if os.path.lexists(temporary):
            os.unlink(temporary)


def private_path(path, scratch, label):
    """An absolute path, free of symlinks and "..", strictly inside the scratch directory."""
    require(os.path.isabs(path) and os.path.realpath(path) == path and path.startswith(scratch + os.sep),
            f"{label}:not_a_resolved_path_inside_scratch")
    require(os.path.isdir(os.path.dirname(path)), f"{label}:parent_missing")
    return path


def stage(args):
    scratch = args.scratch
    require(SCRATCH_RE.fullmatch(scratch) and os.path.realpath(scratch) == scratch and os.path.isdir(scratch),
            "scratch:not_a_private_tmp_teka_v2_phase04_directory")
    require(os.stat(scratch).st_uid == os.getuid(), "scratch:not_owned_by_caller")
    manifest_path = private_path(args.manifest, scratch, "manifest")
    require(os.path.basename(manifest_path) == "manifest.json", "manifest:must_be_named_manifest.json")
    receipt_path = private_path(args.receipt, scratch, "receipt")
    require(not os.path.lexists(receipt_path), "receipt:already_exists")
    media_root = os.path.dirname(manifest_path)
    require(os.path.dirname(receipt_path) != media_root, "receipt:inside_media_root")

    batch_dir = private_path(os.path.join(scratch, f"batch-{args.batch}"), scratch, "batch")
    pilot_dir = private_path(os.path.join(batch_dir, "pilot"), scratch, "pilot")

    inputs, digests = {}, {}
    for name in ("media-requests.json", "staged-illustrations.json", "missing-illustrations.json",
                 "pilot/pilot-audio.json"):
        data = read_regular(os.path.join(batch_dir, name), name, INPUT_MAX_BYTES)
        inputs[name] = parse_json(data, name)
        digests[name] = hashlib.sha256(data).hexdigest()

    require(inputs["missing-illustrations.json"] == [], "illustrations:missing_list_not_empty")
    requests = load_requests(inputs["media-requests.json"])
    audio, audio_provenance, files = load_audio(inputs["pilot/pilot-audio.json"], pilot_dir, requests)
    art, art_provenance, art_files = load_illustrations(inputs["staged-illustrations.json"], requests)
    files.update(art_files)

    uncovered = [k for k, r in requests.items() if r["kind"] == "audio" and k not in audio]
    require(not uncovered, f"audio:requests_without_audio:{len(uncovered)}:{','.join(uncovered[:5])}")

    # Lock the media root itself, so no extra file appears in it.
    lock = os.open(media_root, os.O_RDONLY)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX)
        previous = []
        if os.path.lexists(manifest_path):
            current = parse_json(read_regular(manifest_path, "manifest", MANIFEST_MAX_BYTES), "manifest")
            require(isinstance(current, dict) and set(current) == {"schema", "assets"}
                    and current["schema"] == SCHEMA and isinstance(current["assets"], list), "manifest:shape")
            previous = current["assets"]
        by_ref, assets, added = merge(previous, {**audio, **art})

        for key, request in requests.items():
            if request["kind"] == "illustration":
                entry = by_ref.get(key)
                require(entry is not None and entry["kind"] == "illustration"
                        and entry.get("altFr") == request.get("altFr"), f"illustrations:request_unsatisfied:{key}")

        text = json.dumps({"schema": SCHEMA, "assets": assets}, ensure_ascii=False, separators=(",", ":"))
        manifest_bytes = (text + "\n").encode("utf-8")
        require(len(manifest_bytes) <= MANIFEST_MAX_BYTES, "manifest:too_large")

        # Everything is validated; only now write. Media first, so the manifest never names absent bytes.
        for name, data in files.items():
            target = os.path.join(media_root, name)
            if os.path.lexists(target):
                require(read_regular(target, f"media:{name}", len(data)) == data, f"media:existing_file_differs:{name}")
            else:
                write_atomic(target, data, replace=False)

        receipt = {
            "tool": "teka-v2-stage-local-media/1",
            "batch": args.batch,
            "scope": ELIGIBILITY,
            "humanMediaApproval": "none",
            "humanCurriculumApproval": "none",
            "inputSha256": digests,
            "manifestSha256": hashlib.sha256(manifest_bytes).hexdigest(),
            "manifestAssets": len(assets),
            "addedAssets": added,
            "audioCandidates": audio_provenance,
            "illustrationCandidates": art_provenance,
        }
        # The receipt is written before the manifest: provenance is never lost once an entry is live.
        # If the manifest replace then fails, its manifestSha256 will not match; rerun with a new receipt.
        write_atomic(receipt_path, (json.dumps(receipt, ensure_ascii=False, indent=2) + "\n").encode("utf-8"),
                     replace=False)
        write_atomic(manifest_path, manifest_bytes, replace=True)
    finally:
        os.close(lock)

    print(f"[stage-local-media] batch {args.batch}: {len(audio)} audio, {len(art)} illustrations checked; "
          f"{added} entries added, {len(assets)} total. Local only; nothing approved.")


def main():
    parser = argparse.ArgumentParser(description="Stage one batch of local pilot media. No server writes.")
    parser.add_argument("--batch", type=int, choices=range(1, 6), required=True)
    parser.add_argument("--scratch", required=True)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--receipt", required=True)
    try:
        stage(parser.parse_args())
    except Refusal as refusal:
        print(f"[stage-local-media] {refusal}", file=sys.stderr)
        return 1
    except OSError as error:
        print(f"[stage-local-media] failed:os_error:{error.errno}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
