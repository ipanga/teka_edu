"""Archive sanitized Phase 05-C scratch receipts into docs/v2-phase05c/evidence.

Replaces the scratch-only archive-final.py whose checkpoint aborted on 2026-12-06.
Differences:
  * every source is optional; nothing is fabricated. A missing source is recorded
    as "missing" in evidence/STATUS.json instead of aborting the checkpoint.
  * capacity results are searched in every capacity-work* directory, so the
    earlier smoke run is not lost when a later run used a fresh work dir.
  * a zero-byte or unparsable result (a run still in progress or killed) is
    recorded as "incomplete", never copied as a result.
  * background job exit receipts are recorded as completed / failed / pending.
  * idempotent: re-running overwrites the same targets and the same ledger.

Usage: python3 -I archive-evidence.py <scratch-dir> <evidence-dir>
"""
from __future__ import annotations

import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

root, out = (Path(a) for a in sys.argv[1:3])
out.mkdir(parents=True, exist_ok=True)
ledger: list[dict] = []


def note(item: str, status: str, detail: str = "") -> None:
    ledger.append({"item": item, "status": status, **({"detail": detail} if detail else {})})


def normalized(source: Path) -> str:
    return "\n".join(line.rstrip() for line in source.read_text(encoding="utf-8").splitlines()) + "\n"


def copy(source: Path, destination: str, item: str | None = None) -> bool:
    item = item or destination
    if not source.is_file() or source.stat().st_size == 0:
        note(item, "missing", f"source {source.name} absent or empty")
        return False
    target = out / destination
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(normalized(source), encoding="utf-8")
    note(item, "archived")
    return True


# Short authoritative proofs (no credentials; reviewed 2026-12-06).
for name in (
    "attested-v1.json", "image-archive-proof.json", "v1-exact-proof.json", "local-v1-image.txt",
    "live-v1-image.txt", "exact-v1-session.json", "exact-v1-fingerprints.json",
    "media-rights-verification.md", "monitoring-observed.md", "sport-oom-by-day.txt",
    "live-worker-counts-retry.txt", "authorization.md",
):
    copy(root / "ref" / name, "ref/" + name)

for src, dest in {
    "ref/image-archive-proof.json": "rollback-image.json",
    "ref/exact-v1-session.json": "operator-exact/v1-session.json",
    "ref/exact-v1-fingerprints.json": "operator-exact/v1-fingerprints.json",
    "ref/monitoring-observed.md": "monitoring-observed.md",
    "ref/grafana-oom-14d.csv": "grafana-oom.csv",
    "ref/sport-oom-by-day.txt": "sport-oom-by-day.txt",
    "ref/live-worker-counts-retry.txt": "worker-snapshot.txt",
    "ref/media-rights-verification.md": "media-rights-verification.md",
    "fake-release-final.log": "fake-docker-scenarios.txt",
    "operator-offline-image.json": "operator-calendar-dry-run.txt",
    "operator-guard-final.log": "operator-guards.txt",
    "review-browser-final.log": "browser-gallery.txt",
    "exact-operator.log": "operator-exact/run.txt",
    "real-docker-dbops.txt": "closing/dbops-real-docker.txt",
    "exact-operator-0790fb8.log": "operator-exact/run-0790fb8.txt",
}.items():
    copy(root / src, dest)

# Test summaries: only the counting lines, never full logs.
SUMMARY = re.compile(r"Test Files|Tests +|Ran [0-9]+ tests|^OK$|^FAILED|output redaction|selftest\]|✖|error  ")
for prefix, label in (("", "first"), ("closing-", "closing")):
    for filename, outname in (
        ("final-integration.log", "postgres-consolidated.txt"),
        ("final-unit.log", "unit.txt"),
        ("final-tooling.log", "python-tooling.txt"),
        ("final-operator.log", "release-selftest.txt"),
        ("final-lint.log", "lint.txt"),
        ("final-types.log", "typecheck.txt"),
        ("guarded-final.log", "postgres-purpose.txt"),
        ("ovh-post.log", "python-release.txt"),
        ("mail-rerun.log", "postgres-mail-rerun.txt"),
    ):
        source = root / (prefix + filename)
        item = f"{label}:{outname}"
        if (label == "closing") != (filename == "mail-rerun.log") and filename in ("ovh-post.log", "mail-rerun.log"):
            continue  # the closing run covers deploy/ovh/web/tests in closing-final-tooling.log
        if not source.is_file():
            if filename == "mail-rerun.log":
                note(item, "not_run", "the consolidated run covers the mailbox test; a separate rerun is only made after a mailbox failure")
            else:
                note(item, "missing" if label == "first" else "pending")
            continue
        text = source.read_text(encoding="utf-8")
        lines = [line.strip() for line in text.splitlines() if SUMMARY.search(line)]
        if filename in ("final-lint.log", "final-types.log") and not lines:
            lines = ["(no diagnostics)"]
        if not lines:
            note(item, "incomplete", "no summary line")
            continue
        target = out / (outname if label == "first" else "closing/" + outname)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text("\n".join(lines) + "\n", encoding="utf-8")
        note(item, "archived")

compose = []
for name in ("base", "overlay", "operator"):
    source = root / "ref" / f"compose-{name}.json"
    if source.is_file():
        json.loads(source.read_text(encoding="utf-8"))
        compose.append(name + "\n" + source.read_text(encoding="utf-8").rstrip("\n"))
if compose:
    (out / "compose-render.txt").write_text("\n".join(compose) + "\n", encoding="utf-8")
    note("compose-render.txt", "archived")

for pointer, files, dest in (
    ("current-lab", ("summary.json",), "recovery/"),
    ("current-operator-lab", ("summary.json", "operator-summary.json", "v1.json", "v1_edge_session.json",
                               "b2-j-before.json", "b2-j-tools.json", "b2-j-forward.json"), "operator-exact/"),
):
    p = root / pointer
    if not p.is_file():
        note(dest, "missing", pointer + " pointer absent")
        continue
    run = Path(p.read_text(encoding="utf-8").strip())
    for name in files:
        copy(run / "evidence" / name, dest + name)


def capacity(prefix: str):
    found = []
    for work in sorted(root.glob("capacity-work*")):
        for path in work.glob(prefix + "*.json"):
            try:
                data = json.loads(path.read_text(encoding="utf-8")) if path.stat().st_size else None
            except json.JSONDecodeError:
                data = None
            found.append((path, data))
    return found


for prefix, dest in (("smoke-", "sustained/smoke.json"), ("sustained-", "sustained/sustained.json")):
    runs = capacity(prefix)
    complete = [(p, d) for p, d in runs if d is not None]
    for p, d in runs:
        if d is None:
            note(f"capacity:{p.parent.name}/{p.name}", "incomplete", "zero-byte or unparsable (run interrupted or still running)")
    if complete:
        path, data = max(complete, key=lambda pd: pd[0].stat().st_mtime)
        copy(path, dest, f"capacity:{prefix.rstrip('-')}")
        ledger[-1]["result"] = data.get("result")
    else:
        note(f"capacity:{prefix.rstrip('-')}", "pending" if runs else "missing")

for receipt, item in (
    ("capacity-detached-first-exit.txt", "job:capacity-first-attempt"),
    ("capacity-detached-exit.txt", "job:capacity-sustained"),
    ("closing-validation-exit.txt", "job:closing-consolidated"),
    ("closing-candidate-web-exit.txt", "job:closing-candidate-web"),
    ("0790fb8-closing-validation-exit.txt", "job:closing-consolidated-0790fb8"),
    ("0790fb8-closing-candidate-web-exit.txt", "job:candidate-web-build-0790fb8"),
    ("b4-capacity-exit-attempt1.txt", "job:b4-capacity-attempt1"),
    ("b4-capacity-exit-attempt2.txt", "job:b4-capacity-attempt2"),
    ("b4-capacity-exit-attempt3.txt", "job:b4-capacity-attempt3"),
    ("b2-operator-exit.txt", "job:b2-operator-rehearsal"),
    ("b4-capacity-exit.txt", "job:b4-capacity-20min"),
):
    p = root / receipt
    if p.is_file():
        code = p.read_text(encoding="utf-8").strip()
        note(item, "completed" if code == "0" else "failed", f"exit {code}")
    elif item == "job:closing-candidate-web":
        note(item, "not_run", "candidate web image reused: no build input changed since 0790fb8 (see READINESS.md)")
    else:
        note(item, "pending", "no exit receipt")

(out / "STATUS.json").write_text(
    json.dumps({"generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), "entries": ledger},
               ensure_ascii=False, indent=2) + "\n",
    encoding="utf-8",
)
counts: dict[str, int] = {}
for e in ledger:
    counts[e["status"]] = counts.get(e["status"], 0) + 1
print(json.dumps(counts, sort_keys=True))
