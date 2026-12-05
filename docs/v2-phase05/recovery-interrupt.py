#!/usr/bin/env python3
"""Interrupted media staging must leave the prior manifest pointer safe. No database, no server.

Usage: python3 -I docs/v2-phase05/recovery-interrupt.py
Everything is synthetic and lives in a new temporary directory, which is kept for inspection. The real
stager (docs/v2-phase04/tools/stage-local-media.py) runs in a child process that SIGKILLs itself at a
chosen write. Its Phase 04 scratch-path guard is replaced, in that child only, by the temporary directory.
"""

import argparse
import hashlib
import importlib.util
import json
import os
import re
import signal
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.realpath(__file__))
STAGER = os.path.join(HERE, "..", "v2-phase04", "tools", "stage-local-media.py")


def load_stager():
    spec = importlib.util.spec_from_file_location("stager", STAGER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def sha(data):
    return hashlib.sha256(data).hexdigest()


def wav(seed):
    return b"RIFF" + (40).to_bytes(4, "little") + b"WAVE" + bytes([seed]) * 36


def put(path, data):
    with open(path, "xb") as handle:
        handle.write(data if isinstance(data, bytes) else json.dumps(data).encode())


def entry(media_id, data):
    return {"mediaId": media_id, "version": 1, "kind": "audio", "mime": "audio/wav", "sha256": sha(data),
            "bytes": len(data), "releaseEligibility": "isolated_evaluation_only", "transcriptFr": "Essai fictif.",
            "durationMs": 500}


def build(root):
    media, pilot = os.path.join(root, "media"), os.path.join(root, "batch-1", "pilot")
    os.makedirs(media)
    os.makedirs(pilot)
    prior, new = wav(1), [wav(2), wav(3)]
    put(os.path.join(media, f"{sha(prior)}.wav"), prior)
    put(os.path.join(media, "manifest.json"), {"schema": "teka-v2-pilot-media/1", "assets": [entry("MED2-PRIOR", prior)]})
    entries = [entry(f"MED2-NEW-{i}", data) for i, data in enumerate(new)]
    for data in new:
        put(os.path.join(pilot, f"{sha(data)}.wav"), data)
    batch = os.path.dirname(pilot)
    put(os.path.join(batch, "media-requests.json"), {"requests": [
        {"mediaId": e["mediaId"], "version": 1, "kind": "audio", "transcriptFr": e["transcriptFr"]} for e in entries]})
    put(os.path.join(batch, "staged-illustrations.json"), [])
    put(os.path.join(batch, "missing-illustrations.json"), [])
    put(os.path.join(pilot, "pilot-audio.json"), entries)
    return media


def child(root, kill_at, receipt):
    stager = load_stager()
    stager.SCRATCH_RE = re.compile(re.escape(root))
    real_write, real_replace, count = stager.write_atomic, os.replace, [0]

    def die():
        os.kill(os.getpid(), signal.SIGKILL)

    def write(path, data, replace):
        count[0] += 1
        if kill_at == "manifest-temp-written" and replace:
            os.replace = lambda *_: die()  # temp file durable, rename never happens
        real_write(path, data, replace)
        os.replace = real_replace
        if kill_at == str(count[0]):
            die()

    stager.write_atomic = write
    args = argparse.Namespace(batch=1, scratch=root, manifest=os.path.join(root, "media", "manifest.json"),
                              receipt=os.path.join(root, receipt))
    stager.stage(args)


def prior_safe(media, manifest_sha):
    with open(os.path.join(media, "manifest.json"), "rb") as handle:
        raw = handle.read()
    if sha(raw) != manifest_sha:
        return False
    for item in json.loads(raw)["assets"]:
        with open(os.path.join(media, f"{item['sha256']}.wav"), "rb") as handle:
            if sha(handle.read()) != item["sha256"]:
                return False
    return True


def run_child(root, kill_at, receipt):
    return subprocess.run([sys.executable, "-I", os.path.realpath(__file__), "--child", root, kill_at, receipt],
                          capture_output=True, timeout=60).returncode


def main():
    if len(sys.argv) == 5 and sys.argv[1] == "--child":
        child(sys.argv[2], sys.argv[3], sys.argv[4])
        return 0
    base = os.path.realpath(tempfile.mkdtemp(prefix="teka-p05-interrupt-"))
    failures = 0
    # Writes in order: media 1, media 2, receipt, manifest.
    for kill_at in ("1", "2", "3", "manifest-temp-written"):
        root = os.path.join(base, f"kill-{kill_at}")
        os.mkdir(root)
        media = build(root)
        with open(os.path.join(media, "manifest.json"), "rb") as handle:
            prior = sha(handle.read())
        killed = run_child(root, kill_at, "receipt-1.json") == -signal.SIGKILL
        safe = prior_safe(media, prior)
        rerun = run_child(root, "never", "receipt-2.json") == 0
        with open(os.path.join(media, "manifest.json"), "rb") as handle:
            ids = [a["mediaId"] for a in json.load(handle)["assets"]]
        ok = killed and safe and rerun and ids == ["MED2-PRIOR", "MED2-NEW-0", "MED2-NEW-1"]
        failures += 0 if ok else 1
        print(f"kill={kill_at} killed={killed} priorPointerSafe={safe} rerunCompleted={rerun} ok={ok}")
    print(f"evidence kept in {base}; failures={failures}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
