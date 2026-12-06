#!/usr/bin/env python3
"""Archive the December 2026 working material from /private/tmp into a durable private local folder.

    python3 -I -B docs/v2-phase06/tools/archive-december-media.py --dest DIR [--decisions FILE ...]
    python3 -I -B docs/v2-phase06/tools/archive-december-media.py --verify DIR

Copies use APFS clones (`cp -c`): no extra space until a copy is changed, and each copy is an independent file that
survives the deletion of the temporary folders. Every file is hashed into DIR/SHA256SUMS; the runtime media root is
re-verified against its manifest, and the Codex originals against the hashes recorded in generated-art.json.
Nothing is sent anywhere. Refuses to write into an existing DIR (no overwrite).
"""
import argparse
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
TMP = Path("/private/tmp/teka-v2-december.4UZ7zd")
AUDIO_WS = Path("/private/tmp/claude-501/s/563923655497/scratchpad/dec-audio")

# (source, destination inside DIR, why). Missing sources are an error: nothing is silently skipped.
COPIES = [
    (TMP / "media-v2", "media-root", "runtime media root used by the 66 lessons (manifest.json + bytes)"),
    (TMP / "sources-v2" / "dec-illus-batch", "sources/codex-batch", "Codex prompts, last-*.txt receipts, imported PNG copies"),
    (TMP / "sources-v2" / "gen-art-v2", "sources/generated-art-web", "generated art resized to WebP"),
    (TMP / "sources-v2" / "local-art-v2", "sources/local-art", "locally drawn cards (incl. 3 unused)"),
    (TMP / "sources-v2" / "december-audio.json", "sources/december-audio.json", "audio synthesis requests"),
    (AUDIO_WS / "requests.json", "audio-synthesis/requests.json", "Piper request list"),
    (AUDIO_WS / "run.sh", "audio-synthesis/run.sh", "offline container invocation"),
    (AUDIO_WS / "synth-december.py", "audio-synthesis/synth-december.py", "synthesis script as run"),
    (AUDIO_WS / "synth.log", "audio-synthesis/synth.log", "synthesis log"),
    (AUDIO_WS / "synth-exit.txt", "audio-synthesis/synth-exit.txt", "exit receipt"),
    (AUDIO_WS / "voice.onnx", "audio-synthesis/voice.onnx", "pinned Piper voice model"),
    (AUDIO_WS / "voice.onnx.json", "audio-synthesis/voice.onnx.json", "voice config"),
    (AUDIO_WS / "py", "audio-synthesis/py", "offline Python packages used inside the container"),
    (TMP / "receipts", "runs/r1/publish-receipts", "r1 local publish receipts"),
    (TMP / "receipts-r2", "runs/r2/publish-receipts", "r2 local publish receipts"),
    (TMP / "run-r2", "runs/r2/scripts-and-logs", "r2 run scripts and app logs"),
    (TMP / "r2-probe-chromium", "runs/r2/probe-chromium", "r2 Chromium per-day reports and screenshots"),
    (TMP / "r2-probe-webkit", "runs/r2/probe-webkit", "r2 WebKit sample reports and screenshots"),
]
# Deliberately not archived (rebuildable or superseded; recorded in the README): the r1 gallery and probes,
# the v1 media root and sources, the scratch working copies.
EXCLUDED = {
    "gallery-december-v1-superseded": "review page built before the pedagogical review; rebuildable, superseded",
    "media, sources": "first media root and sources (before the review fixes); superseded by media-v2 / sources-v2",
    "probe-chromium, probe-webkit, all-*": "r1 browser probes; the committed r1 summaries stay in Git",
}


def sha(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def clone(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["cp", "-cR" if src.is_dir() else "-c", str(src), str(dst)], check=True)


def all_files(d: Path):
    for p in sorted(d.rglob("*")):
        if p.is_file() and not p.is_symlink():
            yield p


def verify(dest: Path) -> int:
    bad = 0
    sums = (dest / "SHA256SUMS").read_text(encoding="utf-8").splitlines()
    for line in sums:
        h, rel = line.split("  ", 1)
        p = dest / rel
        if not p.is_file() or sha(p) != h:
            print("MISMATCH", rel)
            bad += 1
    listed = {line.split("  ", 1)[1] for line in sums}
    extra = [str(p.relative_to(dest)) for p in all_files(dest) if str(p.relative_to(dest)) not in listed and p.name != "SHA256SUMS"]
    for e in extra:
        print("UNLISTED", e)
    man = json.loads((dest / "media-root/manifest.json").read_text(encoding="utf-8"))
    for a in man["assets"]:
        ext = {"image/webp": "webp", "audio/wav": "wav", "audio/x-wav": "wav", "audio/mpeg": "mp3", "image/png": "png"}[a["mime"]]
        f = dest / "media-root" / ("%s.%s" % (a["sha256"], ext))
        if sha(f) != a["sha256"]:
            print("MEDIA MISMATCH", a["mediaId"])
            bad += 1
    print("verified %d files, %d media assets, %d mismatches, %d unlisted" % (len(sums), len(man["assets"]), bad, len(extra)))
    return 1 if bad or extra else 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dest")
    ap.add_argument("--verify")
    ap.add_argument("--decisions", nargs="*", default=[])
    a = ap.parse_args()
    if a.verify:
        return verify(Path(a.verify))
    dest = Path(a.dest)
    if dest.exists():
        sys.exit("refusing: %s exists (no overwrite)" % dest)
    missing = [str(s) for s, _, _ in COPIES if not s.exists()]
    if missing:
        sys.exit("missing sources: %s" % missing)
    dest.mkdir(parents=True)
    os.chmod(dest, 0o700)
    for src, rel, _ in COPIES:
        clone(src, dest / rel)
    # Codex originals, verified against the hashes recorded at import.
    gen = json.loads((ROOT / "docs/v2-december/media/generated-art.json").read_text(encoding="utf-8"))
    originals = []
    for r in gen["records"]:
        o = r["generatedOriginal"]
        src = Path(o["path"])
        got = sha(src)
        if got != o["sha256"]:
            sys.exit("original hash differs for %s" % r["mediaId"])
        rel = "sources/codex-originals/%s.png" % r["mediaId"]
        clone(src, dest / rel)
        originals.append({"mediaId": r["mediaId"], "file": rel, "sha256": got, "originalPath": str(src)})
    for d in a.decisions:
        p = Path(d)
        clone(p, dest / "decisions" / p.name)
    # Superseded clips: synthesized, then replaced by the review fixes; kept for provenance, never reviewed.
    man = json.loads((dest / "media-root/manifest.json").read_text(encoding="utf-8"))
    runtime = {x["sha256"] for x in man["assets"]}
    superseded = sorted(p.stem for p in (AUDIO_WS / "out").glob("*.wav") if p.stem not in runtime)
    for s in superseded:
        clone(AUDIO_WS / "out" / (s + ".wav"), dest / "superseded-audio" / (s + ".wav"))
    head = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "HEAD"], capture_output=True, text=True, check=True).stdout.strip()
    meta = {
        "schema": "teka-v2-archive/1",
        "archive": "v2-december-2026",
        "createdFromCommit": head,
        "copies": [{"from": str(s), "to": rel, "why": why} for s, rel, why in COPIES],
        "codexOriginals": originals,
        "supersededAudio": len(superseded),
        "decisionExports": [Path(d).name for d in a.decisions],
        "excluded": EXCLUDED,
        "status": "candidates only: not human-reviewed, rights open, nothing published",
    }
    (dest / "ARCHIVE.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    lines = ["%s  %s" % (sha(p), p.relative_to(dest)) for p in all_files(dest)]
    (dest / "SHA256SUMS").write_text("\n".join(lines) + "\n", encoding="utf-8")
    os.chmod(dest / "SHA256SUMS", 0o600)
    print("archived %d files, %d Codex originals verified, %d superseded clips" % (len(lines), len(originals), len(superseded)))
    return verify(dest)


if __name__ == "__main__":
    sys.exit(main())
