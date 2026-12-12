#!/usr/bin/env python3
"""Phase 10-A local end-to-end rehearsal of the V2 media backup timer job + off-site copy + owner restore (Mac).

  python3 -I media_e2e_rehearsal.py --work NEWDIR --evidence NEWDIR --source-root MANIFEST_DIR \
      --recipient RECIPIENT_FILE --identity IDENTITY_FILE

NOT systemd and NOT OVHcloud. It reads the REAL unit files (docs/v2-phase07c/ops/systemd + the Phase 10-A drop-in) and
runs their ExecStartPre / ExecStart / ExecStartPost command lines in order, after replacing the production paths with
paths under --work (table PATHS), the way systemd would (stop at the first failure; OnSuccess= / OnFailure= chains).
The S3 destination is scripts/v2/media-backup/tests/fake_aws.py (a local stand-in). Defence in depth against touching
the real bucket: the only `aws` on PATH is the stand-in shim (asserted before every step) AND the endpoint of the env
file is replaced by https://s3.rehearsal.invalid (a reserved, unresolvable name). Heartbeats go to a stub HTTP server
on 127.0.0.1 (notify.sh allows only https or 127.0.0.1); the URL never appears in any output (asserted).
The age identity is read in place by `age -d -i` (teka_media_backup.py --identity); it is never copied or printed.
Writes steps.tsv + result.json under --evidence; exit 0 only if every step passed.
"""
import argparse
import hashlib
import http.server
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
MB_DIR = os.path.join(REPO_ROOT, "scripts", "v2", "media-backup")
UNITS_07C = os.path.join(REPO_ROOT, "docs", "v2-phase07c", "ops", "systemd")
UNITS_10A = os.path.join(REPO_ROOT, "docs", "v2-phase10a", "ops", "systemd")
ENV_10A = os.path.join(REPO_ROOT, "docs", "v2-phase10a", "ops", "media-offsite.env")
OPS_CHECK = os.path.join(REPO_ROOT, "deploy", "ovh", "backup", "teka_media_ops_check.py")
sys.path.insert(0, os.path.join(MB_DIR, "tests"))
sys.path.insert(0, MB_DIR)


class Rehearsal:
    def __init__(self, a):
        self.a = a
        self.w = os.path.abspath(a.work)
        self.ev = os.path.abspath(a.evidence)
        self.steps = []
        self.bodies = []  # (path, body) received by the stub heartbeat server
        self.outputs = []  # every stdout/stderr captured, scanned for the URL at the end
        self.PATHS = [
            ("/usr/local/lib/teka-edu-ops/media-backup/", os.path.join(self.w, "lib") + "/"),
            ("/srv/tootiye/backup/teka-media-backup", os.path.join(self.w, "backup")),
            ("/srv/tootiye/production/media/v2-release", os.path.join(self.w, "media", "v2-release")),
            ("/srv/tootiye/production", os.path.join(self.w, "production-other")),
            ("/etc/teka-edu-ops/", os.path.join(self.w, "etc") + "/"),
            ("/var/lib/", os.path.join(self.w, "state") + "/"),
        ]

    # ---------------------------------------------------------------- bookkeeping
    def step(self, name, ok, detail=""):
        self.steps.append((name, "PASS" if ok else "FAIL", str(detail)[:300].replace("\t", " ").replace("\n", " ")))
        print(f"{'PASS' if ok else 'FAIL'}\t{name}\t{str(detail)[:200]}", flush=True)
        return ok

    def map(self, s):
        for a, b in self.PATHS:
            s = s.replace(a, b)
        return s

    # ---------------------------------------------------------------- unit parsing
    def unit(self, path, instance=None):
        u = {"pre": [], "start": [], "post": [], "env": {}, "envfile": None, "creds": [], "state": None,
             "onsuccess": [], "onfailure": []}
        files = [path]
        dropdir = os.path.join(UNITS_10A, os.path.basename(path) + ".d")
        if os.path.isdir(dropdir):
            files += [os.path.join(dropdir, n) for n in sorted(os.listdir(dropdir)) if n.endswith(".conf")]
        for f in files:
            for line in open(f, encoding="utf-8"):
                line = line.rstrip("\n")
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                if instance is not None:
                    v = v.replace("%i", instance)
                if k == "ExecStartPre":
                    u["pre"].append(v)
                elif k == "ExecStart":
                    u["start"].append(v)
                elif k == "ExecStartPost":
                    u["post"].append(v)
                elif k == "Environment":
                    for tok in shlex.split(v):
                        ek, ev = tok.split("=", 1)
                        u["env"][ek] = ev
                elif k == "EnvironmentFile":
                    u["envfile"] = v
                elif k == "LoadCredential":
                    cid, src = v.split(":", 1)
                    u["creds"].append((cid, src))
                elif k == "StateDirectory":
                    u["state"] = v
                elif k == "OnSuccess":
                    u["onsuccess"] = v.split()
                elif k == "OnFailure":
                    u["onfailure"] = v.split()
        return u

    def run_unit(self, name, instance=None, overrides=None):
        """Runs one unit like systemd: pre, start, post in order; stops at the first non-zero exit. Then OnSuccess= or
        OnFailure= units. Returns (ok, last stdout)."""
        base = name if instance is None else name.replace("@" + instance, "@")
        path = os.path.join(UNITS_07C, base)
        u = self.unit(path, instance)
        creds = os.path.join(self.w, "creds", name)
        shutil.rmtree(creds, ignore_errors=True)
        os.makedirs(creds, mode=0o700)
        for cid, src in u["creds"]:
            shutil.copyfile(self.map(src), os.path.join(creds, cid))
            os.chmod(os.path.join(creds, cid), 0o400)
        env = {"PATH": self.path_env, "LC_ALL": "C", "CREDENTIALS_DIRECTORY": creds, "FAKE_S3_ROOT": self.s3,
               "HOME": os.path.join(self.w, "home")}
        if u["state"]:
            sd = os.path.join(self.w, "state", u["state"])
            os.makedirs(sd, mode=0o700, exist_ok=True)
            env["STATE_DIRECTORY"] = sd
        for k, v in u["env"].items():
            env[k] = v.replace("%d", creds)
        if u["envfile"]:
            for line in open(self.map(u["envfile"]), encoding="utf-8"):
                line = line.strip()
                if line and not line.startswith("#"):
                    k, v = line.split("=", 1)
                    env[k] = v
        ok, out = True, ""
        for cmd in u["pre"] + u["start"] + u["post"]:
            c = self.map(cmd)
            for a, b in (overrides or {}).items():
                c = c.replace(a, b)
            assert shutil.which("aws", path=env["PATH"]) == self.shim, "aws on PATH is not the stand-in"
            r = subprocess.run(shlex.split(c), env=env, capture_output=True, text=True, timeout=3600)
            self.outputs += [r.stdout, r.stderr]
            out = r.stdout
            if r.returncode != 0:
                ok = False
                out = r.stdout + r.stderr
                break
        for nxt in (u["onsuccess"] if ok else u["onfailure"]):
            m = re.fullmatch(r"([a-z0-9-]+@)([a-z0-9-]+)\.service", nxt)
            if m:
                self.run_unit(nxt, instance=m.group(2))
            else:
                self.run_unit(nxt)
        return ok, out

    # ---------------------------------------------------------------- environment
    def setup(self):
        for d in (self.w, self.ev):
            if os.path.exists(d) and os.listdir(d):
                raise SystemExit(f"not empty: {d}")
            os.makedirs(d, mode=0o700, exist_ok=True)
        for d in ("lib", "etc", "state", "home", "media/v2-release", "production-other", "s3", "bin", "mac"):
            os.makedirs(os.path.join(self.w, d), mode=0o700, exist_ok=True)
        # The backup repository parent, as after step W2 of BACKUP-INSTALL (private to the backup user).
        os.makedirs(os.path.join(self.w, "backup"), mode=0o700)
        for f in ("teka_media_backup.py", "teka_media_offsite.py"):
            shutil.copy2(os.path.join(MB_DIR, f), os.path.join(self.w, "lib", f))
        shutil.copy2(os.path.join(UNITS_07C, "notify.sh"), os.path.join(self.w, "lib", "notify.sh"))
        shutil.copy2(OPS_CHECK, os.path.join(self.w, "lib", "teka_media_ops_check.py"))
        # Media root: the real pilot manifest root, root-style modes 755/644 as in production (BATCH-3 § media layout).
        dst = os.path.join(self.w, "media", "v2-release", os.path.basename(self.a.source_root.rstrip("/")))
        shutil.copytree(self.a.source_root, dst)
        for dp, dns, fns in os.walk(os.path.join(self.w, "media", "v2-release")):
            os.chmod(dp, 0o755)
            for f in fns:
                os.chmod(os.path.join(dp, f), 0o644)
        shutil.copyfile(self.a.recipient, os.path.join(self.w, "etc", "media-backup-recipients.txt"))  # public key
        env = open(ENV_10A, encoding="utf-8").read().replace("https://s3.eu-west-par.io.cloud.ovh.net", "https://s3.rehearsal.invalid")
        open(os.path.join(self.w, "etc", "media-offsite.env"), "w").write(env)
        with open(os.path.join(self.w, "etc", "media-offsite-aws-credentials"), "w") as fh:
            fh.write("[ovh-media]\naws_access_key_id = REHEARSAL-NOT-A-KEY\naws_secret_access_key = REHEARSAL-NOT-A-SECRET\n")
        os.chmod(os.path.join(self.w, "etc", "media-offsite-aws-credentials"), 0o600)
        self.s3 = os.path.join(self.w, "s3")
        self.shim = os.path.join(self.w, "bin", "aws")
        with open(self.shim, "w") as fh:
            fh.write(f"#!/bin/sh\nexec {sys.executable} -I {os.path.join(MB_DIR, 'tests', 'fake_aws.py')} \"$@\"\n")
        os.chmod(self.shim, 0o755)
        self.path_env = os.path.join(self.w, "bin") + ":/usr/bin:/bin:/usr/sbin:/sbin:" + os.path.dirname(shutil.which("age"))
        # Stub heartbeat endpoint
        outer = self

        class H(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                n = int(self.headers.get("Content-Length") or 0)
                outer.bodies.append((self.path, self.rfile.read(n).decode()))
                self.send_response(200)
                self.end_headers()

            def log_message(self, *a):
                pass

        self.httpd = http.server.HTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.base_url = f"http://127.0.0.1:{self.httpd.server_port}/hb-secret-token-REHEARSAL"
        for job in ("teka-v2-media-backup", "teka-v2-media-offsite"):
            for kind in ("heartbeat", "alert"):
                p = os.path.join(self.w, "etc", f"{job}-{kind}.url")
                open(p, "w").write(f"{self.base_url}/{job}\n")
                os.chmod(p, 0o600)

    # ---------------------------------------------------------------- scenario
    def go(self):
        import teka_media_backup as mb  # noqa: F401  (import check only)
        from test_teka_media_backup import add_manifest_dir
        w = self.w
        repo = os.path.join(w, "backup", "teka-v2-media")
        media = os.path.join(w, "media", "v2-release")
        lib = os.path.join(w, "lib")
        st_b = os.path.join(w, "state", "teka-v2-media-backup")
        st_o = os.path.join(w, "state", "teka-v2-media-offsite")

        def tool(*args, **kw):
            r = subprocess.run(["/usr/bin/python3", "-I"] + list(args), capture_output=True, text=True,
                               env={"PATH": self.path_env, "LC_ALL": "C", "FAKE_S3_ROOT": self.s3,
                                    "HOME": os.path.join(w, "home"), **kw.get("env", {})}, timeout=3600)
            self.outputs += [r.stdout, r.stderr]
            try:
                j = json.loads(r.stdout.strip().splitlines()[-1]) if r.stdout.strip() else {}
            except ValueError:
                j = {"raw": r.stdout[-300:]}
            return r.returncode, j

        def calls():
            p = os.path.join(self.s3, "calls.log")
            return sum(1 for _ in open(p)) if os.path.exists(p) else 0

        # 0. The timer never creates a repository: the unit fails before the owner's init, and alerts.
        n0 = len(self.bodies)
        ok, _ = self.run_unit("teka-v2-media-backup.service")
        fails = [b[0].split("/", 2)[-1] for b in self.bodies[n0:] if b[0].endswith("/teka-v2-media-backup/fail")]
        self.step("unit_refuses_without_repository", not ok and len(fails) == 1 and not os.path.exists(repo), fails)

        # 1. Owner init as in production (09-B 09:20, then the W2 ownership change): encrypted to the real recipient.
        rc, j = tool(os.path.join(lib, "teka_media_backup.py"), "backup", "--media-root", media, "--repo", repo,
                     "--label", "owner-init", "--encrypt-to", os.path.join(w, "etc", "media-backup-recipients.txt"))
        self.step("owner_init_encrypted", rc == 0 and j.get("ok") is True, {k: j.get(k) for k in ("snapshot", "snapshotSha256", "newDirectories")})
        time.sleep(1.1)

        # 2. Day 1 timer run: check-repo, disk guard, backup, verify; OnSuccess heartbeat + off-site (+ its heartbeat).
        n0, c0 = len(self.bodies), calls()
        ok, _ = self.run_unit("teka-v2-media-backup.service")
        last = json.load(open(os.path.join(st_b, "last-run.json")))
        hb = [json.loads(b) for p, b in self.bodies[n0:] if p.endswith("/teka-v2-media-backup")]
        ohb = [json.loads(b) for p, b in self.bodies[n0:] if p.endswith("/teka-v2-media-offsite")]
        fails = [p for p, b in self.bodies[n0:] if p.endswith("/fail")]
        self.step("day1_backup_unit_ok", ok and last.get("ok") is True, {k: last.get(k) for k in ("snapshot", "snapshotSha256")})
        self.step("day1_heartbeat_carries_snapshot_sha", hb == [{"snapshot": last["snapshot"], "snapshotSha256": last["snapshotSha256"]}], hb)
        opush = json.load(open(os.path.join(st_o, "last-run.json")))
        self.step("day1_offsite_pushed_and_heartbeat_same_sha", opush.get("ok") is True and opush.get("pushed", 0) > 0
                  and ohb == [{"snapshot": last["snapshot"], "snapshotSha256": last["snapshotSha256"]}] and not fails,
                  {"pushed": opush.get("pushed"), "bytes": opush.get("bytesPushed"), "awsCalls": calls() - c0})
        H1 = last["snapshotSha256"]
        S1 = last["snapshot"]

        # Destination facts: prefix, profile, endpoint, COMPLIANCE on every object, no tmp/ or .lock.
        bucket = os.path.join(self.s3, "buckets", "ovh-vps-db-backups-2026")
        keys = []
        for dp, dns, fns in os.walk(bucket):
            for f in fns:
                if "__" not in f:
                    keys.append(os.path.relpath(os.path.join(dp, f), bucket))
        metas = [json.load(open(os.path.join(bucket, k + ".__meta.json"))) for k in keys]
        log = [json.loads(x) for x in open(os.path.join(self.s3, "calls.log"))]
        self.step("dest_only_under_prefix", keys and all(k.startswith("media/teka-v2/") for k in keys), len(keys))
        self.step("dest_excludes_tmp_and_lock", not any("/tmp/" in k or k.endswith(".lock") for k in keys))
        floor = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 399 * 86400))
        self.step("dest_every_object_compliance_400d", metas and all(m.get("mode") == "COMPLIANCE" and m.get("until", "") >= floor for m in metas),
                  sorted({m.get("mode") for m in metas}) + [min(m.get("until", "") for m in metas)])
        self.step("aws_calls_use_profile_and_invalid_endpoint",
                  all("ovh-media" in c and "https://s3.rehearsal.invalid" in c for c in log)
                  and not any("ovh.net" in json.dumps(c) for c in log), len(log))

        # 3. Day 2: a new manifest root appears (a publication). Only its new files are pushed; the snapshot last.
        d2 = add_manifest_dir(media, "rehearsal-day2", media=4)
        for dp, dns, fns in os.walk(os.path.join(media, d2)):
            os.chmod(dp, 0o755)
            for f in fns:
                os.chmod(os.path.join(dp, f), 0o644)
        time.sleep(1.1)
        n0, c0 = len(self.bodies), calls()
        ok, _ = self.run_unit("teka-v2-media-backup.service")
        last2 = json.load(open(os.path.join(st_b, "last-run.json")))
        op2 = json.load(open(os.path.join(st_o, "last-run.json")))
        self.step("day2_incremental_backup_and_push", ok and last2["snapshotSha256"] != H1 and op2.get("ok") is True
                  and op2.get("snapshotSha256") == last2["snapshotSha256"] and 0 < op2.get("pushed", 0) <= 6,
                  {"pushed": op2.get("pushed"), "awsCalls": calls() - c0, "newDirectories": last2.get("newDirectories")})
        H2, S2 = last2["snapshotSha256"], last2["snapshot"]

        # 4. Day 3: no new media. The backup still writes a new snapshot (a few KiB), so the push uploads exactly that one
        #    file; every media object is already in the ledger and costs no aws call.
        time.sleep(1.1)
        c0 = calls()
        ok, _ = self.run_unit("teka-v2-media-backup.service")
        last3 = json.load(open(os.path.join(st_b, "last-run.json")))
        op3 = json.load(open(os.path.join(st_o, "last-run.json")))
        self.step("day3_no_new_media_push_only_snapshot", ok and op3.get("pushed") == 1 and op3.get("snapshotSha256") == last3["snapshotSha256"],
                  {"pushed": op3.get("pushed"), "bytes": op3.get("bytesPushed"), "awsCallsPushPlusCheck": calls() - c0})

        # 5. Weekly full check unit (every object HEADed + retention + 16 re-hashed).
        ok, out = self.run_unit("teka-v2-media-offsite-check.service")
        self.step("weekly_full_check_ok", ok, out[-200:])

        # 6. Failure path: the disk guard refuses (threshold forced above the free space): the unit fails before any
        #    write, the /fail alert fires, no heartbeat, no off-site run.
        n0 = len(self.bodies)
        snaps_before = sorted(os.listdir(os.path.join(repo, "snapshots")))
        ok, out = self.run_unit("teka-v2-media-backup.service", overrides={"--min-free-mib 2048": "--min-free-mib 999999999"})
        got = [p.split("/", 2)[-1] for p, b in self.bodies[n0:]]
        self.step("disk_guard_fails_and_alerts", not ok and "disk_low" in out and got == ["teka-v2-media-backup/fail"]
                  and sorted(os.listdir(os.path.join(repo, "snapshots"))) == snaps_before, got)

        # 7. Install check against the rehearsal tree (admin = this user, backup user = this user: deviation).
        pins = os.path.join(w, "pins.sha256")
        with open(pins, "w") as fh:
            for f in sorted(os.listdir(lib)):
                p = os.path.join(lib, f)
                fh.write(hashlib.sha256(open(p, "rb").read()).hexdigest() + "  " + p + "\n")
        import pwd
        me = pwd.getpwuid(os.getuid()).pw_name
        rc, j = tool(os.path.join(lib, "teka_media_ops_check.py"), "install-check", "--repo", repo, "--media-root", media,
                     "--backup-user", me, "--recipients", os.path.join(w, "etc", "media-backup-recipients.txt"), "--offsite",
                     "--env-file", os.path.join(w, "etc", "media-offsite.env"), "--aws-credentials",
                     os.path.join(w, "etc", "media-offsite-aws-credentials"), "--url-dir", os.path.join(w, "etc"),
                     "--pins", pins, "--admin-uid", str(os.getuid()), "--min-free-mib", "1")
        codes = sorted({p["code"] for p in j.get("problems", [])})
        # Expected deviations only: this user has a login shell; the stub heartbeat URL is http://127.0.0.1, not https.
        self.step("install_check_only_expected_deviations", codes == ["backup_user_has_login_shell", "url_file_shape"],
                  {"codes": codes, "pinsChecked": j.get("facts", {}).get("pinsChecked")})

        # 8. Owner restore drill on the "Mac": pull with the WEB ledger, pinned by the heartbeat SHA (out of band).
        hb_last = [json.loads(b) for p, b in self.bodies if p.endswith("/teka-v2-media-backup")][-1]
        H, S = hb_last["snapshotSha256"], hb_last["snapshot"]
        self.step("out_of_band_sha_is_latest", H == last3["snapshotSha256"] and S == last3["snapshot"], H[:12])
        pulled = os.path.join(w, "mac", "pulled")
        env_dest = ["--s3-bucket", "ovh-vps-db-backups-2026", "--s3-prefix", "media/teka-v2", "--s3-endpoint",
                    "https://s3.rehearsal.invalid", "--aws-profile", "ovh-media-read"]
        rc, j = tool(os.path.join(MB_DIR, "teka_media_offsite.py"), "pull", *env_dest, "--to", pulled,
                     "--expect-snapshot-sha256", H, "--ledger", os.path.join(st_o, "ledger.jsonl"))
        self.step("mac_pull_pinned_with_ledger", rc == 0 and j.get("ok") is True and j.get("snapshot") == S, j)
        rc, j = tool(os.path.join(MB_DIR, "teka_media_backup.py"), "verify", "--repo", pulled, "--snapshot", S, "--deep",
                     "--identity", self.a.identity, "--expect-snapshot-sha256", H)
        self.step("mac_deep_verify_real_identity", rc == 0 and j.get("ok") is True, {k: j.get(k) for k in ("ok", "objects", "files", "problems")})
        target = os.path.join(w, "mac", "restored")
        rc, j = tool(os.path.join(MB_DIR, "teka_media_backup.py"), "restore", "--repo", pulled, "--snapshot", S,
                     "--target", target, "--identity", self.a.identity, "--expect-snapshot-sha256", H)
        self.step("mac_restore_real_identity", rc == 0 and j.get("ok") is True, {k: j.get(k) for k in ("ok", "directories", "files")})
        rc, j = tool(os.path.join(MB_DIR, "teka_media_backup.py"), "compare", "--repo", pulled, "--snapshot", S,
                     "--tree", target, "--expect-snapshot-sha256", H)
        self.step("mac_compare_restored_tree", rc == 0 and j.get("ok") is True, {k: j.get(k) for k in ("ok", "missing", "altered", "extra")})

        def tree(root):
            out = {}
            for dp, dns, fns in os.walk(root):
                for f in fns:
                    p = os.path.join(dp, f)
                    out[os.path.relpath(p, root)] = hashlib.sha256(open(p, "rb").read()).hexdigest()
            return out
        src, dst = tree(media), tree(target)
        self.step("restored_tree_byte_identical_to_live_root", src == dst and len(src) > 444, {"files": len(dst)})
        rc, j = tool(os.path.join(MB_DIR, "teka_media_backup.py"), "verify", "--repo", pulled, "--snapshot", S1,
                     "--deep", "--identity", self.a.identity, "--expect-snapshot-sha256", H1)
        ok1 = rc == 0 and j.get("ok") is True
        rc, j = tool(os.path.join(MB_DIR, "teka_media_backup.py"), "verify", "--repo", pulled, "--snapshot", S2,
                     "--deep", "--identity", self.a.identity, "--expect-snapshot-sha256", H2)
        self.step("mac_older_snapshots_still_verify", ok1 and rc == 0 and j.get("ok") is True, [S1, S2])
        rc, j = tool(os.path.join(MB_DIR, "teka_media_backup.py"), "verify", "--repo", pulled, "--snapshot", S,
                     "--expect-snapshot-sha256", "0" * 64)  # noqa
        self.step("mac_wrong_pin_refused", rc == 3 and j.get("code") == "snapshot_sha256_mismatch", j.get("code"))

        # 9. No URL, token or credential value in any captured output.
        blob = "\n".join(self.outputs)
        self.step("no_secret_in_outputs", "hb-secret-token" not in blob and "REHEARSAL-NOT-A" not in blob
                  and "AGE-SECRET-KEY" not in blob and f"127.0.0.1:{self.httpd.server_port}" not in blob)

    def finish(self):
        with open(os.path.join(self.ev, "steps.tsv"), "w") as fh:
            for s in self.steps:
                fh.write("\t".join(s) + "\n")
        failed = [s[0] for s in self.steps if s[1] != "PASS"]
        res = {"passed": len(self.steps) - len(failed), "total": len(self.steps), "failed": failed,
               "deviations": ["not systemd: unit command lines run in order by this script, no sandbox",
                              "fake_aws.py stand-in, not OVHcloud; endpoint replaced by https://s3.rehearsal.invalid",
                              "stub HTTP heartbeat on 127.0.0.1, not Better Stack",
                              "macOS, Python 3.9, the invoking user plays root, teka-media-backup and the owner",
                              "the Mac pull uses the WEB ledger copied locally; profile ovh-media-read is only a name for the stand-in"]}
        json.dump(res, open(os.path.join(self.ev, "result.json"), "w"), indent=1)
        print(json.dumps(res))
        return 0 if not failed else 1


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--work", required=True)
    p.add_argument("--evidence", required=True)
    p.add_argument("--source-root", required=True)
    p.add_argument("--recipient", required=True)
    p.add_argument("--identity", required=True)
    a = p.parse_args()
    r = Rehearsal(a)
    r.setup()
    try:
        r.go()
    except Exception as e:  # recorded as a failed step, never a traceback with paths of the identity
        r.step("unexpected_error", False, type(e).__name__ + ": " + str(e)[:200])
    finally:
        r.httpd.shutdown()
    return r.finish()


if __name__ == "__main__":
    sys.exit(main())
