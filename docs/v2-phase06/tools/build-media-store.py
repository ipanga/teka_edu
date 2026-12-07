#!/usr/bin/env python3
"""Build a LOCAL multi-month fixture media store for the « Aperçu enfant » (docs/v2-phase06/REVIEW-HUB.md).

    python3 -I -B docs/v2-phase06/tools/build-media-store.py --out /private/path/media-store ROOT [ROOT ...]

Each ROOT is one month's pilot media root (manifest.json "teka-v2-pilot-media/1" + <sha256>.<ext> files); roots are
only READ. The store gets the canonical layout of src/server/v2/pilot/media.ts (header « Fixture store »):

    <out>/<sha256 of manifest.json>/manifest.json      the manifest, byte for byte
    <out>/<sha256 of manifest.json>/<sha256>.<ext>     every file the manifest names (APFS clone when possible)
    <out>/manifests.txt                                the manifest digests, one per line, in ROOT order

Manifests are never merged: each month keeps its own complete manifest (same caps as the app: 2048 entries,
1536 KiB). Every copied file is re-read and must have its manifest size and SHA-256. The FIRST root is the one the app
uses for shared art (chooser, mascot, mouse tutorial): give September first. --out must not exist and must be outside
the repository. Prints counts only (no file content). Exit 0 = store complete and verified, 1 = refused / failed.
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import stat
import tempfile
import subprocess
import sys

MAX_MANIFEST_BYTES = 1536 * 1024
MAX_ASSETS = 2048
MAX_MANIFESTS = 16
SCHEMA = "teka-v2-pilot-media/1"
ELIGIBILITY = "isolated_evaluation_only"
EXT = {"image/png": "png", "image/webp": "webp", "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/wav": "wav"}
SHA_RE = re.compile(r"^[0-9a-f]{64}$")


def fail(msg):
    sys.stderr.write(f"build-media-store: {msg}\n")
    sys.exit(1)


def regular(path):
    st = os.lstat(path)
    if not stat.S_ISREG(st.st_mode):
        raise ValueError("not a regular file")
    return st


def sha_of(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    try:
        run()
    except OSError as e:
        fail(f"I/O error: {e.strerror or e.__class__.__name__}")
    except subprocess.CalledProcessError:
        fail("copying files failed")


def run():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("roots", nargs="+")
    a = ap.parse_args()
    repo = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
    out = os.path.abspath(a.out)
    if os.path.lexists(out):
        fail("--out already exists; refusing to overwrite")
    parent = os.path.realpath(os.path.dirname(out))
    if (parent + os.sep).startswith(repo + os.sep):
        fail("--out must be outside the repository")
    if len(a.roots) > MAX_MANIFESTS:
        fail(f"at most {MAX_MANIFESTS} roots")

    plan = []
    for root in a.roots:
        root = os.path.realpath(root)
        mpath = os.path.join(root, "manifest.json")
        try:
            st = regular(mpath)
        except (OSError, ValueError):
            fail(f"{root}: manifest.json is not a regular file")
        if st.st_size > MAX_MANIFEST_BYTES:
            fail(f"{root}: manifest larger than {MAX_MANIFEST_BYTES} bytes")
        raw = open(mpath, "rb").read()
        digest = hashlib.sha256(raw).hexdigest()
        try:
            m = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            fail(f"{root}: manifest.json is not UTF-8 JSON")
        assets = m.get("assets") if isinstance(m, dict) else None
        if not isinstance(m, dict) or m.get("schema") != SCHEMA or not isinstance(assets, list) or not 1 <= len(assets) <= MAX_ASSETS:
            fail(f"{root}: not a fixture manifest of 1..{MAX_ASSETS} entries")
        files = {}
        for i, e in enumerate(assets):
            if not isinstance(e, dict):
                fail(f"{root}: entry {i} is not an object")
            size = e.get("bytes")
            if (
                e.get("releaseEligibility") != ELIGIBILITY
                or not SHA_RE.match(str(e.get("sha256")))
                or e.get("mime") not in EXT
                or not isinstance(size, int)
                or isinstance(size, bool)
                or size < 1
            ):
                fail(f"{root}: entry {i} is not a fixture entry")
            name = f"{e['sha256']}.{EXT[e['mime']]}"
            if files.setdefault(name, e["bytes"]) != e["bytes"]:
                fail(f"{root}: aliases of {name} disagree on size")
        if any(p[1] == digest for p in plan):
            fail(f"{root}: the same manifest is given twice")
        plan.append((root, digest, raw, files, len(assets)))

    # Atomic: everything is built and verified in a private sibling directory, renamed to --out only at the end; any
    # failure (refusal, I/O error, interruption) removes it, so no partial store is ever left behind.
    work = tempfile.mkdtemp(prefix=".build-media-store-", dir=parent)
    try:
        build(plan, work)
        os.rename(work, out)
    except BaseException:
        shutil.rmtree(work, ignore_errors=True)
        raise
    for root, digest, _raw, files, entries in plan:
        print(f"{digest}  entries={entries} files={len(files)} verified={len(files)}  from {root}")
    print(f"store {out}: {len(plan)} manifests (manifests.txt, first = shared art)")


def build(plan, out):
    for root, digest, raw, files, entries in plan:
        dest = os.path.join(out, digest)
        os.mkdir(dest, 0o700)
        for name, size in files.items():
            try:
                st = regular(os.path.join(root, name))
            except (OSError, ValueError):
                fail(f"{root}: {name} missing or not a regular file")
            if st.st_size != size:
                fail(f"{root}: {name} has the wrong size")
        names = sorted(files)
        for i in range(0, len(names), 200):  # clone in batches; plain copy where cloning is impossible
            batch = [os.path.join(root, n) for n in names[i : i + 200]]
            if subprocess.run(["/bin/cp", "-c", *batch, dest], stderr=subprocess.DEVNULL).returncode != 0:
                subprocess.run(["/bin/cp", *batch, dest], check=True)
        with open(os.path.join(dest, "manifest.json"), "wb") as f:
            f.write(raw)
        bad = [n for n in names if os.path.getsize(os.path.join(dest, n)) != files[n] or sha_of(os.path.join(dest, n)) != n.split(".")[0]]
        if bad or sha_of(os.path.join(dest, "manifest.json")) != digest:
            fail(f"{root}: {len(bad)} copied file(s) failed verification")
    with open(os.path.join(out, "manifests.txt"), "w") as f:
        f.write("".join(p[1] + "\n" for p in plan))


if __name__ == "__main__":
    main()
