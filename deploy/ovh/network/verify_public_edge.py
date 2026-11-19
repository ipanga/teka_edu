#!/usr/bin/env python3
"""Teka Edu: READ-ONLY public edge verification from the owner's Mac (after an authorised cutover, or as a baseline).

  python3 -I verify_public_edge.py [--expect-release <40-hex commit>] [--also https://<other site>/ ...]

GET requests only, no cookies sent, no credentials, no redirects followed, generic User-Agent, 10 s timeout:
  1. https://edu.tootiye.com/api/health      200, {"status":"ok"}, release == expected (if given), Cache-Control no-store
  2. https://edu.tootiye.com/                 2xx/3xx, HSTS exactly `max-age=31536000` (no includeSubDomains, no
                                              preload: the apex tootiye.com is another site), no Set-Cookie
  3. https://edu.tootiye.com/api/health/ready MUST NOT be served publicly (403/404 expected once the Teka-only Traefik
                                              router of traefik-teka-readiness-private.yaml is in place); 200/503 = FAIL
  4. http://edu.tootiye.com/                  301/302/307/308 to https://edu.tootiye.com/
  5. each --also URL                          status < 400 only (other tenants: liveness, nothing else)
Exit 0 all PASS | 1 any FAIL | 2 usage. Test mode (TEKA_BKEG_TEST_ROOT marker) allows --base http://127.0.0.1:PORT.
"""
from __future__ import annotations

import http.client
import json
import os
import re
import ssl
import sys
import urllib.parse
from typing import Dict, List, Optional, Sequence, Tuple

HOST = "edu.tootiye.com"
HSTS = "max-age=31536000"
UA = "teka-edge-verify/1"
TEST_MARKER = ".teka-bkeg-disposable"


def fetch(url: str, timeout: float = 10.0) -> Tuple[int, Dict[str, str], bytes]:
    u = urllib.parse.urlsplit(url)
    if u.scheme == "https":
        conn = http.client.HTTPSConnection(u.hostname, u.port or 443, timeout=timeout, context=ssl.create_default_context())
    else:
        conn = http.client.HTTPConnection(u.hostname, u.port or 80, timeout=timeout)
    try:
        conn.request("GET", (u.path or "/") + (f"?{u.query}" if u.query else ""), headers={"User-Agent": UA, "Accept": "*/*"})
        r = conn.getresponse()
        body = r.read(65536)
        headers: Dict[str, str] = {}
        for k, v in r.getheaders():
            k = k.lower()
            headers[k] = f"{headers[k]}, {v}" if k in headers else v
        return r.status, headers, body
    finally:
        conn.close()


def run_checks(base: str, http_base: str, expect_release: Optional[str], also: Sequence[str],
               get=fetch) -> List[Tuple[str, bool, str]]:
    out: List[Tuple[str, bool, str]] = []

    def add(name: str, ok: bool, detail: str = "") -> None:
        out.append((name, ok, detail))

    try:
        s, h, b = get(base + "/api/health")
        try:
            j = json.loads(b.decode() or "{}")
        except ValueError:
            j = {}
        add("liveness /api/health 200 status=ok", s == 200 and j.get("status") == "ok", f"status={s}")
        if expect_release:
            add("liveness reports the expected release", j.get("release") == expect_release, f"release={str(j.get('release'))[:12]}")
        add("liveness Cache-Control no-store", "no-store" in h.get("cache-control", ""))
    except OSError as e:
        add("liveness reachable", False, type(e).__name__)
    try:
        s, h, _ = get(base + "/")
        add("home 2xx/3xx", 200 <= s < 400, f"status={s}")
        hsts = h.get("strict-transport-security")
        add("HSTS exactly max-age=31536000 (no includeSubDomains, no preload)", hsts == HSTS, f"hsts={hsts!r}")
        add("no Set-Cookie on the public home", "set-cookie" not in h)
    except OSError as e:
        add("home reachable", False, type(e).__name__)
    try:
        s, _, _ = get(base + "/api/health/ready")
        add("readiness NOT public (403/404)", s in (403, 404), f"status={s}")
    except OSError as e:
        add("readiness probe", False, type(e).__name__)
    try:
        s, h, _ = get(http_base + "/")
        loc = h.get("location", "")
        add("http redirects to https origin", s in (301, 302, 307, 308) and loc.startswith(base + "/"), f"status={s}")
    except OSError as e:
        add("http redirect", False, type(e).__name__)
    for u in also:
        try:
            s, _, _ = get(u)
            add(f"other tenant up: {urllib.parse.urlsplit(u).hostname}", s < 400, f"status={s}")
        except OSError as e:
            add(f"other tenant up: {u}", False, type(e).__name__)
    return out


def main(argv: Sequence[str], env: Optional[Dict[str, str]] = None, get=fetch) -> int:
    env = dict(os.environ if env is None else env)
    args = list(argv)
    expect = None
    also: List[str] = []
    base = f"https://{HOST}"
    http_base = f"http://{HOST}"
    while args:
        a = args.pop(0)
        if a == "--expect-release" and args:
            expect = args.pop(0)
        elif a == "--also" and args:
            also.append(args.pop(0))
        elif a == "--base" and len(args) >= 2:
            base, http_base = args.pop(0), args.pop(0)
        else:
            print(__doc__, file=sys.stderr)
            return 2
    if expect is not None and not re.fullmatch(r"[0-9a-f]{40}", expect):
        print("--expect-release must be a 40-hex commit", file=sys.stderr)
        return 2
    if base != f"https://{HOST}":
        root = env.get("TEKA_BKEG_TEST_ROOT", "")
        if not (root and os.path.isfile(os.path.join(root, TEST_MARKER))):
            print("--base is a test-mode option", file=sys.stderr)
            return 2
    for u in also:
        if not u.startswith("https://"):
            print("--also takes https URLs", file=sys.stderr)
            return 2
    results = run_checks(base, http_base, expect, also, get)
    for name, ok, detail in results:
        print(f"{'PASS' if ok else 'FAIL'}: {name}{(' (' + detail + ')') if detail else ''}")
    failed = sum(1 for _, ok, _ in results if not ok)
    print(f"EDGE: {len(results) - failed}/{len(results)} PASS")
    return 0 if not failed else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
