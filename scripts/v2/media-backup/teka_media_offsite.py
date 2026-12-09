#!/usr/bin/env python3
"""Teka V2 media backup: OFF-SITE COPY of a teka_media_backup.py repository (Phase 07-C, owner decision 14). PROPOSAL.

Nothing here has run against production, the WEB VPS or an OVH bucket. Installing it and creating the bucket
credentials are owner-authorized production steps (docs/v2-phase07c/ops/README.md § 3).

Copies the documented off-site copy set of an age-encrypted repository (docs/v2-phase07b/ops/MEDIA-BACKUP.md § 3.1):
config.json, objects/, orphans/, index/, snapshots/. Never tmp/ and never .lock. Copy only: nothing is ever deleted or
overwritten at the destination. Order: config.json, objects/, orphans/, index/, then snapshots/ last, so a snapshot
reaches the destination only after every file it references.

  push   --repo R DEST [--ledger FILE] [--retain-days N]   copy new files; verify each one at the destination
  check  DEST [--ledger FILE] [--repo R] [--sample N | --full] [--expect-object-lock] [--lock-wait S]
                                                           ONE listing: every destination name is expected; with
                                                           --ledger every pushed file is listed with its recorded size;
                                                           with --repo every local file is listed with its size. Then a
                                                           rotating SAMPLE of N files (default 64; --full: all) is
                                                           HEADed: digest present (s3) and equal to the ledger/local
                                                           SHA-256 (dir: re-hashed); --expect-object-lock (s3): each
                                                           sampled object has a COMPLIANCE retention (get-object-retention);
                                                           s3 + ledger: the sampled object's VersionId and ETag must be
                                                           the ones recorded at push (a new version under a pushed key,
                                                           even same size and same x-amz-meta-sha256, is
                                                           remote_new_version / remote_etag_changed); --rehash N
                                                           downloads and re-hashes N files (rotating window)
  pull   DEST --to NEWDIR --expect-snapshot-sha256 H [--ledger FILE]
                                                           (with the push ledger: each file is fetched at the VersionId
                                                           recorded at push and must hash to the recorded SHA-256; a
                                                           name only in the listing, not in the ledger, is skipped and
                                                           reported: remote_not_in_ledger_skipped notice)
                                                           download the copy set into a NEW directory (owner restore
                                                           on the Mac), each file re-hashed against its recorded
                                                           SHA-256 (s3: an object without a valid digest is refused);
                                                           one pulled snapshot must hash to the pinned H; then use
                                                           teka_media_backup.py verify --deep / restore --snapshot NAME
                                                           --expect-snapshot-sha256 H on NEWDIR

Scale (review MAJOR-2): push lists the destination ONCE (`aws s3 ls --recursive`, which the CLI paginates) and spends
aws calls only on files that are new or whose listed size disagrees with the ledger: a file already in the ledger with an
unchanged local SHA-256 and the same listed size costs no call. A new file costs HEAD (never overwrite) + PUT + HEAD
(verify) [+ HEAD of the current version when the put returned a VersionId (review MINOR-4: a later version is reported
as a non-fatal remote_new_version problem) + get-object-retention with --retain-days]. So a run with nothing new makes exactly 1 aws call, and the
snapshot pushed last is reached in O(new files) calls. Local files are still re-hashed every run (local_changed).
The HEAD and the retention read-back after a put name the VersionId that put returned (Phase 07-D, TD-30; with
--retain-days a put without a VersionId is refused: put_no_version_id). The ledger entry of an S3 upload is written only
after HEAD (size, digest, ETag = MD5 of the local bytes) AND, with
--retain-days, the retention read-back reached what was asked; it records the VersionId/ETag of that same HEAD, the
local MD5 and the requested retainUntil. A `pending` record (requested retainUntil) is written before each upload: an
object found present but unrecorded later is ADOPTED only if its ETag equals the local MD5 and its retention reaches the
pending request (without one: retain-days from now). A ledger-known file missing at the destination is uploaded again
and reported as a problem (remote_missing_reuploaded, exit 1). Design assumption: single-part put-object, no
SSE-KMS/SSE-C, so ETag = MD5 of the body; any other ETag is refused (etag_not_md5).
DEST is either `--dest-dir DIR` (a mounted stand-in, tests) or `--s3-bucket B --s3-prefix P --s3-endpoint URL
[--aws-profile NAME]` (aws CLI s3api, the call pattern of deploy/ovh/backup/teka-db-snapshot-job.sh; credentials come
from the environment, e.g. a systemd credential named in AWS_SHARED_CREDENTIALS_FILE, never from an argument).

Integrity: each uploaded file carries its SHA-256 (dir: re-hashed after the atomic link; s3: Content-MD5 on upload,
x-amz-meta-sha256, then HEAD must report the same size and digest; with --retain-days, get-object-retention must
report COMPLIANCE until at least retain-days - 1 day from now, else `object_lock_missing`). The local ledger (append-only JSON lines) records
what was pushed; a local file that changed after it was pushed is reported (`local_changed`, exit 1: the repository is
append-only, so that is tampering or damage) and NOT pushed. A destination file that differs from the local one is
reported (`remote_conflict`, exit 1) and never overwritten. Authenticity still rests on the out-of-band snapshotSha256
(MEDIA-BACKUP.md § 3): pass it to teka_media_backup.py --expect-snapshot-sha256 after a pull.

Exit codes: 0 ok; 1 integrity problem (listed); 2 usage; 3 refused (code); 4 I/O failure or interrupted (SIGTERM /
SIGINT, after cleanup). Every outcome is ONE JSON line on stdout; no credential or URL is printed.
Python 3.9+ standard library; run with `python3 -I`.
"""
import argparse
import base64
import datetime as _dt
import errno
import fcntl
import hashlib
import json
import os
import re
import signal
import stat
import subprocess
import sys
import time
from typing import Dict, List, Optional, Tuple

COPY_SET_DIRS = ("objects", "orphans", "index", "snapshots")  # in copy order; config.json first, snapshots last
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,200}", re.ASCII)
HEX64 = re.compile(r"[0-9a-f]{64}", re.ASCII)
MD5HEX = re.compile(r"[0-9a-f]{32}", re.ASCII)
PREFIX = re.compile(r"[A-Za-z0-9][A-Za-z0-9._/-]{0,200}", re.ASCII)
BUCKET = re.compile(r"[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]", re.ASCII)
LOCK_WAIT_S = 60
DEFAULT_SAMPLE = 64
NO_LOCK_ERRORS = ("NoSuchObjectLockConfiguration", "ObjectLockConfigurationNotFound", "InvalidRequest")
TS = re.compile(r"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d+)?(Z|[+-]\d\d:\d\d)?", re.ASCII)
CHUNK = 1 << 20


class Refused(Exception):
    def __init__(self, code: str, detail: str = ""):
        super().__init__(code)
        self.code, self.detail = code, detail


class IOFail(Exception):
    def __init__(self, code: str, detail: str = ""):
        super().__init__(code)
        self.code, self.detail = code, detail


class Interrupted(Exception):
    pass


def parse_ts(s: object) -> Optional[_dt.datetime]:
    """An S3 timestamp (RetainUntilDate) as an aware UTC datetime, or None if unparseable."""
    m = TS.fullmatch(str(s or "").strip())
    if not m:
        return None
    tz = m.group(2) or "Z"
    try:
        return _dt.datetime.fromisoformat(m.group(1) + ("+00:00" if tz == "Z" else tz)).astimezone(_dt.timezone.utc)
    except ValueError:
        return None


def lock_problem(ret: Optional[Tuple[str, str]], min_until: _dt.datetime) -> Optional[str]:
    """None when the retention is COMPLIANCE until >= min_until; else the problem code."""
    if not ret or ret[0] != "COMPLIANCE":
        return "object_lock_missing"
    until = parse_ts(ret[1])
    if until is None:
        return "object_lock_unparseable"
    return None if until >= min_until else "object_lock_expired"


def _on_signal(signum, _frame):
    raise Interrupted(signal.Signals(signum).name)


def sha256_fd(fd: int) -> Tuple[str, int]:
    h, n = hashlib.sha256(), 0
    while True:
        b = os.read(fd, CHUNK)
        if not b:
            return h.hexdigest(), n
        h.update(b)
        n += len(b)


def hash_regular(path: str) -> Tuple[str, int, str]:
    """(sha256, bytes, base64 md5) of a regular file opened without following links."""
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | getattr(os, "O_NONBLOCK", 0))
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise Refused("not_a_regular_file", path)
        h, m, n = hashlib.sha256(), hashlib.md5(), 0
        while True:
            b = os.read(fd, CHUNK)
            if not b:
                break
            h.update(b)
            m.update(b)
            n += len(b)
        return h.hexdigest(), n, base64.b64encode(m.digest()).decode()
    finally:
        os.close(fd)


# ------------------------------------------------------------------------------------------------ local repository
def scan_repo(repo: str) -> Tuple[List[str], List[str]]:
    """The copy set of a repository, in copy order, and what was ignored. Refuses a plaintext repository."""
    st = os.lstat(repo)
    if not stat.S_ISDIR(st.st_mode):
        raise Refused("repo_invalid", "not a directory")
    cfgp = os.path.join(repo, "config.json")
    fd = os.open(cfgp, os.O_RDONLY | os.O_NOFOLLOW | getattr(os, "O_NONBLOCK", 0))
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode) or os.fstat(fd).st_size > 65536:
            raise Refused("repo_config_corrupt")
        cfg = json.loads(os.read(fd, 65537).decode("utf-8"))
    except ValueError:
        raise Refused("repo_config_corrupt")
    finally:
        os.close(fd)
    if not isinstance(cfg, dict) or cfg.get("encryption") != "age":
        # Off-site copies are only ever of an age-encrypted repository (media and DB dump encrypted before leaving).
        raise Refused("repo_not_encrypted")
    names = ["config.json"]
    ignored = []
    for top in sorted(os.listdir(repo)):
        if top not in ("config.json",) + COPY_SET_DIRS:
            ignored.append(top)  # tmp/, .lock, anything else: never copied
    for sub in COPY_SET_DIRS:
        d = os.path.join(repo, sub)
        try:
            dst = os.lstat(d)
        except FileNotFoundError:
            continue  # orphans/ may be absent in a copy
        if not stat.S_ISDIR(dst.st_mode):
            raise Refused("repo_layout_invalid", sub)
        for n in sorted(os.listdir(d)):
            p = os.path.join(d, n)
            if not NAME.fullmatch(n) or not stat.S_ISREG(os.lstat(p).st_mode):
                ignored.append(f"{sub}/{n}")
                continue
            names.append(f"{sub}/{n}")
    return names, ignored


class RepoReadLock:
    """Shared flock on <repo>/.lock (read-only open): never copies while teka_media_backup.py backup holds it."""

    def __init__(self, repo: str):
        self.fd = -1
        p = os.path.join(repo, ".lock")
        try:
            self.fd = os.open(p, os.O_RDONLY | os.O_NOFOLLOW)
        except FileNotFoundError:
            raise Refused("repo_lock_missing", "the repository has no .lock: not a repository written by the backup tool")
        deadline = time.monotonic() + LOCK_WAIT_S
        while True:
            try:
                fcntl.flock(self.fd, fcntl.LOCK_SH | fcntl.LOCK_NB)
                return
            except OSError as e:
                if e.errno not in (errno.EWOULDBLOCK, errno.EAGAIN) or time.monotonic() > deadline:
                    os.close(self.fd)
                    raise Refused("repo_locked", "a backup is running")
                time.sleep(0.5)

    def close(self):
        if self.fd >= 0:
            os.close(self.fd)
            self.fd = -1


class Ledger:
    """Append-only JSON lines {name, sha256, bytes, at}; a torn last line (crash) is ignored."""

    def __init__(self, path: Optional[str], lock: bool = True, wait_s: float = 0):
        self.path, self.entries, self.pending = path, {}, {}  # type: Optional[str], Dict[str, dict], Dict[str, dict]
        self.fd = -1
        if not path:
            return
        if lock:
            self.fd = os.open(path, os.O_RDWR | os.O_CREAT | os.O_APPEND | os.O_NOFOLLOW, 0o600)
        else:
            self.fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
        deadline = time.monotonic() + wait_s
        while True:
            try:
                fcntl.flock(self.fd, (fcntl.LOCK_EX if lock else fcntl.LOCK_SH) | fcntl.LOCK_NB)  # one push at a time per ledger
                break
            except OSError:
                if time.monotonic() >= deadline:
                    os.close(self.fd)
                    raise Refused("ledger_locked", "another off-site copy is running")
                time.sleep(1)
        data = b""
        while True:
            b = os.read(self.fd, CHUNK)
            if not b:
                break
            data += b
        for line in data.split(b"\n"):
            try:
                e = json.loads(line)
            except ValueError:
                continue
            if isinstance(e, dict) and isinstance(e.get("name"), str) and HEX64.fullmatch(str(e.get("sha256", ""))):
                if e.get("pending"):
                    self.pending[e["name"]] = e  # an upload was started: what was asked (retainUntil), not yet verified
                else:
                    self.entries[e["name"]] = e
                    self.pending.pop(e["name"], None)
        # A line torn by a crash (no final newline) would swallow the next append (07-C fourth review m-1): end it first.
        if lock and data and not data.endswith(b"\n"):
            os.write(self.fd, b"\n")
            os.fsync(self.fd)

    def _write(self, e: dict):
        os.write(self.fd, (json.dumps(e, sort_keys=True) + "\n").encode())
        os.fsync(self.fd)

    def add(self, name: str, sha: str, size: int, ident: Optional[dict] = None, md5: Optional[str] = None,
            retain_until: Optional[str] = None):
        """A verified file. ident (s3): the VersionId and ETag of the SAME HEAD that verified it; md5: the MD5 of the
        LOCAL bytes (= the single-part ETag); retain_until: the retention this host asked for at upload."""
        if self.fd < 0:
            return
        e = {"name": name, "sha256": sha, "bytes": size, "at": _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
        for k in ("versionId", "etag"):
            if ident and ident.get(k):
                e[k] = ident[k]
        if md5:
            e["md5"] = md5
        if retain_until:
            e["retainUntil"] = retain_until
        self._write(e)
        self.entries[name] = e
        self.pending.pop(name, None)

    def add_pending(self, name: str, sha: str, size: int, md5: str, retain_until: str):
        """Written BEFORE an upload: a later run that finds the object unrecorded requires this retention (review 3)."""
        if self.fd < 0:
            return
        e = {"name": name, "sha256": sha, "bytes": size, "md5": md5, "retainUntil": retain_until, "pending": True,
             "at": _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
        self._write(e)
        self.pending[name] = e

    def close(self):
        if self.fd >= 0:
            os.close(self.fd)
            self.fd = -1


# ------------------------------------------------------------------------------------------------ destinations
class DirDest:
    """A directory standing in for the bucket (tests; or a mounted, separately backed-up volume). Atomic, no overwrite."""

    def __init__(self, root: str):
        self.root = os.path.abspath(root)
        st = os.lstat(self.root)
        if not stat.S_ISDIR(st.st_mode):
            raise Refused("dest_invalid", "not a directory")
        self.incoming = os.path.join(self.root, ".incoming")
        self.tmp = None  # type: Optional[str]

    def describe(self) -> str:
        return "dir"

    def sweep(self) -> int:
        """Remove leftovers of an interrupted push (only this tool writes .incoming)."""
        n = 0
        if os.path.isdir(self.incoming) and not os.path.islink(self.incoming):
            for x in os.listdir(self.incoming):
                os.unlink(os.path.join(self.incoming, x))
                n += 1
        return n

    def head(self, name: str) -> Optional[Tuple[int, Optional[str]]]:
        p = os.path.join(self.root, name)
        try:
            st = os.lstat(p)
        except FileNotFoundError:
            return None
        if not stat.S_ISREG(st.st_mode):
            return (-1, None)
        return (st.st_size, hash_regular(p)[0])

    def put(self, src: str, name: str, sha: str, size: int, md5: str, until: Optional[str] = None):
        os.makedirs(self.incoming, mode=0o700, exist_ok=True)
        sub = os.path.dirname(name)
        if sub:
            os.makedirs(os.path.join(self.root, sub), mode=0o700, exist_ok=True)
        self.tmp = os.path.join(self.incoming, f"{os.getpid()}-{os.urandom(6).hex()}")
        sfd = os.open(src, os.O_RDONLY | os.O_NOFOLLOW)
        dfd = os.open(self.tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        try:
            h, n = hashlib.sha256(), 0
            while True:
                b = os.read(sfd, CHUNK)
                if not b:
                    break
                h.update(b)
                n += len(b)
                os.write(dfd, b)
            os.fsync(dfd)
        finally:
            os.close(sfd)
            os.close(dfd)
        if h.hexdigest() != sha or n != size:
            raise Refused("source_changed_during_copy", name)
        final = os.path.join(self.root, name)
        try:
            os.link(self.tmp, final)  # never replaces an existing name
        except FileExistsError:
            raise Refused("remote_appeared_during_copy", name)
        os.unlink(self.tmp)
        self.tmp = None
        for d in (os.path.dirname(final), self.incoming):
            fd = os.open(d, os.O_RDONLY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
        got = self.head(name)
        if got != (size, sha):
            raise IOFail("verify_after_put_failed", name)
        return {}  # a directory has no versions or ETags (check re-hashes it)

    def cleanup(self):
        if self.tmp:
            try:
                os.unlink(self.tmp)
            except FileNotFoundError:
                pass
            self.tmp = None

    def list_sizes(self) -> Dict[str, int]:
        out = {}
        p = os.path.join(self.root, "config.json")
        if os.path.isfile(p):
            out["config.json"] = os.lstat(p).st_size
        for sub in COPY_SET_DIRS:
            d = os.path.join(self.root, sub)
            if os.path.isdir(d):
                for n in sorted(os.listdir(d)):
                    st = os.lstat(os.path.join(d, n))
                    out[f"{sub}/{n}"] = st.st_size if stat.S_ISREG(st.st_mode) else -1
        return out

    def list(self) -> List[str]:
        return sorted(self.list_sizes())

    def retention(self, name: str, version: Optional[str] = None) -> Optional[Tuple[str, str]]:
        return None  # a directory has no object lock

    def get(self, name: str, out_path: str, version: Optional[str] = None):
        src = os.path.join(self.root, name)
        sfd = os.open(src, os.O_RDONLY | os.O_NOFOLLOW)
        dfd = os.open(out_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        try:
            while True:
                b = os.read(sfd, CHUNK)
                if not b:
                    break
                os.write(dfd, b)
            os.fsync(dfd)
        finally:
            os.close(sfd)
            os.close(dfd)

    def recorded_sha(self, name: str, version: Optional[str] = None) -> Optional[str]:
        return None  # a directory has no metadata: pull relies on teka_media_backup.py verify


class S3Dest:
    """aws CLI s3api against the existing bucket (prefix-scoped credentials supplied through the environment)."""

    def __init__(self, bucket: str, prefix: str, endpoint: str, profile: Optional[str], retain_days: int):
        if not BUCKET.fullmatch(bucket):
            raise Refused("dest_invalid", "bucket name")
        if not PREFIX.fullmatch(prefix) or ".." in prefix or prefix.endswith("/"):
            raise Refused("dest_invalid", "prefix")
        if not re.fullmatch(r"https://[A-Za-z0-9.-]+(:[0-9]{1,5})?", endpoint, re.ASCII) and not os.environ.get("TEKA_OFFSITE_TEST_ENDPOINT_OK"):
            raise Refused("endpoint_not_https")
        self.bucket, self.prefix, self.endpoint, self.profile, self.retain_days = bucket, prefix, endpoint, profile, retain_days
        for k in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
            if k in os.environ:
                raise Refused("credentials_in_environment", "use a credentials file (systemd credential), not variables")
        self.tmp = None

    def describe(self) -> str:
        return "s3"

    def _aws(self, *args: str) -> subprocess.CompletedProcess:
        cmd = ["aws"]
        if self.profile:
            cmd += ["--profile", self.profile]
        cmd += ["--endpoint-url", self.endpoint, "--output", "json"] + list(args)
        try:
            return subprocess.run(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=3600)
        except FileNotFoundError:
            raise Refused("aws_cli_missing")
        except subprocess.TimeoutExpired:
            raise IOFail("aws_timeout", args[1] if len(args) > 1 else "")

    def key(self, name: str) -> str:
        return f"{self.prefix}/{name}"

    def sweep(self) -> int:
        return 0  # an S3 PUT is atomic: nothing partial ever appears under a key

    def head_meta(self, name: str, version: Optional[str] = None) -> Optional[dict]:
        """{size, sha256, versionId, etag} of the current (or the given) version; None if absent."""
        args = ["s3api", "head-object", "--bucket", self.bucket, "--key", self.key(name)]
        if version:
            args += ["--version-id", version]
        r = self._aws(*args)
        if r.returncode != 0:
            err = r.stderr.decode(errors="replace")
            if "404" in err or "Not Found" in err or "NoSuchKey" in err or "NoSuchVersion" in err:
                return None
            raise IOFail("s3_head_failed", name)
        try:
            d = json.loads(r.stdout)
            meta = {k.lower(): v for k, v in (d.get("Metadata") or {}).items()}
            vid = d.get("VersionId")
            return {"size": int(d["ContentLength"]), "sha256": meta.get("sha256"),
                    "versionId": str(vid) if vid and vid != "null" else "", "etag": str(d.get("ETag") or "").strip('"')}
        except (ValueError, KeyError, TypeError, AttributeError):
            raise IOFail("s3_head_unparseable", name)

    def head(self, name: str) -> Optional[Tuple[int, Optional[str]]]:
        m = self.head_meta(name)
        return (m["size"], m["sha256"]) if m else None

    def put(self, src: str, name: str, sha: str, size: int, md5: str, until: Optional[str] = None):
        args = ["s3api", "put-object", "--bucket", self.bucket, "--key", self.key(name), "--body", src,
                "--content-md5", md5, "--metadata", f"sha256={sha}"]
        if self.retain_days > 0:
            until = until or (_dt.datetime.now(_dt.timezone.utc) + _dt.timedelta(days=self.retain_days)).strftime("%Y-%m-%dT%H:%M:%SZ")
            args += ["--object-lock-mode", "COMPLIANCE", "--object-lock-retain-until-date", until]
        r = self._aws(*args)
        if r.returncode != 0:
            raise IOFail("s3_put_failed", name)
        # Phase 07-D (TD-30): verify THE VERSION THIS PUT CREATED, not whatever is current a moment later (a concurrent
        # re-put by a holder of the write credential would otherwise give a false failure, or put another writer's
        # VersionId into the ledger). Object lock implies a versioned bucket: with --retain-days a put that returns no
        # VersionId is refused; without it (unversioned stand-in) the current version is HEADed as before.
        try:
            put_vid = str(json.loads(r.stdout or b"{}").get("VersionId") or "")
        except (ValueError, AttributeError):
            raise IOFail("s3_put_unparseable", name)
        if put_vid == "null":
            put_vid = ""
        if not put_vid and self.retain_days > 0:
            raise IOFail("put_no_version_id", name)
        m = self.head_meta(name, put_vid or None)
        if not m or (m["size"], m["sha256"]) != (size, sha) or (put_vid and m["versionId"] != put_vid):
            raise IOFail("verify_after_put_failed", name)
        # A single-part put-object without SSE-KMS/SSE-C (this design: the bucket's SSE-S3 default, no multipart) has
        # ETag = MD5 of the body. Anything else is refused: the ETag is the only server-computed check of the bytes.
        if not MD5HEX.fullmatch(m["etag"]):
            raise Refused("etag_not_md5", name)
        if m["etag"] != base64.b64decode(md5).hex():
            raise IOFail("verify_after_put_failed", name)
        # The identity of the version just verified: a later version under the same key (a put by anyone holding the
        # write credential, even with the same size and a matching x-amz-meta-sha256) changes VersionId and/or ETag.
        ident = {"versionId": m["versionId"], "etag": m["etag"]}
        if put_vid:
            # Phase 07-D review MINOR-4: ONE HEAD of the current version. If it is not the version this put created,
            # someone wrote the key in between; the verified (locked) version is still recorded, and cmd_push reports a
            # non-fatal remote_new_version problem (as `check` would on its next run).
            cur = self.head_meta(name)
            ident["currentVersionId"] = cur["versionId"] if cur else ""
        return ident

    def cleanup(self):
        pass

    def list_sizes(self) -> Dict[str, int]:
        """ONE `aws s3 ls --recursive` (the CLI paginates internally): {name: size}. s3api list-objects-v2 is broken
        on the DB VPS aws-cli build (OVH handoff § 12), so the s3 listing is used; it carries sizes, not digests."""
        cmd = ["aws"] + (["--profile", self.profile] if self.profile else []) + ["--endpoint-url", self.endpoint, "s3", "ls", "--recursive", f"s3://{self.bucket}/{self.prefix}/"]
        try:
            r = subprocess.run(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=3600)
        except FileNotFoundError:
            raise Refused("aws_cli_missing")
        except subprocess.TimeoutExpired:
            raise IOFail("aws_timeout", "ls")
        if r.returncode not in (0, 1):  # 1 = empty prefix for `s3 ls`
            raise IOFail("s3_list_failed")
        if r.returncode == 1 and (r.stdout.strip() or r.stderr.strip()):
            raise IOFail("s3_list_failed")
        out = {}
        for line in r.stdout.decode(errors="replace").splitlines():
            parts = line.split(None, 3)
            if len(parts) == 4 and parts[3].startswith(self.prefix + "/"):
                try:
                    out[parts[3][len(self.prefix) + 1:]] = int(parts[2])
                except ValueError:
                    raise IOFail("s3_list_unparseable")
        return out

    def list(self) -> List[str]:
        return sorted(self.list_sizes())

    def retention(self, name: str, version: Optional[str] = None) -> Optional[Tuple[str, str]]:
        """(Mode, RetainUntilDate) from get-object-retention of the given version (else the current one), None when
        that version has no retention."""
        args = ["s3api", "get-object-retention", "--bucket", self.bucket, "--key", self.key(name)]
        if version:
            args += ["--version-id", version]
        r = self._aws(*args)
        if r.returncode != 0:
            err = r.stderr.decode(errors="replace")
            if any(x in err for x in NO_LOCK_ERRORS):
                return None
            raise IOFail("s3_retention_failed", name)
        try:
            d = json.loads(r.stdout).get("Retention") or {}
            return (str(d.get("Mode") or ""), str(d.get("RetainUntilDate") or ""))
        except (ValueError, AttributeError):
            raise IOFail("s3_retention_unparseable", name)

    def get(self, name: str, out_path: str, version: Optional[str] = None):
        args = ["s3api", "get-object", "--bucket", self.bucket, "--key", self.key(name)]
        if version:
            args += ["--version-id", version]
        r = self._aws(*(args + [out_path]))
        if r.returncode != 0:
            raise IOFail("s3_get_failed", name)

    def recorded_sha(self, name: str, version: Optional[str] = None) -> Optional[str]:
        m = self.head_meta(name, version)
        return m["sha256"] if m else None


def make_dest(a) -> object:
    if a.dest_dir and a.s3_bucket:
        raise Refused("usage", "give --dest-dir or --s3-bucket, not both")
    if a.dest_dir:
        return DirDest(a.dest_dir)
    if a.s3_bucket and a.s3_prefix and a.s3_endpoint:
        return S3Dest(a.s3_bucket, a.s3_prefix, a.s3_endpoint, a.aws_profile, getattr(a, "retain_days", 0) or 0)
    raise Refused("usage", "a destination is required")


def order_key(name: str) -> Tuple[int, str]:
    top = name.split("/", 1)[0]
    rank = {"config.json": 0, "objects": 1, "orphans": 2, "index": 3, "snapshots": 4}[top]
    return (rank, name)


# ------------------------------------------------------------------------------------------------ commands
def md5_hex(md5_b64: str) -> str:
    return base64.b64decode(md5_b64).hex()


def remote_state(dest, name: str) -> Optional[dict]:
    """ONE HEAD: {size, sha256, versionId, etag} (a directory: size + re-hashed digest, no version/ETag)."""
    if isinstance(dest, S3Dest):
        return dest.head_meta(name)
    got = dest.head(name)
    return None if got is None else {"size": got[0], "sha256": got[1], "versionId": "", "etag": ""}


def same_object(m: dict, size: int, sha: str, md5h: str, s3: bool) -> bool:
    """Size, x-amz-meta-sha256 AND (s3) the ETag = MD5 of the bytes: the metadata alone is forgeable (review 3 M-2)."""
    return m["size"] == size and m["sha256"] == sha and (not s3 or m["etag"] == md5h)


def cmd_push(a) -> dict:
    repo = os.path.abspath(a.repo)
    lock = RepoReadLock(repo)
    ledger = Ledger(a.ledger)
    dest = make_dest(a)
    s3 = isinstance(dest, S3Dest)
    pushed, present, problems, late, nbytes = [], 0, [], [], 0
    retain_days = getattr(a, "retain_days", 0) or 0
    check_lock = retain_days > 0 and s3
    one_day = _dt.timedelta(days=1)
    try:
        swept = dest.sweep()
        names, ignored = scan_repo(repo)
        names.sort(key=order_key)
        listed = dest.list_sizes()  # ONE listing call: sizes of everything already at the destination
        for name in names:
            sha, size, md5 = hash_regular(os.path.join(repo, name))
            md5h = md5_hex(md5)
            led = ledger.entries.get(name)
            if led and led["sha256"] != sha:
                problems.append({"code": "local_changed", "name": name})
                continue
            if led and listed.get(name) == size == int(led.get("bytes", -1)):
                # Pushed and verified by an earlier run, unchanged locally, still listed with the same size: no aws
                # call. Its digest, ETag, VersionId and retention are re-verified by `check` (sample, or --full).
                present += 1
                continue
            # New, missing from the listing, or listed with another size: ONE HEAD (never overwrite blindly).
            m = remote_state(dest, name)
            if m is not None:
                if s3 and not MD5HEX.fullmatch(m["etag"]):
                    raise Refused("etag_not_md5", name)  # SSE-KMS/SSE-C or multipart: outside this design
                if not same_object(m, size, sha, md5h, s3):
                    problems.append({"code": "remote_conflict", "name": name, "remoteBytes": m["size"]})
                    continue
                if not led:
                    # ADOPTION: present but never recorded (an earlier run stopped before its ledger entry, or its lock
                    # read-back failed). Same bytes (ETag = local MD5), and the retention this host asked for when it
                    # uploaded (pending record) or, without one, the full policy from now (review 3 M-1).
                    if check_lock:
                        # Phase 07-D review MINOR-3: object lock implies a versioned bucket. Like a put without a
                        # VersionId (put_no_version_id), an object without one is never adopted under lock: its
                        # retention could not be tied to a version and the ledger would record no version to pull.
                        if not m["versionId"]:
                            raise IOFail("adopt_no_version_id", name)
                        pend = ledger.pending.get(name)
                        req = parse_ts(pend.get("retainUntil")) if pend and pend.get("sha256") == sha else None
                        floor = (req - one_day) if req else _dt.datetime.now(_dt.timezone.utc) + _dt.timedelta(days=retain_days - 1)
                        code = lock_problem(dest.retention(name, m["versionId"] or None), floor)
                        if code:
                            problems.append({"code": "object_lock_short" if code == "object_lock_expired" else code, "name": name})
                            continue
                        ledger.add(name, sha, size, m, md5h, pend.get("retainUntil") if req else None)
                    else:
                        ledger.add(name, sha, size, m, md5h)
                present += 1
                continue
            if name.startswith("snapshots/") and problems:
                # Never publish a snapshot while a file it may reference is missing or wrong at the destination.
                problems.append({"code": "snapshot_held_back", "name": name})
                continue
            until = None
            if check_lock:
                until = (_dt.datetime.now(_dt.timezone.utc) + _dt.timedelta(days=retain_days)).strftime("%Y-%m-%dT%H:%M:%SZ")
                ledger.add_pending(name, sha, size, md5h, until)  # what this host asked for, before the upload
            ident = dest.put(os.path.join(repo, name), name, sha, size, md5, until)
            pushed.append(name)
            nbytes += size
            if s3 and (ident or {}).get("versionId") and ident.get("currentVersionId") != ident["versionId"]:
                # MINOR-4: a later version landed after this put. Non-fatal for this run (the verified version is the one
                # recorded and pulled by VersionId), reported after the loop so it does not hold back the snapshot.
                late.append({"code": "remote_new_version", "name": name})
            if led:
                # A file this host already pushed was gone from the destination (deleted, or hidden by a delete
                # marker): under object lock that must not happen. Copied again, and a FAILURE (review 3 m-1). It is
                # reported after the loop so it does not hold back a snapshot whose files are now all present.
                late.append({"code": "remote_missing_reuploaded", "name": name})
            if check_lock:
                # The retention read back must reach what was asked (1 day slack for provider rounding). No ledger
                # entry until it does: the next run finds the object unrecorded and checks it again.
                code = lock_problem(dest.retention(name, (ident or {}).get("versionId") or None), parse_ts(until) - one_day)
                if code:
                    problems.append({"code": "object_lock_short" if code == "object_lock_expired" else code, "name": name})
                    continue
            ledger.add(name, sha, size, ident, md5h if s3 else None, until)
        problems += late
        snaps = [n for n in names if n.startswith("snapshots/")]
        last = snaps[-1] if snaps else None
        out = {"cmd": "push", "ok": not problems, "dest": dest.describe(), "pushed": len(pushed), "present": present,
               "bytesPushed": nbytes, "ignored": ignored, "sweptPartials": swept, "problems": problems[:200], "problemCount": len(problems)}
        if last:
            # The notifier's heartbeat body (same fields as the backup's): the newest snapshot now off-site.
            out["snapshot"] = last.split("/", 1)[1]
            out["snapshotSha256"] = hash_regular(os.path.join(repo, last))[0]
        return out
    finally:
        dest.cleanup()
        ledger.close()
        lock.close()


def rotating_sample(names: List[str], n: int, rotation: int) -> List[str]:
    """n names out of the sorted list, a window that moves by n each rotation step, so every file is in a window at
    least once every ceil(len/n) consecutive steps."""
    if n <= 0 or not names:
        return []
    if n >= len(names):
        return list(names)
    off = (rotation * n) % len(names)
    return (names + names)[off:off + n]


def required_until(e: dict, min_retain_days: int) -> Optional[_dt.datetime]:
    """The retention a pushed object must still show: what was asked at upload (ledger retainUntil), else at least
    min_retain_days from the push time (ledger `at`). None when neither is known."""
    req = parse_ts(e.get("retainUntil"))
    if req:
        return req - _dt.timedelta(days=1)
    at = parse_ts(e.get("at"))
    if at and min_retain_days > 0:
        return at + _dt.timedelta(days=min_retain_days - 1)
    return None


def cmd_check(a) -> dict:
    dest = make_dest(a)
    s3 = isinstance(dest, S3Dest)
    if a.expect_object_lock and not s3:
        raise Refused("usage", "--expect-object-lock needs an s3 destination")
    problems, notices = [], []
    listed = dest.list_sizes()  # ONE listing call
    remote = sorted(listed)
    valid = []
    for name in remote:
        top = name.split("/", 1)[0]
        if name != "config.json" and (top not in COPY_SET_DIRS or not NAME.fullmatch(name.split("/", 1)[-1])):
            problems.append({"code": "remote_unexpected", "name": name})
            continue
        valid.append(name)
    expected = {}  # type: Dict[str, List[Tuple[int, str]]]
    entries = {}  # type: Dict[str, dict]
    if a.ledger:
        # The source host's own record of what it pushed: each entry must be listed with its recorded size, and every
        # listed object must be in it (review 3 m-3); digest, MD5/ETag, VersionId and retention on the HEAD sample.
        led = Ledger(a.ledger, lock=False, wait_s=a.lock_wait)
        entries = dict(led.entries)
        led.close()
        for name, e in sorted(entries.items()):
            if name not in listed:
                problems.append({"code": "remote_missing", "name": name})
            elif listed[name] != int(e["bytes"]):
                problems.append({"code": "remote_conflict", "name": name})
            else:
                expected.setdefault(name, []).append((int(e["bytes"]), e["sha256"]))
        for name in valid:
            if name not in entries:
                problems.append({"code": "remote_not_in_ledger", "name": name})
    if a.repo:
        names, _ = scan_repo(os.path.abspath(a.repo))
        for name in names:
            sha, size, _ = hash_regular(os.path.join(a.repo, name))
            if name not in listed:
                problems.append({"code": "remote_missing", "name": name})
            elif listed[name] != size:
                problems.append({"code": "remote_conflict", "name": name})
            else:
                expected.setdefault(name, []).append((size, sha))
    day = int(time.time() // 86400)
    rotation = a.rotation if a.rotation is not None else day
    sample = list(valid) if a.full else rotating_sample(valid, a.sample, rotation)
    now = _dt.datetime.now(_dt.timezone.utc)
    for name in sample:
        m = remote_state(dest, name)
        if m is None:
            problems.append({"code": "remote_missing", "name": name})
            continue
        got = (m["size"], m["sha256"])
        if s3 and (not got[1] or not HEX64.fullmatch(got[1])):
            problems.append({"code": "remote_no_digest", "name": name})
        for exp in expected.get(name, []):
            if got != exp:
                problems.append({"code": "remote_conflict", "name": name})
                break
        e = entries.get(name) or {}
        if s3 and e:
            # A new version of a pushed key (bytes replaced, size and x-amz-meta-sha256 kept) is tampering. The MD5
            # recorded from the LOCAL bytes is the reference; ETag/VersionId recorded at push are compared too.
            if e.get("versionId") and m["versionId"] != e["versionId"]:
                problems.append({"code": "remote_new_version", "name": name})
            elif (e.get("md5") and m["etag"] != e["md5"]) or (e.get("etag") and m["etag"] != e["etag"]):
                problems.append({"code": "remote_etag_changed", "name": name})
        if a.expect_object_lock:
            ret = dest.retention(name, m["versionId"] or None)  # the version this HEAD described (TD-30)
            code = lock_problem(ret, now)
            req = required_until(e, a.min_retain_days) if e else None
            until = parse_ts(ret[1]) if ret else None
            if code in ("object_lock_missing", "object_lock_unparseable"):
                problems.append({"code": code, "name": name})
            elif req and until and until < req:
                # Shorter than this host asked for / than the policy requires (review 3 M-1): a failure, expired or not.
                problems.append({"code": "object_lock_short", "name": name})
            elif code == "object_lock_expired":
                # The retention reached the policy and has now run out: expected for old objects under the documented
                # policy (media kept, never pruned); reported, not a failure.
                notices.append({"code": code, "name": name})
    rehashed = 0
    if a.rehash > 0 and valid:
        # Download and re-hash a small rotating window of CURRENT versions against the ledger/local SHA-256: the only
        # check that reads the bytes themselves. Window index = WEEK number by default (review 3 n-1: a weekly run
        # with a day index advanced 7 windows a week and could cycle over a subset).
        import tempfile
        rr = a.rehash_rotation if a.rehash_rotation is not None else day // 7
        tmpd = tempfile.mkdtemp(prefix="teka-offsite-rehash-")
        try:
            for name in rotating_sample(valid, a.rehash, rr):
                exp = expected.get(name)
                if not exp:
                    continue
                out = os.path.join(tmpd, "obj")
                dest.get(name, out)
                h, n, _ = hash_regular(out)
                os.unlink(out)
                rehashed += 1
                if any((n, h) != x for x in exp):
                    problems.append({"code": "remote_bytes_mismatch", "name": name})
        finally:
            for x in os.listdir(tmpd):
                os.unlink(os.path.join(tmpd, x))
            os.rmdir(tmpd)
    return {"cmd": "check", "ok": not problems, "dest": dest.describe(), "remoteFiles": len(remote), "checked": len(sample), "rehashed": rehashed,
            "mode": "full" if a.full else "sample", "objectLock": bool(a.expect_object_lock),
            "problems": problems[:200], "problemCount": len(problems), "notices": notices[:200], "noticeCount": len(notices)}


def snapshot_refs(path: str) -> set:
    """Repository names a backup snapshot (teka_media_backup.py SNAPSHOT_SCHEMA) needs: each manifest directory's object
    and index, each root file's object, the DB dump object. Unreadable or malformed: empty (verify --deep decides)."""
    refs = set()
    try:
        with open(path, "rb") as fh:
            snap = json.loads(fh.read())
        for d in snap.get("manifestDirs") or []:
            refs.add("objects/" + str(d["object"]))
            refs.add("index/" + str(d["digest"]) + ".json")
        for f in snap.get("rootFiles") or []:
            refs.add("objects/" + str(f["object"]))
        if isinstance(snap.get("db"), dict):
            refs.add("objects/" + str(snap["db"]["object"]))
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return set()
    return refs


def cmd_pull(a) -> dict:
    if not HEX64.fullmatch(a.expect_snapshot_sha256 or ""):
        raise Refused("usage", "--expect-snapshot-sha256 must be the 64-hex out-of-band snapshotSha256")
    dest = make_dest(a)
    s3 = isinstance(dest, S3Dest)
    to = os.path.abspath(a.to)
    if os.path.lexists(to) and (not os.path.isdir(to) or os.listdir(to)):
        raise Refused("target_not_empty")
    ledger = {}  # type: Dict[str, dict]
    if a.ledger:
        led = Ledger(a.ledger, lock=False)
        ledger = dict(led.entries)
        led.close()

    def copy_set(n: str) -> bool:
        return n == "config.json" or (n.split("/", 1)[0] in COPY_SET_DIRS and NAME.fullmatch(n.split("/", 1)[-1]) is not None)

    # The listing, PLUS every ledger name (review 3 m-2: a delete marker hides a key from the listing while its pushed,
    # locked version still exists and can be fetched by VersionId). Phase 07-D (TD-30): with --ledger, a name that is
    # ONLY in the listing (never pushed by the source host) is NOT fetched; it is reported as a notice. Without a
    # ledger the listing is the only source and everything in the copy set is fetched (and digest-checked) as before.
    listed = {n for n in dest.list() if copy_set(n)}
    skipped = sorted(listed - set(ledger), key=order_key) if a.ledger else []
    remote = sorted((listed - set(skipped)) | {n for n in ledger if copy_set(n)}, key=order_key)
    if "config.json" not in remote:
        raise Refused("remote_not_a_repository")
    os.makedirs(to, mode=0o700, exist_ok=True)
    for sub in COPY_SET_DIRS:
        os.makedirs(os.path.join(to, sub), mode=0o700, exist_ok=True)
    problems, n, pinned, byversion = [], 0, None, 0
    for name in remote:
        out = os.path.join(to, name)
        e = ledger.get(name) or {}
        version = (e.get("versionId") or None) if s3 else None
        # With the source's ledger: fetch the exact version that was pushed and verified (the locked original), even
        # if a newer version was put under the same key since.
        try:
            dest.get(name, out, version)
        except (IOFail, OSError):
            if os.path.lexists(out):
                os.unlink(out)
            problems.append({"code": "remote_missing", "name": name})
            continue
        byversion += 1 if version else 0
        n += 1
        got = hash_regular(out)[0]
        if e and got != e["sha256"]:
            os.rename(out, out + ".corrupt")
            problems.append({"code": "remote_digest_mismatch", "name": name})
            continue
        if s3:
            # Every S3 object this tool wrote carries x-amz-meta-sha256: one without a valid digest is refused, like
            # `check` flags remote_no_digest. A directory has no metadata: verify --deep decides.
            rec = dest.recorded_sha(name, version)
            if rec is None or not HEX64.fullmatch(rec):
                os.rename(out, out + ".corrupt")
                problems.append({"code": "remote_no_digest", "name": name})
                continue
            if got != rec:
                os.rename(out, out + ".corrupt")
                problems.append({"code": "remote_digest_mismatch", "name": name})
                continue
        if name.startswith("snapshots/") and got == a.expect_snapshot_sha256:
            pinned = name.split("/", 1)[1]
    if pinned is None:
        problems.append({"code": "expected_snapshot_not_found", "name": "snapshots/"})
    # The backup tool expects its local working directories; a pulled copy gets an empty tmp/ (never copied off-site).
    os.makedirs(os.path.join(to, "tmp"), mode=0o700, exist_ok=True)
    notices = [{"code": "remote_not_in_ledger_skipped", "name": x} for x in skipped]
    if pinned and skipped:
        # Phase 07-D review NOTE-3: a skipped name that the pinned snapshot references is a FAILURE (the restore would
        # miss it), not a notice. The pinned snapshot was just fetched and matched the out-of-band SHA-256.
        refs = snapshot_refs(os.path.join(to, "snapshots", pinned))
        for x in skipped:
            if x in refs:
                problems.append({"code": "pinned_snapshot_references_skipped", "name": x})
    out = {"cmd": "pull", "ok": not problems, "dest": dest.describe(), "files": n, "target": to, "byVersion": byversion,
           "next": "teka_media_backup.py verify --deep --identity KEY --snapshot NAME --expect-snapshot-sha256 H, then restore with the same pins",
           "problems": problems[:200], "problemCount": len(problems), "skippedNotInLedgerCount": len(skipped),
           "notices": notices[:200], "noticeCount": len(notices)}
    if skipped:
        # Prominent: the output is printed with sorted keys, so "attention" is the first field a reader sees.
        out["attention"] = (f"{len(skipped)} name(s) listed at the destination but absent from the push ledger were NOT "
                            "fetched (notices: remote_not_in_ledger_skipped); investigate who wrote them")
    if pinned:
        out["snapshot"] = pinned
    return out


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="teka_media_offsite.py", description="Off-site copy of a teka_media_backup repository")
    sub = p.add_subparsers(dest="cmd", required=True)

    def dest_args(x):
        x.add_argument("--dest-dir")
        x.add_argument("--s3-bucket")
        x.add_argument("--s3-prefix")
        x.add_argument("--s3-endpoint")
        x.add_argument("--aws-profile")

    s = sub.add_parser("push")
    s.add_argument("--repo", required=True)
    s.add_argument("--ledger")
    s.add_argument("--retain-days", type=int, default=0)
    dest_args(s)
    c = sub.add_parser("check")
    c.add_argument("--repo")
    c.add_argument("--ledger")
    c.add_argument("--sample", type=int, default=DEFAULT_SAMPLE, help="files HEADed per run (rotating window)")
    c.add_argument("--full", action="store_true", help="HEAD every destination file (weekly unit)")
    c.add_argument("--rotation", type=int, default=None, help="window index (default: days since the epoch, UTC)")
    c.add_argument("--expect-object-lock", action="store_true", help="s3: sampled objects must have COMPLIANCE retention")
    c.add_argument("--lock-wait", type=float, default=0, help="seconds to wait for a running push's ledger lock")
    c.add_argument("--rehash", type=int, default=0, help="download + re-hash N files (rotating window)")
    c.add_argument("--rehash-rotation", type=int, default=None, help="rehash window index (default: weeks since the epoch)")
    c.add_argument("--min-retain-days", type=int, default=0, help="--expect-object-lock: entries without a recorded retainUntil must be locked this long from their push time")
    dest_args(c)
    g = sub.add_parser("pull")
    g.add_argument("--to", required=True)
    g.add_argument("--expect-snapshot-sha256", required=True)
    g.add_argument("--ledger", help="the source host's push ledger: fetch each recorded version, check its SHA-256")
    dest_args(g)
    return p


def main(argv: List[str]) -> int:
    os.umask(0o077)
    signal.signal(signal.SIGTERM, _on_signal)
    signal.signal(signal.SIGINT, _on_signal)
    try:
        a = parser().parse_args(argv)
    except SystemExit:
        print(json.dumps({"ok": False, "code": "usage"}))
        return 2
    try:
        if getattr(a, "retain_days", 0) and not 0 <= a.retain_days <= 3650:
            raise Refused("usage", "--retain-days 0..3650")
        if a.cmd == "check" and not (0 <= a.sample <= 100000 and 0 <= a.lock_wait <= 86400 and 0 <= a.rehash <= 10000 and 0 <= a.min_retain_days <= 3650):
            raise Refused("usage", "--sample 0..100000, --lock-wait 0..86400, --rehash 0..10000, --min-retain-days 0..3650")
        r = {"push": cmd_push, "check": cmd_check, "pull": cmd_pull}[a.cmd](a)
        print(json.dumps(r, sort_keys=True))
        return 0 if r["ok"] else 1
    except Refused as e:
        print(json.dumps({"cmd": a.cmd, "ok": False, "code": e.code, "detail": e.detail}))
        return 2 if e.code == "usage" else 3
    except IOFail as e:
        print(json.dumps({"cmd": a.cmd, "ok": False, "code": e.code, "detail": e.detail}))
        return 4
    except Interrupted as e:
        print(json.dumps({"cmd": a.cmd, "ok": False, "code": "interrupted", "detail": str(e)}))
        return 4
    except OSError as e:
        print(json.dumps({"cmd": a.cmd, "ok": False, "code": "io_failed", "detail": errno.errorcode.get(e.errno or 0, "")}))
        return 4
    except Exception as e:  # noqa: BLE001 - one JSON line, never a traceback
        print(json.dumps({"cmd": a.cmd, "ok": False, "code": "unexpected_error", "detail": type(e).__name__}))
        return 4


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
