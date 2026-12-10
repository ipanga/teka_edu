"""Definitive-draw registry (review #3 MINOR-A, review #4 MINOR-4/5, review #5 MINOR-R5-1).

File: ``docs/v2-phase08.3/sampling/definitive-draws.json`` (repo-relative). Two kinds of entries:
  * ``preregistrations``: the sha256 of the owner phrase, committed BEFORE the draw (optional but, once committed for
    a frame content, binding: the definitive draw and the evaluator require the phrase to hash to it);
  * ``draws``: one definitive draw per frame CONTENT digest. The draw script commits its own entry (only this file) BEFORE
    it writes the manifest, so a draw cannot be deleted and re-rolled without leaving a commit in history.
Search keys are explicit strings (``drawn:<digest>``, ``prereg:<digest>``) so ``git log -S`` can tell them apart.
All paths stored are repo-relative.
"""
import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path

REL = "docs/v2-phase08.3/sampling/definitive-draws.json"
SCHEMA = "teka-p083-definitive-draws/2"


def git(root, *a, text=True):
    return subprocess.run(["git", "-C", str(root)] + list(a), capture_output=True, text=text)


def path(root):
    return Path(root) / REL


def load(root):
    p = path(root)
    if p.exists():
        d = json.load(open(p, encoding="utf-8"))
    else:
        d = {}
    d.setdefault("schema", SCHEMA)
    d.setdefault("rule", "one definitive draw per frame content; entries are committed by acceptance_sample.py itself; "
                         "a committed phrase pre-registration binds the definitive draw")
    d.setdefault("preregistrations", [])
    d.setdefault("draws", [])
    return d


def clean_state(root):
    """The registry file must be either absent everywhere or tracked, equal to HEAD and with nothing staged."""
    p = path(root)
    tracked = git(root, "ls-files", "--error-unmatch", REL).returncode == 0
    in_head = git(root, "cat-file", "-e", "HEAD:" + REL).returncode == 0
    if p.exists() and not tracked:
        return "definitive-draw registry exists but is not committed"
    if in_head and not p.exists():
        return "definitive-draw registry deleted from the working tree"
    if git(root, "diff", "--cached", "--quiet", "--", REL).returncode:
        return "definitive-draw registry has staged changes"
    if in_head and git(root, "diff", "--quiet", "HEAD", "--", REL).returncode:
        return "definitive-draw registry differs from HEAD"
    return None


def history_has(root, key):
    # --reflog (review #7 M1): also commits made unreachable by reset / amend / branch deletion, until reflog expiry
    return bool(git(root, "log", "--all", "--reflog", "--format=%H", "-S", key, "--", REL).stdout.strip())


def first_commit_with(root, key):
    c = git(root, "log", "--all", "--reflog", "--reverse", "--format=%H", "-S", key, "--", REL).stdout.split()
    return c[0] if c else None


def at_commit(root, commit):
    r = git(root, "show", commit + ":" + REL)
    return json.loads(r.stdout) if r.returncode == 0 else None


def draw_blocks(root, digest):
    why = clean_state(root)
    if why:
        return why
    d = load(root)
    if any(e.get("drawKey") == "drawn:" + digest for e in d["draws"]):
        return "a definitive draw for this frame content is already recorded in " + REL
    if history_has(root, "drawn:" + digest):
        return "a definitive draw for this frame content was recorded in the registry history (git log -S)"
    return None


def preregistered(root, digest):
    """The phrase sha256 of the FIRST committed pre-registration for this frame content (history included), or None."""
    c = first_commit_with(root, "prereg:" + digest)
    if not c:
        return None
    d = at_commit(root, c) or {}
    for e in d.get("preregistrations", []):
        if e.get("preregKey") == "prereg:" + digest:
            return e.get("phraseSha256")
    return None


def commit_entry(root, kind, entry, message):
    """Append ``entry`` to ``kind`` and commit ONLY the registry file. Refuses on any unclean state; on commit failure
    the file is restored and the call refuses. Returns the commit id."""
    why = clean_state(root)
    if why:
        raise SystemExit("REFUSED: " + why)
    p = path(root)
    before = p.read_bytes() if p.exists() else None
    d = load(root)
    d[kind].append(entry)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(d, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    ok = git(root, "add", "--", REL).returncode == 0 and \
        git(root, "commit", "-q", "-m", message, "--", REL).returncode == 0
    if not ok:
        git(root, "reset", "-q", "--", REL)
        if before is None:
            p.unlink()
        else:
            p.write_bytes(before)
        raise SystemExit("REFUSED: could not commit the registry entry; nothing was drawn")
    return git(root, "rev-parse", "HEAD").stdout.strip()


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")
