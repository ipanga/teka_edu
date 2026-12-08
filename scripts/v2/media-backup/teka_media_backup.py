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
  <repo>/tmp/, <repo>/.lock             local working files (temp ciphertext, lock): excluded from any off-site copy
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

Third review (2026-12-08, docs/v2-phase07b1/ops/README.md section 8): the plaintext DB dump never touches the
repository disk (streamed through age at backup, hashed as a stream at verify --deep, piped into a 0600 .partial at
restore); age runs in its own session and is killed on any exit; SIGTERM/SIGINT run every cleanup; umask 077;
repository metadata is read O_NOFOLLOW|O_NONBLOCK, regular files only, size-capped; backup locks exclusively, the
other commands share the lock, and every command sweeps tmp/ when nobody else runs; first-run init is atomic. tmp/ and
.lock are local working files: never copy them off-site.

Output: one JSON document on stdout. Exit: 0 ok | 1 integrity problem found | 2 usage | 3 refused | 4 I/O failure,
interrupted (SIGTERM/SIGINT) or unexpected error (`unexpected_error`, exception type only). Never prints file
contents, credentials or identities.
"""
from __future__ import annotations

import argparse
import contextlib
import datetime as _dt
import errno
import fcntl
import hashlib
import json
import os
import re
import shutil
import signal
import stat
import subprocess
import sys
import tarfile
import tempfile
import time
from typing import Dict, List, Optional, Tuple

FORMAT = "teka-v2-media-backup/1"
SNAPSHOT_SCHEMA = "teka-v2-media-backup-snapshot/1"
INDEX_SCHEMA = "teka-v2-media-backup-index/1"
# Review 3 (MINOR-2): ASCII only, [0-9] not \d, always fullmatch (no "$" before a trailing newline).
DIGEST = re.compile(r"[0-9a-f]{64}", re.ASCII)
MEDIA_FILE = re.compile(r"([0-9a-f]{64})\.(png|webp|mp3|ogg|wav)", re.ASCII)
PLAIN_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}", re.ASCII)
OBJECT_NAME = re.compile(r"(?:[0-9a-f]{64}\.tar|file-[0-9a-f]{64}\.bin|db-[0-9a-f]{64}\.dump)(?:\.age)?", re.ASCII)
SNAPSHOT_NAME = re.compile(r"[0-9]{8}T[0-9]{6}Z\.json", re.ASCII)
STAMP = re.compile(r"[0-9]{8}T[0-9]{6}Z", re.ASCII)
RECIPIENT = re.compile(r"age1[0-9a-z]{20,}", re.ASCII)
MIME_EXT = {"image/png": "png", "image/webp": "webp", "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/wav": "wav"}
ROOT_FILE_MAX = 4 * 1024 * 1024
MANIFEST_MAX = 8 * 1024 * 1024
CHUNK = 1 << 20
O_NOFOLLOW = getattr(os, "O_NOFOLLOW", 0)
O_NONBLOCK = getattr(os, "O_NONBLOCK", 0)
# Review 3 (M-2): size caps of repository metadata (a FIFO, a device or a huge file is never read).
CONFIG_MAX = 64 * 1024
INDEX_MAX = 16 * 1024 * 1024
SNAPSHOT_MAX = 64 * 1024 * 1024
SUBDIRS = ("objects", "index", "snapshots", "tmp", "orphans")
STAMP_FUTURE_MAX = 300  # seconds a --stamp may be ahead of this host's clock
READER_WAIT = 2.0  # seconds a reader waits for another reader's brief exclusive tmp/ sweep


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


class Interrupted(BaseException):
    """SIGTERM / SIGINT: raised in the main thread so every cleanup (age child, .partial files, tmp/) runs."""


def _on_signal(signum, frame):
    raise Interrupted(signal.Signals(signum).name)


def sha256_file(path: str) -> str:
    """SHA-256 of a REGULAR file, opened without following a link and without blocking (review 3, M-2)."""
    fd = os.open(path, os.O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
    with os.fdopen(fd, "rb") as fh:
        if not stat.S_ISREG(os.fstat(fh.fileno()).st_mode):
            raise IoFailure("not_a_regular_file", os.path.basename(path)[:40])
        h = hashlib.sha256()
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
    return isinstance(v, str) and DIGEST.fullmatch(v) is not None


def read_meta(path: str, cap: int) -> Optional[bytes]:
    """Repository metadata bytes, or None when the entry is not a regular file (symlink, FIFO, device...) or is larger
    than `cap` (review 3, M-2: opened O_NOFOLLOW|O_NONBLOCK, fstat, S_ISREG, bounded read; never hangs). A missing
    file raises FileNotFoundError."""
    try:
        fd = os.open(path, os.O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
    except FileNotFoundError:
        raise
    except OSError:
        return None
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_size > cap:
            return None
        chunks, n = [], 0
        while True:
            b = os.read(fd, CHUNK)
            if not b:
                break
            n += len(b)
            if n > cap:
                return None
            chunks.append(b)
        return b"".join(chunks)
    finally:
        os.close(fd)


def parse_json(data: Optional[bytes]):
    """Parsed JSON, or None for missing, empty, truncated, too deeply nested or otherwise unparseable bytes."""
    if data is None:
        return None
    try:
        return json.loads(data.decode("utf-8"))
    except (ValueError, UnicodeDecodeError, RecursionError):
        return None


def read_json(path: str, cap: int = INDEX_MAX):
    return parse_json(read_meta(path, cap))


def case_collisions(names: List[str]) -> List[str]:
    """Names equal ignoring ASCII case (review 3, MINOR-8: one file on a case-insensitive file system)."""
    groups: Dict[str, List[str]] = {}
    for n in names:
        groups.setdefault(n.lower(), []).append(n)
    return sorted(g[0] for g in groups.values() if len(g) > 1)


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
    if not lines or not all(RECIPIENT.fullmatch(l) for l in lines):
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
    except (ValueError, UnicodeDecodeError, RecursionError):
        raise Refused("manifest_invalid", digest[:12])
    assets = doc.get("assets", []) if isinstance(doc, dict) else None
    if not isinstance(assets, list):
        raise Refused("manifest_invalid", digest[:12])
    out = []
    for a in assets:
        sha = a.get("sha256") if isinstance(a, dict) else None
        ext = MIME_EXT.get(a.get("mime")) if isinstance(a, dict) else None
        if not isinstance(sha, str) or not DIGEST.fullmatch(sha) or ext is None:
            raise Refused("manifest_invalid", f"{digest[:12]}: asset")
        out.append(f"{sha}.{ext}")
    return sorted(set(out))


def scan_dir(path: str, digest: str) -> List[Dict]:
    """Every file of one manifest directory, checked against the store rules. Sorted by name."""
    files = []
    for name in sorted(os.listdir(path)):
        full = os.path.join(path, name)
        st = os.lstat(full)
        if not stat.S_ISREG(st.st_mode) or not PLAIN_NAME.fullmatch(name):
            raise Refused("unexpected_entry", f"{digest[:12]}/{name[:40]}")
        files.append({"name": name, "bytes": st.st_size, "sha256": sha256_file(full)})
    by_name = {f["name"]: f for f in files}
    man = by_name.get("manifest.json")
    if man is None:
        raise Refused("manifest_missing", digest[:12])
    if man["sha256"] != digest:
        raise Refused("manifest_digest_mismatch", digest[:12])
    for f in files:
        m = MEDIA_FILE.fullmatch(f["name"])
        if m and m.group(1) != f["sha256"]:
            raise Refused("media_file_corrupt", f"{digest[:12]}/{f['name'][:16]}")
    if case_collisions(list(by_name)):
        raise Refused("case_collision", digest[:12])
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
        elif stat.S_ISDIR(st.st_mode) and DIGEST.fullmatch(name):
            dirs[name] = scan_dir(full, name)
        elif stat.S_ISREG(st.st_mode) and PLAIN_NAME.fullmatch(name) and not DIGEST.fullmatch(name) and st.st_size <= ROOT_FILE_MAX:
            root_files.append({"name": name, "bytes": st.st_size, "sha256": sha256_file(full)})
        else:
            raise Refused("unexpected_entry", name[:40])
    clash = case_collisions(list(dirs) + [f["name"] for f in root_files])
    if clash:
        raise Refused("case_collision", clash[0][:40])
    return {"root": root, "dirs": dirs, "rootFiles": root_files, "ignored": ignored}


# ---------------------------------------------------------------- repository


SNAPSHOT_KEYS = {"schema", "createdAt", "label", "encryption", "manifestDirs", "rootFiles", "db", "requiredDigests", "totals"}
DIR_KEYS = {"digest", "files", "bytes", "object", "objectSha256", "objectBytes", "indexSha256"}
FILE_KEYS = {"name", "bytes", "sha256", "object", "objectSha256", "objectBytes"}


def validate_snapshot(snap: Dict, name: str) -> None:
    """Every name a snapshot can make the tool write or read is checked BEFORE use (a forged snapshot cannot escape)."""

    def bad(what: str):
        raise Refused("snapshot_invalid", f"{name}: {what}")

    if not isinstance(snap, dict) or snap.get("schema") != SNAPSHOT_SCHEMA:
        bad("schema")
    if not set(snap) <= SNAPSHOT_KEYS:
        bad("keys")
    dirs = snap.get("manifestDirs")
    roots = snap.get("rootFiles")
    if not isinstance(dirs, list) or not isinstance(roots, list):
        bad("lists")
    for d in dirs:
        if not isinstance(d, dict) or set(d) != DIR_KEYS or not is_count(d.get("files")) or not is_count(d.get("bytes")):
            bad("dir entry")
        if not isinstance(d.get("digest"), str) or not DIGEST.fullmatch(d["digest"]):
            bad("digest")
        if not isinstance(d.get("object"), str) or not OBJECT_NAME.fullmatch(d["object"]) or not d["object"].startswith(d["digest"] + "."):
            bad("object")
        if not is_digest(d.get("indexSha256")):
            bad("indexSha256")
        if not is_digest(d.get("objectSha256")) or not is_count(d.get("objectBytes")):
            bad("object hash")
    for f in roots:
        if not isinstance(f, dict) or set(f) != FILE_KEYS:
            bad("root file entry")
        if not isinstance(f.get("name"), str) or not PLAIN_NAME.fullmatch(f["name"]) or DIGEST.fullmatch(f["name"]):
            bad("root file name")
        if not isinstance(f.get("object"), str) or not OBJECT_NAME.fullmatch(f["object"]) or not f["object"].startswith("file-"):
            bad("root file object")
        if not is_digest(f.get("sha256")) or not is_count(f.get("bytes")) or not is_digest(f.get("objectSha256")) or not is_count(f.get("objectBytes")):
            bad("root file hash")
    db = snap.get("db")
    if db is not None and (not isinstance(db, dict) or set(db) != FILE_KEYS - {"name"} or not isinstance(db.get("object"), str) or not OBJECT_NAME.fullmatch(db["object"]) or not db["object"].startswith("db-")):
        bad("db")
    if db is not None and (not is_digest(db.get("sha256")) or not is_count(db.get("bytes")) or not is_digest(db.get("objectSha256")) or not is_count(db.get("objectBytes"))):
        bad("db hash")
    names = [d["digest"] for d in dirs] + [f["name"] for f in roots]
    if len(set(names)) != len(names) or case_collisions(names):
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
        if not isinstance(f, dict) or not isinstance(f.get("name"), str) or not PLAIN_NAME.fullmatch(f["name"]) or f["name"] in names:
            return False
        if not is_count(f.get("bytes")) or not is_digest(f.get("sha256")):
            return False
        names.add(f["name"])
    obj = idx.get("object")
    if "manifest.json" not in names or not isinstance(obj, str) or not OBJECT_NAME.fullmatch(obj) or not obj.startswith(digest + "."):
        return False
    return is_digest(idx.get("tarSha256")) and is_digest(idx.get("objectSha256")) and is_count(idx.get("objectBytes"))


class Repo:
    def __init__(self, path: str):
        self.path = os.path.realpath(path)
        self.config_path = os.path.join(self.path, "config.json")
        self.warnings: List[str] = []

    def sub(self, *parts: str) -> str:
        return os.path.join(self.path, *parts)

    def exists(self) -> bool:
        return os.path.lexists(self.config_path)

    def init(self, cfg: Dict) -> None:
        """Atomic first-run init (review 3, MINOR-5): the skeleton and config.json are built in a sibling staging
        directory `.<name>.init-*`, fsynced, then renamed onto the repository path (absent or an empty directory). A
        kill leaves at most a staging directory, removed by the next first run; never a half-initialised repository."""
        parent, base = os.path.split(self.path)
        os.makedirs(parent, mode=0o700, exist_ok=True)
        if os.path.lexists(self.path):
            st = os.lstat(self.path)
            if not stat.S_ISDIR(st.st_mode) or os.listdir(self.path):
                raise Refused("repo_not_empty")
        for n in os.listdir(parent):
            p = os.path.join(parent, n)
            if n.startswith(f".{base}.init-"):
                st = os.lstat(p)
                if stat.S_ISDIR(st.st_mode) and st.st_uid == os.geteuid():
                    shutil.rmtree(p)
        stage = tempfile.mkdtemp(prefix=f".{base}.init-", dir=parent)
        try:
            for d in SUBDIRS:
                os.mkdir(os.path.join(stage, d), 0o700)
            write_atomic(os.path.join(stage, "tmp"), os.path.join(stage, "config.json"), dumps(cfg))
            for d in SUBDIRS:
                fsync_path(os.path.join(stage, d))
            fsync_path(stage)
            try:
                os.rename(stage, self.path)
            except OSError as e:
                if e.errno in (errno.ENOTEMPTY, errno.EEXIST, errno.ENOTDIR):
                    raise Refused("repo_not_empty")
                raise
        except BaseException:
            shutil.rmtree(stage, ignore_errors=True)
            raise
        fsync_path(parent)

    def config(self) -> Dict:
        """Full validation (review 3, MINOR-1): exactly format, encryption, recipients; plaintext has none."""
        cfg = parse_json(read_meta(self.config_path, CONFIG_MAX))
        if not isinstance(cfg, dict):
            raise Refused("repo_config_corrupt", "config.json is not a small regular JSON file (left in place)")
        if set(cfg) != {"format", "encryption", "recipients"} or cfg["format"] != FORMAT or cfg["encryption"] not in ("none", "age"):
            raise Refused("repo_invalid")
        r = cfg["recipients"]
        if not isinstance(r, list) or not all(isinstance(x, str) and RECIPIENT.fullmatch(x) for x in r) or len(set(r)) != len(r):
            raise Refused("repo_invalid")
        if (cfg["encryption"] == "age") != bool(r):
            raise Refused("repo_invalid")
        return cfg

    def check_layout(self, writer: bool) -> None:
        """Review 3, MINOR-3: the repository and its directories are real directories (never symlinks) owned by the
        running user; anything else is refused before any read or write inside them. tmp/ and orphans/ may be absent
        (review 4, B-1: tmp/ is excluded from the off-site copy); a writer (backup) creates them 0700."""
        uid = os.geteuid()
        for d in ("",) + SUBDIRS:
            p = self.sub(d) if d else self.path
            try:
                st = os.lstat(p)
            except FileNotFoundError:
                if d in ("tmp", "orphans"):
                    if writer:
                        os.mkdir(p, 0o700)
                        os.chmod(p, 0o700)
                        fsync_path(self.path)
                    continue
                raise Refused("repo_layout_invalid", d or ".")
            if not stat.S_ISDIR(st.st_mode) or st.st_uid != uid:
                raise Refused("repo_layout_invalid", d or ".")

    def sweep_tmp(self) -> None:
        """Temp files of an interrupted run (never referenced): removed without following any link (the directory
        itself was lstat-checked; rmtree refuses a symlinked root and does not follow links inside it)."""
        t = self.sub("tmp")
        if not os.path.lexists(t):
            return
        for n in os.listdir(t):
            p = os.path.join(t, n)
            if stat.S_ISDIR(os.lstat(p).st_mode):
                shutil.rmtree(p)
            else:
                os.unlink(p)

    def session(self, exclusive: bool) -> int:
        """Review 3, MINOR-4: backup holds the lock exclusively; verify, restore, compare and check-repo share it. Every
        command sweeps tmp/ when it can hold the lock exclusively (nobody else running); a reader then downgrades to
        shared. Returns the lock fd, or -1 for a reader of a repository it cannot write (review 4, B-3: an existing
        .lock is then opened read-only and locked shared; with no .lock the reader runs unlocked, never sweeps, and
        says so in `warnings`). The caller closes a returned fd >= 0."""
        self.check_layout(writer=exclusive)
        lock = self.sub(".lock")
        try:
            fd = os.open(lock, os.O_CREAT | os.O_RDWR | O_NOFOLLOW | O_NONBLOCK, 0o600)
            can_write = True
        except (PermissionError, OSError) as e:
            if exclusive or not isinstance(e, PermissionError) and e.errno != errno.EROFS:
                raise
            can_write = False
            try:
                fd = os.open(lock, os.O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
            except FileNotFoundError:
                self.warnings.append("read_only_repository_unlocked")
                return -1
        try:
            if not stat.S_ISREG(os.fstat(fd).st_mode):
                raise Refused("repo_layout_invalid", ".lock")
            if not can_write:
                self.warnings.append("read_only_repository_not_swept")
                self.lock_shared(fd)
                return fd
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError:
                if exclusive:
                    raise Refused("repo_locked")
                self.lock_shared(fd)
                return fd
            try:
                self.sweep_tmp()
            except PermissionError:
                if exclusive:
                    raise
                self.warnings.append("tmp_not_swept")
            if not exclusive:
                try:
                    fcntl.flock(fd, fcntl.LOCK_SH | fcntl.LOCK_NB)
                except OSError:
                    raise Refused("repo_locked")
            return fd
        except BaseException:
            os.close(fd)
            raise

    @staticmethod
    def lock_shared(fd: int) -> None:
        """Another reader may hold the lock exclusively for an instant (its tmp/ sweep): wait that out, but a running
        backup (exclusive for minutes) is refused after READER_WAIT seconds."""
        deadline = time.monotonic() + READER_WAIT
        while True:
            try:
                fcntl.flock(fd, fcntl.LOCK_SH | fcntl.LOCK_NB)
                return
            except OSError:
                if time.monotonic() >= deadline:
                    raise Refused("repo_locked")
                time.sleep(0.05)

    def snapshots(self) -> List[str]:
        return sorted(n for n in os.listdir(self.sub("snapshots")) if SNAPSHOT_NAME.fullmatch(n))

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
        data = read_meta(self.sub("snapshots", name), SNAPSHOT_MAX)
        if data is None:
            raise Refused("snapshot_corrupt", f"{name} is not a regular file within the size cap (left in place)")
        if expect_sha256 is not None and hashlib.sha256(data).hexdigest() != expect_sha256:
            raise Refused("snapshot_sha256_mismatch", name)
        snap = parse_json(data)
        if snap is None:
            raise Refused("snapshot_corrupt", f"{name} is empty or unparseable (left in place)")
        validate_snapshot(snap, name)
        snap["_name"] = name
        return snap

    def index(self, d: Dict) -> Dict:
        """The index of a snapshot directory entry, checked against the snapshot's indexSha256 and validated."""
        p = self.sub("index", d["digest"] + ".json")
        if not os.path.lexists(p):
            raise Refused("index_missing", d["digest"][:12])
        data = read_meta(p, INDEX_MAX)
        if data is None:
            raise Refused("index_invalid", d["digest"][:12])
        if hashlib.sha256(data).hexdigest() != d["indexSha256"]:
            raise Refused("index_altered", d["digest"][:12])
        idx = parse_json(data)
        if not index_valid(idx, d["digest"]) or idx["object"] != d["object"]:
            raise Refused("index_invalid", d["digest"][:12])
        return idx


class HashingReader:
    """Wraps a stream: the bytes read are the bytes hashed (tar copy at backup, decrypted streams at verify/restore)."""

    def __init__(self, fh):
        self.fh = fh
        self.h = hashlib.sha256()
        self.n = 0
        self.ok = True

    def read(self, size=-1):
        b = self.fh.read(size)
        self.h.update(b)
        self.n += len(b)
        return b

    def drain(self) -> None:
        for _ in iter(lambda: self.read(CHUNK), b""):
            pass

    def hexdigest(self) -> str:
        return self.h.hexdigest()


@contextlib.contextmanager
def spawn(args: List[str], **kw):
    """`age` in its own session; whatever ends the block (error, SIGTERM via Interrupted, normal exit) the child is
    killed if still running and reaped (review 3, M-1: a killed run never leaves age writing)."""
    p = subprocess.Popen(args, start_new_session=True, stderr=subprocess.DEVNULL, **kw)
    try:
        yield p
    finally:
        if p.poll() is None:
            try:
                os.killpg(p.pid, signal.SIGKILL)
            except (ProcessLookupError, PermissionError):
                pass
        for f in (p.stdin, p.stdout):
            if f is not None:
                try:
                    f.close()
                except OSError:
                    pass
        p.wait()


@contextlib.contextmanager
def plain_reader(repo: "Repo", cfg: Dict, obj_name: str, identity: Optional[str]):
    """The plaintext of an object as a STREAM (review 3, M-1: nothing is written anywhere). Yields a HashingReader;
    after the block, `.ok` says whether decryption succeeded and `.hexdigest()` is the hash of the whole plaintext."""
    src = repo.sub("objects", obj_name)
    if cfg["encryption"] == "none":
        fd = os.open(src, os.O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
        with os.fdopen(fd, "rb") as fh:
            hr = HashingReader(fh)
            yield hr
            hr.drain()
        return
    if not identity:
        raise Usage("--identity is required for an encrypted repository")
    with spawn(["age", "--decrypt", "-i", identity, src], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE) as p:
        hr = HashingReader(p.stdout)
        hr.ok = False
        yield hr
        hr.drain()
        hr.ok = p.wait() == 0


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
    with spawn(args + ["-o", dst, src], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL) as p:
        if p.wait() != 0:
            raise IoFailure("encrypt_failed")
    fsync_path(dst)


def age_encrypt_stream(recipients: List[str], fd: int, dst: str) -> Tuple[str, int]:
    """Review 3, M-1: plaintext read from `fd` is hashed while it is piped into age's stdin; only ciphertext is
    written (to `dst`). Returns (SHA-256, bytes) of the plaintext."""
    args = ["age", "--encrypt"]
    for r in recipients:
        args += ["-r", r]
    h = hashlib.sha256()
    n = 0
    with spawn(args + ["-o", dst], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL) as p:
        try:
            while True:
                b = os.read(fd, CHUNK)
                if not b:
                    break
                h.update(b)
                n += len(b)
                p.stdin.write(b)
            p.stdin.close()
        except BrokenPipeError:
            raise IoFailure("encrypt_failed")
        if p.wait() != 0:
            raise IoFailure("encrypt_failed")
    fsync_path(dst)
    return h.hexdigest(), n


def link_object(repo: "Repo", src: str, final_name: str) -> Dict:
    """A finished temp file becomes objects/<final_name>: read-only, hard-linked (never over an existing entry)."""
    final = repo.sub("objects", final_name)
    if os.path.lexists(final):
        raise Refused("object_exists", final_name[:24])
    os.chmod(src, 0o444)
    os.link(src, final)
    os.unlink(src)
    st = os.stat(final)
    return {"object": final_name, "objectBytes": st.st_size, "objectSha256": sha256_file(final)}


def store_object(repo: Repo, cfg: Dict, plain: str, name: str) -> Dict:
    """Moves a finished (non-sensitive: media tar, root file) temp file into objects/, encrypting it first when
    configured. Write-once."""
    final_name = name + (".age" if cfg["encryption"] == "age" else "")
    if os.path.lexists(repo.sub("objects", final_name)):
        raise Refused("object_exists", final_name[:24])
    if cfg["encryption"] == "age":
        enc = plain + ".age"
        age_encrypt(cfg["recipients"], plain, enc)
        os.unlink(plain)
        src = enc
    else:
        src = plain
        fsync_path(src)
    return link_object(repo, src, final_name)


def tar_stream_matches(hr: HashingReader, files: List[Dict]) -> bool:
    """True when the tar read from `hr` holds exactly `files` (names, sizes, SHA-256)."""
    want = {f["name"]: f for f in files}
    seen = set()
    try:
        with tarfile.open(fileobj=hr, mode="r|") as tar:
            for m in tar:
                f = want.get(m.name)
                if f is None or not m.isreg() or m.name in seen or m.size != f["bytes"]:
                    return False
                h = hashlib.sha256()
                fh = tar.extractfile(m)
                for chunk in iter(lambda: fh.read(CHUNK), b""):
                    h.update(chunk)
                if h.hexdigest() != f["sha256"]:
                    return False
                seen.add(m.name)
    except (tarfile.TarError, OSError):
        return False
    return seen == set(want)


def adopt_or_quarantine(repo: Repo, cfg: Dict, digest: str, files: List[Dict], identity: Optional[str]) -> Optional[Dict]:
    """M1 recovery: an object without its index (a run interrupted between the two). Adopt it when it can be proven
    to hold exactly the scanned files (plaintext, or encrypted with --identity; streamed, nothing written); otherwise
    move it to orphans/ (never delete) so the directory is backed up again. Returns the index fields when adopted."""
    name = digest + ".tar" + (".age" if cfg["encryption"] == "age" else "")
    obj = repo.sub("objects", name)
    tar_sha = None
    if cfg["encryption"] == "none" or identity:
        with plain_reader(repo, cfg, name, identity) as hr:
            match = tar_stream_matches(hr, files)
        if hr.ok and match:
            tar_sha = hr.hexdigest()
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


def reusable_object(repo: Repo, cfg: Dict, name: str, plain_sha: str, identity: Optional[str]) -> Optional[Dict]:
    """An existing single-file object (root file, DB dump) is reused only after a check (review MINOR-D): plaintext =
    its SHA-256; encrypted = the plaintext SHA-256 (streamed, nothing written) when --identity is given, else the age
    header and a sane size. Anything else is moved to orphans/ (never deleted) and None is returned."""
    p = repo.sub("objects", name)
    try:
        ok = stat.S_ISREG(os.lstat(p).st_mode)
    except FileNotFoundError:
        ok = False
    if ok and cfg["encryption"] == "none":
        ok = sha256_file(p) == plain_sha
    elif ok:
        fd = os.open(p, os.O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
        with os.fdopen(fd, "rb") as fh:
            head = fh.read(len(AGE_HEADER))
        ok = head == AGE_HEADER and os.path.getsize(p) > 64
        if ok and identity:
            with plain_reader(repo, cfg, name, identity) as hr:
                pass
            ok = hr.ok and hr.hexdigest() == plain_sha
    if not ok:
        quarantine(repo, name)
        return None
    return {"object": name, "objectBytes": os.path.getsize(p), "objectSha256": sha256_file(p)}


def backup_db(repo: Repo, cfg: Dict, path: str, identity: Optional[str], tmp: str) -> Tuple[Dict, int]:
    """Review 3, M-1: the plaintext dump is streamed through age's stdin while hashed; it never touches the repository
    disk (only ciphertext lands in tmp/). The source is hashed again afterwards: a dump still being written is refused.
    Returns (snapshot db entry, quarantined objects)."""
    fd = os.open(path, os.O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise Refused("unexpected_entry", "db dump")
        enc = os.path.join(tmp, "db.dump.age")
        plain_sha, plain_bytes = age_encrypt_stream(cfg["recipients"], fd, enc)
    finally:
        os.close(fd)
    if sha256_file(path) != plain_sha or os.path.getsize(path) != plain_bytes:
        raise Refused("source_changed_during_backup", "db dump")
    name = f"db-{plain_sha}.dump.age"
    quarantined = 0
    if os.path.lexists(repo.sub("objects", name)):
        obj = reusable_object(repo, cfg, name, plain_sha, identity)
        if obj is not None:
            os.unlink(enc)
            return {"sha256": plain_sha, "bytes": plain_bytes, **obj}, 0
        quarantined = 1
    fsync_path(enc)
    return {"sha256": plain_sha, "bytes": plain_bytes, **link_object(repo, enc, name)}, quarantined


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
    stamp = a.stamp if a.stamp is not None else now_stamp()
    if not STAMP.fullmatch(stamp):
        raise Usage("--stamp must be YYYYMMDDTHHMMSSZ (ASCII digits)")
    try:
        when = _dt.datetime.strptime(stamp, "%Y%m%dT%H%M%SZ").replace(tzinfo=_dt.timezone.utc)
    except ValueError:
        raise Usage("--stamp is not a valid UTC date and time")
    if when > _dt.datetime.now(_dt.timezone.utc) + _dt.timedelta(seconds=STAMP_FUTURE_MAX):
        # Review 4, B-2: a future snapshot would make every later run stamp_not_newer (MEDIA-BACKUP.md § 3.1 recovery).
        raise Refused("stamp_in_future", stamp)
    required: List[str] = []
    if a.required_digests:
        with open(a.required_digests, encoding="utf-8") as fh:
            required = sorted(set(l.strip() for l in fh if l.strip()))
        if not all(DIGEST.fullmatch(d) for d in required):
            raise Refused("required_digests_invalid")
    source = scan_source(a.media_root)
    missing = [d for d in required if d not in source["dirs"]]
    if missing:
        raise Refused("required_manifest_missing", ",".join(d[:12] for d in missing[:8]))
    if create:
        repo.init(cfg)  # only after every precondition on the source and the arguments
    lockfd = repo.session(exclusive=True)  # layout check + tmp/ sweep under the exclusive lock
    try:
        os.makedirs(repo.sub("orphans"), mode=0o700, exist_ok=True)
        # MH-2: everything an earlier snapshot recorded must still be there, unchanged.
        previous = repo.snapshot("latest") if repo.snapshots() else None
        if previous:
            gone = sorted(set(d["digest"] for d in previous["manifestDirs"]) - set(source["dirs"]))
            if gone:
                raise Refused("manifest_root_deleted", ",".join(g[:12] for g in gone[:8]))
        names = repo.snapshots()
        if names and f"{stamp}.json" <= names[-1]:
            raise Refused("stamp_not_newer", f"latest is {names[-1]} (a snapshot in the future? see MEDIA-BACKUP.md 3.1)")  # review 3, MINOR-2: "latest" stays the newest run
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
                    fields = adopt_or_quarantine(repo, cfg, digest, files, a.identity)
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
                    obj = reusable_object(repo, cfg, existing, f["sha256"], a.identity)
                    quarantined += obj is None
                if obj is None:
                    t = os.path.join(tmp, name)
                    shutil.copyfile(os.path.join(source["root"], f["name"]), t)
                    if sha256_file(t) != f["sha256"]:
                        raise Refused("source_changed_during_backup", f["name"][:40])
                    obj = store_object(repo, cfg, t, name)
                root_files.append({**f, **obj})
            if a.db_dump:
                db_plain, q = backup_db(repo, cfg, a.db_dump, a.identity, tmp)
                quarantined += q
        finally:
            shutil.rmtree(tmp, ignore_errors=True)  # ciphertext and non-sensitive temp files only (M-1)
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
        if lockfd >= 0:
            os.close(lockfd)


# ---------------------------------------------------------------- verify


def objects_of(snap: Dict) -> List[Dict]:
    # Review 3, MINOR-1: the tool's own fields come last, a snapshot entry can never override them.
    out = [{**d, "what": f"dir:{d['digest'][:12]}"} for d in snap["manifestDirs"]]
    out += [{**f, "what": f"root:{f['name'][:40]}"} for f in snap["rootFiles"]]
    if snap.get("db"):
        out.append({**snap["db"], "what": "db"})
    return out


def check_object(repo: Repo, o: Dict, problems: List[Dict]) -> bool:
    p = repo.sub("objects", o["object"])
    try:
        st = os.lstat(p)
    except FileNotFoundError:
        st = None
    if st is None or not stat.S_ISREG(st.st_mode):
        problems.append({"code": "object_missing", "what": o["what"]})
        return False
    if st.st_size != o.get("objectBytes") or sha256_file(p) != o.get("objectSha256"):
        problems.append({"code": "object_altered", "what": o["what"]})
        return False
    return True


def need_identity(cfg: Dict, identity: Optional[str]) -> None:
    if cfg["encryption"] == "age" and (not identity or not os.path.isfile(identity)):
        raise Usage("--identity FILE is required for an encrypted repository")


def safe_members(tar: tarfile.TarFile, expected: Dict[str, Dict], what: str, problems: List[Dict]):
    seen = set()
    for m in tar:
        if not m.isreg() or m.name not in expected or m.name in seen or "/" in m.name or not PLAIN_NAME.fullmatch(m.name):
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


def deep_check_dir(repo: Repo, cfg: Dict, d: Dict, idx: Dict, identity: Optional[str], problems: List[Dict]) -> None:
    """Decrypts the tar as a stream and hashes it and every member; writes nothing (review 3, M-1)."""
    what = f"dir:{d['digest'][:12]}"
    local: List[Dict] = []
    expected = {f["name"]: f for f in idx["files"]}
    unreadable = False
    with plain_reader(repo, cfg, d["object"], identity) as hr:
        try:
            with tarfile.open(fileobj=hr, mode="r|") as tar:
                for m in safe_members(tar, expected, what, local):
                    h = hashlib.sha256()
                    fh = tar.extractfile(m)
                    for chunk in iter(lambda: fh.read(CHUNK), b""):
                        h.update(chunk)
                    if h.hexdigest() != expected[m.name]["sha256"] or m.size != expected[m.name]["bytes"]:
                        local.append({"code": "member_altered", "what": f"{what}/{m.name[:40]}"})
        except tarfile.TarError:
            unreadable = True
    if not hr.ok:
        problems.append({"code": "decrypt_failed", "what": what})
        return
    if unreadable:
        local.append({"code": "tar_unreadable", "what": what})
    if hr.hexdigest() != idx.get("tarSha256"):
        local.append({"code": "tar_altered", "what": what})
    problems.extend(local)


def cmd_verify(a) -> Dict:
    repo = Repo(a.repo)
    if not repo.exists():
        raise Refused("repo_missing")
    lockfd = repo.session(exclusive=False)
    try:
        cfg = repo.config()
        if a.expect_snapshot_sha256 and a.snapshot == "all":
            raise Usage("--expect-snapshot-sha256 needs one snapshot")
        if a.deep:
            need_identity(cfg, a.identity)
        names = repo.snapshots() if a.snapshot == "all" else [repo.snapshot(a.snapshot, a.expect_snapshot_sha256)["_name"]]
        problems: List[Dict] = []
        checked = 0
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
                        deep_check_dir(repo, cfg, o, idxs[o["digest"]], a.identity, problems)
                elif ok and a.deep:
                    with plain_reader(repo, cfg, o["object"], a.identity) as hr:
                        pass  # hashed while streamed, written nowhere (M-1)
                    if not hr.ok:
                        problems.append({"code": "decrypt_failed", "what": o["what"]})
                    elif hr.hexdigest() != o.get("sha256"):
                        problems.append({"code": "member_altered", "what": o["what"]})
    finally:
        if lockfd >= 0:
            os.close(lockfd)
    return {"cmd": "verify", "ok": not problems, "snapshots": names, "objectsChecked": checked, "deep": bool(a.deep), "warnings": repo.warnings, "problems": problems[:200], "problemCount": len(problems)}


# ---------------------------------------------------------------- restore


def make_read_only(root: str) -> None:
    """Removes write permission only (review 3, MINOR-6: never loosens, a 0600 file stays owner-only)."""
    for dirpath, dirnames, filenames in os.walk(root, topdown=False):
        for f in filenames:
            p = os.path.join(dirpath, f)
            st = os.lstat(p)
            if stat.S_ISREG(st.st_mode):
                os.chmod(p, stat.S_IMODE(st.st_mode) & ~0o222)
        os.chmod(dirpath, stat.S_IMODE(os.lstat(dirpath).st_mode) & ~0o222)


def write_verified(directory: str, name: str, mode: int, want_sha: str, fill) -> Optional[str]:
    """Writes <dir>/.partial-<name> (O_EXCL|O_NOFOLLOW, exactly `mode`) with `fill(write) -> HashingReader`, fsyncs,
    then links it to <name> when its SHA-256 is right, else to .corrupt-<name> (MINOR-F). The .partial is unlinked on
    ANY error or interruption (review 3, MINOR-8). Returns None, "member_altered" or "decrypt_failed"."""
    partial = os.path.join(directory, ".partial-" + name)
    try:
        with open_new(partial, mode) as w:
            os.fchmod(w.fileno(), mode)
            hr = fill(w.write)
            w.flush()
            os.fsync(w.fileno())
        if not hr.ok:
            os.unlink(partial)
            return "decrypt_failed"
        ok = hr.hexdigest() == want_sha
        os.link(partial, os.path.join(directory, name if ok else ".corrupt-" + name))  # never over an existing entry
        os.unlink(partial)
        fsync_path(directory)
        return None if ok else "member_altered"
    except BaseException:
        try:
            os.unlink(partial)
        except FileNotFoundError:
            pass
        raise


def place_verified(src: str, directory: str, name: str, mode: int, want_sha: str) -> bool:
    """A local file copied with write_verified (True when its SHA-256 is right)."""

    def fill(write):
        fd = os.open(src, os.O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
        with os.fdopen(fd, "rb") as fh:
            hr = HashingReader(fh)
            for chunk in iter(lambda: hr.read(CHUNK), b""):
                write(chunk)
        return hr

    return write_verified(directory, name, mode, want_sha, fill) is None


def restore_single(repo: Repo, cfg: Dict, obj: str, identity: Optional[str], directory: str, name: str, mode: int, want_sha: str) -> Optional[str]:
    """An object's plaintext streamed (age -d to a pipe) straight into its .partial file (review 3, M-1)."""

    def fill(write):
        with plain_reader(repo, cfg, obj, identity) as hr:
            for chunk in iter(lambda: hr.read(CHUNK), b""):
                write(chunk)
        return hr

    return write_verified(directory, name, mode, want_sha, fill)


def inside(path: str, root: str) -> bool:
    return path == root or path.startswith(root.rstrip(os.sep) + os.sep)


def cmd_restore(a) -> Dict:
    repo = Repo(a.repo)
    if not repo.exists():
        raise Refused("repo_missing")
    lockfd = repo.session(exclusive=False)
    try:
        return restore_locked(repo, a)
    finally:
        if lockfd >= 0:
            os.close(lockfd)


def restore_locked(repo: Repo, a) -> Dict:
    cfg = repo.config()
    snap = repo.snapshot(a.snapshot, a.expect_snapshot_sha256)
    need_identity(cfg, a.identity)  # before anything is created
    target = os.path.abspath(a.target)
    if os.path.lexists(target):
        if not os.path.isdir(target) or os.path.islink(target) or os.listdir(target):
            raise Refused("target_not_empty")
    db_out = os.path.abspath(a.db_out) if a.db_out else None
    db_dir = os.path.dirname(db_out) if db_out else ""
    if db_out:
        # Review 3, MINOR-6: checked before anything is written.
        if inside(os.path.realpath(db_dir), os.path.realpath(target)) or inside(db_dir, target):
            raise Refused("db_out_in_target")
        if not os.path.isdir(db_dir):
            raise Refused("db_out_dir_missing")
        if inside(os.path.realpath(db_dir), repo.path):
            raise Refused("db_out_in_repo")
        if any(os.path.lexists(os.path.join(db_dir, p + os.path.basename(db_out))) for p in ("", ".partial-", ".corrupt-")):
            raise Refused("db_out_exists")
        if not snap.get("db"):
            raise Refused("snapshot_has_no_db")
    if not os.path.lexists(target):
        os.makedirs(target, mode=0o755)
        os.chmod(target, 0o755)
    target = os.path.realpath(target)
    problems: List[Dict] = []
    restored_files = 0
    corrupt_dirs = 0
    for d in snap["manifestDirs"]:
        what = f"dir:{d['digest'][:12]}"
        idx = index_or_problem(repo, d, problems)
        if idx is None or not check_object(repo, {**d, "what": what}, problems):
            continue
        partial = os.path.join(target, f".partial-{d['digest']}")
        os.mkdir(partial, 0o755)
        os.chmod(partial, 0o755)
        expected = {f["name"]: f for f in idx["files"]}
        local: List[Dict] = []
        unreadable = False
        files = 0
        try:
            with plain_reader(repo, cfg, d["object"], a.identity) as hr:
                try:
                    with tarfile.open(fileobj=hr, mode="r|") as tar:
                        for m in safe_members(tar, expected, what, local):
                            fh = tar.extractfile(m)
                            h = hashlib.sha256()
                            with open_new(os.path.join(partial, m.name), 0o644) as w:
                                os.fchmod(w.fileno(), 0o644)
                                for chunk in iter(lambda: fh.read(CHUNK), b""):
                                    h.update(chunk)
                                    w.write(chunk)
                                w.flush()
                                os.fsync(w.fileno())
                            if h.hexdigest() != expected[m.name]["sha256"]:
                                local.append({"code": "member_altered", "what": f"{what}/{m.name[:40]}"})
                            files += 1
                except tarfile.TarError:
                    unreadable = True
            fsync_path(partial)
        except BaseException:
            shutil.rmtree(partial, ignore_errors=True)  # never leave a .partial-* behind in the target
            raise
        if not hr.ok:
            shutil.rmtree(partial, ignore_errors=True)
            problems.append({"code": "decrypt_failed", "what": what})
            continue
        if unreadable:
            local.append({"code": "tar_unreadable", "what": what})
        man = os.path.join(partial, "manifest.json")
        if not os.path.isfile(man) or sha256_file(man) != d["digest"]:
            local.append({"code": "manifest_digest_mismatch", "what": what})
        restored_files += files
        problems.extend(local)
        if local:
            os.rename(partial, os.path.join(target, f".corrupt-{d['digest']}"))  # never under its digest name
            corrupt_dirs += 1
        else:
            os.rename(partial, os.path.join(target, d["digest"]))
    for f in snap["rootFiles"]:
        what = f"root:{f['name'][:40]}"
        if not check_object(repo, {**f, "what": what}, problems):
            continue
        err = restore_single(repo, cfg, f["object"], a.identity, target, f["name"], 0o644, f["sha256"])
        if err:
            problems.append({"code": err, "what": what})
        if err != "decrypt_failed":
            restored_files += 1
    if db_out:
        db = snap["db"]
        if check_object(repo, {**db, "what": "db"}, problems):
            err = restore_single(repo, cfg, db["object"], a.identity, db_dir, os.path.basename(db_out), 0o600, db["sha256"])
            if err:
                problems.append({"code": err, "what": "db"})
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
        "warnings": repo.warnings,
        "problems": problems[:200],
        "problemCount": len(problems),
    }


# ---------------------------------------------------------------- compare


def cmd_compare(a) -> Dict:
    repo = Repo(a.repo)
    if not repo.exists():
        raise Refused("repo_missing")
    lockfd = repo.session(exclusive=False)
    try:
        return compare_locked(repo, a)
    finally:
        if lockfd >= 0:
            os.close(lockfd)


def compare_locked(repo: Repo, a) -> Dict:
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
    return {"cmd": "compare", "ok": not problems, "snapshot": snap["_name"], "filesChecked": files_checked, "warnings": repo.warnings, "problems": problems[:200], "problemCount": len(problems)}


def cmd_check_repo(a) -> Dict:
    repo = Repo(a.repo)
    if not repo.exists():
        raise Refused("repo_not_initialised", "initialise once with --encrypt-to (owner step)")
    lockfd = repo.session(exclusive=False)
    try:
        cfg = repo.config()
        if a.require_encrypted and cfg["encryption"] != "age":
            raise Refused("repo_not_encrypted")
        for n in repo.snapshots():  # review 4, B-6: as verify --snapshot all (regular, capped, parseable, valid)
            repo.snapshot(n)
        return {"cmd": "check-repo", "ok": True, "warnings": repo.warnings, "encryption": cfg["encryption"], "recipients": len(cfg["recipients"]), "snapshots": len(repo.snapshots())}
    finally:
        if lockfd >= 0:
            os.close(lockfd)


# ---------------------------------------------------------------- CLI


def hex64(v: str) -> str:
    if not DIGEST.fullmatch(v):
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
    """umask 077 for the whole run (review 3, M-1) and SIGTERM/SIGINT raised as Interrupted so cleanups run; both are
    restored afterwards (the module is also imported by the tests)."""
    old_umask = os.umask(0o077)
    handlers = {}
    for sig in (signal.SIGTERM, signal.SIGINT):
        try:
            handlers[sig] = signal.signal(sig, _on_signal)
        except ValueError:  # not the main thread
            pass
    try:
        return _main(argv)
    finally:
        for sig, h in handlers.items():
            signal.signal(sig, h)
        os.umask(old_umask)


def _main(argv: List[str]) -> int:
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
    except Interrupted as e:
        print(json.dumps({"cmd": a.cmd, "ok": False, "code": "interrupted", "detail": str(e)}))
        return 4
    except FileExistsError:
        print(json.dumps({"cmd": a.cmd, "ok": False, "code": "path_exists"}))
        return 3
    except (OSError, ValueError, tarfile.TarError) as e:
        print(json.dumps({"cmd": a.cmd, "ok": False, "code": "io_failed", "detail": type(e).__name__}))
        return 4
    except Exception as e:  # review 3, MINOR-1: never a raw traceback; documented exit 4
        print(json.dumps({"cmd": a.cmd, "ok": False, "code": "unexpected_error", "detail": type(e).__name__}))
        return 4
    print(json.dumps(out, sort_keys=True))
    return 0 if out.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
