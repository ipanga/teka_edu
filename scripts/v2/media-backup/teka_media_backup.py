#!/usr/bin/env python3
"""Teka Edu V2: backup, verification and restore of the V2 media root (B1; docs/v2-phase07b/ops/MEDIA-BACKUP.md).

The media root (TEKA_V2_RELEASE_MEDIA_ROOT, or a local fixture store) holds one immutable directory per manifest,
<root>/<sha256 of manifest.json>/{manifest.json, <sha256>.<ext>...}. Every edition pins exact bytes in exactly one of
those directories, so EVERY directory ever approved (historical ones included) must be backed up and restorable. This
tool keeps an append-only, content-addressed backup repository:

  <repo>/config.json                    format + encryption mode (+ public age recipients), fixed at init
  <repo>/objects/<digest>.tar[.age]     one deterministic tar per manifest directory, written once, never rewritten
  <repo>/objects/file-<sha>.bin[.age]   top-level regular files of the root (e.g. a fixture store's manifests.txt)
  <repo>/objects/db-<sha>.dump[.age]    the matching database dump (pg_dump -Fc made by the caller), when given
  <repo>/index/<digest>.json            integrity manifest of one directory: every file name, size and SHA-256
  <repo>/snapshots/<UTC>.json           one run: the full list of directories, files, objects, DB dump, required digests

Commands (Python 3 standard library; `age` only when the repository is encrypted):
  backup  --media-root DIR --repo REPO [--encrypt-to RECIPIENTS] [--db-dump FILE] [--required-digests FILE] [--label T]
  verify  --repo REPO [--snapshot NAME|latest|all] [--deep --identity FILE]
  restore --repo REPO --snapshot NAME|latest --target NEW_OR_EMPTY_DIR [--identity FILE] [--db-out NEW_FILE] [--writable]
  compare --repo REPO --snapshot NAME|latest --tree DIR

backup refuses (exit 3, nothing written) when the source breaks the store rules: a directory whose manifest does not
hash to its name, a media file whose bytes do not hash to its name, a symlink or unexpected entry, a directory recorded by
an earlier snapshot that is now missing (MH-2: an old manifest root was deleted) or whose files changed (MH-2: never
rewrite a root), or a required digest (approved in the database) that is not in the source. Unchanged directories
already in the repository are re-verified against their index and not copied again (incremental).
verify checks every object of a snapshot (size, SHA-256); --deep also decrypts and checks every file inside.
restore writes into an empty location, verifies every file and every manifest digest, then makes it read-only.
compare checks a live or restored tree against a snapshot, byte for byte (the release-checklist byte check).

Output: one JSON document on stdout. Exit: 0 ok | 1 integrity problem found | 2 usage | 3 refused (nothing written).
Never prints file contents, credentials or identities; paths of the operator's own directories only.
"""
from __future__ import annotations

import argparse
import datetime as _dt
import fcntl
import hashlib
import io
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
from typing import Dict, List, Optional

FORMAT = "teka-v2-media-backup/1"
SNAPSHOT_SCHEMA = "teka-v2-media-backup-snapshot/1"
INDEX_SCHEMA = "teka-v2-media-backup-index/1"
DIGEST = re.compile(r"^[0-9a-f]{64}$")
MEDIA_FILE = re.compile(r"^([0-9a-f]{64})\.(png|webp|mp3|ogg|wav)$")
PLAIN_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
ROOT_FILE_MAX = 4 * 1024 * 1024
CHUNK = 1 << 20


class Refused(Exception):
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


def write_exclusive(path: str, data: bytes, mode: int = 0o444) -> None:
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o600)
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
            fh.flush()
            os.fsync(fh.fileno())
    except BaseException:
        os.unlink(path)
        raise
    os.chmod(path, mode)


def dumps(obj) -> bytes:
    return (json.dumps(obj, indent=1, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8")


def plain_file(path: str) -> os.stat_result:
    st = os.lstat(path)
    if not stat.S_ISREG(st.st_mode):
        raise Refused("unexpected_entry", os.path.basename(path))
    return st


# ---------------------------------------------------------------- source scan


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
    return files


def scan_source(root: str) -> Dict:
    root = os.path.realpath(root)
    if not os.path.isdir(root):
        raise Refused("media_root_missing")
    dirs: Dict[str, List[Dict]] = {}
    root_files: List[Dict] = []
    for name in sorted(os.listdir(root)):
        full = os.path.join(root, name)
        st = os.lstat(full)
        if stat.S_ISDIR(st.st_mode) and DIGEST.match(name):
            dirs[name] = scan_dir(full, name)
        elif stat.S_ISREG(st.st_mode) and PLAIN_NAME.match(name) and st.st_size <= ROOT_FILE_MAX:
            root_files.append({"name": name, "bytes": st.st_size, "sha256": sha256_file(full)})
        else:
            raise Refused("unexpected_entry", name[:40])
    return {"root": root, "dirs": dirs, "rootFiles": root_files}


# ---------------------------------------------------------------- repository


class Repo:
    def __init__(self, path: str):
        self.path = os.path.realpath(path)
        self.config_path = os.path.join(self.path, "config.json")

    def sub(self, *parts: str) -> str:
        return os.path.join(self.path, *parts)

    def exists(self) -> bool:
        return os.path.isfile(self.config_path)

    def init(self, recipients: Optional[str]) -> Dict:
        os.makedirs(self.path, mode=0o700, exist_ok=True)
        if os.listdir(self.path):
            raise Refused("repo_not_empty")
        cfg = {"format": FORMAT, "encryption": "none", "recipients": []}
        if recipients:
            lines = [l.strip() for l in open(recipients, encoding="utf-8") if l.strip() and not l.startswith("#")]
            if not lines or not all(re.match(r"^age1[0-9a-z]{20,}$", l) for l in lines):
                raise Refused("recipients_invalid")
            cfg = {"format": FORMAT, "encryption": "age", "recipients": lines}
        for d in ("objects", "index", "snapshots", "tmp"):
            os.makedirs(self.sub(d), mode=0o700)
        write_exclusive(self.config_path, dumps(cfg))
        return cfg

    def config(self) -> Dict:
        with open(self.config_path, "rb") as fh:
            cfg = json.loads(fh.read())
        if cfg.get("format") != FORMAT or cfg.get("encryption") not in ("none", "age"):
            raise Refused("repo_invalid")
        return cfg

    def snapshots(self) -> List[str]:
        return sorted(n for n in os.listdir(self.sub("snapshots")) if n.endswith(".json"))

    def snapshot(self, name: str) -> Dict:
        names = self.snapshots()
        if name == "latest":
            if not names:
                raise Refused("no_snapshot")
            name = names[-1]
        if not name.endswith(".json"):
            name += ".json"
        if name not in names:
            raise Refused("snapshot_unknown", name)
        with open(self.sub("snapshots", name), "rb") as fh:
            snap = json.loads(fh.read())
        if snap.get("schema") != SNAPSHOT_SCHEMA:
            raise Refused("snapshot_invalid", name)
        snap["_name"] = name
        return snap

    def lock(self):
        fd = os.open(self.sub(".lock"), os.O_CREAT | os.O_RDWR, 0o600)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            os.close(fd)
            raise Refused("repo_locked")
        return fd


def deterministic_tar(src_dir: str, files: List[Dict], out: str) -> str:
    """A tar of the listed files only: sorted, mtime 0, uid/gid 0, mode 0444. Returns its SHA-256."""
    with open(out, "xb") as raw:
        with tarfile.open(fileobj=raw, mode="w", format=tarfile.USTAR_FORMAT) as tar:
            for f in files:
                info = tarfile.TarInfo(f["name"])
                info.size = f["bytes"]
                info.mtime = 0
                info.mode = 0o444
                info.uid = info.gid = 0
                info.uname = info.gname = ""
                with open(os.path.join(src_dir, f["name"]), "rb") as fh:
                    tar.addfile(info, fh)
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
        raise Refused("encrypt_failed")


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
    os.chmod(src, 0o444)
    os.link(src, final)  # fails if it appeared meanwhile: never overwrite
    os.unlink(src)
    st = os.stat(final)
    return {"object": final_name, "objectBytes": st.st_size, "objectSha256": sha256_file(final)}


# ---------------------------------------------------------------- backup


def cmd_backup(a) -> Dict:
    repo = Repo(a.repo)
    src_real = os.path.realpath(a.media_root)
    if repo.path == src_real or repo.path.startswith(src_real + os.sep) or src_real.startswith(repo.path + os.sep):
        raise Refused("repo_overlaps_source")
    created = False
    if not repo.exists():
        cfg = repo.init(a.encrypt_to)
        created = True
    else:
        cfg = repo.config()
        if a.encrypt_to and cfg["encryption"] != "age":
            raise Refused("encryption_mode_fixed_at_init")
    lockfd = repo.lock()
    try:
        source = scan_source(a.media_root)
        # MH-2: everything an earlier snapshot recorded must still be there, unchanged.
        previous = repo.snapshot("latest") if repo.snapshots() else None
        if previous:
            gone = sorted(set(d["digest"] for d in previous["manifestDirs"]) - set(source["dirs"]))
            if gone:
                raise Refused("manifest_root_deleted", ",".join(g[:12] for g in gone[:8]))
        required: List[str] = []
        if a.required_digests:
            with open(a.required_digests, encoding="utf-8") as fh:
                required = sorted(set(l.strip() for l in fh if l.strip()))
            bad = [d for d in required if not DIGEST.match(d)]
            if bad:
                raise Refused("required_digests_invalid")
            missing = [d for d in required if d not in source["dirs"]]
            if missing:
                raise Refused("required_manifest_missing", ",".join(d[:12] for d in missing[:8]))
        indexes: Dict[str, Dict] = {}
        for digest, files in source["dirs"].items():
            ipath = repo.sub("index", digest + ".json")
            if os.path.exists(ipath):
                with open(ipath, "rb") as fh:
                    idx = json.loads(fh.read())
                if idx.get("files") != files:
                    raise Refused("manifest_root_changed", digest[:12])
                if not os.path.isfile(repo.sub("objects", idx["object"])):
                    raise Refused("object_missing", digest[:12])
                indexes[digest] = idx
        db_plain = None
        if a.db_dump:
            plain_file(a.db_dump)
        # Preconditions passed: write.
        tmp = tempfile.mkdtemp(prefix="run-", dir=repo.sub("tmp"))
        new_dirs = 0
        try:
            for digest, files in source["dirs"].items():
                if digest in indexes:
                    continue
                t = os.path.join(tmp, digest + ".tar")
                tar_sha = deterministic_tar(os.path.join(source["root"], digest), files, t)
                obj = store_object(repo, cfg, t, digest + ".tar")
                idx = {"schema": INDEX_SCHEMA, "digest": digest, "files": files, "tarSha256": tar_sha, "encryption": cfg["encryption"], **obj}
                write_exclusive(repo.sub("index", digest + ".json"), dumps(idx))
                indexes[digest] = idx
                new_dirs += 1
            root_files = []
            for f in source["rootFiles"]:
                name = f"file-{f['sha256']}.bin"
                existing = name + (".age" if cfg["encryption"] == "age" else "")
                if os.path.exists(repo.sub("objects", existing)):
                    obj = {"object": existing, "objectBytes": os.path.getsize(repo.sub("objects", existing)), "objectSha256": sha256_file(repo.sub("objects", existing))}
                else:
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
                name = f"db-{plain_sha}.dump"
                existing = name + (".age" if cfg["encryption"] == "age" else "")
                if os.path.exists(repo.sub("objects", existing)):
                    os.unlink(t)
                    obj = {"object": existing, "objectBytes": os.path.getsize(repo.sub("objects", existing)), "objectSha256": sha256_file(repo.sub("objects", existing))}
                else:
                    obj = store_object(repo, cfg, t, name)
                db_plain = {"sha256": plain_sha, "bytes": os.path.getsize(a.db_dump), **obj}
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        stamp = a.stamp or now_stamp()
        if not re.match(r"^\d{8}T\d{6}Z$", stamp):
            raise Usage("--stamp must be YYYYMMDDTHHMMSSZ")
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
            },
        }
        name = f"{stamp}.json"
        write_exclusive(repo.sub("snapshots", name), dumps(snap))
        return {"cmd": "backup", "ok": True, "repoCreated": created, "snapshot": name, "snapshotSha256": sha256_file(repo.sub("snapshots", name)), **snap["totals"], "encryption": cfg["encryption"], "db": bool(db_plain), "requiredDigests": len(required)}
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
    if os.path.getsize(p) != o["objectBytes"] or sha256_file(p) != o["objectSha256"]:
        problems.append({"code": "object_altered", "what": o["what"]})
        return False
    return True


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
        if not m.isreg() or m.name not in expected or m.name in seen or "/" in m.name:
            problems.append({"code": "member_unexpected", "what": f"{what}/{m.name[:40]}"})
            continue
        seen.add(m.name)
        yield m
    for n in sorted(set(expected) - seen):
        problems.append({"code": "member_missing", "what": f"{what}/{n[:40]}"})


def deep_check_dir(repo: Repo, cfg: Dict, d: Dict, identity: Optional[str], tmp: str, problems: List[Dict]) -> None:
    with open(repo.sub("index", d["digest"] + ".json"), "rb") as fh:
        idx = json.loads(fh.read())
    plain = plaintext_of(repo, cfg, d["object"], identity, tmp)
    what = f"dir:{d['digest'][:12]}"
    if plain is None:
        problems.append({"code": "decrypt_failed", "what": what})
        return
    try:
        if sha256_file(plain) != idx["tarSha256"]:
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
    names = repo.snapshots() if a.snapshot == "all" else [repo.snapshot(a.snapshot)["_name"]]
    problems: List[Dict] = []
    checked = 0
    tmp = tempfile.mkdtemp(prefix="verify-", dir=repo.sub("tmp"))
    try:
        for n in names:
            snap = repo.snapshot(n)
            for d in snap["manifestDirs"]:
                ip = repo.sub("index", d["digest"] + ".json")
                if not os.path.isfile(ip) or sha256_file(ip) != d["indexSha256"]:
                    problems.append({"code": "index_altered", "what": f"dir:{d['digest'][:12]}", "snapshot": n})
            for o in objects_of(snap):
                ok = check_object(repo, o, problems)
                checked += 1
                if ok and a.deep and o["what"].startswith("dir:"):
                    deep_check_dir(repo, cfg, o, a.identity, tmp, problems)
                elif ok and a.deep:
                    plain = plaintext_of(repo, cfg, o["object"], a.identity, tmp)
                    if plain is None:
                        problems.append({"code": "decrypt_failed", "what": o["what"]})
                    else:
                        if sha256_file(plain) != o["sha256"]:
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


def cmd_restore(a) -> Dict:
    repo = Repo(a.repo)
    if not repo.exists():
        raise Refused("repo_missing")
    cfg = repo.config()
    snap = repo.snapshot(a.snapshot)
    target = os.path.abspath(a.target)
    if os.path.lexists(target):
        if not os.path.isdir(target) or os.path.islink(target) or os.listdir(target):
            raise Refused("target_not_empty")
    else:
        os.makedirs(target, mode=0o755)
    target = os.path.realpath(target)
    if a.db_out and os.path.lexists(a.db_out):
        raise Refused("db_out_exists")
    if a.db_out and not snap.get("db"):
        raise Refused("snapshot_has_no_db")
    problems: List[Dict] = []
    tmp = tempfile.mkdtemp(prefix="restore-", dir=repo.sub("tmp"))
    restored_files = 0
    try:
        for d in snap["manifestDirs"]:
            if not check_object(repo, {"what": f"dir:{d['digest'][:12]}", **d}, problems):
                continue
            with open(repo.sub("index", d["digest"] + ".json"), "rb") as fh:
                idx = json.loads(fh.read())
            plain = plaintext_of(repo, cfg, d["object"], a.identity, tmp)
            what = f"dir:{d['digest'][:12]}"
            if plain is None:
                problems.append({"code": "decrypt_failed", "what": what})
                continue
            partial = os.path.join(target, f".partial-{d['digest']}")
            os.mkdir(partial, 0o755)
            expected = {f["name"]: f for f in idx["files"]}
            with tarfile.open(plain, mode="r:") as tar:
                for m in safe_members(tar, expected, what, problems):
                    out = os.path.join(partial, m.name)
                    fh = tar.extractfile(m)
                    h = hashlib.sha256()
                    with open(out, "xb") as w:
                        for chunk in iter(lambda: fh.read(CHUNK), b""):
                            h.update(chunk)
                            w.write(chunk)
                    if h.hexdigest() != expected[m.name]["sha256"]:
                        problems.append({"code": "member_altered", "what": f"{what}/{m.name[:40]}"})
                    restored_files += 1
            if plain != repo.sub("objects", d["object"]):
                os.unlink(plain)
            if os.path.isfile(os.path.join(partial, "manifest.json")) and sha256_file(os.path.join(partial, "manifest.json")) != d["digest"]:
                problems.append({"code": "manifest_digest_mismatch", "what": what})
            os.rename(partial, os.path.join(target, d["digest"]))
        for f in snap["rootFiles"]:
            if not check_object(repo, {"what": f"root:{f['name']}", **f}, problems):
                continue
            plain = plaintext_of(repo, cfg, f["object"], a.identity, tmp)
            if plain is None:
                problems.append({"code": "decrypt_failed", "what": f"root:{f['name'][:40]}"})
                continue
            out = os.path.join(target, f["name"])
            shutil.copyfile(plain, out)
            if sha256_file(out) != f["sha256"]:
                problems.append({"code": "member_altered", "what": f"root:{f['name'][:40]}"})
            restored_files += 1
            if plain != repo.sub("objects", f["object"]):
                os.unlink(plain)
        if a.db_out:
            db = snap["db"]
            if check_object(repo, {"what": "db", **db}, problems):
                plain = plaintext_of(repo, cfg, db["object"], a.identity, tmp)
                if plain is None:
                    problems.append({"code": "decrypt_failed", "what": "db"})
                else:
                    shutil.copyfile(plain, a.db_out)
                    os.chmod(a.db_out, 0o600)
                    if sha256_file(a.db_out) != db["sha256"]:
                        problems.append({"code": "member_altered", "what": "db"})
                    if plain != repo.sub("objects", db["object"]):
                        os.unlink(plain)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    if not a.writable:
        make_read_only(target)
    return {"cmd": "restore", "ok": not problems, "snapshot": snap["_name"], "manifestDirs": len(snap["manifestDirs"]), "files": restored_files, "db": bool(a.db_out), "readOnly": not a.writable, "problems": problems[:200], "problemCount": len(problems)}


# ---------------------------------------------------------------- compare


def cmd_compare(a) -> Dict:
    repo = Repo(a.repo)
    if not repo.exists():
        raise Refused("repo_missing")
    snap = repo.snapshot(a.snapshot)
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
        with open(repo.sub("index", d["digest"] + ".json"), "rb") as fh:
            idx = json.loads(fh.read())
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
        if not os.path.isfile(p):
            problems.append({"code": "file_missing", "what": f"root:{n[:40]}"})
        elif sha256_file(p) != f["sha256"]:
            problems.append({"code": "file_altered", "what": f"root:{n[:40]}"})
        else:
            files_checked += 1
    return {"cmd": "compare", "ok": not problems, "snapshot": snap["_name"], "filesChecked": files_checked, "problems": problems[:200], "problemCount": len(problems)}


# ---------------------------------------------------------------- CLI


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="teka_media_backup.py", add_help=True)
    sub = p.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("backup")
    b.add_argument("--media-root", required=True)
    b.add_argument("--repo", required=True)
    b.add_argument("--encrypt-to")
    b.add_argument("--db-dump")
    b.add_argument("--required-digests")
    b.add_argument("--label")
    b.add_argument("--stamp")
    v = sub.add_parser("verify")
    v.add_argument("--repo", required=True)
    v.add_argument("--snapshot", default="latest")
    v.add_argument("--deep", action="store_true")
    v.add_argument("--identity")
    r = sub.add_parser("restore")
    r.add_argument("--repo", required=True)
    r.add_argument("--snapshot", default="latest")
    r.add_argument("--target", required=True)
    r.add_argument("--identity")
    r.add_argument("--db-out")
    r.add_argument("--writable", action="store_true")
    c = sub.add_parser("compare")
    c.add_argument("--repo", required=True)
    c.add_argument("--snapshot", default="latest")
    c.add_argument("--tree", required=True)
    return p


def main(argv: List[str]) -> int:
    try:
        a = parser().parse_args(argv)
    except SystemExit:
        return 2
    try:
        out = {"backup": cmd_backup, "verify": cmd_verify, "restore": cmd_restore, "compare": cmd_compare}[a.cmd](a)
    except Usage as e:
        print(json.dumps({"ok": False, "code": "usage", "detail": str(e)}))
        return 2
    except Refused as e:
        print(json.dumps({"cmd": a.cmd, "ok": False, "code": e.code, "detail": e.detail}))
        return 3
    print(json.dumps(out, sort_keys=True))
    return 0 if out.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
