#!/usr/bin/env python3
"""TEST STAND-IN for the aws CLI subset teka_media_offsite.py uses (s3api head-object / put-object / get-object /
get-object-retention, s3 ls --recursive). NOT an S3 implementation and NOT a test of OVHcloud: it stores objects under $FAKE_S3_ROOT,
checks Content-MD5 like S3 (BadDigest), keeps every overwritten object as an older version (versioned bucket),
refuses a PUT on a key whose COMPLIANCE retention is still running (object lock), and logs every call.
Every call is one JSON line in $FAKE_S3_ROOT/calls.log (tests count aws invocations from it).
Optional fault injection for tests: $FAKE_S3_FAIL_PUT_AFTER=N fails the (N+1)-th put; $FAKE_S3_SLOW_PUT=seconds;
$FAKE_S3_DROP_LOCK=1 stores objects WITHOUT their requested retention (a provider/bucket that ignores lock headers).
$FAKE_S3_MULTIPART_ETAG=1 reports a non-MD5 ETag ("<hex>-2").
$FAKE_S3_SHORT_LOCK=1 stores COMPLIANCE until now + 2 days whatever was requested (a provider that caps retention).
$FAKE_S3_RACE_REPUT=same|forge (Phase 07-D, TD-30): right after each put, a SECOND version lands under the same key before
the caller's verification HEAD, without lock headers (a concurrent re-put by a holder of the write credential): `same`
re-puts the same bytes and metadata; `forge` puts other bytes of the same size with the original x-amz-meta-sha256.
get-object-retention accepts --version-id (the retention of that version).
$FAKE_S3_UNVERSIONED=1 (Phase 07-D review MINOR-5): put-object and head-object report no VersionId (an unversioned
bucket). $FAKE_S3_PUT_STDOUT_GARBAGE=1: put-object stores the object but prints output that is not JSON.
Versioned bucket model: every put creates a new VersionId (v1, v2, ... per key; the bytes and metadata of each version
are kept as <key>.__ver.<id>[.__meta.json]); the current version is <key> + <key>.__meta.json. HEAD reports VersionId
and an ETag computed from the CURRENT bytes (MD5, as S3 for a single-part upload without SSE-KMS/SSE-C), so even a byte
flipped in place on the stand-in's disk changes the ETag. head-object / get-object accept --version-id.
"""
import base64
import datetime as dt
import hashlib
import json
import os
import shutil
import sys
import time

ROOT = os.environ.get("FAKE_S3_ROOT")


def die(msg, rc=254):
    sys.stderr.write(msg + "\n")
    sys.exit(rc)


def opt(args, name, default=None):
    return args[args.index(name) + 1] if name in args else default


def main(argv):
    if not ROOT:
        die("FAKE_S3_ROOT unset", 255)
    with open(os.path.join(ROOT, "calls.log"), "a") as fh:
        fh.write(json.dumps([a for a in argv if not a.startswith("/")]) + "\n")
    args = list(argv)
    if "--endpoint-url" not in args:
        die("no endpoint", 255)
    if "s3api" in args:
        op = args[args.index("s3api") + 1]
        bucket, key = opt(args, "--bucket"), opt(args, "--key")
        obj = os.path.join(ROOT, "buckets", bucket, key)
        meta = obj + ".__meta.json"
        vid = opt(args, "--version-id")
        cur_is_vid = bool(vid) and os.path.isfile(obj) and os.path.isfile(meta) and json.load(open(meta)).get("version") == vid
        if vid and op in ("head-object", "get-object", "get-object-retention") and not cur_is_vid:
            # An older version: its own copy. The CURRENT version is <key> + <key>.__meta.json (tests that alter the
            # current object or its lock in place alter that version, as on S3 where both describe one version).
            obj = os.path.join(ROOT, "buckets", bucket, key) + ".__ver." + vid
            meta = obj + ".__meta.json"
            if not os.path.isfile(obj):
                die("An error occurred (404) when calling the HeadObject operation: NoSuchVersion")
        if op == "head-object":
            if not os.path.isfile(obj):
                die("An error occurred (404) when calling the HeadObject operation: Not Found")
            m = json.load(open(meta))
            with open(obj, "rb") as fh:
                etag = '"' + hashlib.md5(fh.read()).hexdigest() + '"'
            if os.environ.get("FAKE_S3_MULTIPART_ETAG"):
                etag = etag[:-1] + '-2"'  # what a multipart upload (or SSE-KMS) would report
            d = {"ContentLength": os.path.getsize(obj), "ETag": etag, "VersionId": m.get("version"), "Metadata": m.get("Metadata", {}), "ObjectLockMode": m.get("mode"), "ObjectLockRetainUntilDate": m.get("until")}
            if os.environ.get("FAKE_S3_UNVERSIONED"):
                del d["VersionId"]
            print(json.dumps(d))
            return 0
        if op == "put-object":
            n = int(open(os.path.join(ROOT, "puts")).read()) if os.path.exists(os.path.join(ROOT, "puts")) else 0
            limit = os.environ.get("FAKE_S3_FAIL_PUT_AFTER")
            if limit is not None and n >= int(limit):
                die("An error occurred (InternalError) when calling the PutObject operation: injected", 254)
            if os.environ.get("FAKE_S3_SLOW_PUT"):
                time.sleep(float(os.environ["FAKE_S3_SLOW_PUT"]))
            body = open(opt(args, "--body"), "rb").read()
            md5 = opt(args, "--content-md5")
            if md5 and base64.b64encode(hashlib.md5(body).digest()).decode() != md5:
                die("An error occurred (BadDigest) when calling the PutObject operation", 254)
            prev = json.load(open(meta)).get("version", "v0") if os.path.isfile(obj) else "v0"
            version = "v" + str(int(prev[1:]) + 1)  # versioned bucket: older versions stay (.__ver.<id>)
            os.makedirs(os.path.dirname(obj), exist_ok=True)
            tmp = obj + ".__partial"
            with open(tmp, "wb") as fh:  # atomic like S3: the key appears complete or not at all
                fh.write(body)
            md = {}
            mstr = opt(args, "--metadata")
            if mstr:
                for kv in mstr.split(","):
                    k, v = kv.split("=", 1)
                    md[k] = v
            mode, until = opt(args, "--object-lock-mode"), opt(args, "--object-lock-retain-until-date")
            if os.environ.get("FAKE_S3_DROP_LOCK"):
                mode = until = None
            if os.environ.get("FAKE_S3_SHORT_LOCK") and mode:
                until = (dt.datetime.utcnow() + dt.timedelta(days=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
            rec = {"Metadata": md, "mode": mode, "until": until, "version": version}
            shutil.copy(tmp, obj + ".__ver." + version)
            json.dump(rec, open(obj + ".__ver." + version + ".__meta.json", "w"))
            json.dump(rec, open(meta, "w"))
            os.replace(tmp, obj)
            open(os.path.join(ROOT, "puts"), "w").write(str(n + 1))
            race = os.environ.get("FAKE_S3_RACE_REPUT")
            if race in ("same", "forge"):
                other = body if race == "same" else bytes(len(body)) if body[:1] != b"\0" else b"\1" * len(body)
                v2 = "v" + str(int(version[1:]) + 1)
                rec2 = {"Metadata": md, "mode": None, "until": None, "version": v2}
                with open(obj + ".__ver." + v2, "wb") as fh:
                    fh.write(other)
                json.dump(rec2, open(obj + ".__ver." + v2 + ".__meta.json", "w"))
                json.dump(rec2, open(meta, "w"))
                with open(obj, "wb") as fh:
                    fh.write(other)
            if os.environ.get("FAKE_S3_PUT_STDOUT_GARBAGE"):
                print("<html>proxy error</html>")
                return 0
            d = {"ETag": '"' + hashlib.md5(body).hexdigest() + '"', "VersionId": version}
            if os.environ.get("FAKE_S3_UNVERSIONED"):
                del d["VersionId"]
            print(json.dumps(d))
            return 0
        if op == "get-object-retention":
            if not os.path.isfile(obj):
                die("An error occurred (NoSuchKey) when calling the GetObjectRetention operation")
            m = json.load(open(meta))
            if not m.get("mode"):
                die("An error occurred (NoSuchObjectLockConfiguration) when calling the GetObjectRetention operation: The specified object does not have a ObjectLock configuration")
            print(json.dumps({"Retention": {"Mode": m["mode"], "RetainUntilDate": m["until"]}}))
            return 0
        if op == "get-object":
            out = args[-1]
            if not os.path.isfile(obj):
                die("An error occurred (NoSuchKey) when calling the GetObject operation")
            shutil.copy(obj, out)
            print(json.dumps({"ContentLength": os.path.getsize(obj)}))
            return 0
        die("unsupported s3api op " + op, 255)
    if "s3" in args and "ls" in args:
        url = [a for a in args if a.startswith("s3://")][0][5:]
        bucket, _, prefix = url.partition("/")
        base = os.path.join(ROOT, "buckets", bucket)
        lines = []
        for dp, _, fs in os.walk(base):
            for f in fs:
                if "__" in f:
                    continue
                k = os.path.relpath(os.path.join(dp, f), base)
                if k.startswith(prefix):
                    lines.append(f"2026-12-08 00:00:00 {os.path.getsize(os.path.join(dp, f)):>10} {k}")
        if not lines:
            return 1
        print("\n".join(sorted(lines, key=lambda l: l.split(None, 3)[3])))
        return 0
    die("unsupported", 255)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
