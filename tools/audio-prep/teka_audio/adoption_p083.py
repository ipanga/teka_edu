"""Phase 08.3 (speech): can an owner-accepted 08.2 comparison TEST render become a production version, byte-identical?

    run-module.sh <OUT> teka_audio.adoption_p083 compare --shas <file: one sha256 per line>      (container: planner)

The owner accepted test renders of the 08.2 « comparaison » page (challenge set, notForProduction). An acceptance holds
for those exact bytes only, so the only legitimate way to use it is to adopt the bytes UNCHANGED (never re-encoded)
as a new version of the media, and only when every production condition holds:

  C1 text        the render's text equals the current item text (Phase 08 batch) AND the current lesson text
  C2 request     the render's requested phonemes (every speech segment, whole string) equal the current policy
                 p082.3 planner output for that text (default planner, same markup source as the regeneration path);
                 the pause / lead / tail structure of the recorded plan is equal too
  C3 voice       voice, model sha256, config sha256 and grade settings (length, noise, noise-w) equal the production
                 profile (siwis-07b-poc)
  C4 master      WAV PCM 16-bit mono at the voice rate, loudness at the profile target (±0.5 LU), true peak under the
                 profile ceiling, no clipped sample (measured on the bytes)
  C5 QA          the existing technical TEKA Audio QA decision, unchanged (pinned verifier aeb82d9 on its cached
                 evidence for these bytes), is not AUTO_FAIL and has no critical finding (host step, adoption_p083_host)

The regeneration-only planner option PLUS-ANTIHISS-REGEN (plyː for every [ply]) is reported as a second comparison; it
is not the pronunciation policy (it is off by default) and does not decide C2. The seed is not a condition (it is a
deterministic function of the plan, which carries the render id): it is recorded.
This step only compares; it writes compare.json. It never writes audio and never allocates a version.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import wave
import io

MARKS_IGNORED = ()


def lesson_texts(content):
    """mediaId -> [{file, role, text, version}] for every <role>Audio/<role>Fr pair under content/v2 (all folders)."""
    out = {}

    def walk(x, f):
        if isinstance(x, dict):
            for k, v in x.items():
                if k.endswith("Audio") and isinstance(v, dict) and "mediaId" in v and (k[:-5] + "Fr") in x:
                    out.setdefault(v["mediaId"], []).append({"file": f, "role": k[:-5], "text": x[k[:-5] + "Fr"],
                                                             "version": v.get("version")})
            for v in x.values():
                walk(v, f)
        elif isinstance(x, list):
            for v in x:
                walk(v, f)
    for p in sorted(Path(content).rglob("*.json")):
        try:
            walk(json.loads(p.read_text(encoding="utf-8")), str(p.relative_to(content)))
        except ValueError:
            continue
    return out


def seg_view(plan):
    return [{k: s.get(k) for k in ("type", "phonemes", "ms", "soundId")} for s in plan["segments"]]


def word_diffs(a, b):
    """Per speech segment, words whose final phonemes differ (a = render plan, b = policy plan)."""
    out = []
    sa = [s for s in a["segments"] if s["type"] == "speech"]
    sb = [s for s in b["segments"] if s["type"] == "speech"]
    for i, (x, y) in enumerate(zip(sa, sb)):
        wx = {w.get("offset"): w for w in x["words"]}
        for w in y["words"]:
            v = wx.get(w.get("offset"))
            if v is None or v["final"] != w["final"]:
                out.append({"segment": i, "word": w["display"], "offset": w.get("offset"),
                            "render": v["final"] if v else None, "policy": w["final"], "policyRule": w.get("rule")})
    if len(sa) != len(sb):
        out.append({"segmentCount": [len(sa), len(sb)]})
    return out


def wav_format(data):
    with wave.open(io.BytesIO(data)) as w:
        return {"channels": w.getnchannels(), "sampleWidthBytes": w.getsampwidth(), "rate": w.getframerate(),
                "frames": w.getnframes(), "compression": w.getcomptype()}


def compare(shas, out, ev="/ev", content="/content/v2"):
    from .audio import metrics, read_wav_bytes
    from .lingref.corpus import markup_overrides
    from .markup import auto_markup, strip, versions
    from .plan import Planner
    from .profiles import load_profile, make_provider
    ev, out = Path(ev), Path(out)
    ch = json.loads((ev / "phase082/challenge/challenge-manifest.json").read_text(encoding="utf-8"))
    renders = {r["sha256"]: r for r in ch["renders"]}
    items = {x["id"]: x for x in json.loads((ev / "phase08/audioqa/batch/results.json").read_text(encoding="utf-8"))["items"]}
    prof = load_profile("siwis-07b-poc")
    prov = make_provider(prof)
    pol = Planner(prov)
    regen = Planner(prov, antihiss_ply=True)
    over, _set07d, _c = markup_overrides(content, ev)
    lessons = lesson_texts(content)
    rows = []
    for sha in shas:
        r = renders.get(sha)
        row = {"sha256": sha, "conditions": {}, "notes": []}
        if r is None:
            row["conditions"]["C0 provenance"] = {"ok": False, "why": "sha256 not in the challenge manifest"}
            rows.append(row)
            continue
        data = (ev / "phase082/challenge" / r["file"]).read_bytes()
        row.update({"renderId": r["renderId"], "textId": r["textId"], "grade": r["grade"], "text": r["text"],
                    "markup": r["markup"], "forcedForm": r["forcedForm"], "seed": r["seed"],
                    "settings": r["settings"], "planSha256": r["planSha256"], "split": r["split"],
                    "bytesSha256Verified": sha256(data).hexdigest() == sha})
        mid = r["textId"].split("@")[0]
        it = items.get(r["textId"])
        les = lessons.get(mid, [])
        row["currentItem"] = {"id": r["textId"], "inBatch": bool(it), "batchText": it["text"] if it else None,
                              "role": it["role"] if it else None, "lessons": it.get("lessons") if it else None,
                              "originalSha256": it["sha256"] if it else None, "lessonRefs": les}
        c1 = bool(it) and it["text"] == r["text"] and bool(les) and all(x["text"] == r["text"] for x in les)
        row["conditions"]["C1 text"] = {"ok": c1, "why": None if c1 else "text differs from the batch item or the "
                                        "lesson text (or the media is not referenced by a lesson)"}
        # C2: rebuild the recorded render plan with the current code and check it reproduces the recorded request
        rp = pol.build_markup(r["renderId"], r["markup"], r["grade"], None)
        rec_ph = [s["phonemes"] for s in r["segments"]]
        rp_ph = [s["phonemes"] for s in rp["segments"] if s["type"] == "speech"]
        mk = over.get(mid, (None,))[0]
        if mk is None or strip(mk) != r["text"]:
            mk = auto_markup(r["text"])
        pp = pol.build_markup(r["textId"], mk, r["grade"], {"mediaRef": r["textId"]})
        gp = regen.build_markup(r["textId"], mk, r["grade"], {"mediaRef": r["textId"]})
        reproduced = rp_ph == rec_ph
        eq_pol = reproduced and seg_view(rp) == seg_view(pp) and (rp["lead_ms"], rp["tail_ms"]) == (pp["lead_ms"], pp["tail_ms"])
        eq_regen = reproduced and seg_view(rp) == seg_view(gp)
        row["request"] = {"recorded": rec_ph, "rebuiltWithCurrentCodeEqualsRecorded": reproduced,
                          "policyP0823": [s["phonemes"] for s in pp["segments"] if s["type"] == "speech"],
                          "policyMarkupSource": "override" if over.get(mid) and strip(over[mid][0]) == r["text"] else "auto",
                          "pausesRender": [s.get("ms") for s in rp["segments"] if s["type"] == "pause"],
                          "pausesPolicy": [s.get("ms") for s in pp["segments"] if s["type"] == "pause"],
                          "diffVsPolicy": word_diffs(rp, pp), "equalsPolicy": eq_pol,
                          "regenAntihiss": [s["phonemes"] for s in gp["segments"] if s["type"] == "speech"],
                          "diffVsRegenAntihiss": word_diffs(rp, gp), "equalsRegenAntihiss": eq_regen,
                          "renderRulesVersion": ch["pronunciation"]["rulesVersion"], "policyVersions": versions()}
        row["conditions"]["C2 request"] = {"ok": eq_pol, "why": None if eq_pol else (
            "recorded request not reproduced by the current code" if not reproduced else
            "requested phonemes differ from the p082.3 policy output: %s" % json.dumps(row["request"]["diffVsPolicy"],
                                                                                       ensure_ascii=False))}
        # C3 voice
        eng = ch["engine"]
        want = {"lengthScale": prof["lengthScale"][r["grade"]], "noiseScale": prof["noiseScale"],
                "noiseWScale": prof["noiseWScale"]}
        c3 = (ch["voice"] == prof["voice"] and eng["modelSha256"] == prof["modelSha256"] and
              eng["configSha256"] == prof["configSha256"] and r["settings"] == want)
        row["conditions"]["C3 voice"] = {"ok": c3, "render": {"voice": ch["voice"], "model": eng["modelSha256"],
                                                              "config": eng["configSha256"], **r["settings"]},
                                         "production": {"voice": prof["voice"], "model": prof["modelSha256"],
                                                        "config": prof["configSha256"], **want}}
        # C4 master format / loudness, measured on the bytes
        fmt = wav_format(data)
        y16, rate = read_wav_bytes(data)
        m = metrics(y16, rate)
        lt = prof["loudness"]
        c4 = (fmt["channels"] == 1 and fmt["sampleWidthBytes"] == 2 and fmt["rate"] == prov.cfg.sample_rate and
              fmt["compression"] == "NONE" and abs(m["lufs"] - lt["targetLufs"]) <= 0.5 and
              m["truePeakDbtp"] <= lt["truePeakCeilingDbtp"] + 0.05 and m["clippedSamples"] == 0)
        row["conditions"]["C4 master"] = {"ok": c4, "format": fmt, "metrics": m, "spec": lt}
        rows.append(row)
    doc = {"schema": "teka-v2-p083-adoption-compare/1", "profile": "siwis-07b-poc", "versions": versions(),
           "challengeManifestRulesVersion": ch["pronunciation"]["rulesVersion"], "rows": rows}
    Path(out).mkdir(parents=True, exist_ok=True)
    (Path(out) / "compare.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return doc


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["compare"])
    ap.add_argument("--shas", required=True)
    ap.add_argument("--out", default="/out")
    a = ap.parse_args(argv)
    shas = [x.strip() for x in Path(a.shas).read_text().split() if x.strip()]
    d = compare(shas, a.out)
    ok = {k: sum(1 for r in d["rows"] if r["conditions"].get(k, {}).get("ok")) for k in
          ("C1 text", "C2 request", "C3 voice", "C4 master")}
    print("rows %d ok %s" % (len(d["rows"]), ok))


if __name__ == "__main__":
    main()
