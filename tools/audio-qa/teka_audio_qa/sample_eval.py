"""Deterministic evaluation of an acceptance-sampling draw against listening decisions (pure; stdlib only).

Rules (proposal of RISK-BASED-AUDIO-ACCEPTANCE.md §3f):
  * only the files DRAWN for a group (stage <= requested stage, in rank order) are evaluated; a decision on any other
    file never counts for the group;
  * c = 0: the group passes only if EVERY drawn file has an explicit « accepter » (or « correct ») decision;
  * a missing decision (null) or « incertain » counts as a defect; « refuser », « a_regenerer », « a_corriger » are
    defects;
  * escalation: a group with a defect goes entirely to full listening / regeneration, and so does every other group
    whose frame holds a file carrying a cause of that defect. Causes default to every rule reason (B.* and A.*
    routing reasons) of the defective file, i.e. conservative; a human may narrow them per file (``causes`` argument).
    An undecided file (null) blocks its own group but does not escalate others (no defect has been heard yet);
  * a PREVIEW draw is never an acceptance: the result is labelled « would pass (preview) » at best.
"""

ACCEPT = {"accepter", "correct"}
DEFECT_HEARD = {"refuser", "a_regenerer", "a_corriger", "incertain"}
NOT_CAUSES = {"A.auto_pass", "A.no_finding"}


def cause_codes(reasons):
    return sorted(r for r in reasons if r[:2] in ("A.", "B.") and r not in NOT_CAUSES)


def latest_decisions(exports):
    """sha256 -> (decision, updatedAt, listener, role) from 08.3 exports; the most recent updatedAt wins."""
    out = {}
    for e in exports:
        for f in e.get("files", []):
            if "sha256" not in f:
                continue
            key = f.get("updatedAt") or ""
            cur = out.get(f["sha256"])
            if f.get("decision") is None and cur is not None:
                continue
            if cur is None or key >= (cur[1] or ""):
                out[f["sha256"]] = (f.get("decision"), f.get("updatedAt"), e.get("listener"), e.get("role"))
    return out


def evaluate(manifest, frame_set, stage, decisions, reasons_by_sha, frames, causes=None):
    """manifest: sample manifest (schema teka-p083-acceptance-sample/2); decisions: sha -> decision string or None;
    reasons_by_sha: sha -> list of reason codes; frames: group -> list of sha256 (the frozen frame of that set);
    causes: optional sha -> list of cause codes (human-narrowed). Returns a deterministic dict."""
    preview = manifest.get("mode") != "definitive"
    groups = manifest["frameSets"][frame_set]["groups"]
    carriers = {}
    for g, shas in frames.items():
        for s in shas:
            for c in cause_codes(reasons_by_sha.get(s, [])):
                carriers.setdefault(c, set()).add(g)
    res, escalate = {}, {}
    for g in sorted(groups):
        rows = [r for r in groups[g]["sample"] if r["stage"] <= stage]
        rows.sort(key=lambda r: r["rank"])
        acc, heard, undecided = [], [], []
        for r in rows:
            d = decisions.get(r["sha256"])
            if d in ACCEPT:
                acc.append(r["sha256"])
            elif d in DEFECT_HEARD:
                heard.append({"sha256": r["sha256"], "decision": d})
            else:
                undecided.append(r["sha256"])
        n = len(rows)
        if heard:
            status = "FAIL (c = 0): defect heard"
        elif undecided:
            status = "NOT ACCEPTED: %d drawn file(s) undecided (counted as defects)" % len(undecided)
        else:
            status = "WOULD PASS (preview draw: never an acceptance)" if preview else "PASS (c = 0, proposal plan)"
        res[g] = {"drawn": n, "accepted": len(acc), "defectsHeard": heard, "undecided": len(undecided),
                  "defectsCounted": len(heard) + len(undecided), "status": status}
        for d in heard:
            cs = (causes or {}).get(d["sha256"]) or cause_codes(reasons_by_sha.get(d["sha256"], []))
            for c in cs:
                for g2 in sorted(carriers.get(c, set()) | {g}):
                    escalate.setdefault(g2, set()).add("%s via %s (%s)" % (c, d["sha256"][:12], g))
            escalate.setdefault(g, set()).add("defect in own sample (%s)" % d["sha256"][:12])
    return {"frameSet": frame_set, "stage": stage, "drawKind": manifest.get("drawKind"), "preview": preview,
            "groups": res, "escalations": {g: sorted(v) for g, v in sorted(escalate.items())},
            "acceptedGroups": sorted(g for g, v in res.items() if v["status"].startswith("PASS")),
            "notice": "A sample never proves every recording correct. Accepted-by-sampling is a group state, never an "
                      "individual approval, never production approval. Preview draws never count."}
