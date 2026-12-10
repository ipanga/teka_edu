#!/usr/bin/env python3
"""Phase 08.2: auditable reconciliation of the Sep 2026 - Jan 2027 candidate release (318 daily lessons).

PROPOSAL TOOL. It decides nothing: every output row is a proposal for the owner and the educator. It never approves,
publishes or excludes anything, and it never turns an automated status into a human decision.

Inputs (all read-only, every one hashed into the output):
  --lessons FILE        the Phase 08.1 inventory (schema teka-v2-p08-lessons-318-readiness/1): editions, pinned media
                        {id, version, sha256, kind}, lesson blockers and the 08.1 proposed disposition (the baseline).
  --audio-status FILE   repeatable. For a sha256 seen several times (in one file or across files) the MOST CAUTIOUS
                        status wins, whatever the argument order: AUTO_FAIL > HUMAN_REVIEW_REQUIRED > UNVERIFIED >
                        AUTO_PASS. A newer automated run never clears an older AUTO_FAIL; only a human decision
                        resolves it (R2/R3). Every disagreement is listed. Automated statuses only. Schemas:
                          teka-audioqa-08-results/1     items[{id, sha256, status, corrected[{ref, newRef, sha256,
                                                        status}]}] (Phase 08.1 TEKA Audio QA)
                          teka-v2-p082-audio-status/1   files[{sha256, ref, status, replacesSha256?, newRef?}]
                                                        (the generic form for the Phase 08.2 audio streams)
  --listening FILE      repeatable. HUMAN listening decisions per file (schema teka-v2-listening-08-decisions/1:
                        files[{itemId, sha256, where, decision: accepter|refuser|a_regenerer|null}], header role).
                        A row whose `where` is not `:original` is a correction candidate of `itemId`.
  --decisions FILE      repeatable. HUMAN lesson-level decisions (schema teka-v2-p082-lesson-decisions/1:
                        {decidedBy: {role: owner|educator}, decisions[{date, grade, decision: include|replace|exclude,
                        reason}]}). None exists yet.
  --generated-at TEXT   fixed timestamp written to the output (reproducibility).
  --out FILE --out-md FILE   new files only (never overwritten).

Rules (R1-R8; the reason codes in the output name them):
  R1 A recording is DEFECTIVE when a human refused it or asked for regeneration (refuser / a_regenerer). Conflicting
     human decisions on one sha256 count as unresolved (never as acceptance).
  R2 An automated AUTO_FAIL without any human decision is a SUSPECTED defect: unresolved until a human decides.
     AUTO_PASS is never a human acceptance (the narration still needs G5b listening).
  R3 A defective or suspected recording is RESOLVED only by a replacement file (a correction candidate of the same
     item) that a human accepted and nobody refused. A human acceptance of the original resolves a suspected defect.
  R4 A lesson with an unresolved defective or suspected recording is NEVER included: `replace` (not ready) when a
     correction candidate exists, else `exclude`. A human `include` decision cannot override this (it is reported).
  R5 A lesson whose defects are all resolved by accepted replacements is `replace` (a new edition must pin the
     accepted files); `ready` only when no other replacement condition is pending.
  R6 Lesson blockers carried from 08.1: `missing_asset` (a scored item without a usable sound) -> exclude;
     `content_defect` with an unpublished candidate edition -> replace (not ready until a human decision says replace).
     An unresolved recording with no correction candidate, in a lesson that has such a candidate edition, gives
     `replace` (not ready): whether that edition re-records it is not established by these inputs.
     The 08.1 disposition is a FLOOR: the tool never relaxes an 08.1 `exclude` or `replace` on its own (for example
     the PS 2027-01-08 animal sounds that must be genuine recordings); only a human lesson decision can.
  R7 A human lesson decision `exclude` always applies; `replace` applies (ready only if R4/R5 allow); `include`
     applies only when R4 and R6 do not block.
  R8 Every other lesson is `include`, still pending the global human gates (G4, G5a, G5b, G5e-g, G9, G11).
The candidate set is include + replace(ready). Nothing in it is approved.
"""
import argparse
import collections
import hashlib
import json
import os
import sys

SCHEMA = "teka-v2-p082-candidate-reconciliation/1"
LESSONS_SCHEMA = "teka-v2-p08-lessons-318-readiness/1"
RESULTS_SCHEMA = "teka-audioqa-08-results/1"
GENERIC_STATUS_SCHEMA = "teka-v2-p082-audio-status/1"
LISTENING_SCHEMA = "teka-v2-listening-08-decisions/1"
DECISIONS_SCHEMA = "teka-v2-p082-lesson-decisions/1"
AUTO_STATUSES = ("AUTO_PASS", "AUTO_FAIL", "HUMAN_REVIEW_REQUIRED", "UNVERIFIED")
HUMAN_DECISIONS = {"accepter": "accept", "refuser": "refuse", "a_regenerer": "regenerate"}
HUMAN_ROLES = ("owner", "educator", "listener")
LESSON_DECISIONS = ("include", "replace", "exclude")
GLOBAL_GATES = "G4 rights, G5a educator, G5b listening, G5e/f/g child/device/owner tests, G9 pilot authorization, G11 voice"


class Refused(Exception):
    pass


def need(cond, message):
    if not cond:
        raise Refused(message)


def read_json(path):
    with open(path, "rb") as handle:
        data = handle.read()
    try:
        return json.loads(data.decode("utf-8")), hashlib.sha256(data).hexdigest()
    except ValueError:
        raise Refused("%s: not JSON" % os.path.basename(path))


def is_sha(v):
    return isinstance(v, str) and len(v) == 64 and all(c in "0123456789abcdef" for c in v)


# ------------------------------------------------------------------------------------------------ input readers


def load_lessons(path, inputs):
    doc, digest = read_json(path)
    need(isinstance(doc, dict) and (doc.get("header") or {}).get("schema") == LESSONS_SCHEMA,
         "--lessons: schema is not %s" % LESSONS_SCHEMA)
    lessons = doc.get("lessons")
    need(isinstance(lessons, list) and lessons, "--lessons: no lessons")
    seen = set()
    for les in lessons:
        key = (les.get("date"), les.get("grade"))
        need(all(isinstance(k, str) for k in key) and key not in seen, "--lessons: duplicate or malformed slot")
        seen.add(key)
        for m in les.get("media") or []:
            need(is_sha(m.get("sha256")), "--lessons: media without a sha256 in %s %s" % key)
    inputs.append({"role": "lessons", "file": os.path.basename(path), "sha256": digest, "schema": LESSONS_SCHEMA,
                   "lessons": len(lessons)})
    return lessons


def load_audio_status(paths, inputs):
    """sha256 -> {status, source}; ref -> [correction {sha256, newRef, status}]; disagreements."""
    seen, corrections = collections.defaultdict(set), collections.defaultdict(dict)
    caution = {"AUTO_FAIL": 3, "HUMAN_REVIEW_REQUIRED": 2, "UNVERIFIED": 1, "AUTO_PASS": 0}

    def put(sha, value, source):
        need(is_sha(sha) and value in AUTO_STATUSES, "%s: bad sha256 or status" % source)
        seen[sha].add((value, source))

    for path in paths:
        doc, digest = read_json(path)
        name = os.path.basename(path)
        schema = doc.get("schema") if isinstance(doc, dict) else None
        if schema == RESULTS_SCHEMA:
            items = doc.get("items")
            need(isinstance(items, list), "%s: no items" % name)
            for it in items:
                put(it.get("sha256"), it.get("status"), name)
                for c in it.get("corrected") or []:
                    put(c.get("sha256"), c.get("status"), name)
                    corrections[it.get("id")][c["sha256"]] = {"sha256": c["sha256"], "newRef": c.get("newRef"),
                                                             "source": name}
            count = len(items)
        elif schema == GENERIC_STATUS_SCHEMA:
            files = doc.get("files")
            need(isinstance(files, list), "%s: no files" % name)
            for f in files:
                put(f.get("sha256"), f.get("status"), name)
                if f.get("replacesSha256") is not None:
                    need(is_sha(f["replacesSha256"]) and isinstance(f.get("ref"), str),
                         "%s: a replacement needs replacesSha256 and the replaced ref" % name)
                    corrections[f["ref"]][f["sha256"]] = {"sha256": f["sha256"], "newRef": f.get("newRef"),
                                                         "source": name, "replacesSha256": f["replacesSha256"]}
            count = len(files)
        else:
            raise Refused("%s: unknown audio-status schema %r" % (name, schema))
        inputs.append({"role": "audio-status", "file": name, "sha256": digest, "schema": schema, "rows": count})
    status, disagreements = {}, []
    for sha in sorted(seen):
        pairs = sorted(seen[sha], key=lambda x: (-caution[x[0]], x[1]))
        status[sha] = {"status": pairs[0][0], "source": pairs[0][1]}
        if len({v for v, _ in pairs}) > 1:
            disagreements.append({"sha256": sha, "kept": status[sha], "statuses": [{"status": v, "source": src} for v, src in pairs]})
    return status, corrections, disagreements


def load_listening(paths, inputs):
    """sha256 -> set of human decisions; itemId -> {correction sha256}; per-file counts."""
    decisions, corrections = collections.defaultdict(set), collections.defaultdict(dict)
    for path in paths:
        doc, digest = read_json(path)
        name = os.path.basename(path)
        need(isinstance(doc, dict) and doc.get("schema") == LISTENING_SCHEMA, "%s: schema is not %s" % (name, LISTENING_SCHEMA))
        need(doc.get("role") in HUMAN_ROLES, "%s: the decisions are not attributed to a human role" % name)
        files = doc.get("files")
        need(isinstance(files, list), "%s: no files" % name)
        decided = collections.Counter()
        for f in files:
            sha, where, item = f.get("sha256"), f.get("where") or "", f.get("itemId")
            need(is_sha(sha) and isinstance(item, str), "%s: row without sha256 or itemId" % name)
            d = f.get("decision")
            if d is not None:
                need(d in HUMAN_DECISIONS, "%s: unknown decision %r" % (name, d))
                decisions[sha].add(HUMAN_DECISIONS[d])
                decided[HUMAN_DECISIONS[d]] += 1
            if not where.endswith(":original"):
                corrections[item][sha] = {"sha256": sha, "newRef": None, "source": name, "where": where}
        inputs.append({"role": "listening", "file": name, "sha256": digest, "schema": LISTENING_SCHEMA,
                       "rows": len(files), "humanDecisions": dict(sorted(decided.items())),
                       "listenerRole": doc.get("role"), "exportedAt": doc.get("exportedAt")})
    return decisions, corrections


def load_lesson_decisions(paths, inputs):
    out = {}
    for path in paths:
        doc, digest = read_json(path)
        name = os.path.basename(path)
        need(isinstance(doc, dict) and doc.get("schema") == DECISIONS_SCHEMA, "%s: schema is not %s" % (name, DECISIONS_SCHEMA))
        role = (doc.get("decidedBy") or {}).get("role")
        need(role in ("owner", "educator"), "%s: lesson decisions come only from the owner or an educator" % name)
        for d in doc.get("decisions") or []:
            need(d.get("decision") in LESSON_DECISIONS and isinstance(d.get("date"), str)
                 and isinstance(d.get("grade"), str) and isinstance(d.get("reason"), str) and d["reason"].strip(),
                 "%s: a decision needs date, grade, decision and a reason" % name)
            key = (d["date"], d["grade"])
            need(key not in out or out[key]["decision"] == d["decision"], "%s: conflicting decisions for %s %s" % ((name,) + key))
            out[key] = {"decision": d["decision"], "reason": d["reason"], "role": role, "file": name}
        inputs.append({"role": "lesson-decisions", "file": name, "sha256": digest, "schema": DECISIONS_SCHEMA,
                       "decisions": len(doc.get("decisions") or [])})
    return out


# ------------------------------------------------------------------------------------------------ rules


def human_state(decisions, sha):
    got = decisions.get(sha) or set()
    if not got:
        return "none"
    if len(got) > 1:
        return "conflict"
    return next(iter(got))


def audio_state(media, auto, human, corr_by_ref):
    """One pinned audio file -> its state and the evidence (R1-R3)."""
    sha, ref = media["sha256"], "%s@%s" % (media["id"], media["version"])
    h = human_state(human, sha)
    a = (auto.get(sha) or {}).get("status", "NOT_ANALYSED")
    cands = []
    for c in sorted(corr_by_ref.get(ref, {}).values(), key=lambda x: x["sha256"]):
        cands.append({"sha256": c["sha256"], "newRef": c.get("newRef"), "human": human_state(human, c["sha256"]),
                      "auto": (auto.get(c["sha256"]) or {}).get("status", "NOT_ANALYSED")})
    accepted = [c for c in cands if c["human"] == "accept"]
    row = {"ref": ref, "sha256": sha, "human": h, "auto": a, "corrections": cands}
    if h in ("refuse", "regenerate"):
        row["state"] = "defect_resolved_by_replacement" if accepted else "defect_unresolved"
        row["rule"] = "R1+R3" if accepted else "R1"
    elif h == "conflict":
        row["state"] = "defect_resolved_by_replacement" if accepted else "suspected_unresolved"
        row["rule"] = "R1 (conflicting human decisions)"
    elif h == "accept":
        row["state"] = "accepted_by_human"
        row["rule"] = "R3"
    elif a == "AUTO_FAIL":
        row["state"] = "defect_resolved_by_replacement" if accepted else "suspected_unresolved"
        row["rule"] = "R2+R3" if accepted else "R2"
    else:
        row["state"] = "pending_listening"
        row["rule"] = "R2 (automated status is not a decision)"
    return row


def reconcile(lessons, auto, auto_corr, human, human_corr, lesson_decisions):
    corr_by_ref = collections.defaultdict(dict)
    for src in (auto_corr, human_corr):
        for ref, cands in src.items():
            for sha, c in cands.items():
                merged = dict(corr_by_ref[ref].get(sha) or {}, **{k: v for k, v in c.items() if v is not None})
                corr_by_ref[ref][sha] = merged
    out = []
    for les in sorted(lessons, key=lambda x: (x["date"], x["grade"])):
        audio = [audio_state(m, auto, human, corr_by_ref) for m in les.get("media") or [] if m.get("kind") == "audio"]
        unresolved = [a for a in audio if a["state"] in ("defect_unresolved", "suspected_unresolved")]
        resolved = [a for a in audio if a["state"] == "defect_resolved_by_replacement"]
        lesson_blockers = [b for b in les.get("blockers") or [] if b.get("scope") == "lesson"]
        missing = [b for b in lesson_blockers if b.get("type") == "missing_asset"]
        content = [b for b in lesson_blockers if b.get("type") == "content_defect"]
        human_dec = lesson_decisions.get((les["date"], les["grade"]))
        reasons, ready, disposition = [], False, "include"

        if unresolved:
            with_cand = [a for a in unresolved if a["corrections"]]
            if len(with_cand) == len(unresolved):
                disposition = "replace"
                reasons.append({"rule": "R4", "code": "unresolved_recording_with_candidate",
                                "detail": "%d recording(s) defective or suspected; correction candidate(s) exist but no "
                                          "human accepted one" % len(unresolved),
                                "refs": [a["ref"] for a in unresolved]})
            elif content:
                disposition = "replace"
                reasons.append({"rule": "R4+R6", "code": "unresolved_recording_candidate_edition_unverified",
                                "detail": "%d recording(s) defective or suspected without a correction file; the lesson "
                                          "has an unpublished candidate edition whose clips must be listened to"
                                          % (len(unresolved) - len(with_cand)),
                                "refs": [a["ref"] for a in unresolved if not a["corrections"]]})
            else:
                disposition = "exclude"
                reasons.append({"rule": "R4", "code": "unresolved_recording_without_candidate",
                                "detail": "%d recording(s) defective or suspected with no correction candidate"
                                          % (len(unresolved) - len(with_cand)),
                                "refs": [a["ref"] for a in unresolved if not a["corrections"]]})
        if missing:
            disposition = "exclude"
            reasons.append({"rule": "R6", "code": "missing_asset",
                            "detail": "; ".join(b.get("ref", "") for b in missing)})
        if disposition != "exclude" and (resolved or content):
            if disposition == "include":
                disposition = "replace"
            if resolved:
                reasons.append({"rule": "R5", "code": "replacement_accepted",
                                "detail": "%d recording(s) replaced by a human-accepted correction: a new edition must "
                                          "pin them" % len(resolved), "refs": [a["ref"] for a in resolved]})
            if content:
                reasons.append({"rule": "R6", "code": "content_defect_candidate",
                                "detail": "; ".join(b.get("ref", "") for b in content)})
            ready = not unresolved and not content
        base = les.get("proposedDisposition")
        if not human_dec and base == "exclude" and disposition != "exclude":
            disposition, ready = "exclude", False
            reasons.append({"rule": "R6", "code": "baseline_floor_exclude", "detail": les.get("dispositionReason") or ""})
        elif not human_dec and base == "replace" and disposition == "include":
            disposition, ready = "replace", False
            reasons.append({"rule": "R6", "code": "baseline_floor_replace", "detail": les.get("dispositionReason") or ""})
        elif not human_dec and base == "replace" and disposition == "replace" and ready:
            ready = False
            reasons.append({"rule": "R6", "code": "baseline_floor_replace", "detail": les.get("dispositionReason") or ""})
        if human_dec:
            d = human_dec["decision"]
            if d == "exclude":
                disposition, ready = "exclude", False
                reasons.append({"rule": "R7", "code": "human_exclude", "detail": human_dec["reason"]})
            elif d == "replace" and disposition != "exclude":
                disposition = "replace"
                ready = not unresolved
                reasons.append({"rule": "R7", "code": "human_replace", "detail": human_dec["reason"]})
            elif d == "include" and disposition == "include":
                reasons.append({"rule": "R7", "code": "human_include", "detail": human_dec["reason"]})
            else:
                reasons.append({"rule": "R7", "code": "human_decision_blocked",
                                "detail": "human decision %r not applied: %s" % (d, "an unresolved defective recording "
                                          "or a lesson blocker is never overridden (R4/R6)")})
        if disposition == "include":
            reasons.append({"rule": "R8", "code": "pending_global_gates", "detail": GLOBAL_GATES})
        counts = collections.Counter(a["state"] for a in audio)
        out.append({
            "date": les["date"], "grade": les["grade"], "lessonKey": les.get("lessonKey"),
            "edition": (les.get("edition") or {}).get("versionNo"),
            "baseline081": les.get("proposedDisposition"),
            "disposition": disposition, "ready": bool(ready) if disposition == "replace" else None,
            "inCandidateSet": disposition == "include" or (disposition == "replace" and bool(ready)),
            "reasons": reasons,
            "audioCounts": dict(sorted(counts.items())),
            "audioNeedingAttention": [a for a in audio if a["state"] != "pending_listening"],
            "humanLessonDecision": human_dec,
        })
    return out


def summary(rows, inputs, disagreements, generated_at, auto, human):
    by = collections.Counter(r["disposition"] for r in rows)
    moves = collections.Counter((r["baseline081"], r["disposition"]) for r in rows)
    return {
        "schema": SCHEMA, "generatedAt": generated_at,
        "status": "PROPOSAL ONLY: no lesson is approved, published, replaced or excluded by this file. Automated "
                  "statuses are not human decisions. The owner and a qualified educator decide.",
        "rules": __doc__.split("Rules (R1-R8; the reason codes in the output name them):")[1].split("The candidate")[0].strip().splitlines(),
        "inputs": inputs,
        "counts": {"lessons": len(rows), "byDisposition": dict(sorted(by.items())),
                   "replaceReady": sum(1 for r in rows if r["disposition"] == "replace" and r["ready"]),
                   "candidateSet": sum(1 for r in rows if r["inCandidateSet"]),
                   "fromBaseline081": {"%s -> %s" % k: v for k, v in sorted(moves.items(), key=lambda kv: (str(kv[0][0]), kv[0][1]))},
                   "audioStatesInLessons": dict(sorted(collections.Counter(
                       s for r in rows for s, n in r["audioCounts"].items() for _ in range(n)).items())),
                   "filesWithAutomatedStatus": len(auto), "filesWithHumanDecision": len(human)},
        "automatedStatusDisagreements": disagreements,
        "lessons": rows,
    }


def markdown(doc):
    c = doc["counts"]
    lines = ["# Phase 08.2 candidate release reconciliation (PROPOSAL, %s)" % doc["generatedAt"], "",
             doc["status"], "", "## Inputs", "", "| role | file | sha256 | rows |", "|---|---|---|---|"]
    for i in doc["inputs"]:
        lines.append("| %s | %s | `%s` | %s |" % (i["role"], i["file"], i["sha256"], i.get("rows", i.get("lessons", i.get("decisions", "")))))
    lines += ["", "## Counts", "", "| disposition | lessons |", "|---|---|"]
    for k, v in c["byDisposition"].items():
        lines.append("| %s | %d |" % (k, v))
    lines += ["", "Replace ready: %d. Candidate set (include + replace ready): %d of %d." % (c["replaceReady"], c["candidateSet"], c["lessons"]),
              "", "Moves from the 08.1 baseline:", ""]
    lines += ["- %s: %d" % (k, v) for k, v in c["fromBaseline081"].items()]
    lines += ["", "Audio states of pinned files (per use in a lesson): " + ", ".join("%s %d" % kv for kv in c["audioStatesInLessons"].items()), "",
              "## Lessons that are not a plain include", "", "| date | grade | 08.1 | proposal | ready | reasons |", "|---|---|---|---|---|---|"]
    for r in doc["lessons"]:
        if r["disposition"] == "include" and r["baseline081"] == "include_pending_human_gate":
            continue
        rs = "; ".join("%s %s%s" % (x["rule"], x["code"], (" (" + ", ".join(x["refs"][:4]) + (" …" if len(x["refs"]) > 4 else "") + ")") if x.get("refs") else "") for x in r["reasons"])
        lines.append("| %s | %s | %s | %s | %s | %s |" % (r["date"], r["grade"], r["baseline081"], r["disposition"],
                                                         "" if r["ready"] is None else ("yes" if r["ready"] else "no"), rs))
    lines += ["", "## Rules", ""] + ["    " + x for x in doc["rules"]]
    return "\n".join(lines) + "\n"


def write_new(path, data):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644)
    with os.fdopen(fd, "wb") as handle:
        handle.write(data)


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--lessons", required=True)
    p.add_argument("--audio-status", action="append", default=[])
    p.add_argument("--listening", action="append", default=[])
    p.add_argument("--decisions", action="append", default=[])
    p.add_argument("--generated-at", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--out-md", required=True)
    a = p.parse_args(argv)
    try:
        for out in (a.out, a.out_md):
            need(not os.path.exists(out), "output %s exists (never overwritten)" % out)
        inputs = []
        lessons = load_lessons(a.lessons, inputs)
        auto, auto_corr, disagreements = load_audio_status(a.audio_status, inputs)
        human, human_corr = load_listening(a.listening, inputs)
        lesson_decisions = load_lesson_decisions(a.decisions, inputs)
        rows = reconcile(lessons, auto, auto_corr, human, human_corr, lesson_decisions)
        doc = summary(rows, inputs, disagreements, a.generated_at, auto, human)
        write_new(a.out, (json.dumps(doc, indent=1, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8"))
        write_new(a.out_md, markdown(doc).encode("utf-8"))
    except Refused as error:
        print("REFUSED: %s" % error, file=sys.stderr)
        return 2
    print(json.dumps({"out": a.out, "counts": doc["counts"]["byDisposition"], "candidateSet": doc["counts"]["candidateSet"]}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
