"""Kill-point sweep of teka_media_backup.py (review 3 probe p4_crash.py, adapted; docs/v2-phase07b1/ops/README.md § 8).

For every N, a forked child runs `backup` and dies (os._exit, no cleanup) at the N-th mutating call (link, rename,
unlink, fsync, mkdir, chmod, Popen, copyfile; before or after the call). Then a normal backup reruns, and
verify --deep, restore and compare must pass on the repository; no plaintext DB marker may be left anywhere in it.
Scenarios: age and plaintext repositories, first run and incremental run, rerun with and without --identity.
Synthetic fictional data only; a disposable age key is generated.

  python3 -I scripts/v2/media-backup/tests/kill_sweep.py <new work dir> <result json>
Exit 0 when every kill point recovered, 1 otherwise.
"""
import hashlib
import importlib.util
import json
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TOOL = os.path.join(os.path.dirname(HERE), "teka_media_backup.py")
MARKER = b"SYNTHETIC-CHILD-RECORD fictional\n"


def mkroot(root, n, tag):
    os.makedirs(root, exist_ok=True)
    for i in range(n):
        media = f"{tag}-media-{i}".encode() * 100
        ms = hashlib.sha256(media).hexdigest()
        man = json.dumps({"assets": [{"sha256": ms, "mime": "audio/wav"}], "i": i, "tag": tag}).encode()
        d = os.path.join(root, hashlib.sha256(man).hexdigest())
        os.makedirs(d)
        with open(os.path.join(d, "manifest.json"), "wb") as fh:
            fh.write(man)
        with open(os.path.join(d, ms + ".wav"), "wb") as fh:
            fh.write(media)


def run_killed(n, argv):
    pid = os.fork()
    if pid == 0:
        spec = importlib.util.spec_from_file_location("tmb", TOOL)
        m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m)
        cnt = [0]

        def wrap(f):
            def g(*a, **k):
                cnt[0] += 1
                if cnt[0] == n:
                    os._exit(137)
                r = f(*a, **k)
                cnt[0] += 1
                if cnt[0] == n:
                    os._exit(137)
                return r

            return g

        for nm in ("link", "rename", "unlink", "fsync", "mkdir", "chmod"):
            setattr(m.os, nm, wrap(getattr(os, nm)))
        m.subprocess.Popen = wrap(subprocess.Popen)
        m.shutil.copyfile = wrap(shutil.copyfile)
        sys.stdout = open(os.devnull, "w")
        os._exit(m.main(argv))
    _, st = os.waitpid(pid, 0)
    return os.waitstatus_to_exitcode(st) if hasattr(os, "waitstatus_to_exitcode") else (st >> 8)


def cli(*a):
    r = subprocess.run([sys.executable, "-I", TOOL, *a], capture_output=True, text=True)
    try:
        j = json.loads(r.stdout)
    except ValueError:
        j = {"raw": r.stdout[-200:], "err": r.stderr[-200:]}
    return r.returncode, j


def plaintext_left(root):
    out = []
    for dp, _, fs in os.walk(root):
        for f in fs:
            p = os.path.join(dp, f)
            try:
                with open(p, "rb") as fh:
                    if fh.read(len(MARKER)) == MARKER:
                        out.append(os.path.relpath(p, root))
            except OSError:
                pass
    return out


def scenario(work, ident_file, rcp, mode, ident_on_rerun, incremental):
    fails, n = [], 1
    while True:
        w = os.path.join(work, f"{mode}-{int(ident_on_rerun)}-{int(incremental)}-{n}")
        os.makedirs(w)
        mkroot(w + "/src", 2, "a")
        with open(w + "/src/manifests.txt", "w") as fh:
            fh.write("x\n")
        with open(w + "/db.dump", "wb") as fh:
            fh.write(MARKER + b"SYNTH" * 1000)
        enc = ["--encrypt-to", rcp] if mode == "age" else ["--plaintext"]
        db = ["--db-dump", w + "/db.dump"] if mode == "age" else []
        if incremental:
            rc, j = cli("backup", "--media-root", w + "/src", "--repo", w + "/repo", *enc, *db, "--stamp", "20260101T000000Z")
            assert rc == 0, j
            mkroot(w + "/src", 1, "b")
        rc = run_killed(n, ["backup", "--media-root", w + "/src", "--repo", w + "/repo", *enc, *db, "--stamp", "20260102T000000Z"])
        killed = rc == 137
        ident = ["--identity", ident_file] if (mode == "age" and ident_on_rerun) else []
        rc2, j2 = cli("backup", "--media-root", w + "/src", "--repo", w + "/repo", *enc, *db, *ident, "--stamp", "20260103T000000Z")
        v = cli("verify", "--repo", w + "/repo", "--snapshot", "all", "--deep", "--identity", ident_file)
        rs = cli("restore", "--repo", w + "/repo", "--snapshot", "latest", "--target", w + "/rest", "--identity", ident_file, *(["--db-out", w + "/out.dump"] if mode == "age" else []))
        cp = cli("compare", "--repo", w + "/repo", "--snapshot", "latest", "--tree", w + "/src")
        left = plaintext_left(w + "/repo")
        res = {"n": n, "killed": killed, "rerun": [rc2, j2.get("code")], "verify": v[0], "restore": rs[0], "compare": cp[0], "plaintextInRepo": left}
        if rc2 != 0 or v[0] != 0 or rs[0] != 0 or cp[0] != 0 or left:
            fails.append(res)
        subprocess.run(["chmod", "-R", "u+w", w])
        shutil.rmtree(w, ignore_errors=True)
        if not killed:
            break
        n += 1
    return n - 1, fails


def main():
    work, out = sys.argv[1], sys.argv[2]
    os.makedirs(work)
    ident = os.path.join(work, "identity.txt")
    subprocess.run(["age-keygen", "-o", ident], check=True, capture_output=True)
    pub = subprocess.run(["age-keygen", "-y", ident], check=True, capture_output=True, text=True).stdout.strip()
    rcp = os.path.join(work, "recipients.txt")
    with open(rcp, "w") as fh:
        fh.write(pub + "\n")
    results = []
    for mode in ("age", "none"):
        for ident_on_rerun in ((False, True) if mode == "age" else (False,)):
            for inc in (False, True):
                tried, fails = scenario(work, ident, rcp, mode, ident_on_rerun, inc)
                results.append({"mode": mode, "identityOnRerun": ident_on_rerun, "incremental": inc, "killPoints": tried, "failures": len(fails), "firstFailures": fails[:6]})
                print(f"mode={mode} identity_on_rerun={ident_on_rerun} incremental={inc}: kill points={tried} failures={len(fails)}", flush=True)
    ok = all(r["failures"] == 0 for r in results)
    with open(out, "x") as fh:
        json.dump({"tool": "teka-v2-media-backup-kill-sweep/1", "ok": ok, "scenarios": results}, fh, indent=1)
    shutil.rmtree(work, ignore_errors=True)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
