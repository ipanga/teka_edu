"""Container side: expectations for many texts (adapter backend). Resumable (keys already in the output are kept).
Usage (toolbox): python -I /qa/scripts/expect_batch.py /out/expect-in.jsonl /out/expect-out.jsonl
Input lines {"key","text","grade"[,"markup"]} (markup: the requested narration markup, 09-A.1); output lines {"key", "expect": <teka-audio-qa-expect/1>} or {"key","error"}.
"""
import json
import sys

sys.path[:0] = ["/py", "/opt/extra", "/app", "/qa"]  # python -I ignores PYTHONPATH

from teka_audio.markup import versions  # noqa: E402
from teka_audio.plan import Planner  # noqa: E402
from teka_audio.profiles import load_profile, make_provider  # noqa: E402
from teka_audio_qa.expect import expect  # noqa: E402

src, dst = sys.argv[1], sys.argv[2]
done = set()
try:
    with open(dst, encoding="utf-8") as f:
        done = {json.loads(l)["key"] for l in f if l.strip()}
except FileNotFoundError:
    pass
prof = load_profile("siwis-07b-poc")
planner = Planner(make_provider(prof))
vers = versions()
n = 0
with open(src, encoding="utf-8") as fi, open(dst, "a", encoding="utf-8") as fo:
    for line in fi:
        r = json.loads(line)
        if r["key"] in done:
            continue
        try:
            out = {"key": r["key"], "expect": expect(r["text"], r["grade"], planner, vers, markup=r.get("markup"))}
        except Exception as e:  # recorded, never silently dropped
            out = {"key": r["key"], "error": "%s: %s" % (type(e).__name__, e)}
        fo.write(json.dumps(out, ensure_ascii=False) + "\n")
        done.add(r["key"])
        n += 1
print("expectations written:", n, "total:", len(done))
