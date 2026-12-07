#!/usr/bin/env python3
"""Write the consolidated October AI illustration request (English) and the Codex batch files.

    python3 -B docs/v2-october/tools/write-illustration-request.py --batch-dir BATCH_DIR

Reads the `ai_generation` requests of content/v2/october/illustration-requests.json (and their neededBy slots from
docs/v2-october/media/art-requests-*.json), groups them into batches of at most 10 by grade and series, and writes:
  docs/v2-october/ILLUSTRATION-REQUEST.md and docs/v2-october/illustration-request.json (the request of record);
  BATCH_DIR/prompt-<batch>.txt, refs-<batch>.txt and refs/<style reference>.webp (inputs of run-group.sh).
Requests already generated (a PNG in BATCH_DIR/out) are listed as such and left out of new prompts. Generates nothing.
"""
import argparse
import csv
import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import month_cfg  # noqa: E402

ROOT = Path(__file__).resolve().parents[3]
M = month_cfg.MONTHS["october"]
ROOTS = month_cfg.MEDIA_ROOTS
BASE_REFS = ["MED2-PILOT-GARDEN@2", "MED2-P04-ART-B2-MS-GIRL-READ-MAT@1", "MED2-P04-ART-B3-GS-BUCKET-FILL@1", "MED2-P04-ART-B3-PS-OKA-SWEEP@1"]
SERIES_REFS = {"FACE": ["MED2-DEC-ART-CHILD-LOOKS@1", "MED2-DEC-ART-CHILD-SMELLS@1"], "BODY": ["MED2-DEC-ART-CHILD-LOOKS@1", "MED2-P04-ART-WAVE@1"],
               "ABOVE": ["MED2-P04-ART-CUP@1", "MED2-P04-ART-B3-PS-BUCKET@1"], "GARDEN": ["MED2-P04-ART-B3-GS-BUCKET-FILL@1", "MED2-P04-ART-B3-GS-WATERING-CAN@1"],
               # November series (October series names never use these keys)
               "GOAT": ["MED2-OCT-ART-MS-TAP-ARRIVE@1", "MED2-P04-ART-B3-PS-GOAT@1", "MED2-OCT-ART-GS-GARDEN-WATER@1"],
               "WASH": ["MED2-OCT-ART-MS-TAP-ARRIVE@1", "MED2-DEC-ART-STORY-WASH@1", "MED2-P04-ART-B2-GS-RAIN@1"],
               # November round 2: the heavy/light bucket pair and the boy leaving for school
               "BUCKET": ["MED2-P04-ART-B3-GS-BUCKET-CARRY@1", "MED2-P04-ART-B3-GS-BUCKET-TAKE@1"],
               "BOY": ["MED2-P04-ART-B3-PS-CHILD-WAKE@1", "MED2-P04-ART-WASH-DAWN@1", "MED2-P04-ART-B4-PS-CHILD-SLEEP@1"],
               "PORTRAIT": ["MED2-OCT-ART-MS-TAP-ARRIVE@1", "MED2-DEC-ART-STORY-WASH@1"],
               # January 2027: hen story (same characters as the November portraits), egg card, bean growth series
               "HEN": ["MED2-PILOT-ART-HEN@2", "MED2-P04-ART-B2-PS-CHICK@1", "MED2-NOV-ART-GS-PORTRAIT-SARA@1", "MED2-NOV-ART-GS-PORTRAIT-GRANDMA@1",
                       "MED2-PILOT-ART-CAT@2"],
               # EGG uses the HEN references; BEAN has none of its own (the library seed sprite is a red kidney bean,
               # which would contradict the beige bean of the brief), so the batch keeps the nine-reference cap
               "EGG": [], "BEAN": []}
SIZE = {"square": "square 1:1, 1254x1254", "wide": "landscape 3:2, 1536x1024"}
STYLE = ("Style: match the attached reference pictures exactly (the approved Teka Edu \"Le jardin d'Oka\" library): professional "
         "preschool picture-book illustration, soft textured gouache/watercolour look, warm natural colours, clean brown outlines, "
         "plain cream/off-white background, one clear subject (or one clear scene) with generous margins, no text, no letters, no "
         "numerals, no arrows, no frames, no logos, no brands, no religious symbols. Children and adults are Congolese (DRC), dressed "
         "for everyday life, with the same proportions and character style as the reference children. Oka is the okapi drawn as in "
         "the reference OKA picture. Everything must be child-safe and gentle.")
ACCEPT = ["matches the French caption exactly, nothing more", "Le jardin d'Oka style (gouache look, cream background, brown outlines) consistent with the references",
          "no text, letters, numerals, arrows, highlights or frames", "exact counts where a number is stated; one clear subject",
          "nothing in the picture can be read as a second answer or gives away the answer of the lesson (same framing and visual weight across a series; only the tested feature differs)",
          "child-safe; Congolese everyday context; no brand, no religious symbol"]


def series(mid):
    parts = mid.split("-")  # MED2 OCT ART G NAME...
    return parts[4] if len(parts) > 4 else parts[-1]


def lesson_id(slot):
    date, grade = slot.split("/")
    return "LSN2-%s-%s%02d" % (grade, M["mm"], M["dates"].index(date) + 1)


def ref_path(ref):
    mid, v = ref.split("@")
    with open(ROOT / "docs/v2-december/media/illustration-library.tsv", encoding="utf-8") as f:
        for r in csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE):
            if r["mediaId"] == mid and r["version"] == v:
                sha = r["sha256"]
                break
        else:
            sha = next(x["sha256"] for r in ROOTS for x in month_cfg.manifest_assets(r)
                       if x["mediaId"] == mid and str(x["version"]) == v)
    return next(r / (sha + ".webp") for r in ROOTS if (r / (sha + ".webp")).is_file())


def usage_of(M):
    """mediaId -> [(lessonId, activityKey, role, objectiveId, kind)] for the month's lessons."""
    out = {}
    for f in sorted((ROOT / M["content"]).glob("*/*.json")):
        lesson = json.loads(f.read_text(encoding="utf-8"))
        lid, acts = lesson["lessonId"], lesson["fixture"]["lesson"]["activities"]
        for a in acts:
            p = a["params"]
            refs = [("intro", a["introIllustration"])]
            for k, role in (("choices", "choice"), ("groups", "group"), ("items", "item"), ("targets", "target"), ("steps", "step")):
                for o in p.get(k, []):
                    right = (k == "choices" and o["key"] == p.get("correctKey"))
                    refs.append(("%s%s" % (role, " (answer)" if right else ""), o["illustration"]))
            if "model" in p and "illustration" in p["model"]:
                refs.append(("model", p["model"]["illustration"]))
            for role, ref in refs:
                if ref["mediaId"].startswith(M["prefix"]):
                    out.setdefault(ref["mediaId"], []).append((lid, a["key"], role, a["objectiveId"], a["kind"]))
    return out


def main():
    global M
    M, argv = month_cfg.pop_month(sys.argv[1:])
    ap = argparse.ArgumentParser()
    ap.add_argument("--batch-dir", required=True)
    a = ap.parse_args(argv)
    docs = ROOT / M["docs"]
    bd = Path(a.batch_dir)
    (bd / "refs").mkdir(parents=True, exist_ok=True)
    needed = {}
    for g in ("SHARED", "PS", "MS", "GS"):
        p = docs / "media" / ("art-requests-%s.json" % g)
        if p.is_file():
            for e in json.loads(p.read_text(encoding="utf-8"))["requests"]:
                needed.setdefault(e["mediaId"], set()).update(e.get("neededBy", []))
    ai = [r for r in json.loads((ROOT / M["content"] / "illustration-requests.json").read_text(encoding="utf-8"))["requests"]
          if r["production"] == "ai_generation" and r["status"] != "rejected"]
    groups = {}
    for r in sorted(ai, key=lambda r: r["mediaId"]):
        g = r["mediaId"].split("-")[3]
        groups.setdefault((g, series(r["mediaId"])), []).append(r)
    batches, cur, cur_key = [], [], None
    for (g, s), items in sorted(groups.items()):
        if cur and (cur_key != g or len(cur) + len(items) > 10) and len(items) <= 10:
            batches.append((cur_key, cur))  # a series is never split across batches when it fits in one
            cur = []
        for r in items:
            if cur and (len(cur) == 10 or cur_key != g):
                batches.append((cur_key, cur))
                cur = []
            cur_key = g
            cur.append(r)
    if cur:
        batches.append((cur_key, cur))
    doc, md = [], ["# %s %s — consolidated illustration request (%s)" % (M["label"], M.get("year", "2026"), M["batch"]), "",
                   "Written by `docs/v2-october/tools/write-illustration-request.py` from `%s/illustration-requests.json`." % M["content"],
                   "Generation route: Codex CLI with the owner's ChatGPT subscription (built-in image generation), exactly as December",
                   "(`codex exec --skip-git-repo-check -C <batch dir> -s workspace-write -i <refs> -o last-<batch>.txt - < prompt-<batch>.txt`).",
                   "No OpenAI API, no metered billing, no purchased credits. Originals stay in `~/.codex/generated_images`; copies are imported",
                   "with `import-generated-art.py` (sha256 checked against the original). Every picture is a **candidate** until a human",
                   "illustration review; lessons whose art is missing are `WAITING_FOR_ILLUSTRATIONS`.", "",
                   "Common style (every batch): " + STYLE, "", "Acceptance criteria (every picture): " + "; ".join(ACCEPT) + ".", ""]
    for n, (g, items) in enumerate(batches, 1):
        name = "B%02d-%s" % (n, g)
        refs = list(BASE_REFS)
        for r in items:
            for x in SERIES_REFS.get(series(r["mediaId"]), []):
                if x not in refs:
                    refs.append(x)
        refs = refs[:9]  # 9 since November round 2 (a batch can mix two series that each need their own references)
        ref_files = []
        for ref in refs:
            dst = bd / "refs" / (ref + ".webp")
            if not dst.is_file():
                shutil.copyfile(ref_path(ref), dst)
            ref_files.append("refs/" + dst.name)
        todo = [r for r in items if not (bd / "out" / (r["mediaId"] + ".png")).is_file()]
        md += ["## Batch %s (%d pictures)" % (name, len(items)), "", "Style references: " + ", ".join("`%s`" % x for x in refs), "",
               "| File | Size | Lessons | French caption (must match exactly) | Educational requirement / brief | State |", "| --- | --- | --- | --- | --- | --- |"]
        for r in items:
            lessons = sorted(lesson_id(s) for s in needed.get(r["mediaId"], []))
            state = "generated (candidate)" if r not in todo else "to generate"
            md.append("| `%s.png` | %s | %s | « %s » | %s | %s |" % (r["mediaId"], SIZE[r["aspect"]], ", ".join(lessons), r["altFr"].rstrip("."), r["brief"].replace("|", "/"), state))
            doc.append({"batch": name, "mediaId": r["mediaId"], "file": r["mediaId"] + ".png", "aspect": r["aspect"], "size": SIZE[r["aspect"]],
                        "lessons": lessons, "slots": sorted(needed.get(r["mediaId"], [])), "altFr": r["altFr"], "brief": r["brief"],
                        "styleReferences": refs, "acceptance": ACCEPT, "state": state})
        md.append("")
        if todo:
            lines = ["You are generating original illustrations for a French preschool learning app. Use ONLY your built-in image generation tool (no paid API, no external service, no web). Generate exactly %d images, one per item below, in the listed order. Save each as a PNG at the exact path given (copy the generated file; create no other files). Retry an item at most once if the result clearly breaks the brief." % len(todo),
                     STYLE, ""]
            for r in todo:
                lines.append("- ./out/%s.png (%s). Must match this French caption exactly: « %s » Brief: %s" % (r["mediaId"], SIZE[r["aspect"]], r["altFr"], r["brief"]))
            lines += ["", "When done, reply with one line per item: saved path · original generated image path."]
            (bd / ("prompt-%s.txt" % name)).write_text("\n".join(lines) + "\n", encoding="utf-8")
            (bd / ("refs-%s.txt" % name)).write_text("\n".join(ref_files) + "\n", encoding="utf-8")
    if M["name"] != "october":  # later months: how each picture is used (objectives, roles), from the lessons
        uses = usage_of(M)
        md += ["## Pedagogical use of each picture (from the lessons)", "",
               "Every listed use must still hold with the generated picture: the scored answer is unique and cannot be found",
               "from style, size, colour or framing alone; story scenes carry only the facts of the told story.", ""]
        for item in doc:
            u = uses.get(item["mediaId"], [])
            item["objectives"] = sorted({x[3] for x in u})
            item["uses"] = ["%s %s %s (%s, %s)" % x for x in u]
            md.append("- `%s` (%s): %s" % (item["mediaId"], ", ".join(item["objectives"]), "; ".join(item["uses"])))
        md.append("")
    (docs / "ILLUSTRATION-REQUEST.md").write_text("\n".join(md) + "\n", encoding="utf-8")
    (docs / "illustration-request.json").write_text(json.dumps({"schema": "teka-v2-%s-illustration-request/1" % M["name"], "batch": M["batch"], "items": doc}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("AI requests %d in %d batches: %s" % (len(ai), len(batches), ", ".join("B%02d-%s(%d)" % (i, g, len(x)) for i, (g, x) in enumerate(batches, 1))))


if __name__ == "__main__":
    main()
