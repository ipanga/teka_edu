#!/usr/bin/env python3
"""Teka Edu: add ONE array entry ("teka_production") to the shared DB-VPS backup script (OWNER-OPERATED).

PREPARED, NOT AUTHORISED. Running `apply` or `rollback` on the DB VPS needs the owner's separate, explicit approval.

The shared script /usr/local/sbin/ovh-db-backup.sh (systemd ovh-db-backup.service/.timer, daily 02:00 UTC) is owned by
the OVH migration project. This tool changes exactly one line of it, the same way as the reviewed SportRDC/ActuRDC A9
pattern (`backup-add.sh`): verified-old-line -> new-line, a `.bak-teka` copy, `bash -n` on the result, same owner and
mode, atomic replace. It NEVER starts, stops, enables or edits a systemd unit, timer, drop-in, heartbeat, retention,
recipient, bucket or credential, and it never prints a credential.

  teka_backup_include.py plan                     read-only (default): facts, masked relevant lines, exact diff, token
  teka_backup_include.py preflight                read-only Teka-only dump check: pg_dump of teka_production to /dev/null
  teka_backup_include.py apply --confirm=include:<12 hex of the current script SHA-256>
  teka_backup_include.py rollback --confirm=rollback:<12 hex of the current script SHA-256>

Exit codes: 0 ok | 2 usage | 3 refused (nothing changed) | 4 failed after a change attempt (see message).

Test mode (disposable only): TEKA_BKEG_TEST_ROOT=<dir containing .teka-bkeg-disposable>. Production mode refuses any
TEKA_BKEG_TEST_* variable.
"""
from __future__ import annotations

import difflib
import hashlib
import json
import os
import platform
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
from typing import Callable, Dict, List, Optional, Sequence

SCRIPT = "/usr/local/sbin/ovh-db-backup.sh"
UNIT = "ovh-db-backup"
DATABASE = "teka_production"
OLD_LINE = "POSTGRES_DATABASES=()"
NEW_LINE = 'POSTGRES_DATABASES=("teka_production")'
BACKUP_SUFFIX = ".bak-teka"
ARRAY_PREFIX = "POSTGRES_DATABASES="
ITERATION = re.compile(r'"\$\{POSTGRES_DATABASES\[@\]\}"')
TEST_MARKER = ".teka-bkeg-disposable"

# Masking for display only: anything that might be a credential or a recipient never leaves the host via this tool.
_MASK_ASSIGN = re.compile(r"(?i)\b([A-Z0-9_]*(SECRET|TOKEN|PASS|PASSWORD|KEY|CREDENTIAL)[A-Z0-9_]*)=\S+")
_MASK_AGE = re.compile(r"\bage1[0-9a-z]{20,}\b")
_MASK_URL_CRED = re.compile(r"(://)[^/@\s]+@")


class Refused(Exception):
    pass


def mask(line: str) -> str:
    line = _MASK_ASSIGN.sub(lambda m: f"{m.group(1)}=<masked>", line)
    line = _MASK_AGE.sub("age1<masked>", line)
    return _MASK_URL_CRED.sub(r"\1<masked>@", line)


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


class Context:
    """Paths and side-effect adapters. Production values are fixed; test mode relocates them under a marked root."""

    def __init__(self, env: Dict[str, str]):
        test_vars = sorted(k for k in env if k.startswith("TEKA_BKEG_TEST_"))
        root = env.get("TEKA_BKEG_TEST_ROOT")
        self.test = bool(root)
        if self.test:
            if not os.path.isfile(os.path.join(root, TEST_MARKER)):
                raise Refused("TEKA_BKEG_TEST_ROOT lacks the disposable marker")
            self.script = os.path.join(root, "usr/local/sbin/ovh-db-backup.sh")
            self.syntax_mode = env.get("TEKA_BKEG_TEST_SYNTAX", "skip")  # skip | fail | bash
            self.systemctl_json = env.get("TEKA_BKEG_TEST_SYSTEMCTL_JSON", "{}")
            self.preflight_rc = int(env.get("TEKA_BKEG_TEST_PREFLIGHT_RC", "0"))
        else:
            if test_vars:
                raise Refused(f"test variables are refused in production mode: {', '.join(test_vars)}")
            self.script = SCRIPT
            self.syntax_mode = "bash"

    # --- adapters ------------------------------------------------------------------------------------------------
    def require_production_host(self) -> None:
        if self.test:
            return
        if platform.system() != "Linux":
            raise Refused("production mode runs on the DB VPS (Linux) only")
        if os.geteuid() != 0:
            raise Refused("run as root (sudo)")

    def syntax_ok(self, path: str) -> bool:
        if self.syntax_mode == "skip":
            return True
        if self.syntax_mode == "fail":
            return False
        return subprocess.run(["bash", "-n", path], stdin=subprocess.DEVNULL, capture_output=True).returncode == 0

    def unit_state(self) -> Dict[str, str]:
        if self.test:
            return json.loads(self.systemctl_json)
        out: Dict[str, str] = {}
        for unit, props in ((f"{UNIT}.service", "ActiveState,Result,ExecMainStatus,DropInPaths"),
                            (f"{UNIT}.timer", "ActiveState,UnitFileState,NextElapseUSecRealtime,LastTriggerUSec")):
            r = subprocess.run(["systemctl", "show", unit, "-p", props], stdin=subprocess.DEVNULL, capture_output=True, text=True)
            for line in r.stdout.splitlines():
                if "=" in line:
                    k, v = line.split("=", 1)
                    out[f"{unit}:{k}"] = v
        return out

    def preflight_dump(self) -> Dict[str, object]:
        if self.test:
            return {"rc": self.preflight_rc, "seconds": 0}
        t0 = time.monotonic()
        r = subprocess.run(
            ["runuser", "-u", "postgres", "--", "pg_dump", "--no-password", "--lock-wait-timeout=30s",
             f"--dbname={DATABASE}", "--format=plain", "--file=/dev/null"],
            stdin=subprocess.DEVNULL, capture_output=True, text=True)
        # pg_dump stderr can name objects; print only a bounded count of lines, never the text.
        return {"rc": r.returncode, "seconds": round(time.monotonic() - t0, 1), "stderr_lines": len(r.stderr.splitlines())}


def read_lines(path: str) -> List[str]:
    with open(path, "r", encoding="utf-8", errors="strict", newline="") as fh:
        return fh.read().splitlines(keepends=True)


def facts(ctx: Context) -> Dict[str, object]:
    p = ctx.script
    try:
        st = os.lstat(p)
    except FileNotFoundError:
        raise Refused(f"{p} is missing")
    if not stat.S_ISREG(st.st_mode):
        raise Refused(f"{p} is not a regular file (symlink or special file refused)")
    if not ctx.test and st.st_uid != 0:
        raise Refused(f"{p} is not owned by root")
    if st.st_mode & 0o022:
        raise Refused(f"{p} is group- or world-writable")
    lines = read_lines(p)
    array_lines = [i for i, l in enumerate(lines) if l.lstrip().startswith(ARRAY_PREFIX)]
    if len(array_lines) != 1:
        raise Refused(f"expected exactly one {ARRAY_PREFIX} line, found {len(array_lines)}")
    idx = array_lines[0]
    current = lines[idx].rstrip("\r\n")
    if current == OLD_LINE:
        state = "not_included"
    elif current == NEW_LINE:
        state = "included"
    else:
        raise Refused(f"the {ARRAY_PREFIX} line is neither exactly `{OLD_LINE}` nor `{NEW_LINE}` (the list changed; re-review)")
    if lines[idx] != lines[idx].lstrip():
        raise Refused(f"the {ARRAY_PREFIX} line is indented; this tool edits a top-level assignment only")
    if not any(ITERATION.search(l) for l in lines):
        raise Refused('the script never iterates "${POSTGRES_DATABASES[@]}"; adding an entry would back up nothing')
    relevant = [f"{i + 1}: {mask(l.rstrip())}" for i, l in enumerate(lines)
                if re.search(r"POSTGRES_DATABASES|pg_dump|postgresql/", l)]
    digest = sha256_file(p)
    return {"path": p, "sha256": digest, "token12": digest[:12], "mode": oct(st.st_mode & 0o7777), "uid": st.st_uid,
            "gid": st.st_gid, "line_number": idx + 1, "state": state, "relevant_lines_masked": relevant,
            "backup_present": os.path.lexists(p + BACKUP_SUFFIX), "lines": lines, "index": idx}


def rendered_diff(f: Dict[str, object], to_new: bool = True) -> str:
    lines: List[str] = list(f["lines"])  # type: ignore[arg-type]
    idx: int = f["index"]  # type: ignore[assignment]
    edited = list(lines)
    eol = lines[idx][len(lines[idx].rstrip("\r\n")):] or "\n"
    edited[idx] = (NEW_LINE if to_new else OLD_LINE) + eol
    d = difflib.unified_diff([mask(l) for l in lines], [mask(l) for l in edited], fromfile=f"{f['path']} (current)",
                             tofile=f"{f['path']} (proposed)", n=3)
    return "".join(d)


def state_report(ctx: Context) -> Dict[str, str]:
    s = ctx.unit_state()
    return {k: v for k, v in s.items()}


def cmd_plan(ctx: Context) -> int:
    f = facts(ctx)
    print(f"script={f['path']} sha256={f['sha256']} mode={f['mode']} uid={f['uid']} gid={f['gid']}")
    print(f"array_line={f['line_number']} state={f['state']} backup_copy_present={'yes' if f['backup_present'] else 'no'}")
    print("relevant lines (masked):")
    for l in f["relevant_lines_masked"]:  # type: ignore[union-attr]
        print(f"  {l}")
    for k, v in sorted(state_report(ctx).items()):
        print(f"unit {k}={v}")
    if f["state"] == "included":
        print(f"PLAN: already included; nothing to do. Rollback token: --confirm=rollback:{f['token12']}")
        return 0
    print("PLAN: exact one-line change (masked view):")
    sys.stdout.write(rendered_diff(f))
    print(f"PLAN: to apply (OWNER APPROVAL): apply --confirm=include:{f['token12']}")
    print("PLAN: this tool will NOT start the backup; the owner runs the reviewed verification (README §3) separately.")
    return 0


def _unit_idle(ctx: Context) -> None:
    s = ctx.unit_state()
    if s.get(f"{UNIT}.service:ActiveState") in ("active", "activating", "reloading", "deactivating"):
        raise Refused("the backup service is running now; wait for it to finish")


def _replace_one_line(ctx: Context, f: Dict[str, object], new_text_line: str, expect_backup: bool) -> str:
    path: str = f["path"]  # type: ignore[assignment]
    lines: List[str] = list(f["lines"])  # type: ignore[arg-type]
    idx: int = f["index"]  # type: ignore[assignment]
    eol = lines[idx][len(lines[idx].rstrip("\r\n")):] or "\n"
    edited = list(lines)
    edited[idx] = new_text_line + eol
    changed = [i for i, (a, b) in enumerate(zip(lines, edited)) if a != b]
    if len(lines) != len(edited) or changed != [idx]:
        raise Refused("the edit would change more than one line")
    d = os.path.dirname(path)
    fd, tmp = tempfile.mkstemp(prefix=os.path.basename(path) + ".new.", dir=d)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as fh:
            fh.writelines(edited)
            fh.flush()
            os.fsync(fh.fileno())
        st = os.stat(path)
        os.chmod(tmp, stat.S_IMODE(st.st_mode))
        if not ctx.test:
            os.chown(tmp, st.st_uid, st.st_gid)
        if not ctx.syntax_ok(tmp):
            raise Refused("the edited script fails `bash -n`")
        if not expect_backup:
            bak = path + BACKUP_SUFFIX
            # O_EXCL: never overwrite an earlier backup copy.
            bfd = os.open(bak, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(bfd, "wb") as out, open(path, "rb") as src:
                shutil.copyfileobj(src, out)
                out.flush()
                os.fsync(out.fileno())
            shutil.copystat(path, bak)
            if not ctx.test:
                os.chown(bak, st.st_uid, st.st_gid)
            if sha256_file(bak) != f["sha256"]:
                raise Refused("backup copy verification failed")
        os.replace(tmp, path)
        tmp = ""
        dfd = os.open(d, os.O_RDONLY)
        try:
            os.fsync(dfd)
        finally:
            os.close(dfd)
    finally:
        if tmp and os.path.lexists(tmp):
            os.unlink(tmp)
    return sha256_file(path)


def cmd_apply(ctx: Context, confirm: Optional[str]) -> int:
    ctx.require_production_host()
    f = facts(ctx)
    if f["state"] != "not_included":
        raise Refused("already included")
    if confirm != f"include:{f['token12']}":
        raise Refused(f"confirmation must be exactly --confirm=include:{f['token12']} (bound to the current script hash)")
    if f["backup_present"]:
        raise Refused(f"{f['path']}{BACKUP_SUFFIX} already exists (remove it deliberately after review)")
    _unit_idle(ctx)
    new_sha = _replace_one_line(ctx, f, NEW_LINE, expect_backup=False)
    g = facts(ctx)
    if g["state"] != "included":
        print("FAILED: post-edit state is not 'included'; restore with the rollback command", file=sys.stderr)
        return 4
    print(json.dumps({"kind": "teka-backup-inclusion/1", "action": "include", "utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                      "script": f["path"], "sha256_before": f["sha256"], "sha256_after": new_sha,
                      "backup_copy": f"{f['path']}{BACKUP_SUFFIX}", "line": g["line_number"], "new_line": NEW_LINE,
                      "units_touched": [], "service_started": False}, sort_keys=True))
    print(f"APPLIED: one line changed. Rollback (OWNER): rollback --confirm=rollback:{new_sha[:12]}")
    return 0


def cmd_rollback(ctx: Context, confirm: Optional[str]) -> int:
    ctx.require_production_host()
    f = facts(ctx)
    if f["state"] != "included":
        raise Refused("nothing to roll back (the line is not the Teka inclusion)")
    if confirm != f"rollback:{f['token12']}":
        raise Refused(f"confirmation must be exactly --confirm=rollback:{f['token12']}")
    bak = f"{f['path']}{BACKUP_SUFFIX}"
    if not os.path.isfile(bak):
        raise Refused(f"{bak} is missing; restore manually after review")
    # The backup must differ from the current script by exactly the Teka line (nobody else edited since).
    cur = list(f["lines"])  # type: ignore[arg-type]
    old = read_lines(bak)
    idx: int = f["index"]  # type: ignore[assignment]
    if len(cur) != len(old) or [i for i, (a, b) in enumerate(zip(old, cur)) if a != b] != [idx] or old[idx].rstrip("\r\n") != OLD_LINE:
        raise Refused("the current script differs from the backup by more than the Teka line; manual review required")
    _unit_idle(ctx)
    new_sha = _replace_one_line(ctx, f, OLD_LINE, expect_backup=True)
    if new_sha != sha256_file(bak):
        print("FAILED: rolled-back script does not equal the backup copy", file=sys.stderr)
        return 4
    print(json.dumps({"kind": "teka-backup-inclusion/1", "action": "rollback", "utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                      "script": f["path"], "sha256_before": f["sha256"], "sha256_after": new_sha, "units_touched": [],
                      "service_started": False}, sort_keys=True))
    print(f"ROLLED BACK: the script equals {bak} again (kept; a later re-apply needs it removed deliberately).")
    return 0


def cmd_preflight(ctx: Context) -> int:
    ctx.require_production_host()
    r = ctx.preflight_dump()
    print(f"preflight: pg_dump {DATABASE} -> /dev/null rc={r['rc']} seconds={r['seconds']} stderr_lines={r.get('stderr_lines', 0)}")
    print("preflight: nothing uploaded, nothing written, no unit touched")
    return 0 if r["rc"] == 0 else 3


def main(argv: Sequence[str], env: Optional[Dict[str, str]] = None) -> int:
    env = dict(os.environ if env is None else env)
    args = list(argv)
    op = args.pop(0) if args else "plan"
    confirm = None
    for a in args:
        if a.startswith("--confirm=") and confirm is None:
            confirm = a.split("=", 1)[1]
        else:
            print(__doc__.split("\n\n")[2], file=sys.stderr)
            return 2
    if op not in ("plan", "apply", "rollback", "preflight") or (op in ("plan", "preflight") and confirm is not None):
        print(__doc__.split("\n\n")[2], file=sys.stderr)
        return 2
    try:
        ctx = Context(env)
        if op == "plan":
            return cmd_plan(ctx)
        if op == "preflight":
            return cmd_preflight(ctx)
        if op == "apply":
            return cmd_apply(ctx, confirm)
        return cmd_rollback(ctx, confirm)
    except Refused as e:
        print(f"REFUSE: {e} (nothing changed)", file=sys.stderr)
        return 3


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
