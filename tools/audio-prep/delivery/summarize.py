"""Summarize delivery-<engine>.json files into markdown tables (stdout). python3 -I summarize.py <checks dir>"""
import json
from pathlib import Path
import sys

d = Path(sys.argv[1])
res = [json.loads(p.read_text()) for p in sorted(d.glob("delivery-*.json"))]
MIMES = ['audio/webm; codecs="opus"', 'audio/ogg; codecs="opus"', "audio/mpeg", 'audio/mp4; codecs="mp4a.40.2"', "audio/wav", "audio/flac"]
print("| Engine | version | " + " | ".join(m.replace('"', "").replace("audio/", "") for m in MIMES) + " |")
print("|---|---|" + "---|" * len(MIMES))
for r in res:
    print("| %s | %s | %s |" % (r["engine"], r.get("browserVersion"), " | ".join(r["canPlayType"].get(m) or "''" for m in MIMES)))
print()
print("| Engine | Item | chosen | variant | bytes | sha ok | decoded ms (expected) | played to end | replay (new req.) | cache refetch (new req., status) | slow 32 KB/s: ms to playing / ended / waiting | cut at 40 %: ended / native / retries / requests | refetch sha ok |")
print("|---|---|---|---|---:|---|---|---|---|---|---|---|---|")
for r in res:
    for it in r["items"]:
        for v, o in it["variants"].items():
            sl = o.get("slow32KBps")
            ct = o.get("cut40pct")
            print("| %s | %s | %s | %s | %s | %s | %s (%s) | %s | %s | %s | %s | %s | %s |" % (
                r["engine"], it["id"], it["chosen"], v, o.get("bytes"), o.get("sha256ok"),
                o.get("decodedMs", o.get("decodeError")), it["durationMs"],
                (o.get("play") or {}).get("ended"), "%s (%s)" % ((o.get("replay") or {}).get("ended"), (o.get("replay") or {}).get("newServerRequests")),
                "%s %s" % ((o.get("cacheRefetch") or {}).get("newServerRequests"), (o.get("cacheRefetch") or {}).get("statuses")),
                "%s / %s / %s" % (sl["msToPlaying"], sl["ended"], sl["waiting"]) if sl else "—",
                "%s / %s / %s / %s" % (ct["ended"], ct["recoveredNatively"], ct["retries"],
                                       ",".join("%s%s" % (q["status"], "x" if q["aborted"] else "") for q in ct["requests"])) if ct else "—",
                ct["refetchSha256ok"] if ct else "—") + (" **error: %s**" % o["error"] if o.get("error") else ""))
