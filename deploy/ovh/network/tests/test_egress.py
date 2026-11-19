"""Unit tests: teka_egress.py against a SIMULATED iptables/Docker host (no real firewall). python3 -I."""
import contextlib
import importlib.util
import io
import json
import os
import shutil
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("eg", os.path.join(HERE, "..", "teka_egress.py"))
eg = importlib.util.module_from_spec(spec)
spec.loader.exec_module(eg)

RES = ["213.186.33.99"]
OTHER_SITE_RULE = "-A DOCKER-USER -i br-frdc-p -d 10.20.0.2/32 -p tcp -m tcp --dport 3306 -j RETURN"


class FakeHost:
    """Minimal iptables + docker simulation. Records every mutating command."""

    def __init__(self, backend='"iptables"', network=True, subnet="172.30.24.0/24", masq=True, route="wg0", overlap=False,
                 fail_on=None):
        self.chains = {"DOCKER-USER": [OTHER_SITE_RULE, "-A DOCKER-USER -j RETURN"]}
        self.mut = []
        self.backend, self.network, self.subnet, self.masq, self.route = backend, network, subnet, masq, route
        self.overlap, self.fail_on = overlap, fail_on
        self.restore_inputs = []

    def __call__(self, argv, stdin=None):
        a = list(argv)
        if a[:2] == ["docker", "network"]:
            if a[2] == "inspect" and a[3] == eg.NETWORK and "{{json .}}" in a:
                if not self.network:
                    return 1, ""
                return 0, json.dumps({"Driver": "bridge", "Internal": False, "EnableIPv6": False,
                                      "IPAM": {"Config": [{"Subnet": self.subnet}]},
                                      "Options": {"com.docker.network.bridge.name": eg.BRIDGE}})
            if a[2] == "ls":
                return 0, "n1\nn2\nn3\n"
            if a[2] == "inspect":
                return 0, {"n1": "edge 172.30.10.0/24 ", "n2": "footrdc-prod-db-egress 172.30.21.0/24 ",
                           "n3": f"{'rogue' if self.overlap else 'teka-prod-db-egress'} 172.30.24.0/24 "}[a[3]]
        if a[:2] == ["docker", "info"]:
            return 0, self.backend + "\n"
        if a == ["iptables", "-V"]:
            return 0, "iptables v1.8.11 (nf_tables)\n"
        if a[:2] == ["ip", "route"]:
            return 0, f"10.20.0.2 dev {self.route} src 10.20.0.1 uid 0\n"
        if a[0] == "iptables-restore":
            self.restore_inputs.append(stdin)
            return 0, ""
        assert a[:3] == ["iptables", "-w", "5"], a
        a = a[3:]
        if a[:2] == ["-t", "nat"]:
            return 0, ("-P POSTROUTING ACCEPT\n" + (f"-A POSTROUTING -s 172.30.24.0/24 ! -o {eg.BRIDGE} -j MASQUERADE\n" if self.masq else ""))
        op, chain, rest = a[0], a[1], a[2:]
        if op in ("-N", "-A", "-I", "-D", "-F", "-X"):
            self.mut.append(a)
            if self.fail_on and self.fail_on in " ".join(a):
                return 1, ""
        if op == "-S":
            if chain not in self.chains:
                return 1, ""
            head = [f"-N {chain}"] if chain != "DOCKER-USER" else ["-N DOCKER-USER"]
            return 0, "\n".join(head + self.chains[chain]) + "\n"
        if op == "-N":
            if chain in self.chains:
                return 1, ""
            self.chains[chain] = []
            return 0, ""
        rule = f"-A {chain} " + " ".join(f'"{x}"' if " " in x else x for x in (rest[1:] if op == "-I" else rest))
        if op == "-A":
            self.chains[chain].append(rule)
        elif op == "-I":
            self.chains[chain].insert(int(rest[0]) - 1, rule)
        elif op == "-C":
            return (0, "") if rule in self.chains.get(chain, []) else (1, "")
        elif op == "-D":
            self.chains[chain].remove(rule)
        elif op == "-F":
            self.chains[chain] = []
        elif op == "-X":
            del self.chains[chain]
        return 0, ""


class EgressTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="teka-egress-")
        open(os.path.join(self.dir, eg.TEST_MARKER), "w").close()
        self.env = {"TEKA_BKEG_TEST_ROOT": self.dir}

    def tearDown(self):
        shutil.rmtree(self.dir)

    def run_eg(self, argv, host):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            rc = eg.main(argv, self.env, host)
        return rc, out.getvalue(), err.getvalue()

    def token(self, isolate=False):
        return "--confirm=egress:" + eg.ruleset_sha(eg.render(RES, isolate))[:12]

    def test_render_shape(self):
        rules = eg.render(RES)
        self.assertEqual(rules[0], "-N TEKA-EGRESS")
        self.assertIn("-A TEKA-EGRESS -d 10.20.0.2/32 -p tcp -m tcp --dport 5432 -j RETURN", rules)
        self.assertEqual(rules[-2], "-A TEKA-EGRESS -j DROP")
        self.assertEqual(rules[-1], eg.JUMP)
        i443 = rules.index("-A TEKA-EGRESS -p tcp -m tcp --dport 443 -j RETURN")
        for net in eg.BLOCKED:  # every private/self range is dropped BEFORE the public 443 allowance
            self.assertLess(rules.index(f"-A TEKA-EGRESS -d {net} -j DROP"), i443)
        self.assertLess(rules.index("-A TEKA-EGRESS -d 10.20.0.2/32 -p tcp -m tcp --dport 5432 -j RETURN"),
                        rules.index("-A TEKA-EGRESS -d 10.0.0.0/8 -j DROP"))
        self.assertNotIn("3306", " ".join(rules))
        for r in rules:  # every DOCKER-USER rule is Teka-scoped
            if r.startswith("-A DOCKER-USER"):
                self.assertIn("br-teka-p", r)

    def test_resolver_validation(self):
        for bad in (["127.0.0.53"], ["::1"], ["0.0.0.0"], [], ["1.1.1.1", "1.1.1.1"], ["not-an-ip"]):
            with self.subTest(bad):
                rc, _, _ = self.run_eg(["render"] + sum((["--resolver", b] for b in bad), []), FakeHost())
                self.assertEqual(rc, 3)

    def test_plan_is_read_only(self):
        h = FakeHost()
        rc, out, _ = self.run_eg(["plan", "--resolver", RES[0]], h)
        self.assertEqual(rc, 0, out)
        self.assertEqual(h.mut, [])
        self.assertIn("--confirm=egress:", out)

    def test_plan_reports_unmet_preconditions(self):
        cases = {"no network": dict(network=False), "nftables": dict(backend='"nftables"'), "no masquerade": dict(masq=False),
                 "route not wg0": dict(route="eth0"), "overlap": dict(overlap=True), "wrong subnet": dict(subnet="172.30.25.0/24")}
        for name, kw in cases.items():
            with self.subTest(name):
                h = FakeHost(**kw)
                rc, out, _ = self.run_eg(["plan", "--resolver", RES[0]], h)
                self.assertEqual(rc, 3)
                self.assertIn("PRECONDITION NOT MET", out)
                self.assertEqual(h.mut, [])
                rc, _, _ = self.run_eg(["apply", "--resolver", RES[0], self.token()], h)
                self.assertEqual(rc, 3)
                self.assertEqual(h.mut, [])

    def test_apply_touches_only_the_teka_chain_and_one_jump_then_check_passes(self):
        h = FakeHost()
        self.assertEqual(self.run_eg(["apply", "--resolver", RES[0], "--confirm=egress:000000000000"], h)[0], 3)
        self.assertEqual(h.mut, [])
        rc, out, err = self.run_eg(["apply", "--resolver", RES[0], self.token()], h)
        self.assertEqual(rc, 0, err)
        self.assertTrue(json.loads(out.splitlines()[-1])["verified"])
        for m in h.mut:
            self.assertTrue(m[1] == "TEKA-EGRESS" or (m[:3] == ["-I", "DOCKER-USER", "1"] and "br-teka-p" in m), m)
        self.assertEqual(h.mut[-1][:2], ["-I", "DOCKER-USER"])  # jump inserted last
        self.assertEqual(sum(1 for m in h.mut if m[1] == "DOCKER-USER"), 1)
        self.assertIn(OTHER_SITE_RULE, h.chains["DOCKER-USER"])
        self.assertEqual(h.chains["DOCKER-USER"][0], eg.JUMP)
        self.assertEqual(len(h.restore_inputs), 1)  # iptables-restore --test before any change
        rc, out, _ = self.run_eg(["check", "--resolver", RES[0]], h)
        self.assertEqual(rc, 0, out)
        self.assertEqual(self.run_eg(["apply", "--resolver", RES[0], self.token()], h)[0], 3)  # chain exists

    def test_check_detects_drift(self):
        h = FakeHost()
        self.run_eg(["apply", "--resolver", RES[0], self.token()], h)
        h.chains["TEKA-EGRESS"].insert(0, "-A TEKA-EGRESS -j RETURN")
        rc, out, _ = self.run_eg(["check", "--resolver", RES[0]], h)
        self.assertEqual(rc, 3)
        self.assertIn("extra:", out)
        h.chains["TEKA-EGRESS"].pop(0)
        h.chains["DOCKER-USER"].insert(0, "-A DOCKER-USER -j ACCEPT")
        rc, out, _ = self.run_eg(["check", "--resolver", RES[0]], h)
        self.assertEqual(rc, 3)
        self.assertIn("does not START", out)
        rc, out, _ = self.run_eg(["check", "--resolver", "1.1.1.1"], FakeHost())
        self.assertEqual(rc, 3)  # chain absent / different resolver

    def test_failure_mid_apply_leaves_no_jump(self):
        h = FakeHost(fail_on="--dport 443")
        rc, _, err = self.run_eg(["apply", "--resolver", RES[0], self.token()], h)
        self.assertEqual(rc, 4)
        self.assertNotIn("TEKA-EGRESS", h.chains)
        self.assertNotIn(eg.JUMP, h.chains["DOCKER-USER"])
        self.assertIn("traffic unaffected", err)

    def test_remove_only_removes_teka_objects(self):
        h = FakeHost()
        self.run_eg(["apply", "--resolver", RES[0], "--with-db-port-isolation", self.token(True)], h)
        self.assertEqual(h.chains["DOCKER-USER"][:2], [eg.JUMP, eg.ISOLATION])
        h.mut.clear()
        self.assertEqual(self.run_eg(["remove", "--confirm=remove:WRONG"], h)[0], 3)
        rc, out, _ = self.run_eg(["remove", "--confirm=remove:TEKA-EGRESS"], h)
        self.assertEqual(rc, 0, out)
        self.assertEqual(h.chains["DOCKER-USER"], [OTHER_SITE_RULE, "-A DOCKER-USER -j RETURN"])
        self.assertNotIn("TEKA-EGRESS", h.chains)
        for m in h.mut:
            self.assertTrue(m[1] == "TEKA-EGRESS" or "br-teka-p" in " ".join(m), m)

    def test_mode_guards_and_usage(self):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            self.assertEqual(eg.main(["plan", "--resolver", RES[0]], {"TEKA_BKEG_TEST_X": "1"}), 3)
            self.assertEqual(eg.main(["plan", "--resolver", RES[0]], self.env, None), 3)  # test mode needs a runner
            self.assertEqual(eg.main(["bogus"], {}), 2)
            self.assertEqual(eg.main(["plan", "--confirm=x", "--resolver", RES[0]], {}), 2)

    def test_restore_text_is_teka_only(self):
        t = eg.restore_text(eg.render(RES, True))
        for line in t.splitlines():
            if line.startswith(("-A", "-I")):
                self.assertTrue(line.startswith("-A TEKA-EGRESS") or ("DOCKER-USER" in line and "br-teka-p" in line), line)
        self.assertNotIn("-F", t)
        self.assertNotIn("-P", t)


if __name__ == "__main__":
    unittest.main(verbosity=2)
