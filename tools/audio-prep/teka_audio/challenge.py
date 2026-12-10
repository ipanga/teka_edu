"""« plus » CHALLENGE SET for the acoustic verifier (Phase 08.2). Container side; holds the heavy lock (host side).

    run-module.sh <OUT> teka_audio.challenge --inventory /ev/phase082/speech/plus-inventory/plus-inventory.jsonl

NOT FOR PRODUCTION. The same sentence is rendered with every « plus » occurrence FORCED to [ply], [plys] and [plyz]
(and [plyː], the pipeline's group-final [ply], where plus closes a group) through the normal planner + controlled
phoneme adapter: whole sentences, narration markup {ipa:…|plus} per occurrence (no splicing, no respelling), the
selected narrator voice (siwis-07b-poc), the grade's settings. Texts come from the corpus inventory (every context
class) plus a few constructed sentences for classes the corpus lacks (addition, plus ou moins, liaison).

Split by TEXT into dev / held-out (seed recorded; stratified by context class). Held-out texts must never be used for
tuning. The manifest records, per render and occurrence: text, markup, context class, forced (intended) form, the
policy form, the phoneme string and the exact phoneme IDs fed to the model, the id span of the occurrence and its time
span in the file (piper per-id sample counts, alignments exposed in memory). Requested phonemes are NOT proof of
realization: that is what the verifier must establish.
"""
import argparse
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path
import random

from . import plusctx as PC
from .audio import read_wav_bytes
from .markup import auto_markup, strip
from .phonctl import encode_ids, occurrence_id_spans
from .plan import Planner
from .profiles import load_profile, make_provider
from .render import render

SEED = 20261210
FORMS = {"ply": "ply", "plys": "plˈys", "plyz": "plyz", "plyː": "plyː", "plˌy": "plˌy"}
CONSTRUCTED = [
    ("C-ADD-1", "GS", "Deux plus trois, ça fait cinq."),
    ("C-ADD-2", "GS", "Un plus un égale deux."),
    ("C-ADD-3", "MS", "Quatre plus deux, ça fait six."),
    ("C-LIAISON-1", "GS", "Ce chemin est plus étroit que l’autre."),
    ("C-LIAISON-2", "MS", "Oka est plus attentif aujourd’hui."),
    ("C-LIAISON-3", "GS", "C’est le plus amusant des jeux."),
    ("C-OU-MOINS-1", "GS", "Les deux tas sont plus ou moins pareils."),
    ("C-MULTI-1", "GS", "Cinq, c’est plus que trois, et plus que quatre aussi."),
    ("C-FINAL-1", "PS", "Il en veut encore plus."),
    ("C-NEG-V-1", "MS", "Oka n’est plus à la maison."),
]
PER_CLASS = 4


def post_vowel_sibilant_ms(y, rate, t_ms):
    """Simple DSP measure (NOT the verifier): ms of 10-ms frames after the end of the vowel [y] of the occurrence,
    within 300 ms, whose energy is mostly above 3.5 kHz (share > 0.6) and not silent (> -45 dB re file peak).
    Same measure family as 07-B.1 plus-hiss.txt. Used only to flag a requested label as uncertain."""
    import numpy as np
    if t_ms is None:
        return None
    a = np.asarray(y, float)
    pk = np.max(np.abs(a)) + 1e-12
    start = int(t_ms * rate / 1000)
    n, ms = int(rate * 0.01), 0
    for k in range(30):
        seg = a[start + k * n: start + (k + 1) * n]
        if len(seg) < n:
            break
        if 20 * np.log10(np.sqrt(np.mean(seg ** 2)) / pk + 1e-12) < -45:
            continue
        sp = np.abs(np.fft.rfft(seg * np.hanning(len(seg)))) ** 2
        fq = np.fft.rfftfreq(len(seg), 1 / rate)
        if sp[fq > 3500].sum() / (sp.sum() + 1e-20) > 0.6:
            ms += 10
    return ms


def label_for(v, o, sib):
    """How the label of an occurrence was established (never from the verifier)."""
    lab = {"intendedForm": v.replace("ˌ", ""), "labelSource": "requested phonemes (forced via {ipa:}); NOT proof of "
           "realization", "labelUncertain": False, "uncertainReasons": []}
    if v == "ply" and o["features"]["beforePause"]:
        lab["labelUncertain"] = True
        lab["uncertainReasons"].append("phrase-final unstressed [ply] request: the voice adds 130-265 ms of [s]-like "
                                       "frication (07-B.1 plus-hiss.txt; verifier risk set 1 R058/R064/R066)")
    if sib is not None and v in ("ply", "plyː", "plˌy") and sib >= 60:
        lab["labelUncertain"] = True
        lab["uncertainReasons"].append("speech-stream DSP measure: %d ms of high-band frication after [y]" % sib)
    if sib is not None and v == "plys" and sib < 30:
        lab["labelUncertain"] = True
        lab["uncertainReasons"].append("speech-stream DSP measure: only %d ms of high-band frication after [y]" % sib)
    return lab


def ipa_markup(text, offsets_forms):
    """Insert {ipa:<form>|plus} at the given occurrence offsets of the displayed text (right to left)."""
    out = text
    for off, form in sorted(offsets_forms, reverse=True):
        assert out[off:off + 4].lower() == "plus", (text, off)
        out = out[:off] + "{ipa:%s|%s}" % (form, out[off:off + 4]) + out[off + 4:]
    assert strip(out) == text
    return out


def pick_texts(inventory):
    rows = [json.loads(line) for line in open(inventory, encoding="utf-8")]
    by_text = {}
    for r in rows:
        by_text.setdefault(r["text"], r)
    by_class = defaultdict(list)
    for t, r in sorted(by_text.items()):
        classes = {x["contextClass"] for x in rows if x["text"] == t}
        key = "multiple" if len([x for x in rows if x["text"] == t]) > 1 else sorted(classes)[0]
        by_class[key].append(r)
    rng = random.Random(SEED)
    chosen = []
    for c in sorted(by_class):
        lst = by_class[c][:]
        # owner-stated items first (real human labels), then a seeded sample
        lst.sort(key=lambda r: (not r["ownerStatedForms"], r["id"]))
        owner = [r for r in lst if r["ownerStatedForms"]][:2]
        rest = [r for r in lst if r not in owner]
        rng.shuffle(rest)
        for r in (owner + rest)[:PER_CLASS]:
            chosen.append({"textId": r["id"], "grade": r["grade"], "text": r["text"], "pickClass": c,
                           "ownerStatedForms": r["ownerStatedForms"], "corpus": True})
    for tid, g, t in CONSTRUCTED:
        chosen.append({"textId": tid, "grade": g, "text": t, "pickClass": "constructed", "ownerStatedForms": [],
                       "corpus": False})
    return chosen


def split(chosen):
    rng = random.Random(SEED + 1)
    groups = defaultdict(list)
    for c in chosen:
        groups[c["pickClass"]].append(c)
    for _, g in sorted(groups.items()):
        rng.shuffle(g)
        k = max(1, round(len(g) * 0.3)) if len(g) > 1 else 0
        for n, c in enumerate(g):
            c["split"] = "heldout" if n < k else "dev"
    return chosen


def final_ply_probe(pl, prov, prof):
    """Root-cause probe (verifier request 2026-12-10): phrase-final [ply] in « C'est le plus. » with variants of the
    phoneme string's ending, 6 seed bases x 3 grades; ids actually fed recorded; post-[y] frication measured."""
    import copy
    rows = []
    variants = {"ply.": "{ipa:ply|plus}.", "plyː.": "{ipa:plyː|plus}.", "plˌy.": "{ipa:plˌy|plus}.",
                "ply, (continuation)": "{ipa:ply|plus}, voilà.", "ply… (ellipsis split)": "{ipa:ply|plus}… voilà.",
                "plys. (control)": "{ipa:plˈys|plus}.", "vy. (control « vu »)": "{ipa:vy|vu}."}
    ymap = prov.cfg.phoneme_id_map["y"][0]
    for name, tail in variants.items():
        for grade in ("PS", "MS", "GS"):
            res = []
            for sb in range(6):
                p = copy.deepcopy(prof)
                p["seedBase"] = prof["seedBase"] + 1000 * sb
                body = "C’est le " + tail if "vu" not in name else "Il a " + tail
                plan = pl.build_markup("probe", body, grade, None)
                data, pv = render(plan, prov, p, "probe", "probe-p082")
                y16, rate = read_wav_bytes(data)
                t = [x for x in pv["timeline"] if x["type"] == "speech"][0]
                ids, spi = t["phonemeIds"], t["samplesPerId"]
                ys = [k for k, x in enumerate(ids) if x == ymap]
                k = ys[-1]
                yend = t["startMs"] + (sum(spi[:k + 1]) - t["trimCutSamples"]) * 1000 / rate
                res.append(post_vowel_sibilant_ms(y16, rate, yend))
            rows.append({"variant": name, "grade": grade, "idsTail": ids[-8:], "postVowelSibilantMs": res})
    return rows


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--inventory", default="/ev/phase082/speech/plus-inventory/plus-inventory.jsonl")
    ap.add_argument("--out", default="/out")
    a = ap.parse_args(argv)
    out = Path(a.out)
    (out / "audio").mkdir(parents=True, exist_ok=True)
    prof = load_profile("siwis-07b-poc")
    prov = make_provider(prof)
    prov.enable_alignments()
    pl = Planner(prov)
    chosen = split(pick_texts(a.inventory))
    renders, problems = [], []
    # self-check: exposing the alignment output must not change the audio bytes
    plain = make_provider(prof)
    p0 = pl.build_markup("selfcheck", auto_markup("Il y a plus de bananes."), "GS", None)
    d_al, _ = render(p0, prov, prof, "selfcheck", "challenge")
    d_pl, _ = render(p0, plain, prof, "selfcheck", "challenge")
    selfcheck = {"alignmentOutputChangesAudio": sha256(d_al).hexdigest() != sha256(d_pl).hexdigest(),
                 "sha256WithAlignment": sha256(d_al).hexdigest(), "sha256Plain": sha256(d_pl).hexdigest()}
    del plain
    probe = final_ply_probe(pl, prov, prof)
    for c in chosen:
        occ = PC.occurrences(c["text"])
        info = []
        for k, n, ctx in occ:
            cl = PC.classify(ctx, k)
            info.append({"occurrence": n, "offset": ctx.tokens[k].start, "contextClass": cl["class"],
                         "features": cl["features"], "policyForm": PC.expected(cl["class"], cl["features"])})
        c["occurrences"] = info
        variants = ["ply", "plys", "plyz"]
        if any(o["features"]["beforePause"] for o in info):
            variants += ["plyː", "plˌy"]  # the two measured anti-[s] forms of a group-final [ply] (07-B.1)
        for v in variants:
            mk = ipa_markup(c["text"], [(o["offset"], FORMS[v]) for o in info])
            rid = "%s__%s" % (c["textId"].replace("@", "-at-"), {"plyː": "plyLONG", "plˌy": "plySEC"}.get(v, v))
            try:
                plan = pl.build_markup(rid, mk, c["grade"], None)
                data, prov_doc = render(plan, prov, prof, rid, "challenge-p082")
            except Exception as e:  # noqa: BLE001 - recorded
                problems.append({"renderId": rid, "error": repr(e)})
                continue
            d = sha256(data).hexdigest()
            (out / "audio" / (d + ".wav")).write_bytes(data)
            y16, _r = read_wav_bytes(data)
            ymap = prov.cfg.phoneme_id_map["y"][0]
            occ_out = []
            tl = {t["segment"]: t for t in prov_doc["timeline"]}
            rate = prov.cfg.sample_rate
            for si, seg in enumerate(plan["segments"]):
                if seg["type"] != "speech":
                    continue
                _ids, _u, owner = encode_ids(seg["phonemes"], prov.cfg.phoneme_id_map, prov.cfg.vowel_clusters)
                t = tl[si]
                if _ids != t.get("phonemeIds"):
                    problems.append({"renderId": rid, "error": "recorded ids differ from re-encoding"})
                spans = occurrence_id_spans(seg, owner, prov.cfg.vowel_clusters,
                                            lambda w: w["display"].lower() == "plus")
                spi = t.get("samplesPerId") or []
                for sp in spans:
                    o = next((x for x in info if x["offset"] == sp["offset"]), None)
                    tm = None
                    if spi and sp["idFirst"] is not None:
                        s0 = sum(spi[:sp["idFirst"]]) - t["trimCutSamples"]
                        s1 = sum(spi[:sp["idLast"] + 1]) - t["trimCutSamples"]
                        tm = [round(t["startMs"] + s0 * 1000 / rate), round(t["startMs"] + s1 * 1000 / rate)]
                    yend = None
                    if spi and sp["idFirst"] is not None:
                        yk = [kk for kk in range(sp["idFirst"], sp["idLast"] + 1) if t["phonemeIds"][kk] == ymap]
                        if yk:
                            yend = t["startMs"] + (sum(spi[:yk[0] + 1]) - t["trimCutSamples"]) * 1000 / rate
                    sib = post_vowel_sibilant_ms(y16, rate, yend)
                    occ_out.append({"occurrence": o["occurrence"] if o else None, "offset": sp["offset"],
                                    "contextClass": o["contextClass"] if o else None,
                                    **label_for(v, o, sib), "forcedFormExact": v,
                                    "postVowelSibilantMs": sib, "vowelEndMsApprox": round(yend) if yend else None,
                                    "requestedPhonemes": sp["final"],
                                    "policyForm": o["policyForm"] if o else None,
                                    "intendedEqualsPolicy": (v.replace("ː", "").replace("ˌ", "") == o["policyForm"]) if o else None,
                                    "segment": si, "idSpan": [sp["idFirst"], sp["idLast"]],
                                    "ids": t["phonemeIds"][sp["idFirst"]:sp["idLast"] + 1] if sp["idFirst"] is not None else None,
                                    "timeMsApprox": tm})
            if len(occ_out) != len(info):
                problems.append({"renderId": rid, "error": "occurrences located %d / %d" % (len(occ_out), len(info))})
            renders.append({"renderId": rid, "textId": c["textId"], "split": c["split"], "grade": c["grade"],
                            "text": c["text"], "markup": mk, "pickClass": c["pickClass"], "corpus": c["corpus"],
                            "ownerStatedForms": c["ownerStatedForms"], "forcedForm": v,
                            "file": "audio/%s.wav" % d, "sha256": d, "seed": prov_doc["settings"]["seed"],
                            "settings": {k: prov_doc["settings"][k] for k in ("lengthScale", "noiseScale", "noiseWScale")},
                            "segments": [{"phonemes": s["phonemes"], "phonemeIdsSha256": tl[i].get("phonemeIdsSha256")}
                                         for i, s in enumerate(plan["segments"]) if s["type"] == "speech"],
                            "occurrences": occ_out, "planSha256": plan["planSha256"],
                            "durationMs": prov_doc["output"].get("durationMs")})
    texts = {c["textId"]: c["split"] for c in chosen}
    man = {"schema": "teka-v2-plus-challenge/1", "notForProduction": True,
           "warning": "Requested phonemes are NOT proof of realization. Held-out texts must never be used for tuning.",
           "seed": SEED, "splitSeed": SEED + 1, "splitBy": "text (stratified by pick class, 30 % held-out)",
           "voice": prof["voice"], "profile": "siwis-07b-poc", "engine": prov.describe(),
           "pronunciation": plan["pronunciation"] if renders else None, "selfCheck": selfcheck,
           "texts": len(texts), "dev": sum(1 for s in texts.values() if s == "dev"),
           "heldout": sum(1 for s in texts.values() if s == "heldout"),
           "heldoutTextIds": sorted(t for t, s in texts.items() if s == "heldout"),
           "labelMethod": "Every occurrence label is the REQUESTED (forced) phoneme string: not proof of realization. "
                          "labelUncertain marks (a) phrase-final unstressed [ply] requests (known model artefact: an "
                          "[s]-like frication is added; 07-B.1 measurement and verifier risk set 1), and (b) any "
                          "occurrence whose speech-stream DSP measure (postVowelSibilantMs: 10-ms frames > 3.5 kHz "
                          "share 0.6 within 300 ms after the aligned end of [y]) contradicts the requested form. The "
                          "verifier is never used to relabel. Owner-stated forms (ownerStatedForms) are human "
                          "statements about the ORIGINAL file of that text, not about these renders.",
           "finalPlyProbe": probe,
           "renders": renders, "problems": problems}
    (out / "challenge-manifest.json").write_text(json.dumps(man, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    sums = "".join("%s  %s\n" % (r["sha256"], r["file"]) for r in renders)
    (out / "SHA256SUMS").write_text(sums, encoding="utf-8")
    print("texts %d (dev %d, heldout %d) renders %d problems %d selfcheck %s" % (
        man["texts"], man["dev"], man["heldout"], len(renders), len(problems), selfcheck))


if __name__ == "__main__":
    main()
