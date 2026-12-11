"""Phase 09-A.1 local server: serve_range.RangeHandler (unchanged, HTTP Range support) plus two read-only routes.

    python3 serve_09a1.py <port> --bind 127.0.0.1 --directory <site> --audio-map <site>.audio-map.json [--mount 09a=<dir>]

/src-audio/<sha256>.<ext>  the ORIGINAL audio file listed for that sha256 in the builder's allowlist (audio-map.json);
                           anything not in the list is 404. Avoids copying ~940 MB for corrections.html; the page
                           re-hashes the bytes before playing them, the builder re-hashed every file at build time.
/<name>/...                optional read-only mount of another static directory (the 09-A pages under /09a/).
Local listening pages only: 127.0.0.1, stdlib only.
"""
import argparse
import functools
import http.server
import json
import os
import re
import sys
import urllib.parse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from serve_range import RangeHandler  # noqa: E402

SRC_AUDIO = re.compile(r"/src-audio/([0-9a-f]{64})\.([a-z0-9]{1,5})")


class Handler09a1(RangeHandler):
    def __init__(self, *a, amap=None, mounts=None, **k):
        self.amap, self.mounts = amap or {}, mounts or {}
        super().__init__(*a, **k)

    def translate_path(self, path):
        p = urllib.parse.unquote(urllib.parse.urlsplit(path).path)
        m = SRC_AUDIO.fullmatch(p)
        if m:
            f = self.amap.get(m.group(1))
            if f and os.path.splitext(f)[1].lower().lstrip(".") == m.group(2) and os.path.isfile(f):
                return f
            return os.path.join(self.directory, "__not_found__")
        for name, d in self.mounts.items():
            if p == "/" + name or p.startswith("/" + name + "/"):
                saved = self.directory
                try:
                    self.directory = d
                    return super().translate_path(path[len(name) + 1:] or "/")
                finally:
                    self.directory = saved
        return super().translate_path(path)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("port", type=int)
    ap.add_argument("--bind", default="127.0.0.1")
    ap.add_argument("--directory", required=True)
    ap.add_argument("--audio-map", required=True)
    ap.add_argument("--mount", action="append", default=[], help="name=<dir>")
    a = ap.parse_args()
    if a.bind != "127.0.0.1":
        sys.exit("serve_09a1: 127.0.0.1 seulement")
    amap = json.load(open(a.audio_map, encoding="utf-8"))["files"]
    mounts = {}
    for m in a.mount:
        n, d = m.split("=", 1)
        if not re.fullmatch(r"[a-z0-9-]+", n) or not os.path.isdir(d):
            sys.exit("serve_09a1: montage refusé : " + m)
        mounts[n] = os.path.abspath(d)
    h = functools.partial(Handler09a1, directory=a.directory, amap=amap, mounts=mounts)
    http.server.ThreadingHTTPServer((a.bind, a.port), h).serve_forever()
