#!/usr/bin/env python3
"""Read-only September evidence collector: prints a 66-row TSV to stdout. Writes no file.

    python3 -I -B docs/v2-phase04/tools/build-inventory.py EVIDENCE_DIR [--progress]   (after supervisor QA)

EVIDENCE_DIR holds batch-01 .. batch-05, each with local-publication.json (a publish-batch.mjs
receipt) and browser/ (probe-batch-day.cjs reports, named 2026-09-DD-bN.json or
browser-2026-09-DD.json). batch-01/accepted-pilot-parity.json covers 3 September and must read:

    {"date": "2026-09-03", "exactLocalBaseline": true, "newApproval": false,
     "grades": {"PS": {"result": "passed"}, "MS": {...}, "GS": {...}}}

Default: any missing technical gate or any discrepancy exits 1 with nothing on stdout.
--progress: missing or not-passed gates are listed as such and allowed; discrepancies still exit 1.
Only matrix public columns, fixed status words and SHA-256 digests are printed. Evidence text is never
echoed.
"""
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
GRADES = ("PS", "MS", "GS")
BASELINE = "2026-09-03"
BATCHES = ("1", "2", "3", "4", "5")
ORIGIN = "http://localhost:4368"
REPORT_NAME = re.compile(r"(?:(2026-09-\d\d)-b([1-5])|browser-(2026-09-\d\d))\.json")
COLUMNS = ("grade", "date", "batch", "title", "objective_ids", "mechanic")
HEADER = COLUMNS + (
    "authored_status", "candidate_sha256", "content_sha256", "technical_status",
    "educational_approval", "media_rights", "production_release",
)

errors = []  # discrepancies: always fatal
gaps = []  # missing technical gates: fatal unless --progress


def read_object(path, label):
    """(object, bytes), or (None, None) when absent. Anything unreadable is a discrepancy."""
    if not path.exists() and not path.is_symlink():
        return None, None
    try:
        if path.is_symlink() or not path.is_file() or path.stat().st_size > 2_000_000:
            raise ValueError
        raw = path.read_bytes()
        value = json.loads(raw.decode("utf-8"))
        if not isinstance(value, dict):
            raise ValueError
    except (OSError, ValueError, RecursionError):
        errors.append(f"{label}: unreadable or invalid")
        return None, None
    return value, raw


def load_matrix():
    lines = (ROOT / "docs/v2-phase04/SEPTEMBER-COVERAGE.tsv").read_text(encoding="utf-8").strip().splitlines()
    names = lines[0].split("\t")
    rows = [dict(zip(names, line.split("\t"))) for line in lines[1:]]
    slots = {(r["date"], r["grade"]) for r in rows}
    if (
        len(rows) != 66
        or len(slots) != 66
        or any(sum(r["grade"] == g for r in rows) != 22 for g in GRADES)
        or any(r["batch"] not in BATCHES or not re.fullmatch(r"2026-09-\d\d", r["date"]) for r in rows)
        or len({(r["date"], r["batch"]) for r in rows}) != 22
    ):
        raise ValueError("matrix")
    return sorted(rows, key=lambda r: (r["date"], GRADES.index(r["grade"])))


def load_candidates(rows):
    """Candidate per slot, from the exact path only."""
    base = ROOT / "content/v2/september"
    expected = {base / r["date"] / f"{r['grade']}.json" for r in rows if r["date"] != BASELINE}
    for extra in sorted(set(base.rglob("*.json")) - expected):
        errors.append(f"content: unexpected file {extra.relative_to(base).as_posix()!r}")
    found = {}
    for row in rows:
        date, grade = row["date"], row["grade"]
        if date == BASELINE:
            continue
        label = f"{date}/{grade} candidate"
        value, raw = read_object(base / date / f"{grade}.json", label)
        if value is None:
            continue
        try:
            fixture = value["fixture"]
            lesson = fixture["lesson"]
            same = (
                fixture["grade"] == grade
                and fixture["plannedDate"] == date
                and lesson["titleFr"] == row["title"]
                and set(lesson["objectiveIds"]) == set(re.split(r"[;,| ]+", row["objective_ids"]))
            )
            candidate = {
                "lessonId": f"pilot.september.{value['lessonId']}",
                "kinds": [a["kind"] for a in lesson["activities"]],
                "sha256": hashlib.sha256(raw).hexdigest(),
            }
        except (KeyError, TypeError):
            errors.append(f"{label}: unexpected shape")
            continue
        if not same:
            errors.append(f"{label}: differs from the matrix")
        found[(date, grade)] = candidate
    return found


def load_publications(evidence, rows, candidates):
    """Content digest per slot that the batch receipt shows as published and visible."""
    published = {}
    for batch in BATCHES:
        label = f"batch-0{batch} publication"
        wanted = {(r["date"], r["grade"]) for r in rows if r["batch"] == batch and r["date"] != BASELINE}
        doc, _ = read_object(evidence / f"batch-0{batch}" / "local-publication.json", label)
        if doc is None:
            gaps.append(f"{label}: absent or unusable")
            continue
        entries = doc.get("rows")
        if (
            doc.get("tool") != "teka-v2-publish-batch/1"
            or doc.get("origin") != ORIGIN
            or str(doc.get("batch")) != batch
            or not isinstance(entries, list)
            or not all(isinstance(e, dict) for e in entries)
        ):
            errors.append(f"{label}: not this batch's local receipt")
            continue
        slots = [(str(e.get("date")), str(e.get("grade"))) for e in entries]
        if len(slots) != len(set(slots)) or set(slots) != wanted:
            errors.append(f"{label}: rows differ from the matrix batch")
            continue
        # The tool re-reads every edition as published and visible before it records "ok" in publish mode.
        complete = doc.get("mode") == "publish" and doc.get("outcome") == "ok"
        for slot, entry in zip(slots, entries):
            name = f"{slot[0]}/{slot[1]}"
            candidate = candidates.get(slot)
            if candidate is None or entry.get("candidateSha256") != candidate["sha256"]:
                errors.append(f"{name} publication: candidate digest differs from the file")
                continue
            digest = entry.get("contentSha256")
            if not complete or entry.get("status") not in ("published", "already_published"):
                gaps.append(f"{name}: not published and visible")
            elif not isinstance(digest, str) or not re.fullmatch(r"[0-9a-f]{64}", digest):
                errors.append(f"{name} publication: content digest invalid")
            else:
                published[slot] = digest
    return published


def load_browser(evidence, rows, candidates):
    """Slots whose day report shows a passed grade."""
    day_batch = {r["date"]: r["batch"] for r in rows}
    titles = {(r["date"], r["grade"]): r["title"] for r in rows}
    passed, seen = set(), set()
    for batch in BATCHES:
        folder = evidence / f"batch-0{batch}" / "browser"
        for path in sorted(folder.glob("*.json")) if folder.is_dir() else []:
            match = REPORT_NAME.fullmatch(path.name)
            if not match:
                continue  # other supervisor files are not day reports
            day = match[1] or match[3]
            label = f"batch-0{batch} report {day}"
            if day == BASELINE and day_batch[day] == batch:
                continue  # the baseline is accepted through its parity file only
            if day_batch.get(day) != batch or match[2] not in (None, batch):
                errors.append(f"{label}: day does not belong to this batch")
                continue
            if day in seen:
                errors.append(f"{label}: more than one report for this day")
                passed -= {(day, g) for g in GRADES}
                continue
            seen.add(day)
            doc, _ = read_object(path, label)
            if doc is None:
                continue
            grades, failures = doc.get("grades"), doc.get("failures")
            if (
                doc.get("day") != day
                or str(doc.get("batch")) != batch
                or not isinstance(grades, dict)
                or not isinstance(failures, list)
                or not all(isinstance(f, dict) for f in failures)
            ):
                errors.append(f"{label}: content differs from its name or shape")
                continue
            for grade in GRADES:
                entry, candidate = grades.get(grade), candidates.get((day, grade))
                if not isinstance(entry, dict) or entry.get("result") != "passed":
                    continue
                if any(f.get("grade") in (None, grade) for f in failures):
                    continue
                if candidate is None or (entry.get("title"), entry.get("lessonId"), entry.get("kinds")) != (
                    titles[(day, grade)], candidate["lessonId"], candidate["kinds"]
                ):
                    errors.append(f"{label} {grade}: played lesson differs from the candidate")
                    continue
                passed.add((day, grade))
    return passed


def load_parity(evidence):
    label = "accepted baseline parity"
    doc, _ = read_object(evidence / "batch-01" / "accepted-pilot-parity.json", label)
    if doc is None:
        gaps.append(f"{label}: absent or unusable")
        return set()
    grades = doc.get("grades")
    if (
        doc.get("date") != BASELINE
        or doc.get("exactLocalBaseline") is not True
        or doc.get("newApproval") is not False
        or not isinstance(grades, dict)
    ):
        errors.append(f"{label}: not an exact local baseline without new approval")
        return set()
    return {(BASELINE, g) for g in GRADES if isinstance(grades.get(g), dict) and grades[g].get("result") == "passed"}


def main(argv):
    progress = "--progress" in argv
    args = [a for a in argv if a != "--progress"]
    if len(args) != 1 or args[0].startswith("-") or not Path(args[0]).is_dir():
        print("usage: build-inventory.py EVIDENCE_DIR [--progress]", file=sys.stderr)
        return 2
    evidence = Path(args[0])

    rows = load_matrix()
    candidates = load_candidates(rows)
    published = load_publications(evidence, rows, candidates)
    browser = load_browser(evidence, rows, candidates)
    parity = load_parity(evidence)

    table = [HEADER]
    for row in rows:
        slot = (row["date"], row["grade"])
        name = f"{slot[0]}/{slot[1]}"
        if slot[0] == BASELINE:
            authored, candidate_sha, content_sha = "accepted_baseline", "-", "-"
            technical = "accepted_baseline_parity" if slot in parity else "missing_baseline_parity"
            if slot not in parity:
                gaps.append(f"{name}: baseline parity not passed")
        else:
            candidate = candidates.get(slot)
            authored = "authored" if candidate else "not_authored"
            candidate_sha = candidate["sha256"] if candidate else "-"
            content_sha = published.get(slot, "-")
            if not candidate:
                gaps.append(f"{name}: not authored")
            if slot not in browser:
                gaps.append(f"{name}: no passing browser result")
            if slot in published and slot in browser:
                technical = "published_visible_browser_passed"
            elif slot in published:
                technical = "missing_browser_pass"
            elif slot in browser:
                technical = "missing_publication"
            else:
                technical = "missing_publication_and_browser_pass"
        table.append(
            tuple(row[c] for c in COLUMNS)
            + (authored, candidate_sha, content_sha, technical, "human_pending", "human_pending", "not_authorized")
        )

    for message in errors:
        print(f"discrepancy: {message}", file=sys.stderr)
    for message in gaps:
        print(f"gap: {message}", file=sys.stderr)
    if errors or (gaps and not progress):
        print(f"failed: {len(errors)} discrepancies, {len(gaps)} gaps", file=sys.stderr)
        return 1
    sys.stdout.write("".join("\t".join(line) + "\n" for line in table))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except Exception as error:  # no traceback: it could quote a path or evidence content
        print(f"failed: unexpected {type(error).__name__}", file=sys.stderr)
        sys.exit(1)
