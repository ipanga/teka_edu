#!/usr/bin/env python3
"""Local-only static preview server for the Phase 2B review (standard library).

Serves ONLY the repository's prototypes/ directory (so /phase2b/ and the
historical /phase2/ both resolve), binds to 127.0.0.1, refuses dot-paths,
encoded traversal and directory listings, sends Cache-Control: no-store, and
stops itself after --expires-in seconds (bounded preview, no daemon, nothing
installed). It does not touch any other server (e.g. the Phase 2 one on 8765).

Usage: python3 tools/design2b/serve.py [--port 8766] [--expires-in 7200]
                                       [--pidfile PATH] [--metadata PATH]
"""
import argparse
import datetime
import functools
import http.server
import json
import os
import sys
import threading
from pathlib import Path
from urllib.parse import unquote

ROOT = (Path(__file__).resolve().parents[2] / "prototypes").resolve()


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
                      ".html": "text/html; charset=utf-8", ".json": "application/json; charset=utf-8",
                      ".webp": "image/webp", ".svg": "image/svg+xml", ".md": "text/plain; charset=utf-8"}

    def send_head(self):
        raw = self.path.split("?", 1)[0].split("#", 1)[0]
        path = unquote(raw)
        parts = [p for p in path.replace("\\", "/").split("/") if p]
        if any(p.startswith(".") for p in parts) or "\x00" in path:
            self.send_error(404)
            return None
        target = Path(self.translate_path(raw)).resolve()
        if target != ROOT and ROOT not in target.parents:
            self.send_error(404)
            return None
        if target.is_dir() and not (target / "index.html").is_file():
            self.send_error(404)
            return None
        return super().send_head()

    def list_directory(self, path):
        self.send_error(404)
        return None

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()

    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (self.log_date_time_string(), fmt % args))


class Server(http.server.ThreadingHTTPServer):
    # A browser opens many parallel connections; the stdlib default backlog (5)
    # can reset some of them under load.
    request_queue_size = 128
    daemon_threads = True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8766)
    ap.add_argument("--expires-in", type=int, default=7200, help="seconds before the server stops itself")
    ap.add_argument("--pidfile")
    ap.add_argument("--metadata")
    args = ap.parse_args()
    handler = functools.partial(Handler, directory=str(ROOT))
    httpd = Server(("127.0.0.1", args.port), handler)
    started = datetime.datetime.now().astimezone()
    expires = started + datetime.timedelta(seconds=args.expires_in)
    if args.pidfile:
        Path(args.pidfile).write_text(f"{os.getpid()}\n")
    if args.metadata:
        Path(args.metadata).write_text(json.dumps({
            "pid": os.getpid(), "url": f"http://127.0.0.1:{args.port}/phase2b/", "root": str(ROOT),
            "started": started.isoformat(timespec="seconds"), "expires": expires.isoformat(timespec="seconds"),
            "bind": f"127.0.0.1:{args.port}", "restrictions": "prototypes/ only; dot-paths, traversal and listings 404; no-store",
        }, indent=1) + "\n")
    timer = threading.Timer(args.expires_in, httpd.shutdown)
    timer.daemon = True
    timer.start()
    print(f"Serving {ROOT} at http://127.0.0.1:{args.port}/ until {expires.isoformat(timespec='seconds')}", flush=True)
    try:
        httpd.serve_forever()
    finally:
        httpd.server_close()
        if args.pidfile:
            try:
                Path(args.pidfile).unlink()
            except FileNotFoundError:
                pass


if __name__ == "__main__":
    main()
