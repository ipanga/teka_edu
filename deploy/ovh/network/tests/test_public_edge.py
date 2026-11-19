"""Unit tests: verify_public_edge.py against an in-process fake (no network, no real host). python3 -I."""
import contextlib
import importlib.util
import io
import json
import os
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("ve", os.path.join(HERE, "..", "verify_public_edge.py"))
ve = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ve)

SHA = "a" * 40
B, HB = "https://edu.tootiye.com", "http://edu.tootiye.com"


def fake(overrides=None):
    good = {
        B + "/api/health": (200, {"cache-control": "no-store"}, json.dumps({"status": "ok", "release": SHA}).encode()),
        B + "/": (200, {"strict-transport-security": "max-age=31536000"}, b"<html>"),
        B + "/api/health/ready": (403, {}, b"Forbidden"),
        HB + "/": (308, {"location": B + "/"}, b""),
        "https://footrdc.example/": (200, {}, b""),
    }
    good.update(overrides or {})
    calls = []

    def get(url):
        calls.append(url)
        if url not in good:
            raise ConnectionRefusedError()
        return good[url]
    get.calls = calls
    return get


class EdgeTests(unittest.TestCase):
    def run_ve(self, get, *extra):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            rc = ve.main(["--expect-release", SHA, "--also", "https://footrdc.example/"] + list(extra), {}, get)
        return rc, out.getvalue()

    def test_all_pass(self):
        g = fake()
        rc, out = self.run_ve(g)
        self.assertEqual(rc, 0, out)
        self.assertIn("EDGE: 9/9 PASS", out)
        self.assertTrue(all(u.startswith(("https://", "http://edu.tootiye.com/")) for u in g.calls))

    def test_failures_are_reported(self):
        cases = {
            "readiness public": {B + "/api/health/ready": (200, {}, b'{"status":"ready"}')},
            "readiness 503 public": {B + "/api/health/ready": (503, {}, b"")},
            "hsts includeSubDomains": {B + "/": (200, {"strict-transport-security": "max-age=31536000; includeSubDomains"}, b"")},
            "hsts preload": {B + "/": (200, {"strict-transport-security": "max-age=31536000; preload"}, b"")},
            "cookie": {B + "/": (200, {"strict-transport-security": "max-age=31536000", "set-cookie": "a=b"}, b"")},
            "wrong release": {B + "/api/health": (200, {"cache-control": "no-store"}, b'{"status":"ok","release":"b"}')},
            "no redirect": {HB + "/": (200, {}, b"")},
            "redirect elsewhere": {HB + "/": (301, {"location": "https://evil.example/"}, b"")},
            "other tenant down": {"https://footrdc.example/": (502, {}, b"")},
        }
        for name, ov in cases.items():
            with self.subTest(name):
                rc, out = self.run_ve(fake(ov))
                self.assertEqual(rc, 1, out)
                self.assertIn("FAIL:", out)

    def test_unreachable_is_fail_not_crash(self):
        rc, out = self.run_ve(fake({}), )
        self.assertEqual(rc, 0)
        g = fake()
        del_url = B + "/api/health"

        def broken(url):
            if url == del_url:
                raise TimeoutError()
            return g(url)
        rc, out = self.run_ve(broken)
        self.assertEqual(rc, 1)
        self.assertIn("liveness reachable", out)

    def test_usage_guards(self):
        self.assertEqual(ve.main(["--expect-release", "short"], {}, fake()), 2)
        self.assertEqual(ve.main(["--base", "http://127.0.0.1:1", "http://127.0.0.1:1"], {}, fake()), 2)
        self.assertEqual(ve.main(["--also", "http://plain.example/"], {}, fake()), 2)
        self.assertEqual(ve.main(["--bogus"], {}, fake()), 2)

    def test_source_is_get_only_and_sends_no_cookie_or_auth(self):
        with open(os.path.join(HERE, "..", "verify_public_edge.py")) as fh:
            src = fh.read()
        self.assertIn('conn.request("GET"', src)
        for bad in ('"POST"', '"PUT"', '"DELETE"', "Cookie:", "Authorization", "x-teka-edge-proof"):
            self.assertNotIn(bad, src)


if __name__ == "__main__":
    unittest.main(verbosity=2)
