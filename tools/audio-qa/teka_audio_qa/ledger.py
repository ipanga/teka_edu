"""Held-out ledger (shared by every "evaluate the held-out split once" script).

Phase 08.2 review m4: an entry is keyed on
  * evaluation  (which checker: "audioqa-checker" for the Phase 08 checker, "plusverify/1" for the « plus » verifier),
  * splitSha256 (the split file),
  * textSetSha256 (sha256 of the sorted, normalised held-out TEXTS), so a regenerated split over the same texts
    cannot record a second "first evaluation",
  * thresholdsSha256 (the frozen configuration).
A first evaluation is refused if the ledger already holds an entry of the same evaluation with the same split OR the
same held-out text set. --posthoc allows ONE labelled post-hoc record per (evaluation, split, thresholds), never
reported as held-out. The ledger path is fixed; record paths are written relative to the REPOSITORY ROOT. If the
ledger file is missing but Git history knows it, everything is refused (a deleted ledger must be restored first).
"""
import datetime
from hashlib import sha256
import json
import re
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
LEDGER = REPO / "docs/v2-phase08/audioqa/calibration-v2/heldout-ledger.jsonl"
LEGACY_EVALUATION = "audioqa-checker"


class Refused(Exception):
    pass


def ntext(t):
    return re.sub(r"[^\w]+", " ", (t or "").lower()).strip()


def text_set_sha(texts):
    return sha256("\n".join(sorted({ntext(t) for t in texts if t})).encode()).hexdigest()


def _in_git_history(path):
    try:
        path.resolve().relative_to(REPO)
    except ValueError:
        return False
    out = subprocess.run(["git", "log", "--oneline", "-1", "--", str(path.resolve().relative_to(REPO))], capture_output=True,
                         text=True, cwd=REPO)
    return bool(out.stdout.strip())


def load(path=LEDGER):
    if not path.exists():
        if _in_git_history(path):
            raise Refused("ledger %s is missing but exists in git history: restore it first" % path)
        return []
    return [json.loads(l) for l in path.read_text(encoding="utf-8").splitlines() if l.strip()]


def check(evaluation, split_sha, text_sha, thresholds_sha, posthoc=False, legacy_text_sha=None, path=LEDGER):
    """Raise Refused if this evaluation may not be recorded. legacy_text_sha(entry) may supply the text-set hash of
    legacy entries written before textSetSha256 existed."""
    led = [e for e in load(path) if e.get("evaluation", LEGACY_EVALUATION) == evaluation]
    for e in led:
        if e.get("textSetSha256") is None and legacy_text_sha:
            e["textSetSha256"] = legacy_text_sha(e)
    same = [e for e in led if e["splitSha256"] == split_sha or (text_sha and e.get("textSetSha256") == text_sha)]
    if same and not posthoc:
        raise Refused("held-out split or text set already evaluated (ledger): %s" % same[0]["record"])
    if posthoc and any(e["thresholdsSha256"] == thresholds_sha for e in same):
        raise Refused("this (evaluation, split, thresholds) is already recorded")
    if posthoc and not same:
        raise Refused("--posthoc needs a prior held-out evaluation of this split")


def append(evaluation, split_sha, text_sha, thresholds_sha, record_path, kind, path=LEDGER):
    head = subprocess.run(["git", "rev-parse", "HEAD"], capture_output=True, text=True, cwd=REPO).stdout.strip()
    dirty = subprocess.run(["git", "status", "--porcelain", "--", "tools/audio-qa"], capture_output=True, text=True,
                           cwd=REPO).stdout.strip()
    row = {"at": datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z"),
           "evaluation": evaluation, "splitSha256": split_sha, "textSetSha256": text_sha,
           "thresholdsSha256": thresholds_sha, "gitHead": head, "toolsDirty": bool(dirty), "kind": kind,
           "record": str(Path(record_path).resolve().relative_to(REPO))}
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "a", encoding="utf-8") as f:
        f.write(json.dumps(row) + "\n")
    return row
