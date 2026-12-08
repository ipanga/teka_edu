#!/usr/bin/env python3
"""Teka Edu V2: backup, verification and restore of the V2 media root (B1; docs/v2-phase07b/ops/MEDIA-BACKUP.md).

The media root (TEKA_V2_RELEASE_MEDIA_ROOT, or a local fixture store) holds one immutable directory per manifest,
<root>/<sha256 of manifest.json>/{manifest.json, <sha256>.<ext>...}. Every edition pins exact bytes in exactly one of
those directories, so EVERY directory ever approved (historical ones included) must be backed up and restorable. This
tool keeps an append-only, content-addressed backup repository:

  <repo>/config.json                    format + encryption mode (+ public age recipients), fixed at init
  <repo>/objects/<digest>.tar[.age]     one deterministic tar per manifest directory, written once, never rewritten
  <repo>/objects/file-<sha>.bin[.age]   top-level regular files of the root (e.g. a fixture store's manifests.txt)
  <repo>/objects/db-<sha>.dump.age      the matching database dump (pg_dump -Fc made by the caller); encrypted repos only
  <repo>/orphans/                       objects of an interrupted run that could not be verified (moved, never deleted)
  <repo>/index/<digest>.json            integrity manifest of one directory: every file name, size and SHA-256
  <repo>/snapshots/<UTC>.json           one run: the full list of directories, files, objects, DB dump, required digests

Commands (Python 3 standard library; `age` only when the repository is encrypted):
  backup  --media-root DIR --repo REPO (--encrypt-to RECIPIENTS | --plaintext)   # one of them required at init
          [--db-dump FILE] [--required-digests FILE] [--label T] [--identity FILE]
  verify  --repo REPO [--snapshot NAME|latest|all] [--deep --identity FILE] [--expect-snapshot-sha256 HEX]
  restore --repo REPO --snapshot NAME|latest --target NEW_OR_EMPTY_DIR [--identity FILE] [--db-out NEW_FILE]
          [--writable] [--expect-snapshot-sha256 HEX]
  compare --repo REPO --snapshot NAME|latest --tree DIR [--expect-snapshot-sha256 HEX]
  check-repo --repo REPO [--require-encrypted]       # ExecStartPre of the scheduled unit

backup refuses before writing anything (exit 3) when the source breaks the store rules: a directory whose manifest does
not hash to its name, an asset listed in a manifest that is absent, a media file whose bytes do not hash to its name, a
symlink or unexpected entry, a directory recorded by an earlier snapshot that is now missing (MH-2: an old manifest root
was deleted) or whose files changed (MH-2: never rewrite a root), a required digest (approved in the database) that is
not in the source, an uninitialised repository without --encrypt-to/--plaintext, recipients that differ from the
repository's, or a DB dump for a plaintext repository. Staging entries `.partial-*` of the media root are ignored and
reported. A failure AFTER writing started (I/O error, source changed while being read) exits 4 or 3 with only complete,
content-addressed objects possibly left; the next run reuses or quarantines them (no snapshot is written for that run).
verify checks every object of a snapshot (size, SHA-256); --deep also decrypts and checks every file inside.
restore writes into an empty location, verifies every file and every manifest digest, then makes it read-only; a
directory that fails verification is left as .corrupt-<digest>, never under its digest name.
compare checks a live or restored tree against a snapshot, byte for byte (the release-checklist byte check).
Snapshots are not signed: age gives confidentiality, not authenticity. Record each snapshot's SHA-256 out of band
(heartbeat / release record) and pass it as --expect-snapshot-sha256 before trusting a snapshot for a restore.

Output: one JSON document on stdout. Exit: 0 ok | 1 integrity problem found | 2 usage | 3 refused | 4 I/O failure.
Never prints file contents, credentials or identities.
"""
from __future__ import annotations

import argparse
import datetime as _dt
import fcntl
import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
from typing import Dict, List, Optional, Tuple

FORMAT = "teka-v2-media-backup/1"
SNAPSHOT_SCHEMA = "teka-v2-media-backup-snapshot/1"
INDEX_SCHEMA = "teka-v2-media-backup-index/1"
DIGEST = re.compile(r"^[0-9a-f]{64}$")
MEDIA_FILE = re.compile(r"^([0-9a-f]{64})\.(png|webp|mp3|ogg|wav)$")
PLAIN_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
OBJECT_NAME = re.compile(r"^(?:[0-9a-f]{64}\.tar|file-[0-9a-f]{64}\.bin|db-[0-9a-f]{64}\.dump)(?:\.age)?$")
SNAPSHOT_NAME = re.compile(r"^\d{8}T\d{6}Z\.json$")
RECIPIENT = re.compile(r"^age1[0-9a-z]{20,}$")
MIME_EXT = {"image/png": "png", "image/webp": "webp", "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/wav": "wav"}
ROOT_FILE_MAX = 4 * 1024 * 1024
MANIFEST_MAX = 8 * 1024 * 1024
CHUNK = 1 << 20
O_NOFOLLOW = getattr(os, "O_NOFOLLOW", 0)


class Refused(Exception):
    def __init__(self, code: str, detail: str = ""):
        super().__init__(code)
        self.code = code
        self.detail = detail


class IoFailure(Exception):
    def __init__(self, code: str, detail: str = ""):
        super().__init__(code)
        self.code = code
        self.detail = detail


class Usage(Exception):
    pass


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(CHUNK), b""):
            h.update(chunk)
    return h.hexdigest()


def now_stamp() -> str:
    return _dt.datetime.now(_dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def fsync_path(path: str) -> None:
    fd = os.open(path, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def open_new(path: str, mode: int = 0o600):
    """A new regular file: O_CREAT|O_EXCL|O_NOFOLLOW (never through a link, never over an existing entry)."""
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | O_NOFOLLOW, mode)
    return os.fdopen(fd, "wb")


def write_atomic(tmp_dir: str, final: str, data: bytes, mode: int = 0o444) -> None:
    """Never exposes a partial file under `final`: write + fsync a temp file in `tmp_dir` (same file system), then
    os.link it to `final` (fails if `final` exists: write-once), unlink the temp file and fsync the directory. A kill at
    any point leaves at most a stray temp file (swept by the next backup), never an empty or partial final file."""
    tmp = os.path.join(tmp_dir, f".w-{os.path.basename(final)[:80]}-{os.getpid()}-{os.urandom(4).hex()}")
    with open_new(tmp) as fh:
        fh.write(data)
        fh.flush()
        os.fsync(fh.fileno())
    os.chmod(tmp, mode)
    try:
        os.link(tmp, final)
    finally:
        os.unlink(tmp)
    fsync_path(os.path.dirname(final))


def is_count(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and v >= 0


def is_digest(v) -> bool:
    return isinstance(v, str) and DIGEST.match(v) is not None


def read_json(path: str):
    """Parsed JSON, or None for an empty, truncated or otherwise unparseable file (never a crash)."""
    try:
        with open(path, "rb") as fh:
            return json.loads(fh.read().decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return None


def dumps(obj) -> bytes:
    return (json.dumps(obj, indent=1, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8")


def plain_file(path: str) -> os.stat_result:
    st = os.lstat(path)
    if not stat.S_ISREG(st.st_mode):
        raise Refused("unexpected_entry", os.path.basename(path))
    return st


def read_recipients(path: str) -> List[str]:
    with open(path, encoding="utf-8") as fh:
        lines = [l.strip() for l in fh if l.strip() and not l.startswith("#")]
    if not lines or not all(RECIPIENT.match(l) for l in lines):
        raise Refused("recipients_invalid")
    return sorted(set(lines))


# ---------------------------------------------------------------- source scan


def manifest_assets(path: str, digest: str) -> List[str]:
    """File names (<sha>.<ext>) every asset of a media manifest needs. A manifest without `assets` lists none."""
    if os.path.getsize(path) > MANIFEST_MAX:
        raise Refused("manifest_invalid", digest[:12])
    try:
        with open(path, "rb") as fh:
            doc = json.loads(fh.read().decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        raise Refused("manifest_invalid", digest[:12])
    assets = doc.get("assets", []) if isinstance(doc, dict) else None
    if not isinstance(assets, list):
        raise Refused("manifest_invalid", digest[:12])
    out = []
    for a in assets:
        sha = a.get("sha256") if isinstance(a, dict) else None
        ext = MIME_EXT.get(a.get("mime")) if isinstance(a, dict) else None
        if not isinstance(sha, str) or not DIGEST.match(sha) or ext is None:
            raise Refused("manifest_invalid", f"{digest[:12]}: asset")
        out.append(f"{sha}.{ext}")
    return sorted(set(out))


def scan_dir(path: str, digest: str) -> List[Dict]:
    """Every file of one manifest directory, checked against the store rules. Sorted by name."""
    files = []
    for name in sorted(os.listdir(path)):
        full = os.path.join(path, name)
        st = os.lstat(full)
        if not stat.S_ISREG(st.st_mode) or not PLAIN_NAME.match(name):
            raise Refused("unexpected_entry", f"{digest[:12]}/{name[:40]}")
        files.append({"name": name, "bytes": st.st_size, "sha256": sha256_file(full)})
    by_name = {f["name"]: f for f in files}
    man = by_name.get("manifest.json")
    if man is None:
        raise Refused("manifest_missing", digest[:12])
    if man["sha256"] != digest:
        raise Refused("manifest_digest_mismatch", digest[:12])
    for f in files:
        m = MEDIA_FILE.match(f["name"])
        if m and m.group(1) != f["sha256"]:
            raise Refused("media_file_corrupt", f"{digest[:12]}/{f['name'][:16]}")
    missing = [n for n in manifest_assets(os.path.join(path, "manifest.json"), digest) if n not in by_name]
    if missing:
        raise Refused("manifest_asset_missing", f"{digest[:12]}/{missing[0][:16]} (+{len(missing) - 1})")
    return files


def scan_source(root: str) -> Dict:
    root = os.path.realpath(root)
    if not os.path.isdir(root):
        raise Refused("media_root_missing")
    dirs: Dict[str, List[Dict]] = {}
    root_files: List[Dict] = []
    ignored: List[str] = []
    for name in sorted(os.listdir(root)):
        full = os.path.join(root, name)
        st = os.lstat(full)
        if name.startswith(".partial-"):
            ignored.append(name[:80])  # an install in progress (package-builder install): not part of the store yet
        elif stat.S_ISDIR(st.st_mode) and DIGEST.match(name):
            dirs[name] = scan_dir(full, name)
        elif stat.S_ISREG(st.st_mode) and PLAIN_NAME.match(name) and not DIGEST.match(name) and st.st_size <= ROOT_FILE_MAX:
            root_files.append({"name": name, "bytes": st.st_size, "sha256": sha256_file(full)})
        else:
            raise Refused("unexpected_entry", name[:40])
    return {"root": root, "dirs": dirs, "rootFiles": root_files, "ignored": ignored}


# ---------------------------------------------------------------- repository


def validate_snapshot(snap: Dict, name: str) -> None:
    """Every name a snapshot can make the tool write or read is checked BEFORE use (a forged snapshot cannot escape)."""

    def bad(what: str):
        raise Refused("snapshot_invalid", f"{name}: {what}")

    if not isinstance(snap, dict) or snap.get("schema") != SNAPSHOT_SCHEMA:
        bad("schema")
    dirs = snap.get("manifestDirs")
    roots = snap.get("rootFiles")
    if not isinstance(dirs, list) or not isinstance(roots, list):
        bad("lists")
    for d in dirs:
        if not isinstance(d, dict) or not isinstance(d.get("digest"), str) or not DIGEST.match(d["digest"]):
            bad("digest")
        if not isinstance(d.get("object"), str) or not OBJECT_NAME.match(d["object"]) or not d["object"].startswith(d["digest"] + "."):
            bad("object")
        if not is_digest(d.get("indexSha256")):
            bad("indexSha256")
        if not is_digest(d.get("objectSha256")) or not is_count(d.get("objectBytes")):
            bad("object hash")
    for f in roots:
        if not isinstance(f, dict) or not isinstance(f.get("name"), str) or not PLAIN_NAME.match(f["name"]) or DIGEST.match(f["name"]):
            bad("root file name")
        if not isinstance(f.get("object"), str) or not OBJECT_NAME.match(f["object"]) or not f["object"].startswith("file-"):
            bad("root file object")
        if not is_digest(f.get("sha256")) or not is_count(f.get("bytes")) or not is_digest(f.get("objectSha256")) or not is_count(f.get("objectBytes")):
            bad("root file hash")
    db = snap.get("db")
    if db is not None and (not isinstance(db, dict) or not isinstance(db.get("object"), str) or not OBJECT_NAME.match(db["object"]) or not db["object"].startswith("db-")):
        bad("db")
    if db is not None and (not is_digest(db.get("sha256")) or not is_count(db.get("bytes")) or not is_digest(db.get("objectSha256")) or not is_count(db.get("objectBytes"))):
        bad("db hash")
    names = [d["digest"] for d in dirs] + [f["name"] for f in roots]
    if len(set(names)) != len(names):
        bad("duplicate names")


def index_valid(idx, digest: str) -> bool:
    """Full schema of an index file (anything else is index_invalid on read, an orphan on backup)."""
    if not isinstance(idx, dict) or idx.get("schema") != INDEX_SCHEMA or idx.get("digest") != digest:
        return False
    files = idx.get("files")
    if not isinstance(files, list) or not files:
        return False
    names = set()
    for f in files:
        if not isinstance(f, dict) or not isinstance(f.get("name"), str) or not PLAIN_NAME.match(f["name"]) or f["name"] in names:
            return False
        if not is_count(f.get("bytes")) or not is_digest(f.get("sha256")):
            return False
        names.add(f["name"])
    obj = idx.get("object")
    if "manifest.json" not in names or not isinstance(obj, str) or not OBJECT_NAME.match(obj) or not obj.startswith(digest + "."):
        return False
    return is_digest(idx.get("tarSha256")) and is_digest(idx.get("objectSha256")) and is_count(idx.get("objectBytes"))


class Repo:
    def __init__(self, path: str):
        self.path = os.path.realpath(path)
        self.config_path = os.path.join(self.path, "config.json")

    def sub(self, *parts: str) -> str:
        return os.path.join(self.path, *parts)

    def exists(self) -> bool:
        return os.path.isfile(self.config_path)

    def init(self, cfg: Dict) -> None:
        os.makedirs(self.path, mode=0o700, exist_ok=True)
        if os.listdir(self.path):
            raise Refused("repo_not_empty")
        for d in ("objects", "index", "snapshots", "tmp", "orphans"):
            os.makedirs(self.sub(d), mode=0o700)
        write_atomic(self.sub("tmp"), self.config_path, dumps(cfg))
        fsync_path(self.path)

    def config(self) -> Dict:
        cfg = read_json(self.config_path)
        if not isinstance(cfg, dict):
            raise Refused("repo_config_corrupt", "config.json is empty or unparseable (left in place)")
        if cfg.get("format") != FORMAT or cfg.get("encryption") not in ("none", "age"):
            raise Refused("repo_invalid")
        if cfg["encryption"] == "age" and (not cfg.get("recipients") or not all(RECIPIENT.match(r) for r in cfg["recipients"])):
            raise Refused("repo_invalid")
        return cfg

    def snapshots(self) -> List[str]:
        return sorted(n for n in os.listdir(self.sub("snapshots")) if SNAPSHOT_NAME.match(n))

    def snapshot(self, name: str, expect_sha256: Optional[str] = None) -> Dict:
        names = self.snapshots()
        if name == "latest":
            if not names:
                raise Refused("no_snapshot")
            name = names[-1]
        if not name.endswith(".json"):
            name += ".json"
        if name not in names:
            raise Refused("snapshot_unknown", name[:40])
        path = self.sub("snapshots", name)
        if expect_sha256 is not None and sha256_file(path) != expect_sha256:
            raise Refused("snapshot_sha256_mismatch", name)
        snap = read_json(path)
        if snap is None:
            raise Refused("snapshot_corrupt", f"{name} is empty or unparseable (left in place)")
        validate_snapshot(snap, name)
        snap["_name"] = name
        return snap

    def index(self, d: Dict) -> Dict:
        """The index of a snapshot directory entry, checked against the snapshot's indexSha256 and validated."""
        p = self.sub("index", d["digest"] + ".json")
        if not os.path.isfile(p) or os.path.islink(p):
            raise Refused("index_missing", d["digest"][:12])
        if sha256_file(p) != d["indexSha256"]:
            raise Refused("index_altered", d["digest"][:12])
        idx = read_json(p)
        if not index_valid(idx, d["digest"]) or idx["object"] != d["object"]:
            raise Refused("index_invalid", d["digest"][:12])
        return idx

    def lock(self):
        fd = os.open(self.sub(".lock"), os.O_CREAT | os.O_RDWR | O_NOFOLLOW, 0o600)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            os.close(fd)
            raise Refused("repo_locked")
        return fd


class HashingReader:
    """Wraps a source file while it is copied into the tar: the bytes written are the bytes hashed."""

    def __init__(self, fh):
        self.fh = fh
        self.h = hashlib.sha256()
        self.n = 0

    def read(self, size=-1):
        b = self.fh.read(size)
        self.h.update(b)
        self.n += len(b)
        return b


def deterministic_tar(src_dir: str, files: List[Dict], out: str) -> str:
    """A tar of the listed files only: sorted, mtime 0, uid/gid 0, mode 0444. Each file is hashed WHILE it is written
    and must equal the scanned SHA-256 (else source_changed_during_backup). Returns the tar's SHA-256."""
    with open_new(out) as raw:
        with tarfile.open(fileobj=raw, mode="w", format=tarfile.USTAR_FORMAT) as tar:
            for f in files:
                info = tarfile.TarInfo(f["name"])
                info.size = f["bytes"]
                info.mtime = 0
                info.mode = 0o444
                info.uid = info.gid = 0
                info.uname = info.gname = ""
                fd = os.open(os.path.join(src_dir, f["name"]), os.O_RDONLY | O_NOFOLLOW)
                with os.fdopen(fd, "rb") as fh:
                    hr = HashingReader(fh)
                    try:
                        tar.addfile(info, hr)
                    except OSError:
                        raise Refused("source_changed_during_backup", f["name"][:40])
                    if hr.n != f["bytes"] or hr.h.hexdigest() != f["sha256"]:
                        raise Refused("source_changed_during_backup", f["name"][:40])
        raw.flush()
        os.fsync(raw.fileno())
    return sha256_file(out)


def age_encrypt(recipients: List[str], src: str, dst: str) -> None:
    args = ["age", "--encrypt"]
    for r in recipients:
        args += ["-r", r]
    args += ["-o", dst, src]
    r = subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    if r.returncode != 0:
        raise IoFailure("encrypt_failed")
    fsync_path(dst)


def age_decrypt(identity: str, src: str, dst: str) -> bool:
    r = subprocess.run(["age", "--decrypt", "-i", identity, "-o", dst, src], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    return r.returncode == 0


def store_object(repo: Repo, cfg: Dict, plain: str, name: str) -> Dict:
    """Moves a finished plaintext temp file into objects/ (encrypting it first when configured). Write-once."""
    final_name = name + (".age" if cfg["encryption"] == "age" else "")
    final = repo.sub("objects", final_name)
    if os.path.lexists(final):
        raise Refused("object_exists", final_name[:24])
    if cfg["encryption"] == "age":
        enc = plain + ".age"
        age_encrypt(cfg["recipients"], plain, enc)
        os.unlink(plain)
        src = enc
    else:
        src = plain
        fsync_path(src)
    os.chmod(src, 0o444)
    os.link(src, final)  # fails if it appeared meanwhile: never overwrite
    os.unlink(src)
    st = os.stat(final)
    return {"object": final_name, "objectBytes": st.st_size, "objectSha256": sha256_file(final)}


def tar_matches(plain: str, files: List[Dict]) -> Optional[str]:
    """The tar SHA-256 when the tar holds exactly `files` (names, sizes, SHA-256), else None."""
    want = {f["name"]: f for f in files}
    seen = set()
    try:
        with tarfile.open(plain, mode="r:") as tar:
            for m in tar:
                f = want.get(m.name)
                if f is None or not m.isreg() or m.name in seen or m.size != f["bytes"]:
                    return None
                h = hashlib.sha256()
                fh = tar.extractfile(m)
                for chunk in iter(lambda: fh.read(CHUNK), b""):
                    h.update(chunk)
                if h.hexdigest() != f["sha256"]:
                    return None
                seen.add(m.name)
    except (tarfile.TarError, OSError):
        return None
    return sha256_file(plain) if seen == set(want) else None


def adopt_or_quarantine(repo: Repo, cfg: Dict, digest: str, files: List[Dict], identity: Optional[str], tmp: str) -> Optional[Dict]:
    """M1 recovery: an object without its index (a run interrupted between the two). Adopt it when it can be proven
    to hold exactly the scanned files (plaintext, or encrypted with --identity); otherwise move it to orphans/
    (never delete) so the directory is backed up again. Returns the index fields when adopted."""
    name = digest + ".tar" + (".age" if cfg["encryption"] == "age" else "")
    obj = repo.sub("objects", name)
    plain = None
    if cfg["encryption"] == "none":
        plain = obj
    elif identity:
        cand = os.path.join(tmp, digest + ".adopt")
        plain = cand if age_decrypt(identity, obj, cand) else None
    tar_sha = tar_matches(plain, files) if plain else None
    if plain and plain != obj and os.path.exists(plain):
        os.unlink(plain)
    if tar_sha:
        st = os.stat(obj)
        return {"tarSha256": tar_sha, "object": name, "objectBytes": st.st_size, "objectSha256": sha256_file(obj)}
    os.makedirs(repo.sub("orphans"), mode=0o700, exist_ok=True)
    os.rename(obj, repo.sub("orphans", f"{name}.{now_stamp()}.{os.getpid()}"))
    return None


AGE_HEADER = b"age-encryption.org/v1\n"


def quarantine(repo: Repo, name: str) -> None:
    os.makedirs(repo.sub("orphans"), mode=0o700, exist_ok=True)
    os.rename(repo.sub("objects", name), repo.sub("orphans", f"{name}.{now_stamp()}.{os.getpid()}"))


def reusable_object(repo: Repo, cfg: Dict, name: str, plain_sha: str, identity: Optional[str], tmp: str) -> Optional[Dict]:
    """An existing single-file object (root file, DB dump) is reused only after a check (review MINOR-D): plaintext =
    its SHA-256; encrypted = the plaintext SHA-256 when --identity is given, else the age header and a sane size.
    Anything else is moved to orphans/ (never deleted) and None is returned, so the caller stores it again."""
    p = repo.sub("objects", name)
    ok = os.path.isfile(p) and not os.path.islink(p)
    if ok and cfg["encryption"] == "none":
        ok = sha256_file(p) == plain_sha
    elif ok:
        with open(p, "rb") as fh:
            head = fh.read(len(AGE_HEADER))
        ok = head == AGE_HEADER and os.path.getsize(p) > 64
        if ok and identity:
            cand = os.path.join(tmp, name + ".check")
            ok = age_decrypt(identity, p, cand) and sha256_file(cand) == plain_sha
            if os.path.exists(cand):
                os.unlink(cand)
    if not ok:
        quarantine(repo, name)
        return None
    return {"object": name, "objectBytes": os.path.getsize(p), "objectSha256": sha256_file(p)}


# ---------------------------------------------------------------- backup


def resolve_config(repo: Repo, a) -> Tuple[Dict, bool]:
    """The repository configuration this run uses (existing or to create); refuses every ambiguous mode."""
    if a.encrypt_to and a.plaintext:
        raise Usage("--encrypt-to and --plaintext are exclusive")
    if not repo.exists():
        if not a.encrypt_to and not a.plaintext:
            raise Refused("encryption_mode_required", "first run: --encrypt-to RECIPIENTS or --plaintext")
        if a.encrypt_to:
            return {"format": FORMAT, "encryption": "age", "recipients": read_recipients(a.encrypt_to)}, True
        return {"format": FORMAT, "encryption": "none", "recipients": []}, True
    cfg = repo.config()
    if a.plaintext and cfg["encryption"] != "none":
        raise Refused("encryption_mode_mismatch", "repository is encrypted")
    if a.encrypt_to:
        if cfg["encryption"] != "age":
            raise Refused("encryption_mode_mismatch", "repository is plaintext")
        if read_recipients(a.encrypt_to) != sorted(set(cfg["recipients"])):
            raise Refused("recipients_mismatch")
    return cfg, False


def cmd_backup(a) -> Dict:
    repo = Repo(a.repo)
    src_real = os.path.realpath(a.media_root)
    if repo.path == src_real or repo.path.startswith(src_real + os.sep) or src_real.startswith(repo.path + os.sep):
        raise Refused("repo_overlaps_source")
    cfg, create = resolve_config(repo, a)
    if a.db_dump:
        if cfg["encryption"] != "age":
            raise Refused("db_dump_needs_encryption")
        plain_file(a.db_dump)
    stamp = a.stamp or now_stamp()
    if not re.match(r"^\d{8}T\d{6}Z$", stamp):
        raise Usage("--stamp must be YYYYMMDDTHHMMSSZ")
    required: List[str] = []
    if a.required_digests:
        with open(a.required_digests, encoding="utf-8") as fh:
            required = sorted(set(l.strip() for l in fh if l.strip()))
        if not all(DIGEST.match(d) for d in required):
            raise Refused("required_digests_invalid")
    source = scan_source(a.media_root)
    missing = [d for d in required if d not in source["dirs"]]
    if missing:
        raise Refused("required_manifest_missing", ",".join(d[:12] for d in missing[:8]))
    if create:
        repo.init(cfg)  # only after every precondition on the source and the arguments
    os.makedirs(repo.sub("orphans"), mode=0o700, exist_ok=True)
    lockfd = repo.lock()
    try:
        # temp files of an interrupted earlier run (never referenced by anything): swept under the lock
        for n in os.listdir(repo.sub("tmp")):
            p = repo.sub("tmp", n)
            if os.path.isdir(p) and not os.path.islink(p):
                shutil.rmtree(p, ignore_errors=True)
            else:
                os.unlink(p)
        # MH-2: everything an earlier snapshot recorded must still be there, unchanged.
        previous = repo.snapshot("latest") if repo.snapshots() else None
        if previous:
            gone = sorted(set(d["digest"] for d in previous["manifestDirs"]) - set(source["dirs"]))
            if gone:
                raise Refused("manifest_root_deleted", ",".join(g[:12] for g in gone[:8]))
        if os.path.lexists(repo.sub("snapshots", f"{stamp}.json")):
            raise Refused("snapshot_exists", stamp)
        indexes: Dict[str, Dict] = {}
        orphaned_indexes: List[str] = []
        for digest, files in source["dirs"].items():
            ipath = repo.sub("index", digest + ".json")
            if os.path.lexists(ipath):
                idx = read_json(ipath)
                if not index_valid(idx, digest):
                    # an index left empty/partial by a crash of an older version, or damaged: kept in orphans/, rebuilt
                    os.rename(ipath, repo.sub("orphans", f"index-{digest}.json.{now_stamp()}.{os.getpid()}"))
                    orphaned_indexes.append(digest[:12])
                    continue
                if idx.get("files") != files:
                    raise Refused("manifest_root_changed", digest[:12])
                if not os.path.isfile(repo.sub("objects", idx["object"])):
                    raise Refused("object_missing", digest[:12])
                indexes[digest] = idx
        # Preconditions passed: write.
        tmp = tempfile.mkdtemp(prefix="run-", dir=repo.sub("tmp"))
        new_dirs = 0
        adopted = 0
        quarantined = 0
        db_plain = None
        try:
            for digest, files in source["dirs"].items():
                if digest in indexes:
                    continue
                obj_name = digest + ".tar" + (".age" if cfg["encryption"] == "age" else "")
                fields = None
                if os.path.lexists(repo.sub("objects", obj_name)):
                    fields = adopt_or_quarantine(repo, cfg, digest, files, a.identity, tmp)
                    if fields:
                        adopted += 1
                    else:
                        quarantined += 1
                if fields is None:
                    t = os.path.join(tmp, digest + ".tar")
                    tar_sha = deterministic_tar(os.path.join(source["root"], digest), files, t)
                    fields = {"tarSha256": tar_sha, **store_object(repo, cfg, t, digest + ".tar")}
                idx = {"schema": INDEX_SCHEMA, "digest": digest, "files": files, "encryption": cfg["encryption"], **fields}
                write_atomic(repo.sub("tmp"), repo.sub("index", digest + ".json"), dumps(idx))
                indexes[digest] = idx
                new_dirs += 1
            root_files = []
            for f in source["rootFiles"]:
                name = f"file-{f['sha256']}.bin"
                existing = name + (".age" if cfg["encryption"] == "age" else "")
                obj = None
                if os.path.lexists(repo.sub("objects", existing)):
                    obj = reusable_object(repo, cfg, existing, f["sha256"], a.identity, tmp)
                    quarantined += obj is None
                if obj is None:
                    t = os.path.join(tmp, name)
                    shutil.copyfile(os.path.join(source["root"], f["name"]), t)
                    if sha256_file(t) != f["sha256"]:
                        raise Refused("source_changed_during_backup", f["name"][:40])
                    obj = store_object(repo, cfg, t, name)
                root_files.append({**f, **obj})
            if a.db_dump:
                t = os.path.join(tmp, "db.dump")
                shutil.copyfile(a.db_dump, t)
                plain_sha = sha256_file(t)
                plain_bytes = os.path.getsize(t)
                name = f"db-{plain_sha}.dump"
                existing = name + ".age"
                obj = None
                if os.path.lexists(repo.sub("objects", existing)):
                    obj = reusable_object(repo, cfg, existing, plain_sha, a.identity, tmp)
                    quarantined += obj is None
                if obj is None:
                    obj = store_object(repo, cfg, t, name)
                db_plain = {"sha256": plain_sha, "bytes": plain_bytes, **obj}
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        for d in ("objects", "index", "orphans"):
            fsync_path(repo.sub(d))
        dirs_out = []
        for digest in sorted(source["dirs"]):
            idx = indexes[digest]
            ipath = repo.sub("index", digest + ".json")
            dirs_out.append(
                {
                    "digest": digest,
                    "files": len(idx["files"]),
                    "bytes": sum(f["bytes"] for f in idx["files"]),
                    "object": idx["object"],
                    "objectSha256": idx["objectSha256"],
                    "objectBytes": idx["objectBytes"],
                    "indexSha256": sha256_file(ipath),
                }
            )
        snap = {
            "schema": SNAPSHOT_SCHEMA,
            "createdAt": stamp,
            "label": (a.label or "")[:80],
            "encryption": cfg["encryption"],
            "manifestDirs": dirs_out,
            "rootFiles": root_files,
            "db": db_plain,
            "requiredDigests": required,
            "totals": {
                "manifestDirs": len(dirs_out),
                "files": sum(d["files"] for d in dirs_out) + len(root_files),
                "bytes": sum(d["bytes"] for d in dirs_out) + sum(f["bytes"] for f in root_files),
                "newManifestDirs": new_dirs,
                "adoptedObjects": adopted,
                "quarantinedObjects": quarantined,
            },
        }
        name = f"{stamp}.json"
        write_atomic(repo.sub("tmp"), repo.sub("snapshots", name), dumps(snap))
        return {
            "cmd": "backup",
            "ok": True,
            "repoCreated": create,
            "snapshot": name,
            "snapshotSha256": sha256_file(repo.sub("snapshots", name)),
            **snap["totals"],
            "encryption": cfg["encryption"],
            "db": bool(db_plain),
            "requiredDigests": len(required),
            "ignoredStaging": source["ignored"],
            "orphanedIndexes": orphaned_indexes,
        }
    finally:
        os.close(lockfd)


# ---------------------------------------------------------------- verify


def objects_of(snap: Dict) -> List[Dict]:
    out = [{"what": f"dir:{d['digest'][:12]}", **d} for d in snap["manifestDirs"]]
    out += [{"what": f"root:{f['name'][:40]}", **f} for f in snap["rootFiles"]]
    if snap.get("db"):
        out.append({"what": "db", **snap["db"]})
    return out


def check_object(repo: Repo, o: Dict, problems: List[Dict]) -> bool:
    p = repo.sub("objects", o["object"])
    if not os.path.isfile(p) or os.path.islink(p):
        problems.append({"code": "object_missing", "what": o["what"]})
        return False
    if os.path.getsize(p) != o.get("objectBytes") or sha256_file(p) != o.get("objectSha256"):
        problems.append({"code": "object_altered", "what": o["what"]})
        return False
    return True


def need_identity(cfg: Dict, identity: Optional[str]) -> None:
    if cfg["encryption"] == "age" and (not identity or not os.path.isfile(identity)):
        raise Usage("--identity FILE is required for an encrypted repository")


def plaintext_of(repo: Repo, cfg: Dict, obj_name: str, identity: Optional[str], tmp: str) -> Optional[str]:
    src = repo.sub("objects", obj_name)
    if cfg["encryption"] == "none":
        return src
    if not identity:
        raise Usage("--identity is required for an encrypted repository")
    out = os.path.join(tmp, os.path.basename(obj_name) + ".plain")
    return out if age_decrypt(identity, src, out) else None


def safe_members(tar: tarfile.TarFile, expected: Dict[str, Dict], what: str, problems: List[Dict]):
    seen = set()
    for m in tar:
        if not m.isreg() or m.name not in expected or m.name in seen or "/" in m.name or not PLAIN_NAME.match(m.name):
            problems.append({"code": "member_unexpected", "what": f"{what}/{m.name[:40]}"})
            continue
        seen.add(m.name)
        yield m
    for n in sorted(set(expected) - seen):
        problems.append({"code": "member_missing", "what": f"{what}/{n[:40]}"})


def index_or_problem(repo: Repo, d: Dict, problems: List[Dict]) -> Optional[Dict]:
    try:
        return repo.index(d)
    except Refused as e:
        problems.append({"code": e.code, "what": f"dir:{d['digest'][:12]}"})
        return None


def deep_check_dir(repo: Repo, cfg: Dict, d: Dict, idx: Dict, identity: Optional[str], tmp: str, problems: List[Dict]) -> None:
    plain = plaintext_of(repo, cfg, d["object"], identity, tmp)
    what = f"dir:{d['digest'][:12]}"
    if plain is None:
        problems.append({"code": "decrypt_failed", "what": what})
        return
    try:
        if sha256_file(plain) != idx.get("tarSha256"):
            problems.append({"code": "tar_altered", "what": what})
        expected = {f["name"]: f for f in idx["files"]}
        with tarfile.open(plain, mode="r:") as tar:
            for m in safe_members(tar, expected, what, problems):
                h = hashlib.sha256()
                fh = tar.extractfile(m)
                for chunk in iter(lambda: fh.read(CHUNK), b""):
                    h.update(chunk)
                if h.hexdigest() != expected[m.name]["sha256"] or m.size != expected[m.name]["bytes"]:
                    problems.append({"code": "member_altered", "what": f"{what}/{m.name[:40]}"})
    finally:
        if plain != repo.sub("objects", d["object"]):
            os.unlink(plain)


def cmd_verify(a) -> Dict:
    repo = Repo(a.repo)
    if not repo.exists():
        raise Refused("repo_missing")
    cfg = repo.config()
    if a.expect_snapshot_sha256 and a.snapshot == "all":
        raise Usage("--expect-snapshot-sha256 needs one snapshot")
    if a.deep:
        need_identity(cfg, a.identity)
    names = repo.snapshots() if a.snapshot == "all" else [repo.snapshot(a.snapshot, a.expect_snapshot_sha256)["_name"]]
    problems: List[Dict] = []
    checked = 0
    tmp = tempfile.mkdtemp(prefix="verify-", dir=repo.sub("tmp"))
    try:
        for n in names:
            try:
                snap = repo.snapshot(n)
            except Refused as e:  # --snapshot all: one corrupt or invalid snapshot is a reported problem, not a crash
                problems.append({"code": e.code, "what": f"snapshot:{n}"})
                continue
            idxs = {d["digest"]: index_or_problem(repo, d, problems) for d in snap["manifestDirs"]}
            for o in objects_of(snap):
                ok = check_object(repo, o, problems)
                checked += 1
                if ok and a.deep and o["what"].startswith("dir:"):
                    if idxs.get(o["digest"]) is not None:
                        deep_check_dir(repo, cfg, o, idxs[o["digest"]], a.identity, tmp, problems)
                elif ok and a.deep:
                    plain = plaintext_of(repo, cfg, o["object"], a.identity, tmp)
                    if plain is None:
                        problems.append({"code": "decrypt_failed", "what": o["what"]})
                    else:
                        if sha256_file(plain) != o.get("sha256"):
                            problems.append({"code": "member_altered", "what": o["what"]})
                        if plain != repo.sub("objects", o["object"]):
                            os.unlink(plain)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return {"cmd": "verify", "ok": not problems, "snapshots": names, "objectsChecked": checked, "deep": bool(a.deep), "problems": problems[:200], "problemCount": len(problems)}


# ---------------------------------------------------------------- restore


def make_read_only(root: str) -> None:
    for dirpath, dirnames, filenames in os.walk(root, topdown=False):
        for f in filenames:
            os.chmod(os.path.join(dirpath, f), 0o444)
        os.chmod(dirpath, 0o555)


def copy_new(src: str, dst: str, mode: int) -> str:
    """Copies into a NEW file (O_EXCL|O_NOFOLLOW, given mode) and returns the SHA-256 of what was written."""
    h = hashlib.sha256()
    with open(src, "rb") as r, open_new(dst, mode) as w:
        for chunk in iter(lambda: r.read(CHUNK), b""):
            h.update(chunk)
            w.write(chunk)
        w.flush()
        os.fsync(w.fileno())
    return h.hexdigest()


def place_verified(src: str, directory: str, name: str, mode: int, want_sha: str) -> bool:
    """Copies to <dir>/.partial-<name>, fsyncs, then links it to <name> when its SHA-256 is right, else to
    .corrupt-<name> (review MINOR-F: a file failing verification never sits under its final name)."""
    partial = os.path.join(directory, ".partial-" + name)
    ok = copy_new(src, partial, mode) == want_sha
    final = os.path.join(directory, name if ok else ".corrupt-" + name)
    os.link(partial, final)  # never over an existing entry
    os.unlink(partial)
    fsync_path(directory)
    return ok


def cmd_restore(a) -> Dict:
    repo = Repo(a.repo)
    if not repo.exists():
        raise Refused("repo_missing")
    cfg = repo.config()
    snap = repo.snapshot(a.snapshot, a.expect_snapshot_sha256)
    need_identity(cfg, a.identity)  # before anything is created
    target = os.path.abspath(a.target)
    if os.path.lexists(target):
        if not os.path.isdir(target) or os.path.islink(target) or os.listdir(target):
            raise Refused("target_not_empty")
    db_out = os.path.abspath(a.db_out) if a.db_out else None
    db_dir = os.path.dirname(db_out) if db_out else ""
    if db_out and any(os.path.lexists(os.path.join(db_dir, p + os.path.basename(db_out))) for p in ("", ".partial-", ".corrupt-")):
        raise Refused("db_out_exists")
    if db_out and not snap.get("db"):
        raise Refused("snapshot_has_no_db")
    if not os.path.lexists(target):
        os.makedirs(target, mode=0o755)
    target = os.path.realpath(target)
    problems: List[Dict] = []
    tmp = tempfile.mkdtemp(prefix="restore-", dir=repo.sub("tmp"))
    restored_files = 0
    corrupt_dirs = 0
    try:
        for d in snap["manifestDirs"]:
            what = f"dir:{d['digest'][:12]}"
            idx = index_or_problem(repo, d, problems)
            if idx is None or not check_object(repo, {"what": what, **d}, problems):
                continue
            plain = plaintext_of(repo, cfg, d["object"], a.identity, tmp)
            if plain is None:
                problems.append({"code": "decrypt_failed", "what": what})
                continue
            before = len(problems)
            partial = os.path.join(target, f".partial-{d['digest']}")
            os.mkdir(partial, 0o755)
            expected = {f["name"]: f for f in idx["files"]}
            try:
                with tarfile.open(plain, mode="r:") as tar:
                    for m in safe_members(tar, expected, what, problems):
                        fh = tar.extractfile(m)
                        h = hashlib.sha256()
                        with open_new(os.path.join(partial, m.name), 0o644) as w:
                            for chunk in iter(lambda: fh.read(CHUNK), b""):
                                h.update(chunk)
                                w.write(chunk)
                            w.flush()
                            os.fsync(w.fileno())
                        if h.hexdigest() != expected[m.name]["sha256"]:
                            problems.append({"code": "member_altered", "what": f"{what}/{m.name[:40]}"})
                        restored_files += 1
                fsync_path(partial)
            except BaseException:
                shutil.rmtree(partial, ignore_errors=True)  # never leave a .partial-* behind in the target
                raise
            if plain != repo.sub("objects", d["object"]):
                os.unlink(plain)
            man = os.path.join(partial, "manifest.json")
            if not os.path.isfile(man) or sha256_file(man) != d["digest"]:
                problems.append({"code": "manifest_digest_mismatch", "what": what})
            if len(problems) > before:
                os.rename(partial, os.path.join(target, f".corrupt-{d['digest']}"))  # never under its digest name
                corrupt_dirs += 1
            else:
                os.rename(partial, os.path.join(target, d["digest"]))
        for f in snap["rootFiles"]:
            what = f"root:{f['name'][:40]}"
            if not check_object(repo, {"what": what, **f}, problems):
                continue
            plain = plaintext_of(repo, cfg, f["object"], a.identity, tmp)
            if plain is None:
                problems.append({"code": "decrypt_failed", "what": what})
                continue
            if not place_verified(plain, target, f["name"], 0o644, f["sha256"]):
                problems.append({"code": "member_altered", "what": what})
            restored_files += 1
            if plain != repo.sub("objects", f["object"]):
                os.unlink(plain)
        if db_out:
            db = snap["db"]
            if check_object(repo, {"what": "db", **db}, problems):
                plain = plaintext_of(repo, cfg, db["object"], a.identity, tmp)
                if plain is None:
                    problems.append({"code": "decrypt_failed", "what": "db"})
                else:
                    if not place_verified(plain, db_dir, os.path.basename(db_out), 0o600, db["sha256"]):
                        problems.append({"code": "member_altered", "what": "db"})
                    if plain != repo.sub("objects", db["object"]):
                        os.unlink(plain)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    fsync_path(target)
    if not a.writable:
        make_read_only(target)
    return {
        "cmd": "restore",
        "ok": not problems,
        "snapshot": snap["_name"],
        "manifestDirs": len(snap["manifestDirs"]),
        "corruptDirs": corrupt_dirs,
        "files": restored_files,
        "db": bool(db_out),
        "readOnly": not a.writable,
        "problems": problems[:200],
        "problemCount": len(problems),
    }


# ---------------------------------------------------------------- compare


def cmd_compare(a) -> Dict:
    repo = Repo(a.repo)
    if not repo.exists():
        raise Refused("repo_missing")
    snap = repo.snapshot(a.snapshot, a.expect_snapshot_sha256)
    tree = os.path.realpath(a.tree)
    problems: List[Dict] = []
    files_checked = 0
    want_dirs = {d["digest"] for d in snap["manifestDirs"]}
    want_root = {f["name"]: f for f in snap["rootFiles"]}
    for name in sorted(os.listdir(tree)):
        if name not in want_dirs and name not in want_root:
            problems.append({"code": "extra_entry", "what": name[:64]})
    for d in snap["manifestDirs"]:
        what = f"dir:{d['digest'][:12]}"
        idx = index_or_problem(repo, d, problems)
        if idx is None:
            continue
        dpath = os.path.join(tree, d["digest"])
        if not os.path.isdir(dpath) or os.path.islink(dpath):
            problems.append({"code": "manifest_dir_missing", "what": what})
            continue
        expected = {f["name"]: f for f in idx["files"]}
        present = set(os.listdir(dpath))
        for n in sorted(present - set(expected)):
            problems.append({"code": "extra_file", "what": f"{what}/{n[:40]}"})
        for n, f in expected.items():
            p = os.path.join(dpath, n)
            if n not in present or not os.path.isfile(p) or os.path.islink(p):
                problems.append({"code": "file_missing", "what": f"{what}/{n[:40]}"})
                continue
            files_checked += 1
            if os.path.getsize(p) != f["bytes"] or sha256_file(p) != f["sha256"]:
                problems.append({"code": "file_altered", "what": f"{what}/{n[:40]}"})
    for n, f in want_root.items():
        p = os.path.join(tree, n)
        if not os.path.isfile(p) or os.path.islink(p):
            problems.append({"code": "file_missing", "what": f"root:{n[:40]}"})
        elif sha256_file(p) != f["sha256"]:
            problems.append({"code": "file_altered", "what": f"root:{n[:40]}"})
        else:
            files_checked += 1
    return {"cmd": "compare", "ok": not problems, "snapshot": snap["_name"], "filesChecked": files_checked, "problems": problems[:200], "problemCount": len(problems)}


def cmd_check_repo(a) -> Dict:
    repo = Repo(a.repo)
    if not repo.exists():
        raise Refused("repo_not_initialised", "initialise once with --encrypt-to (owner step)")
    cfg = repo.config()
    if a.require_encrypted and cfg["encryption"] != "age":
        raise Refused("repo_not_encrypted")
    return {"cmd": "check-repo", "ok": True, "encryption": cfg["encryption"], "recipients": len(cfg["recipients"]), "snapshots": len(repo.snapshots())}


# ---------------------------------------------------------------- CLI


def hex64(v: str) -> str:
    if not DIGEST.match(v):
        raise argparse.ArgumentTypeError("64 lowercase hex expected")
    return v


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="teka_media_backup.py", add_help=True)
    sub = p.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("backup")
    b.add_argument("--media-root", required=True)
    b.add_argument("--repo", required=True)
    b.add_argument("--encrypt-to")
    b.add_argument("--plaintext", action="store_true")
    b.add_argument("--db-dump")
    b.add_argument("--required-digests")
    b.add_argument("--identity")
    b.add_argument("--label")
    b.add_argument("--stamp")
    v = sub.add_parser("verify")
    v.add_argument("--repo", required=True)
    v.add_argument("--snapshot", default="latest")
    v.add_argument("--deep", action="store_true")
    v.add_argument("--identity")
    v.add_argument("--expect-snapshot-sha256", type=hex64)
    r = sub.add_parser("restore")
    r.add_argument("--repo", required=True)
    r.add_argument("--snapshot", default="latest")
    r.add_argument("--target", required=True)
    r.add_argument("--identity")
    r.add_argument("--db-out")
    r.add_argument("--writable", action="store_true")
    r.add_argument("--expect-snapshot-sha256", type=hex64)
    c = sub.add_parser("compare")
    c.add_argument("--repo", required=True)
    c.add_argument("--snapshot", default="latest")
    c.add_argument("--tree", required=True)
    c.add_argument("--expect-snapshot-sha256", type=hex64)
    k = sub.add_parser("check-repo")
    k.add_argument("--repo", required=True)
    k.add_argument("--require-encrypted", action="store_true")
    return p


def main(argv: List[str]) -> int:
    try:
        a = parser().parse_args(argv)
    except SystemExit:
        return 2
    cmds = {"backup": cmd_backup, "verify": cmd_verify, "restore": cmd_restore, "compare": cmd_compare, "check-repo": cmd_check_repo}
    try:
        out = cmds[a.cmd](a)
    except Usage as e:
        print(json.dumps({"ok": False, "code": "usage", "detail": str(e)}))
        return 2
    except Refused as e:
        print(json.dumps({"cmd": a.cmd, "ok": False, "code": e.code, "detail": e.detail}))
        return 3
    except IoFailure as e:
        print(json.dumps({"cmd": a.cmd, "ok": False, "code": e.code, "detail": e.detail}))
        return 4
    except FileExistsError:
        print(json.dumps({"cmd": a.cmd, "ok": False, "code": "path_exists"}))
        return 3
    except (OSError, ValueError, tarfile.TarError) as e:
        print(json.dumps({"cmd": a.cmd, "ok": False, "code": "io_failed", "detail": type(e).__name__}))
        return 4
    print(json.dumps(out, sort_keys=True))
    return 0 if out.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
