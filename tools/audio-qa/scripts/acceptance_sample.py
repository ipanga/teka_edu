#!/usr/bin/env python3
"""Phase 08.3 acceptance-sampling PROPOSAL: freeze the sampling frames, then draw (two separate steps). Version 2.

v2 (independent review #2, MINOR-3 / NOTE 2 / NOTE 3): the seed is no longer derivable from the frames alone. A
DEFINITIVE draw needs a value fixed AFTER the freeze: the owner phrase typed when the owner approves the plan;
seed = sha256("teka-p083-acceptance/2|" + framesSha256 + "|" + ownerPhrase). Without the phrase the script refuses a
definitive draw, and it never overwrites an existing definitive draw (no re-roll). A PREVIEW draw uses the public
phrase « apercu-non-definitif »; it lets the page work now and is labelled PREVIEW everywhere: it is NOT the sample.
The freeze records the voice / lexicon / rules / policy / adapter versions; the draw checks populationSha256.
v1 (freeze.json, seed derived from the frames only) is superseded and kept for the record.


    # 1. freeze: frames (unique sha256 per A/B group) + plan + versions, written BEFORE any draw
    python3 tools/audio-qa/scripts/acceptance_sample.py freeze --population <EV>/phase083/review/population \
        --out <EV>/phase083/review/sampling-v3 --record docs/v2-phase08.3/sampling/freeze-v3.json
    git add docs/v2-phase08.3/sampling/freeze-v3.json && git commit …       # frames on record before any draw
    # 2. draw: refuses unless the freeze record is committed unchanged in HEAD and the frames still hash the same
    python3 tools/audio-qa/scripts/acceptance_sample.py draw --record docs/v2-phase08.3/sampling/freeze-v3.json \
        --out <EV>/phase083/review/sampling-v3 --mode preview
    # 3. (recommended) the owner pre-registers the phrase hash; the script commits it (registry file only)
    python3 tools/audio-qa/scripts/acceptance_sample.py preregister --record … --preregister-phrase-sha <sha256 hex>
    # 4. definitive draw: commits its registry entry (registry file only) BEFORE writing the manifest (review #5 R5-1)
    python3 tools/audio-qa/scripts/acceptance_sample.py draw --record … --out … --mode definitive --owner-phrase "<phrase>"

STATUS: PROPOSAL, NOT APPROVED. Nothing here accepts any recording. The plan applies only after the technical checks and
the calibration, and only if the owner and a qualified French reviewer approve it. A sample never proves that every
recording is correct; it bounds a group's defect rate with a stated confidence.

Frames: for each sampling group of categories A and B (``risk.group_of``), the distinct sha256 of the items of the
Sept–Jan population that (a) are not superseded and (b) carry no owner decision on those exact bytes. Owner-decided files
are listed apart (never counted as sample draws: they were chosen because they were flagged, not at random). A second
frame set restricts the same groups to the initial-pilot window (lessons dated 2026-09-01 … 2026-09-11).

Draw: each frame is ordered by sha256(seed | frame | group | sha256) ascending. The first n1 files are the per-group
plan (hypergeometric, c = 0, p0, alpha per group); the first n2 >= n1 files are the simultaneous plan (Šidák-adjusted
alpha over the k groups of the frame set). A prefix of a uniformly random order is a simple random sample, so both
plans come from one ordering and stage 2 only extends stage 1. The seed combines the frame-set digest with a value fixed
after the freeze (the owner phrase), so nobody can choose or re-roll it after seeing the files (see v2 note above).
"""
import argparse
import hashlib
import json
import subprocess
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
REGISTRY = ROOT / "docs" / "v2-phase08.3" / "sampling" / "definitive-draws.json"
EV_LESSONS = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/readiness/lessons-318.json")
sys.path.insert(0, str(ROOT / "tools" / "audio-qa"))
from teka_audio_qa import sample_eval as SE  # noqa: E402
from teka_audio_qa import draw_registry as DR  # noqa: E402
from teka_audio_qa import acceptance as A, risk  # noqa: E402

PLAN = {"p0": 0.05, "alpha": 0.05, "c": 0, "familyAlpha": 0.05, "multiplicity": "sidak"}
PILOT_WINDOW = ("2026-09-01", "2026-09-11")
PREVIEW_PHRASE = "apercu-non-definitif"
SEED_PREFIX = "teka-p083-acceptance/2|"
CONFIGS = ["voice-profiles.json", "lexicon.json", "pronunciation-rules.json", "plus-policy.json",
           "liaison-forbidden-scope.json", "liaison-optional-made-scope.json", "pauses.json", "prosody-presets.json",
           "real-sounds.json", "plus-owner-statements.json"]


def versions_record():
    """Voice / lexicon / rules / policy / adapter identities at freeze time (NOTE 3). Any change voids the frame."""
    cfg = ROOT / "tools" / "audio-prep" / "config"
    out = {"configs": {}}
    for n in CONFIGS:
        p = cfg / n
        if p.is_file():
            b = p.read_bytes()
            try:
                j = json.loads(b)
                ver = j.get("version") or j.get("schema") if isinstance(j, dict) else None
            except Exception:
                ver = None
            out["configs"][n] = {"sha256": h(b), "version": ver}
    git = lambda *a: subprocess.run(["git", "-C", str(ROOT)] + list(a), capture_output=True, text=True).stdout.strip()
    out["repoHead"] = git("rev-parse", "HEAD")
    out["adapterTree"] = {"path": "tools/audio-prep/teka_audio", "gitTree": git("rev-parse", "HEAD:tools/audio-prep/teka_audio")}
    out["qaTree"] = {"path": "tools/audio-qa/teka_audio_qa", "gitTree": git("rev-parse", "HEAD:tools/audio-qa/teka_audio_qa")}
    v = {}
    for les in json.load(open(EV_LESSONS, encoding="utf-8"))["lessons"]:
        for m in les["media"]:
            if m["kind"] == "audio":
                b = m.get("classBasis", "")
                key = "piper.fr_FR-siwis-medium.hifi92-ft.cf910fb" if "piper.fr_FR-siwis-medium.hifi92-ft.cf910fb" in b else b[:60]
                v[key] = v.get(key, 0) + 1
    out["voiceOfPopulation"] = v
    out["note"] = ("configs / adapter = this branch at freeze time; the population files were rendered earlier by the "
                   "versions recorded in their own evidence. A frame is void if the files, the voice or these versions change.")
    return out
STATUS = "PROPOSAL — NOT APPROVED (owner + qualified French reviewer approval required; nothing is accepted by this file)"


def canon(o):
    return json.dumps(o, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def h(b):
    return hashlib.sha256(b).hexdigest()


def group_rank():
    order = [g for g, _, _ in risk.B_GROUPS] + [g for g, _, _ in risk.A_GROUPS]
    return {g: i for i, g in enumerate(order)}


def build_frames(items, window=None):
    rank = group_rank()
    best, decided = {}, {}
    for it in items:
        if it["category"] not in ("A", "B") or it.get("supersededBy"):
            continue
        if window and not (window[0] <= it["date"] <= window[1]):
            continue
        if it.get("ownerCurrent"):
            decided[it["sha256"]] = {"group": it["group"], "decision": it["ownerCurrent"]}
            continue
        g = it["group"]
        if it["sha256"] not in best or rank[g] < rank[best[it["sha256"]]]:
            best[it["sha256"]] = g
    for s in decided:                          # bytes decided anywhere are decided everywhere
        best.pop(s, None)
    groups = defaultdict(list)
    for s, g in best.items():
        groups[g].append(s)
    return {g: sorted(v) for g, v in sorted(groups.items())}, dict(sorted(decided.items()))


def plan_sizes(frames, plan):
    k = len([g for g in frames if frames[g]])
    a_sim = A.sidak_alpha(plan["familyAlpha"], k) if plan["multiplicity"] == "sidak" else A.bonferroni_alpha(plan["familyAlpha"], k)
    out = {}
    for g, shas in frames.items():
        N = len(shas)
        n1 = A.hypergeometric_n(N, plan["p0"], plan["alpha"], plan["c"])
        n2 = max(n1, A.hypergeometric_n(N, plan["p0"], a_sim, plan["c"]))
        out[g] = {"N": N, "n1": n1, "n2": n2, "D0": A.defects_exceeding(N, plan["p0"])}
    return out, k, a_sim


def freeze(a):
    pop = Path(a.population)
    sums = dict(reversed(l.split("  ", 1)) for l in (pop / "SHA256SUMS").read_text().splitlines() if l.strip())
    pbytes = (pop / "population.jsonl").read_bytes()
    if h(pbytes) != sums["population.jsonl"]:
        raise SystemExit("REFUSED: population.jsonl differs from its SHA256SUMS")
    items = [json.loads(l) for l in pbytes.decode().splitlines()]
    frames = {"sept-jan": build_frames(items), "pilot-0901-0911": build_frames(items, PILOT_WINDOW)}
    body = {"schema": "teka-p083-acceptance-frames/2", "status": STATUS, "classifier": risk.VERSION,
            "populationSha256": h(pbytes), "pilotWindow": PILOT_WINDOW,
            "frameSets": {k: {"groups": v[0], "ownerDecidedExcluded": v[1]} for k, v in frames.items()}}
    fbytes = canon(body)
    fsha = h(fbytes)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "frames.json").write_bytes(fbytes)
    plans = {}
    for k, (fr, _) in frames.items():
        sizes, kk, a_sim = plan_sizes(fr, PLAN)
        plans[k] = {"groups": sizes, "k": kk, "perGroupAlpha": PLAN["alpha"], "simultaneousPerGroupAlpha": a_sim,
                    "n1Total": sum(v["n1"] for v in sizes.values()), "n2Total": sum(v["n2"] for v in sizes.values()),
                    "frameTotal": sum(v["N"] for v in sizes.values())}
    inputs = json.load(open(pop / "inputs.json", encoding="utf-8"))
    lp = Path(inputs["ledger"])
    led = json.load(open(lp, encoding="utf-8"))
    rec = {"schema": "teka-p083-acceptance-freeze/3", "status": STATUS,
           "supersedes": {"record": "docs/v2-phase08.3/sampling/freeze-v2.json (v2 rev 1)",
                          "reason": "independent review #4 MINOR-1 (coordinator decision): classifier 1.3.0 sends the "
                                    "« plus » all-PASS files (B-PLUS) to full listening; the ledger rule now matches the "
                                    "ledger import ids recorded here; registry keyed on frame content (MINOR-5)"},
           "ledgerAtFreeze": {"path": str(lp), "sha256": h(lp.read_bytes()), "schema": led.get("schema"),
                              "imports": [i.get("id") for i in led.get("imports", [])],
                              "exportsAtFreeze": inputs.get("exports", [])},
           "framesContentDigest": SE.frames_content_digest(body),
           "frozenAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           "classifier": risk.VERSION, "populationSha256": h(pbytes), "framesFile": str(out / "frames.json"),
           "framesSha256": fsha,
           "seedDerivation": 'sha256("teka-p083-acceptance/2|" + framesSha256 + "|" + ownerPhrase)  (seed prefix unchanged since v2)',
           "ownerPhrase": "NOT YET GIVEN: typed by the owner when approving the plan, after this freeze; a definitive draw is refused without it",
           "previewPhrase": PREVIEW_PHRASE,
           "versions": versions_record(),
           "ordering": "ascending sha256(seed + '|' + frameSet + '|' + group + '|' + sha256)",
           "plan": PLAN, "plans": plans,
           "rules": ["population and frames frozen before any draw; the definitive seed needs the owner phrase given after the freeze",
                     "a PREVIEW draw (public phrase) is never the sample and never counts for acceptance",
                     "no file is excluded from a frame because it is difficult; owner-decided bytes are listed apart",
                     "every sampled file is listened in full by a qualified francophone; failures and « unsure » kept",
                     "c = 0: any defect stops acceptance of the group; a systematic defect escalates the whole group and "
                     "every group sharing its cause to full listening / regeneration",
                     "any change of voice, lexicon, rules, policy, adapter or file bytes voids the frame: re-freeze",
                     "accepted-by-sampling is a group state, never an individual listening approval, never production"]}
    rp = Path(a.record)
    rp.parent.mkdir(parents=True, exist_ok=True)
    rp.write_text(json.dumps(rec, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("frozen: frames %s %s sept-jan n1=%d n2=%d frame=%d; pilot n1=%d n2=%d frame=%d" % (
        fsha[:16], "(seed needs the owner phrase)", plans["sept-jan"]["n1Total"], plans["sept-jan"]["n2Total"], plans["sept-jan"]["frameTotal"],
        plans["pilot-0901-0911"]["n1Total"], plans["pilot-0901-0911"]["n2Total"], plans["pilot-0901-0911"]["frameTotal"]))


def committed(path):
    p = Path(path).resolve()
    repo = subprocess.run(["git", "-C", str(p.parent), "rev-parse", "--show-toplevel"], capture_output=True, text=True).stdout.strip()
    if not repo:
        return False, "not in a git repository"
    rel = str(p.relative_to(repo))
    if subprocess.run(["git", "-C", repo, "ls-files", "--error-unmatch", rel], capture_output=True).returncode:
        return False, "freeze record not tracked by git"
    if subprocess.run(["git", "-C", repo, "diff", "--quiet", "HEAD", "--", rel]).returncode:
        return False, "freeze record differs from HEAD"
    commit = subprocess.run(["git", "-C", repo, "log", "-1", "--format=%H %cI", "--", rel], capture_output=True, text=True).stdout.strip()
    return True, commit


def repo_rel(p):
    """Review #5 item 6: repo paths are stored repo-relative (portable across worktrees)."""
    try:
        return str(Path(p).resolve().relative_to(ROOT.resolve()))
    except ValueError:
        raise SystemExit("REFUSED: %s is not inside this repository (%s)" % (p, ROOT))


def preregister(a):
    rec = json.load(open(a.record, encoding="utf-8"))
    if rec.get("schema") != "teka-p083-acceptance-freeze/3":
        raise SystemExit("REFUSED: freeze record is not v3")
    ok, info = committed(a.record)
    if not ok:
        raise SystemExit("REFUSED: " + info)
    hx = (a.preregister_phrase_sha or "").strip().lower()
    if len(hx) != 64 or any(c not in "0123456789abcdef" for c in hx) or hx == h(PREVIEW_PHRASE.encode()):
        raise SystemExit("REFUSED: --preregister-phrase-sha must be the 64-hex sha256 of the owner phrase (not the preview phrase)")
    dg = rec["framesContentDigest"]
    if DR.preregistered(ROOT, dg):
        raise SystemExit("REFUSED: a phrase is already pre-registered for this frame content (history included)")
    why = DR.draw_blocks(ROOT, dg)
    if why:
        raise SystemExit("REFUSED: " + why)
    c = DR.commit_entry(ROOT, "preregistrations", {
        "preregKey": "prereg:" + dg, "framesContentDigest": dg, "phraseSha256": hx,
        "freezeRecord": repo_rel(a.record), "freezeCommit": info, "registeredAt": DR.now()},
        "p083 sampling: pre-register the owner phrase sha256 for frame content " + dg[:16])
    print("phrase sha256 pre-registered and committed (%s); the definitive draw must use a phrase hashing to it" % c[:12])


def order_key(seed, fs, g, sha):
    return h(("%s|%s|%s|%s" % (seed, fs, g, sha)).encode())


def load_frames_pop(rec):
    """frames.json and population.jsonl as frozen; a missing or changed file is REFUSED cleanly (review #7 m2)."""
    fp = Path(rec["framesFile"])
    popf = fp.parent.parent / "population" / "population.jsonl"
    if not fp.is_file() or not popf.is_file():
        raise SystemExit("REFUSED: frozen frames or population file missing (%s)" % fp)
    fbytes = fp.read_bytes()
    if h(fbytes) != rec["framesSha256"]:
        raise SystemExit("REFUSED: frames.json changed since the freeze")
    if h(popf.read_bytes()) != rec["populationSha256"]:
        raise SystemExit("REFUSED: population.jsonl changed since the freeze (populationSha256)")
    pop = {}
    for line in open(popf, encoding="utf-8"):
        it = json.loads(line)
        pop.setdefault(it["sha256"], []).append(it)
    return fbytes, json.loads(fbytes), pop


def rebuild_manifest(a):
    """Review #7 N-f: if the draw stopped after committing its registry entry but before writing the manifest,
    regenerate the manifest from the committed entry (seed, freeze commit, date). The phrase must hash to the entry's
    phraseSha256 and give its seed; the rebuilt bytes must hash to manifestSha256; otherwise nothing is written."""
    rec = json.load(open(a.record, encoding="utf-8"))
    dg = rec["framesContentDigest"]
    why = DR.clean_state(ROOT)
    if why:
        raise SystemExit("REFUSED: " + why)
    es = [e for e in DR.load(ROOT)["draws"] if e.get("drawKey") == "drawn:" + dg]
    if len(es) != 1:
        raise SystemExit("REFUSED: %d committed draw entries for this frame content (exactly 1 required)" % len(es))
    e = es[0]
    phrase = (a.owner_phrase or "").strip()
    if h(phrase.encode()) != e.get("phraseSha256"):
        raise SystemExit("REFUSED: the phrase does not hash to the entry's phraseSha256")
    seed = h((SEED_PREFIX + rec["framesSha256"] + "|" + phrase).encode())
    if seed != e.get("seed") or rec["framesSha256"] != e.get("framesSha256"):
        raise SystemExit("REFUSED: seed or frames sha256 differ from the registry entry")
    _, frames, pop = load_frames_pop(rec)
    b = json.dumps(build_manifest(a.record, rec, "definitive", phrase, e["seed"], e["freezeCommit"], e["drawnAt"], frames, pop),
                   ensure_ascii=False, indent=1).encode()
    if h(b) != e.get("manifestSha256"):
        raise SystemExit("REFUSED: rebuilt manifest sha256 %s differs from the registry entry" % h(b)[:16])
    target = Path(a.out) / "sample-definitive.json"
    if target.exists() and target.read_bytes() != b:
        raise SystemExit("REFUSED: a different sample-definitive.json exists: " + str(target))
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(b)
    print("rebuilt %s (sha256 %s, matches the registry entry)" % (target, h(b)))


def build_manifest(a_record, rec, mode, phrase, seed, freeze_commit, drawn_at, frames, pop):
    """Deterministic: the same inputs give the same bytes (used by draw and rebuild-manifest, review #7 N-f)."""
    kind = "DEFINITIVE" if mode == "definitive" else "PREVIEW — NOT THE SAMPLE (public phrase; never counts for acceptance)"
    out = {"schema": "teka-p083-acceptance-sample/2", "drawKind": kind, "mode": mode, "status": STATUS,
           "freezeRecord": repo_rel(a_record), "phrase": phrase,
           "freezeCommit": freeze_commit, "framesSha256": rec["framesSha256"],
           "seed": seed, "populationSha256": rec["populationSha256"], "plan": rec["plan"], "drawnAt": drawn_at,
           "frameSets": {}}
    for fs, body in frames["frameSets"].items():
        plans = rec["plans"][fs]
        gs = {}
        for g, shas in body["groups"].items():
            p = plans["groups"][g]
            ordered = sorted(shas, key=lambda s: order_key(seed, fs, g, s))[:p["n2"]]
            rows = []
            for i, s in enumerate(ordered, 1):
                its = pop[s]
                rows.append({"rank": i, "stage": 1 if i <= p["n1"] else 2, "sha256": s,
                             "keys": sorted(x["key"] for x in its), "grade": sorted({x["grade"] for x in its}),
                             "month": sorted({x["month"] for x in its})})
            n1, n2, N = p["n1"], p["n2"], p["N"]
            gs[g] = {"label": risk.GROUP_LABEL.get(g, g), "N": N, "n1": n1, "n2": n2, "D0": p["D0"],
                     "census": n2 >= N,
                     "ifZeroDefectsStage1": {"hypergeometricUpperDefects": A.hypergeometric_upper(0, n1, N, rec["plan"]["alpha"])[0],
                                             "clopperPearsonUpper": round(A.clopper_pearson_upper(0, n1, rec["plan"]["alpha"]), 4)},
                     "ifZeroDefectsStage2": {"hypergeometricUpperDefects": A.hypergeometric_upper(0, n2, N, plans["simultaneousPerGroupAlpha"])[0],
                                             "alpha": plans["simultaneousPerGroupAlpha"]},
                     "sample": rows}
        out["frameSets"][fs] = {"k": plans["k"], "n1Total": plans["n1Total"], "n2Total": plans["n2Total"],
                                "frameTotal": plans["frameTotal"], "perGroupAlpha": plans["perGroupAlpha"],
                                "simultaneousPerGroupAlpha": plans["simultaneousPerGroupAlpha"], "groups": gs}
    return out


def draw(a):
    rec = json.load(open(a.record, encoding="utf-8"))
    if rec.get("schema") != "teka-p083-acceptance-freeze/3":
        raise SystemExit("REFUSED: freeze record is not v3 (v1 and v2 are superseded)")
    if a.mode == "definitive":
        if not a.owner_phrase or len(a.owner_phrase.strip()) < 8 or a.owner_phrase.strip() == PREVIEW_PHRASE:
            raise SystemExit("REFUSED: a definitive draw needs the owner phrase (>= 8 characters, not the preview phrase)")
        phrase = a.owner_phrase.strip()
        target = Path(a.out) / "sample-definitive.json"
        if a.allow_uncommitted:
            raise SystemExit("REFUSED: --allow-uncommitted is for preview/test draws only, never a definitive draw")
        if target.exists():
            raise SystemExit("REFUSED: a definitive draw already exists (no re-roll): " + str(target))
        why = DR.draw_blocks(ROOT, rec["framesContentDigest"])
        if why:
            raise SystemExit("REFUSED: " + why)
        pre = DR.preregistered(ROOT, rec["framesContentDigest"])
        if pre and h(phrase.encode()) != pre:
            raise SystemExit("REFUSED: the phrase does not hash to the pre-registered phrase sha256")
    else:
        phrase = PREVIEW_PHRASE
        target = Path(a.out) / "sample-preview.json"
    ok, info = committed(a.record)
    if not ok and not a.allow_uncommitted:
        raise SystemExit("REFUSED: " + info + " (commit the freeze record before drawing)")
    seed = h((SEED_PREFIX + rec["framesSha256"] + "|" + phrase).encode())
    fbytes, frames, pop = load_frames_pop(rec)
    out = build_manifest(a.record, rec, a.mode, phrase, seed, info if ok else "UNCOMMITTED (test run only)",
                         datetime.now(timezone.utc).isoformat(timespec="seconds"), frames, pop)
    o = Path(a.out)
    o.mkdir(parents=True, exist_ok=True)
    b = json.dumps(out, ensure_ascii=False, indent=1).encode()
    if a.mode == "definitive":
        # review #5 MINOR-R5-1: the registry entry is COMMITTED (registry file only) before the manifest is written
        dg = rec["framesContentDigest"]
        c = DR.commit_entry(ROOT, "draws", {
            "drawKey": "drawn:" + dg, "framesContentDigest": dg, "framesSha256": rec["framesSha256"],
            "freezeRecord": repo_rel(a.record), "freezeCommit": info, "seed": seed, "phraseSha256": h(phrase.encode()),
            "phrasePreregistered": bool(pre), "manifest": str(target.resolve()), "manifestSha256": h(b),
            "drawnAt": out["drawnAt"]}, "p083 sampling: definitive draw for frame content " + dg[:16])
        print("definitive draw committed in %s (%s)" % (DR.REL, c[:12]))
        # review #7 M1: the owner records this anchor OUTSIDE the repository before anyone listens
        print("ANCRE DE TIRAGE (à noter hors du dépôt, sur papier ou dans le commentaire d'approbation) : "
              "%s:%s  phrase-sha256 %s" % (c, h(b), h(phrase.encode())))
    target.write_bytes(b)
    sums = o / "SHA256SUMS"
    lines = [l for l in (sums.read_text().splitlines() if sums.exists() else []) if not l.endswith((" frames.json", " " + target.name))]
    lines += ["%s  frames.json" % h(fbytes), "%s  %s" % (h(b), target.name)]
    sums.write_text("\n".join(sorted(set(lines))) + "\n", encoding="utf-8")
    for fs, v in out["frameSets"].items():
        print("%s: k=%d stage1 %d, stage2 %d of %d frame files" % (fs, v["k"], v["n1Total"], v["n2Total"], v["frameTotal"]))


def main(argv=None):
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest="cmd", required=True)
    f = sp.add_parser("freeze")
    f.add_argument("--population", required=True)
    f.add_argument("--out", required=True)
    f.add_argument("--record", required=True)
    d = sp.add_parser("draw")
    d.add_argument("--record", required=True)
    d.add_argument("--out", required=True)
    d.add_argument("--allow-uncommitted", action="store_true", help="tests only; the manifest is then marked UNCOMMITTED")
    d.add_argument("--mode", choices=["preview", "definitive"], required=True)
    d.add_argument("--owner-phrase", help="definitive draw only: the phrase the owner typed when approving the plan")
    rb = sp.add_parser("rebuild-manifest")
    rb.add_argument("--record", required=True)
    rb.add_argument("--out", required=True)
    rb.add_argument("--owner-phrase", required=True)
    r = sp.add_parser("preregister")
    r.add_argument("--record", required=True)
    r.add_argument("--preregister-phrase-sha", required=True, help="sha256 hex of the owner phrase, committed before the draw")
    a = ap.parse_args(argv)
    {"freeze": freeze, "draw": draw, "preregister": preregister, "rebuild-manifest": rebuild_manifest}[a.cmd](a)


if __name__ == "__main__":
    sys.exit(main())
