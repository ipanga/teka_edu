#!/usr/bin/env python3
"""Teka V2 media backup on the WEB VPS: read-only installation check and disk guard (Phase 10-A). PREPARED, NOT INSTALLED.

  install-check   read-only: is the media backup + off-site copy installed as docs/v2-phase10a/BACKUP-INSTALL.md says?
                  (dedicated user, repository ownership, media root readable by that user, recipients file equal to the
                  repository's, non-secret env file, credentials file shape, heartbeat/alert URL files, free space,
                  aws CLI, installed file SHA-256 pins). Prints ONE JSON line; exit 0 ok, 1 problems, 2 usage.
  disk-guard      ExecStartPre of the backup unit: exit 0 when the file system holding --path has at least
                  --min-free-mib MiB available to unprivileged users, else exit 3 (code disk_low). The WEB VPS is shared
                  with FootRDC, ActuRDC and SportRDC: the backup must fail and alert BEFORE it fills the disk.

Never prints, returns or logs a credential value, an age recipient, an identity or a heartbeat URL: secrets are only
checked for shape, owner and mode, and two URL files are compared with each other without printing either.
Python 3.9+ standard library; run with `python3 -I`. Changes nothing.
"""
import argparse
import hashlib
import json
import os
import pwd
import re
import shutil
import stat
import subprocess
import sys

DEF_REPO = "/srv/tootiye/backup/teka-media-backup/teka-v2-media"
DEF_MEDIA = "/srv/tootiye/production/media/v2-release"
DEF_USER = "teka-media-backup"
DEF_RECIPIENTS = "/etc/teka-edu-ops/media-backup-recipients.txt"
DEF_ENV = "/etc/teka-edu-ops/media-offsite.env"
DEF_CREDS = "/etc/teka-edu-ops/media-offsite-aws-credentials"
DEF_URL_DIR = "/etc/teka-edu-ops"
DEF_JOBS = "teka-v2-media-backup,teka-v2-media-offsite"
RECIPIENT = re.compile(r"age1[02-9ac-hj-np-z]{58}", re.ASCII)
ENV_KEYS = {"TEKA_OFFSITE_DEST_ARGS", "TEKA_OFFSITE_CHECK_ARGS", "AWS_REGION",
            # aws CLI >= 2.23 sends CRC checksums by default; S3-compatible providers may need these (review S2)
            "AWS_REQUEST_CHECKSUM_CALCULATION", "AWS_RESPONSE_CHECKSUM_VALIDATION"}
SECRETISH = re.compile(r"secret|aws_access_key_id|session_token|password|AGE-SECRET-KEY", re.IGNORECASE)
MAX_SMALL = 64 * 1024


class Usage(Exception):
    pass


def read_small(path):
    """A small regular file, never through a symlink; None when absent or not a regular file."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | getattr(os, "O_NONBLOCK", 0))
    except OSError:
        return None
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_size > MAX_SMALL:
            return None
        with os.fdopen(fd, "rb", closefd=False) as fh:
            return fh.read(MAX_SMALL + 1)
    finally:
        os.close(fd)


def admin_file(path, admin_uid, mode=None):
    """Problems for a root-managed file: exists, regular, not a symlink, owned by admin_uid, never group/world writable,
    and exactly `mode` when given."""
    try:
        st = os.lstat(path)
    except FileNotFoundError:
        return "missing"
    except OSError:
        return "unreachable"
    if not stat.S_ISREG(st.st_mode):
        return "not_regular"
    if st.st_uid != admin_uid:
        return "not_owned_by_admin"
    if st.st_mode & 0o022:
        return "group_or_world_writable"
    if mode is not None and stat.S_IMODE(st.st_mode) != mode:
        return f"mode_not_{mode:o}"
    return None


def can_read(st, uid, gids, need_x):
    """POSIX permission bits only (ACLs are not evaluated: the documented production root is 755/644)."""
    m = st.st_mode
    if st.st_uid == uid:
        r, x = m & stat.S_IRUSR, m & stat.S_IXUSR
    elif st.st_gid in gids:
        r, x = m & stat.S_IRGRP, m & stat.S_IXGRP
    else:
        r, x = m & stat.S_IROTH, m & stat.S_IXOTH
    return bool(r) and (bool(x) or not need_x)


def parse_args_line(value):
    toks = value.split()
    out, i = {}, 0
    while i < len(toks):
        t = toks[i]
        if not t.startswith("--"):
            raise ValueError(t)
        if i + 1 < len(toks) and not toks[i + 1].startswith("--"):
            out[t] = toks[i + 1]
            i += 2
        else:
            out[t] = True
            i += 1
    return out


def ancestors_searchable(path, user, gids):
    """Every ancestor directory of `path` must grant search (x) to the user (review finding 3)."""
    bad = []
    d = os.path.dirname(os.path.abspath(path))
    while True:
        try:
            st = os.stat(d)
        except OSError:
            bad.append(d)
        else:
            m = st.st_mode
            if st.st_uid == user.pw_uid:
                ok = m & stat.S_IXUSR
            elif st.st_gid in gids:
                ok = m & stat.S_IXGRP
            else:
                ok = m & stat.S_IXOTH
            if not ok:
                bad.append(d)
        if d == os.path.dirname(d):
            return bad
        d = os.path.dirname(d)


def check_env(path, admin_uid, min_retain, problems, facts):
    bad = admin_file(path, admin_uid)
    if bad:
        problems.append({"code": "env_file_" + bad})
        return None
    raw = read_small(path)
    if raw is None:
        problems.append({"code": "env_file_unreadable"})
        return None
    env = {}
    for line in raw.decode("utf-8", "replace").splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        k, sep, v = s.partition("=")
        if not sep or k not in ENV_KEYS:
            problems.append({"code": "env_unknown_key"})
            continue
        if SECRETISH.search(v):
            problems.append({"code": "env_has_secret_like_value", "key": k})
        if k.endswith("_CHECKSUM_CALCULATION") or k.endswith("_CHECKSUM_VALIDATION"):
            if v not in ("when_required", "when_supported"):
                problems.append({"code": "env_value_shape", "key": k})
        env[k] = v
    for k in ("TEKA_OFFSITE_DEST_ARGS", "TEKA_OFFSITE_CHECK_ARGS"):
        if k not in env:
            problems.append({"code": "env_missing_key", "key": k})
    try:
        d = parse_args_line(env.get("TEKA_OFFSITE_DEST_ARGS", ""))
        c = parse_args_line(env.get("TEKA_OFFSITE_CHECK_ARGS", ""))
    except ValueError:
        problems.append({"code": "env_args_unparseable"})
        return None
    for name, a in (("dest", d), ("check", c)):
        for opt in ("--s3-bucket", "--s3-prefix", "--s3-endpoint", "--aws-profile"):
            if not isinstance(a.get(opt), str):
                problems.append({"code": "env_args_incomplete", "line": name, "option": opt})
        ep = a.get("--s3-endpoint")
        if isinstance(ep, str) and not re.fullmatch(r"https://[A-Za-z0-9.-]+", ep, re.ASCII):
            problems.append({"code": "env_endpoint_not_https", "line": name})
    for opt in ("--s3-bucket", "--s3-prefix", "--s3-endpoint", "--aws-profile"):
        if d.get(opt) != c.get(opt):
            problems.append({"code": "env_dest_check_differ", "option": opt})
    prefix = d.get("--s3-prefix")
    if isinstance(prefix, str) and (prefix.startswith("/") or prefix.endswith("/") or ".." in prefix
                                    or prefix.split("/")[0] in ("postgresql", "mariadb", "app-config")):
        problems.append({"code": "env_prefix_unsafe"})
    try:
        rd = int(d.get("--retain-days", 0))
        mrd = int(c.get("--min-retain-days", 0))
    except (TypeError, ValueError):
        rd = mrd = 0
    if rd < min_retain:
        problems.append({"code": "env_retain_days_too_short", "have": rd, "need": min_retain})
    if mrd < min_retain:
        problems.append({"code": "env_min_retain_days_too_short", "have": mrd, "need": min_retain})
    if c.get("--expect-object-lock") is not True:
        problems.append({"code": "env_check_without_object_lock"})
    facts["offsite"] = {"bucket": d.get("--s3-bucket"), "prefix": prefix, "endpoint": d.get("--s3-endpoint"),
                        "profile": d.get("--aws-profile"), "retainDays": rd}
    return d.get("--aws-profile")


def check_credentials(path, admin_uid, profile, problems):
    bad = admin_file(path, admin_uid, 0o600)
    if bad:
        problems.append({"code": "aws_credentials_" + bad})
        return
    raw = read_small(path)
    if raw is None:
        problems.append({"code": "aws_credentials_unreadable"})
        return
    sections, cur = {}, None
    for line in raw.decode("utf-8", "replace").splitlines():
        s = line.strip()
        if not s or s.startswith(("#", ";")):
            continue
        m = re.fullmatch(r"\[([^\]]+)\]", s)
        if m:
            cur = m.group(1).strip()
            sections.setdefault(cur, set())
            continue
        k, sep, v = s.partition("=")
        if cur is None or not sep:
            problems.append({"code": "aws_credentials_malformed"})
            return
        if v.strip():
            sections[cur].add(k.strip())
    if profile and set(sections) != {profile}:
        problems.append({"code": "aws_credentials_sections", "expected": profile, "count": len(sections)})
        return
    keys = sections.get(profile, set())
    if not {"aws_access_key_id", "aws_secret_access_key"} <= keys:
        problems.append({"code": "aws_credentials_keys_missing"})
    if keys - {"aws_access_key_id", "aws_secret_access_key"}:
        problems.append({"code": "aws_credentials_unexpected_keys"})


def check_urls(url_dir, jobs, admin_uid, problems):
    for job in jobs:
        vals = []
        for kind in ("heartbeat", "alert"):
            p = os.path.join(url_dir, f"{job}-{kind}.url")
            bad = admin_file(p, admin_uid, 0o600)
            if bad:
                problems.append({"code": "url_file_" + bad, "job": job, "kind": kind})
                vals.append(None)
                continue
            raw = read_small(p)
            text = raw.decode("utf-8", "replace").strip() if raw is not None else ""
            if not re.fullmatch(r"https://\S+", text) or "\n" in text:
                problems.append({"code": "url_file_shape", "job": job, "kind": kind})
                vals.append(None)
                continue
            vals.append(hashlib.sha256(text.encode()).digest())
        if None not in vals and vals[0] != vals[1]:
            problems.append({"code": "url_files_differ", "job": job})


def check_repo(repo, user, problems, facts):
    parent = os.path.dirname(repo)
    try:
        pst = os.lstat(parent)
    except FileNotFoundError:
        problems.append({"code": "repo_parent_missing"})
        return None
    if not stat.S_ISDIR(pst.st_mode) or pst.st_uid != user.pw_uid or stat.S_IMODE(pst.st_mode) & 0o077:
        problems.append({"code": "repo_parent_not_private_to_backup_user"})
    if not os.path.isdir(repo) or os.path.islink(repo):
        problems.append({"code": "repo_missing"})
        return None
    wrong = total = 0
    for dp, dns, fns in os.walk(repo):
        for p in [dp] + [os.path.join(dp, n) for n in fns]:
            try:
                st = os.lstat(p)
            except FileNotFoundError:  # e.g. a tmp/ entry of a backup running now
                continue
            total += 1
            if st.st_uid != user.pw_uid or stat.S_ISLNK(st.st_mode):
                wrong += 1
        for n in dns:
            if os.path.islink(os.path.join(dp, n)):
                total += 1
                wrong += 1
    facts["repoEntries"] = total
    if wrong:
        problems.append({"code": "repo_not_owned_by_backup_user", "count": wrong})
    raw = read_small(os.path.join(repo, "config.json"))
    try:
        cfg = json.loads(raw) if raw is not None else None
    except ValueError:
        cfg = None
    if not isinstance(cfg, dict) or cfg.get("encryption") != "age":
        problems.append({"code": "repo_not_age_encrypted"})
        return None
    snaps = os.path.join(repo, "snapshots")
    facts["repoSnapshots"] = len([n for n in os.listdir(snaps) if n.endswith(".json")]) if os.path.isdir(snaps) else 0
    return sorted(cfg.get("recipients") or [])


def check_media_root(root, user, problems, facts):
    if not os.path.isdir(root):
        problems.append({"code": "media_root_missing"})
        return
    gids = set(os.getgrouplist(user.pw_name, user.pw_gid))
    bad = n = 0
    for dp, dns, fns in os.walk(root):
        try:
            st = os.lstat(dp)
        except FileNotFoundError:
            continue
        n += 1
        if not can_read(st, user.pw_uid, gids, True):
            bad += 1
        for f in fns:
            try:
                st = os.lstat(os.path.join(dp, f))
            except FileNotFoundError:
                continue
            n += 1
            if not can_read(st, user.pw_uid, gids, False):
                bad += 1
    facts["mediaRootEntries"] = n
    if bad:
        problems.append({"code": "media_root_not_readable_by_backup_user", "count": bad})


def free_mib(path):
    s = os.statvfs(path)
    return s.f_bavail * s.f_frsize // (1024 * 1024)


def cmd_install_check(a):
    problems, facts = [], {}
    try:
        user = pwd.getpwnam(a.backup_user)
    except KeyError:
        user = None
        problems.append({"code": "backup_user_missing"})
    if user is not None:
        if user.pw_uid == 0:
            problems.append({"code": "backup_user_is_root"})
        if user.pw_shell not in ("/usr/sbin/nologin", "/sbin/nologin", "/bin/false", "/usr/bin/false"):
            problems.append({"code": "backup_user_has_login_shell"})
        repo_rec = check_repo(a.repo, user, problems, facts)
        check_media_root(a.media_root, user, problems, facts)
    else:
        repo_rec = None
    bad = admin_file(a.recipients, a.admin_uid)
    if bad:
        problems.append({"code": "recipients_file_" + bad})
    else:
        raw = read_small(a.recipients)
        recs = sorted({ln.strip() for ln in (raw or b"").decode("utf-8", "replace").splitlines()
                       if ln.strip() and not ln.strip().startswith("#")})
        if not recs or not all(RECIPIENT.fullmatch(r) for r in recs):
            problems.append({"code": "recipients_file_shape"})
        elif repo_rec is not None and recs != repo_rec:
            problems.append({"code": "recipients_differ_from_repository"})
        if user is not None and not can_read(os.stat(a.recipients), user.pw_uid,
                                              set(os.getgrouplist(user.pw_name, user.pw_gid)), False):
            problems.append({"code": "recipients_file_not_readable_by_backup_user"})
    if user is not None:
        gids = set(os.getgrouplist(user.pw_name, user.pw_gid))
        blocked = set()
        for target in (a.repo, a.media_root, a.recipients):
            blocked.update(x for x in ancestors_searchable(target, user, gids))
        if blocked:
            problems.append({"code": "path_not_traversable_by_backup_user", "paths": sorted(blocked)})
    if a.offsite:
        profile = check_env(a.env_file, a.admin_uid, a.min_retain_days, problems, facts)
        check_credentials(a.aws_credentials, a.admin_uid, profile, problems)
        aws = shutil.which("aws")
        if aws is None:
            problems.append({"code": "aws_cli_missing"})
        else:
            try:
                v = subprocess.run([aws, "--version"], capture_output=True, text=True, timeout=60)
                facts["awsVersion"] = (v.stdout or v.stderr).strip().split(" ")[0][:40]
            except (OSError, subprocess.SubprocessError):
                problems.append({"code": "aws_cli_unusable"})
    check_urls(a.url_dir, [j for j in a.jobs.split(",") if j], a.admin_uid, problems)
    try:
        facts["freeMiB"] = free_mib(a.repo if os.path.isdir(a.repo) else os.path.dirname(a.repo))
        if facts["freeMiB"] < a.min_free_mib:
            problems.append({"code": "disk_low", "freeMiB": facts["freeMiB"], "minMiB": a.min_free_mib})
    except OSError:
        problems.append({"code": "disk_unknown"})
    if a.pins:
        raw = read_small(a.pins)
        if raw is None:
            raise Usage("pins file unreadable")
        n = 0
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            raise Usage("pins file not UTF-8")
        for line in text.splitlines():
            if not line.strip() or line.startswith("#"):
                continue
            m = re.fullmatch(r"([0-9a-f]{64})  (/\S+)", line.strip())
            if not m:
                raise Usage("pins line shape")
            n += 1
            try:
                h = hashlib.sha256()
                with open(m.group(2), "rb") as fh:
                    for b in iter(lambda: fh.read(1 << 20), b""):
                        h.update(b)
                if h.hexdigest() != m.group(1):
                    problems.append({"code": "pin_mismatch", "path": m.group(2)})
            except OSError:
                problems.append({"code": "pin_missing", "path": m.group(2)})
        facts["pinsChecked"] = n
    return {"ok": not problems, "tool": "teka_media_ops_check/1", "command": "install-check",
            "problems": problems, "facts": facts}


def cmd_disk_guard(a):
    try:
        f = free_mib(a.path)
    except OSError:
        return {"ok": False, "code": "disk_unknown"}, 3
    if f < a.min_free_mib:
        return {"ok": False, "code": "disk_low", "freeMiB": f, "minMiB": a.min_free_mib}, 3
    return {"ok": True, "freeMiB": f, "minMiB": a.min_free_mib}, 0


def main(argv):
    p = argparse.ArgumentParser(prog="teka_media_ops_check.py")
    sub = p.add_subparsers(dest="cmd", required=True)
    i = sub.add_parser("install-check")
    i.add_argument("--repo", default=DEF_REPO)
    i.add_argument("--media-root", default=DEF_MEDIA)
    i.add_argument("--backup-user", default=DEF_USER)
    i.add_argument("--recipients", default=DEF_RECIPIENTS)
    i.add_argument("--offsite", action="store_true", help="also check the off-site env, credentials and aws CLI")
    i.add_argument("--env-file", default=DEF_ENV)
    i.add_argument("--aws-credentials", default=DEF_CREDS)
    i.add_argument("--url-dir", default=DEF_URL_DIR)
    i.add_argument("--jobs", default=DEF_JOBS)
    i.add_argument("--pins")
    i.add_argument("--min-free-mib", type=int, default=2048)
    i.add_argument("--min-retain-days", type=int, default=400)
    i.add_argument("--admin-uid", type=int, default=0, help=argparse.SUPPRESS)
    d = sub.add_parser("disk-guard")
    d.add_argument("--path", required=True)
    d.add_argument("--min-free-mib", type=int, required=True)
    try:
        a = p.parse_args(argv)
    except SystemExit as e:
        if e.code == 0:
            return 0
        print(json.dumps({"ok": False, "code": "usage"}))
        return 2
    try:
        if a.cmd == "disk-guard":
            out, rc = cmd_disk_guard(a)
            print(json.dumps(out, sort_keys=True))
            return rc
        out = cmd_install_check(a)
    except Usage as e:
        print(json.dumps({"ok": False, "code": "usage", "detail": str(e)}))
        return 2
    except Exception as e:  # never a traceback (review finding 4); the type only, no message (could hold a path or value)
        print(json.dumps({"ok": False, "code": "internal_error", "type": type(e).__name__}))
        return 2
    print(json.dumps(out, sort_keys=True))
    return 0 if out["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
