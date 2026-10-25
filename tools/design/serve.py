#!/usr/bin/env python3
"""Local-only static server for the Phase 2 prototypes.

Serves ONLY prototypes/phase2 (never the repository root), binds to 127.0.0.1,
refuses dot-paths, disables directory listings and caching. Standard library.

Usage: python3 tools/design/serve.py [--port 8765]
"""
import argparse
import functools
import http.server
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / "prototypes" / "phase2"


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
                      ".html": "text/html; charset=utf-8", ".json": "application/json; charset=utf-8",
                      ".webp": "image/webp", ".md": "text/plain; charset=utf-8"}

    def send_head(self):
        path = self.path.split("?", 1)[0].split("#", 1)[0]
        if any(part.startswith(".") for part in path.split("/") if part):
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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--pidfile", help="write the server PID to this file")
    args = ap.parse_args()
    handler = functools.partial(Handler, directory=str(ROOT))
    with http.server.ThreadingHTTPServer(("127.0.0.1", args.port), handler) as httpd:
        if args.pidfile:
            Path(args.pidfile).write_text(f"{os.getpid()}\n")
        print(f"Serving {ROOT} at http://127.0.0.1:{args.port}/ (local only)", flush=True)
        httpd.serve_forever()


if __name__ == "__main__":
    main()
