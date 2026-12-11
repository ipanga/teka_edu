"""Deterministic evaluation of an acceptance-sampling draw against listening decisions (pure; stdlib only).

Version 2 (independent review #3, MAJOR-A, MAJOR-B, MINOR-B). Rules (proposal of RISK-BASED-AUDIO-ACCEPTANCE.md §3f):
  * Decisions are kept PER LISTENER: one record per (listener, role, source), where the source is the export's sha256
    (or the ledger import id, or the original source of a decision imported into a page). Nothing is collapsed by
    « latest wins ».
  * A file is ACCEPTED only if at least one record says « accepter » (or « correct ») and NO record says anything
    else (refuser, a_regenerer, a_corriger, incertain, or any unknown string). Order, timestamps and ties never matter:
    a non-accept by anyone is a defect (ties go toward the defect; a decision without updatedAt still counts).
  * A non-accept is lifted only by an explicit ADJUDICATION record by a qualified reviewer (role in
    ``qualified_roles``); the adjudication then decides the file. ``require_qualified_accept`` (configurable) also
    demands that an acceptance come from a qualified role.
  * Group acceptance (c = 0) evaluates exactly the drawn files up to the requested stage: every one must be ACCEPTED;
    an undecided drawn file counts as a defect (blocks, does not escalate).
  * MAJOR-A: a HEARD defect on ANY file of a group's frame blocks and escalates that group, whatever the source
    (another frame set's draw, C/D full listening, a ledger decision after the freeze, or a file not drawn here).
    Cause-based escalation also runs for every heard defect in the population (C/D files included): every group whose
    frame holds a file carrying one of the defect's causes is escalated and blocked.
  * A PREVIEW draw is never an acceptance: « WOULD PASS (preview) » at best.
  * Review #8 BLOCKER-1 (Phase 09-A): an « accepter » counts ONLY with recorded playback evidence of those bytes
    (09-A pages: coverage >= 0.95 or listenedToEnd true; earlier exports and the ledger: plays + passagePlays > 0).
    An acceptance without it is an ``unplayed_decision``: kept and reported, never counted (the file stays
    undecided). A non-accept counts as a defect with or without playback (fail-closed).
"""
import hashlib
import json

ACCEPT = {"accepter", "correct"}
NOT_CAUSES = {"A.auto_pass", "A.no_finding"}
DEFAULT_QUALIFIED_ROLES = ("francophone",)
SEED_PREFIX = "teka-p083-acceptance/2|"
PREVIEW_PHRASE = "apercu-non-definitif"


COVERAGE_MIN = 0.95

def _load_shared_playback():
    """THE shared « played » definition (tools/audio-prep/teka_audio/playback.py, review #9 MINOR-5)."""
    import importlib.util as _u
    from pathlib import Path as _P
    _p = _P(__file__).resolve().parents[3] / "tools" / "audio-prep" / "teka_audio" / "playback.py"
    _s = _u.spec_from_file_location("teka_shared_playback", _p)
    _m = _u.module_from_spec(_s)
    _s.loader.exec_module(_m)
    return _m


PB = _load_shared_playback()


def playback(f, exported_at=None, schema=None):
    """(played, evidence) for one decision row, by the shared definition. Evidence carries why + provenance."""
    ok, why, ev = PB.played(f, exported_at, schema=schema)
    return ok, dict(ev, why=why)


def cause_codes(reasons):
    return sorted(r for r in reasons if r[:2] in ("A.", "B.") and r not in NOT_CAUSES)


def records_from_export(e, export_sha):
    """One record per (sha, listener, role, source). Imported decisions keep their own listener/role/source."""
    out = []
    for f in e.get("files", []):
        if "sha256" not in f:
            continue
        if f.get("decision") is not None:
            # review #4 MINOR-3: the page stamps listener + role on each decision when it is made; that stamp wins
            # review #5 N2, review #7 m1: stamped only if stampedAtDecision is exactly true (missing -> unstamped)
            by = (f.get("decidedBy") or {}) if f.get("stampedAtDecision") is True else {}
            played, pev = playback(f, e.get("exportedAt"), e.get("schema"))
            out.append({"sha256": f["sha256"], "decision": f["decision"], "played": played, "playback": pev,
                        "listener": by.get("listener") if by else (e.get("listener") or ""),
                        "role": by.get("role") if by else (e.get("role") or ""),
                        "stamped": bool(by), "source": "export:" + export_sha, "at": f.get("updatedAt")})
        for imp in f.get("importedDecisions", []) or []:
            if imp.get("decision") is not None:
                played, pev = playback(imp, e.get("exportedAt"), e.get("schema"))
                out.append({"sha256": f["sha256"], "decision": imp["decision"], "played": played, "playback": pev,
                            "listener": imp.get("listener") or "",
                            "role": imp.get("role") or "", "source": "imported:" + str(imp.get("source") or "?"),
                            "at": imp.get("at")})
    return out


def records_from_ledger(ledger):
    return [{"sha256": x["sha256"], "decision": x["decision"], "played": playback(x, schema=PB.LEDGER)[0], "playback": playback(x, schema=PB.LEDGER)[1],
             "listener": "owner (ledger)", "role": "owner",
             "source": "ledger:" + str(x.get("import")), "at": x.get("updatedAt"),
             "ledgerKey": json.dumps(x, sort_keys=True, ensure_ascii=False)}
            for x in ledger.get("decisions", []) if x.get("sha256") and x.get("decision") is not None]


def ledger_split(records, freeze_records, frame_shas):
    """Review #4 MINOR-1, review #5 MINOR-R5-2: a ledger record is « known at the freeze » only if the SAME record (same
    full content) is in the freeze-time ledger (``freeze_records``: records of the ledger whose sha256 is
    ``ledgerAtFreeze.sha256``), matched one-for-one, AND it is not on a frame file. Anything else (a record appended
    later, even under a freeze-time import id, or a duplicate) is kept. Returns (kept, dropped); every dropped record
    must be printed by the caller."""
    from collections import Counter
    pool = Counter(r["ledgerKey"] for r in freeze_records)
    kept, dropped = [], []
    for r in records:
        k = r.get("ledgerKey")
        if k is not None and pool[k] > 0 and r["sha256"] not in frame_shas:
            pool[k] -= 1
            dropped.append(r)
        else:
            kept.append(r)
    return kept, dropped


def adjudications_merge(docs, heard_shas, reviewers, qualified_roles=DEFAULT_QUALIFIED_ROLES, owner_may=False):
    """Review #4 MINOR-2. All adjudication files are merged FIRST; any conflict on a sha256 is a defect. A record counts
    only if: its reviewer is one of ``reviewers`` (--qualified-reviewer, exact name); its role is qualified; the role
    « owner » only with ``owner_may`` (--owner-may-adjudicate); the file was heard (>= 1 listening record).
    Returns (sha -> decision, rejected records with the reason)."""
    roles = set(qualified_roles) - ({"owner"} if not owner_may else set())
    if owner_may:
        roles.add("owner")
    seen, rejected = {}, []
    for d in docs:
        for a in d.get("adjudications", []):
            why = None
            if not (a.get("sha256") and a.get("decision")):
                why = "incomplete"
            elif a.get("reviewer") not in reviewers:
                why = "reviewer not named with --qualified-reviewer"
            elif a.get("role") not in roles:
                why = "role not qualified" + (" (owner needs --owner-may-adjudicate)" if a.get("role") == "owner" else "")
            elif a["sha256"] not in (heard_shas.get(a.get("role"), set()) if isinstance(heard_shas, dict) else heard_shas):
                # review #12 NOTE-B: with a role -> shas map, the file must have been heard by THAT role (never pooled)
                why = "no listening record for this file" + (" by role %r" % a.get("role") if isinstance(heard_shas, dict) else "")
            if why:
                rejected.append(dict(a, rejectedBecause=why))
                continue
            seen.setdefault(a["sha256"], set()).add(a["decision"])
    out = {}
    for sha, ds in seen.items():
        out[sha] = next(iter(ds)) if len(ds) == 1 else "conflicting-adjudications"
    return out, rejected


def file_status(records, adjudicated=None, qualified_roles=DEFAULT_QUALIFIED_ROLES, require_qualified_accept=False,
                qualified_reviewers=()):
    """sha -> {"status": accepted|defect|undecided, "why": …, "records": n}. Independent of record order."""
    by = {}
    for r in records:
        by.setdefault(r["sha256"], []).append(r)
    out = {}
    for sha, rs in by.items():
        non = sorted({r["decision"] for r in rs if r["decision"] not in ACCEPT})
        # review #8 BLOCKER-1: an acceptance counts only with recorded playback evidence
        unplayed = [r for r in rs if r["decision"] in ACCEPT and not r.get("played")]
        acc = [r for r in rs if r["decision"] in ACCEPT and r.get("played")]
        adj = (adjudicated or {}).get(sha)
        if adj is not None:
            out[sha] = {"status": "accepted" if adj in ACCEPT else "defect",
                        "why": "adjudicated by a qualified reviewer: %s" % adj, "records": len(rs)}
        elif non:
            out[sha] = {"status": "defect", "why": "non-accept by %d record(s): %s" % (
                sum(1 for r in rs if r["decision"] not in ACCEPT), ", ".join(non)), "records": len(rs)}
        elif acc and (not require_qualified_accept
                      or any(r["role"] in qualified_roles and r.get("stamped") and r["listener"] in qualified_reviewers
                             for r in acc)):
            # review #5 MINOR-R5-3: and the stamped listener must be a --qualified-reviewer name (exact)
            # qualified acceptance needs a decision STAMPED with a qualified role when it was made (review #4
            # MINOR-3 / N3b, N3c): export-level names, imported claims and ledger rows never qualify
            out[sha] = {"status": "accepted", "why": "accepted by %d record(s), no other decision" % len(acc),
                        "records": len(rs)}
        else:
            out[sha] = {"status": "undecided", "why": "no qualified acceptance" if acc else (
                "unplayed_decision: %d acceptance(s) without recorded playback (not listening evidence)" % len(unplayed)
                if unplayed else "no decision"), "records": len(rs), "unplayedAccepts": len(unplayed)}
    for sha, d in (adjudicated or {}).items():
        if sha not in out:
            out[sha] = {"status": "accepted" if d in ACCEPT else "defect", "why": "adjudicated: %s" % d, "records": 0}
    return out


def frames_content_digest(frames):
    """Review #4 MINOR-5: digest of the frame CONTENT only (frame set -> group -> sorted member sha256), independent of
    the record's other fields, so an identical frame re-frozen under a new record keeps the same key."""
    body = {fs: {g: sorted(v) for g, v in sorted(b["groups"].items())} for fs, b in sorted(frames["frameSets"].items())}
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def order_key(seed, fs, g, sha):
    return hashlib.sha256(("%s|%s|%s|%s" % (seed, fs, g, sha)).encode()).hexdigest()


def seed_of(frames_sha, phrase):
    return hashlib.sha256((SEED_PREFIX + frames_sha + "|" + phrase).encode()).hexdigest()


def redraw(frames, plans, seed):
    """frameSet -> group -> [(rank, stage, sha)] recomputed from the frozen frames, plan and seed."""
    out = {}
    for fs, body in frames["frameSets"].items():
        out[fs] = {}
        for g, shas in body["groups"].items():
            p = plans[fs]["groups"][g]
            ordered = sorted(shas, key=lambda s: order_key(seed, fs, g, s))[:p["n2"]]
            out[fs][g] = [(i, 1 if i <= p["n1"] else 2, s) for i, s in enumerate(ordered, 1)]
    return out


def verify_manifest(manifest, frames, frames_sha, plans):
    """MINOR-B: list the ways a manifest differs from the draw its frozen frames, plan and phrase produce
    (empty list = consistent)."""
    bad = []
    mode, phrase = manifest.get("mode"), manifest.get("phrase") or ""
    if mode not in ("preview", "definitive"):
        bad.append("unknown mode %r" % mode)
    if mode == "preview" and phrase != PREVIEW_PHRASE:
        bad.append("preview manifest without the preview phrase")
    if mode == "definitive" and (phrase == PREVIEW_PHRASE or len(phrase.strip()) < 8):
        bad.append("definitive manifest with the preview phrase or a short phrase (relabelled preview?)")
    if (manifest.get("drawKind") == "DEFINITIVE") != (mode == "definitive"):
        bad.append("drawKind and mode disagree")
    if manifest.get("framesSha256") != frames_sha:
        bad.append("framesSha256 differs from the frozen frames")
    seed = seed_of(frames_sha, phrase)
    if manifest.get("seed") != seed:
        bad.append("seed does not follow sha256(prefix | frames | phrase)")
    want = redraw(frames, plans, seed)
    for fs, groups in want.items():
        got = (manifest.get("frameSets") or {}).get(fs, {}).get("groups", {})
        if set(got) != set(groups):
            bad.append("%s: group set differs" % fs)
            continue
        for g, rows in groups.items():
            p = plans[fs]["groups"][g]
            if got[g].get("n1") != p["n1"] or got[g].get("n2") != p["n2"]:
                bad.append("%s/%s: n1/n2 differ from the frozen plan" % (fs, g))
            mr = [(r.get("rank"), r.get("stage"), r.get("sha256")) for r in got[g].get("sample", [])]
            if mr != rows:
                bad.append("%s/%s: drawn rows differ from the recomputed draw" % (fs, g))
    return bad


def evaluate(manifest, frame_set, stage, status, reasons_by_sha, frames, causes=None):
    """status: sha -> {"status": accepted|defect|undecided} (see file_status); frames: group -> [sha] of frame_set.
    Heard defects anywhere in ``status`` (any frame, any source, C/D included) are taken into account."""
    preview = manifest.get("mode") != "definitive"
    groups = manifest["frameSets"][frame_set]["groups"]

    def st(s):
        return (status.get(s) or {}).get("status", "undecided")

    carriers, member = {}, {}
    for g, shas in frames.items():
        for s in shas:
            member.setdefault(s, set()).add(g)
            for c in cause_codes(reasons_by_sha.get(s, [])):
                carriers.setdefault(c, set()).add(g)
    escalate = {}
    for s in sorted(x for x in status if st(x) == "defect"):
        for g in sorted(member.get(s, ())):
            escalate.setdefault(g, set()).add("defect heard on a frame file (%s)" % s[:12])
        for c in (causes or {}).get(s) or cause_codes(reasons_by_sha.get(s, [])):
            for g in sorted(carriers.get(c, ())):
                escalate.setdefault(g, set()).add("%s via %s" % (c, s[:12]))
    res = {}
    for g in sorted(groups):
        rows = sorted((r for r in groups[g]["sample"] if r["stage"] <= stage), key=lambda r: r["rank"])
        drawn = {r["sha256"] for r in rows}
        acc = [r["sha256"] for r in rows if st(r["sha256"]) == "accepted"]
        hd = [r["sha256"] for r in rows if st(r["sha256"]) == "defect"]
        und = [r["sha256"] for r in rows if st(r["sha256"]) == "undecided"]
        elsewhere = [s for s in frames.get(g, []) if st(s) == "defect" and s not in drawn]
        if hd or elsewhere or g in escalate:
            txt = "FAIL (c = 0): defect heard in the sample, elsewhere in the frame, or by a shared cause"
        elif und:
            txt = "NOT ACCEPTED: %d drawn file(s) undecided (counted as defects)" % len(und)
        else:
            txt = "WOULD PASS (preview draw: never an acceptance)" if preview else "PASS (c = 0, proposal plan)"
        res[g] = {"drawn": len(rows), "accepted": len(acc), "defectsHeardInSample": hd,
                  "defectsHeardElsewhereInFrame": elsewhere, "undecided": len(und),
                  "defectsCounted": len(hd) + len(elsewhere) + len(und), "status": txt}
    return {"frameSet": frame_set, "stage": stage, "drawKind": manifest.get("drawKind"), "preview": preview,
            "groups": res, "escalations": {g: sorted(v) for g, v in sorted(escalate.items())},
            "acceptedGroups": sorted(g for g, v in res.items() if v["status"].startswith("PASS")),
            "notice": "A sample never proves every recording correct. Accepted-by-sampling is a group state, never an "
                      "individual approval, never production approval. Preview draws never count."}
