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
"""
import hashlib

ACCEPT = {"accepter", "correct"}
NOT_CAUSES = {"A.auto_pass", "A.no_finding"}
DEFAULT_QUALIFIED_ROLES = ("francophone",)
SEED_PREFIX = "teka-p083-acceptance/2|"
PREVIEW_PHRASE = "apercu-non-definitif"


def cause_codes(reasons):
    return sorted(r for r in reasons if r[:2] in ("A.", "B.") and r not in NOT_CAUSES)


def records_from_export(e, export_sha):
    """One record per (sha, listener, role, source). Imported decisions keep their own listener/role/source."""
    out = []
    for f in e.get("files", []):
        if "sha256" not in f:
            continue
        if f.get("decision") is not None:
            out.append({"sha256": f["sha256"], "decision": f["decision"], "listener": e.get("listener") or "",
                        "role": e.get("role") or "", "source": "export:" + export_sha, "at": f.get("updatedAt")})
        for imp in f.get("importedDecisions", []) or []:
            if imp.get("decision") is not None:
                out.append({"sha256": f["sha256"], "decision": imp["decision"], "listener": imp.get("listener") or "",
                            "role": imp.get("role") or "", "source": "imported:" + str(imp.get("source") or "?"),
                            "at": imp.get("at")})
    return out


def records_from_ledger(ledger):
    return [{"sha256": x["sha256"], "decision": x["decision"], "listener": "owner (ledger)", "role": "owner",
             "source": "ledger:" + str(x.get("import")), "at": x.get("updatedAt")}
            for x in ledger.get("decisions", []) if x.get("sha256") and x.get("decision") is not None]


def ledger_new_defects_only(records, reasons_by_sha):
    """Ledger non-accepts already known at the freeze were classified (they made the file C: reason C.owner:<decision>)
    and are not new defects; drop only those. Every other ledger record counts, dated or not (a non-accept on a frame
    file, or on a file not yet classified C by it, is a defect heard after the freeze)."""
    return [r for r in records
            if r["decision"] in ACCEPT or ("C.owner:" + str(r["decision"])) not in reasons_by_sha.get(r["sha256"], [])]


def adjudications_valid(adj, qualified_roles=DEFAULT_QUALIFIED_ROLES):
    """sha -> adjudicated decision, only from qualified reviewers; the others are returned as rejected."""
    ok, rejected = {}, []
    for a in (adj or {}).get("adjudications", []):
        if a.get("role") in qualified_roles and a.get("reviewer") and a.get("decision") and a.get("sha256"):
            if a["sha256"] in ok and ok[a["sha256"]] != a["decision"]:
                ok[a["sha256"]] = "conflicting-adjudications"
            else:
                ok.setdefault(a["sha256"], a["decision"])
        else:
            rejected.append(a)
    return ok, rejected


def file_status(records, adjudicated=None, qualified_roles=DEFAULT_QUALIFIED_ROLES, require_qualified_accept=False):
    """sha -> {"status": accepted|defect|undecided, "why": …, "records": n}. Independent of record order."""
    by = {}
    for r in records:
        by.setdefault(r["sha256"], []).append(r)
    out = {}
    for sha, rs in by.items():
        non = sorted({r["decision"] for r in rs if r["decision"] not in ACCEPT})
        acc = [r for r in rs if r["decision"] in ACCEPT]
        adj = (adjudicated or {}).get(sha)
        if adj is not None:
            out[sha] = {"status": "accepted" if adj in ACCEPT else "defect",
                        "why": "adjudicated by a qualified reviewer: %s" % adj, "records": len(rs)}
        elif non:
            out[sha] = {"status": "defect", "why": "non-accept by %d record(s): %s" % (
                sum(1 for r in rs if r["decision"] not in ACCEPT), ", ".join(non)), "records": len(rs)}
        elif acc and (not require_qualified_accept or any(r["role"] in qualified_roles for r in acc)):
            out[sha] = {"status": "accepted", "why": "accepted by %d record(s), no other decision" % len(acc),
                        "records": len(rs)}
        else:
            out[sha] = {"status": "undecided", "why": "no qualified acceptance" if acc else "no decision",
                        "records": len(rs)}
    for sha, d in (adjudicated or {}).items():
        if sha not in out:
            out[sha] = {"status": "accepted" if d in ACCEPT else "defect", "why": "adjudicated: %s" % d, "records": 0}
    return out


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
