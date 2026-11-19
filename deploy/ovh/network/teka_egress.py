#!/usr/bin/env python3
"""Teka Edu: WEB VPS egress scoping for the dedicated `teka-prod-db-egress` bridge (OWNER-OPERATED). PREPARED, NOT AUTHORISED.

Defence in depth for RUNBOOK §4 "Egress": traffic ENTERING the host from bridge `br-teka-p` (the Teka container's
default route, gw_priority 1) may reach only PostgreSQL 10.20.0.2:5432 over WireGuard, the owner-listed DNS resolvers,
and public tcp/443 (Resend API). Everything else from that bridge (RFC 1918, CGNAT, link-local/metadata, loopback,
multicast, MariaDB 10.20.0.2:3306, SSH, both VPS public addresses, any non-443 port) is dropped.

Scope: ONE user chain `TEKA-EGRESS` and ONE jump `-A DOCKER-USER -i br-teka-p -j TEKA-EGRESS`. Rules match only
`-i br-teka-p`, so FootRDC / ActuRDC / SportRDC egress bridges, `edge`, Traefik, cloudflared, WireGuard and host
traffic are untouched. Never: -F/-P/-X of any other chain, the nat table, UFW, sysctl, Docker or WireGuard config.

  teka_egress.py plan   --resolver IP [--resolver IP] [--with-db-port-isolation]   read-only (default): facts + rules
  teka_egress.py render --resolver IP ...                                        offline: print rules (review on a Mac)
  teka_egress.py check  --resolver IP ...                                        read-only: live rules == rendered?
  teka_egress.py test   --resolver IP ...                                        iptables-restore --test (no change)
  teka_egress.py apply  --resolver IP ... --confirm=egress:<12 hex of the rendered rule-set SHA-256>
  teka_egress.py remove --confirm=remove:TEKA-EGRESS                             removes only the chain + its jump(s)

Rules do NOT survive a reboot (no unit is installed; README §4.4 documents the owner's choice). Exit: 0 ok | 2 usage |
3 refused/mismatch (nothing changed) | 4 failed during apply/remove (state printed; Teka-only).
"""
from __future__ import annotations

import hashlib
import ipaddress
import json
import os
import platform
import re
import subprocess
import sys
from typing import Callable, Dict, List, Optional, Sequence, Tuple

CHAIN = "TEKA-EGRESS"
BRIDGE = "br-teka-p"
NETWORK = "teka-prod-db-egress"
SUBNET = "172.30.24.0/24"
DB_IP = "10.20.0.2"
DB_PORT = 5432
WG_IF = "wg0"
PUBLIC_SELF = ("51.222.220.78/32", "51.222.220.79/32")  # WEB and DB public addresses (handoff, VERIFIED)
BLOCKED = ("0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12",
           "192.168.0.0/16", "224.0.0.0/4", "240.0.0.0/4") + PUBLIC_SELF
JUMP = f"-A DOCKER-USER -i {BRIDGE} -j {CHAIN}"
ISOLATION = f"-A DOCKER-USER -d {DB_IP}/32 ! -i {BRIDGE} -p tcp -m tcp --dport {DB_PORT} -j DROP"
TEST_MARKER = ".teka-bkeg-disposable"

Runner = Callable[[Sequence[str], Optional[str]], Tuple[int, str]]


def real_runner(argv: Sequence[str], stdin: Optional[str] = None) -> Tuple[int, str]:
    r = subprocess.run(list(argv), input=stdin, capture_output=True, text=True,
                       stdin=None if stdin is not None else subprocess.DEVNULL)
    return r.returncode, r.stdout


class Refused(Exception):
    pass


def valid_resolvers(rs: Sequence[str]) -> List[str]:
    out = []
    for r in rs:
        a = ipaddress.ip_address(r)
        if a.version != 4 or a.is_loopback or a.is_unspecified or a.is_multicast:
            raise Refused(f"resolver {r} is not a usable IPv4 unicast address (127.0.0.53 is the host stub, not reachable "
                          "from a container: list the upstream servers from /run/systemd/resolve/resolv.conf)")
        out.append(str(a))
    if not out:
        raise Refused("at least one --resolver is required (the upstream DNS servers Docker's resolver forwards to)")
    if len(set(out)) != len(out):
        raise Refused("duplicate --resolver")
    return out


def render(resolvers: Sequence[str], isolate: bool = False) -> List[str]:
    """Rules in `iptables -S` canonical form, in order."""
    rules = [f"-N {CHAIN}",
             f"-A {CHAIN} -m conntrack --ctstate RELATED,ESTABLISHED -j RETURN",
             f"-A {CHAIN} -d {DB_IP}/32 -p tcp -m tcp --dport {DB_PORT} -j RETURN"]
    for r in resolvers:
        rules.append(f"-A {CHAIN} -d {r}/32 -p udp -m udp --dport 53 -j RETURN")
        rules.append(f"-A {CHAIN} -d {r}/32 -p tcp -m tcp --dport 53 -j RETURN")
    for net in BLOCKED:
        rules.append(f"-A {CHAIN} -d {net} -j DROP")
    rules += [f"-A {CHAIN} -p tcp -m tcp --dport 443 -j RETURN",
              f'-A {CHAIN} -m limit --limit 6/min -j LOG --log-prefix "teka-egress-drop: "',
              f"-A {CHAIN} -j DROP"]
    jumps = [JUMP] + ([ISOLATION] if isolate else [])
    return rules + jumps


def ruleset_sha(rules: Sequence[str]) -> str:
    return hashlib.sha256("\n".join(rules).encode()).hexdigest()


def restore_text(rules: Sequence[str]) -> str:
    body = [f":{CHAIN} - [0:0]"] + [r for r in rules if r.startswith(f"-A {CHAIN} ")]
    jumps = [r.replace("-A DOCKER-USER", "-I DOCKER-USER 1", 1) for r in reversed([r for r in rules if r.startswith("-A DOCKER-USER")])]
    return "*filter\n" + "\n".join(body + jumps) + "\nCOMMIT\n"


def norm(rule: str) -> str:
    toks = rule.replace('"', "").split()
    toks = [",".join(sorted(t.split(","))) if "," in t else t for t in toks]
    return " ".join(toks)


def compare(rendered: Sequence[str], chain_s: str, user_s: str) -> List[str]:
    """Pure comparison of `iptables -S TEKA-EGRESS` and `iptables -S DOCKER-USER` with the rendered rule-set."""
    problems: List[str] = []
    want_chain = [norm(r) for r in rendered if r.startswith(f"-N {CHAIN}") or r.startswith(f"-A {CHAIN} ")]
    have_chain = [norm(l) for l in chain_s.splitlines() if l.strip()]
    if have_chain != want_chain:
        missing = [r for r in want_chain if r not in have_chain]
        extra = [r for r in have_chain if r not in want_chain]
        problems.append(f"{CHAIN} differs (missing {len(missing)}, extra {len(extra)}, or order)")
        problems += [f"  missing: {m}" for m in missing] + [f"  extra:   {e}" for e in extra]
    user = [norm(l) for l in user_s.splitlines() if l.startswith("-A DOCKER-USER")]
    want_jumps = [norm(r) for r in rendered if r.startswith("-A DOCKER-USER")]
    if user[: len(want_jumps)] != want_jumps:
        problems.append("DOCKER-USER does not START with exactly the Teka jump rule(s)")
    if sum(1 for u in user if norm(JUMP) == u) > 1:
        problems.append("duplicate Teka jump in DOCKER-USER")
    for u in user[len(want_jumps):]:
        if f"-i {BRIDGE}" in u or f"-j {CHAIN}" in u or (f"! -i {BRIDGE}" in u and "--dport 5432" in u):
            problems.append(f"unexpected Teka-related DOCKER-USER rule: {u}")
    return problems


class Host:
    def __init__(self, env: Dict[str, str], runner: Optional[Runner] = None):
        root = env.get("TEKA_BKEG_TEST_ROOT")
        self.test = bool(root)
        if self.test:
            if not os.path.isfile(os.path.join(root, TEST_MARKER)) or runner is None:
                raise Refused("test mode needs the disposable marker and an injected runner")
        else:
            bad = sorted(k for k in env if k.startswith("TEKA_BKEG_TEST_"))
            if bad:
                raise Refused(f"test variables are refused: {', '.join(bad)}")
        self.run = runner or real_runner

    def require_root_linux(self) -> None:
        if self.test:
            return
        if platform.system() != "Linux" or os.geteuid() != 0:
            raise Refused("run as root on the WEB VPS")

    def ipt(self, *args: str, table: Optional[str] = None) -> Tuple[int, str]:
        argv = ["iptables", "-w", "5"] + (["-t", table] if table else []) + list(args)
        return self.run(argv, None)

    def facts(self) -> Dict[str, object]:
        f: Dict[str, object] = {}
        rc, out = self.run(["docker", "network", "inspect", NETWORK, "--format", "{{json .}}"], None)
        if rc != 0:
            f["network"] = "absent"
        else:
            n = json.loads(out)
            cfg = (n.get("IPAM") or {}).get("Config") or []
            f["network"] = {"driver": n.get("Driver"), "internal": n.get("Internal"), "ipv6": n.get("EnableIPv6"),
                            "subnets": [c.get("Subnet") for c in cfg],
                            "bridge": (n.get("Options") or {}).get("com.docker.network.bridge.name")}
        rc, out = self.run(["docker", "network", "ls", "-q"], None)
        overlaps = []
        target = ipaddress.ip_network(SUBNET)
        for nid in out.split():
            rc2, o2 = self.run(["docker", "network", "inspect", nid, "--format", "{{.Name}} {{range .IPAM.Config}}{{.Subnet}} {{end}}"], None)
            parts = o2.split()
            for s in parts[1:]:
                try:
                    if parts[0] != NETWORK and ipaddress.ip_network(s, strict=False).overlaps(target):
                        overlaps.append(parts[0])
                except ValueError:
                    pass
        f["subnet_overlaps"] = sorted(set(overlaps))
        rc, out = self.run(["docker", "info", "--format", "{{json .FirewallBackend}}"], None)
        f["docker_firewall_backend"] = out.strip() if rc == 0 else "unknown (field absent: older Docker uses iptables)"
        rc, out = self.ipt("-S", "DOCKER-USER")
        f["docker_user_chain"] = "present" if rc == 0 else "absent"
        rc, out = self.run(["iptables", "-V"], None)
        f["iptables_version"] = out.strip()
        rc, out = self.ipt("-S", "POSTROUTING", table="nat")
        f["masquerade_for_subnet"] = any(norm(l) == norm(f"-A POSTROUTING -s {SUBNET} ! -o {BRIDGE} -j MASQUERADE") for l in out.splitlines())
        rc, out = self.run(["ip", "route", "get", DB_IP], None)
        f["db_route_via_wg0"] = f" dev {WG_IF} " in f" {out} "
        rc, _ = self.ipt("-S", CHAIN)
        f["teka_chain"] = "present" if rc == 0 else "absent"
        return f

    def preconditions(self, f: Dict[str, object]) -> List[str]:
        p: List[str] = []
        n = f.get("network")
        if not isinstance(n, dict):
            p.append(f"Docker network {NETWORK} does not exist (RUNBOOK §4 creates it first)")
        else:
            if n.get("bridge") != BRIDGE:
                p.append(f"network bridge name is not {BRIDGE}")
            if n.get("subnets") != [SUBNET]:
                p.append(f"network subnet is not exactly {SUBNET}")
            if n.get("ipv6") is not False:
                p.append("network has IPv6 enabled (rules cover IPv4 only)")
            if n.get("internal") is not False or n.get("driver") != "bridge":
                p.append("network is not a non-internal bridge")
        if f.get("subnet_overlaps"):
            p.append(f"other networks overlap {SUBNET}: {f['subnet_overlaps']}")
        backend = str(f.get("docker_firewall_backend", ""))
        if "nftables" in backend:
            p.append("Docker uses the nftables firewall backend: no DOCKER-USER chain; this tool does not apply")
        if f.get("docker_user_chain") != "present":
            p.append("DOCKER-USER chain absent")
        if not f.get("masquerade_for_subnet"):
            p.append("no Docker MASQUERADE rule for the subnet (traffic would not leave as 10.20.0.1)")
        if not f.get("db_route_via_wg0"):
            p.append(f"route to {DB_IP} is not via {WG_IF}")
        return p


def parse(argv: Sequence[str]) -> Tuple[str, List[str], Optional[str], bool]:
    args = list(argv)
    op = args.pop(0) if args and not args[0].startswith("--") else "plan"
    resolvers: List[str] = []
    confirm = None
    isolate = False
    while args:
        a = args.pop(0)
        if a == "--resolver" and args:
            resolvers.append(args.pop(0))
        elif a.startswith("--resolver="):
            resolvers.append(a.split("=", 1)[1])
        elif a.startswith("--confirm=") and confirm is None:
            confirm = a.split("=", 1)[1]
        elif a == "--with-db-port-isolation" and not isolate:
            isolate = True
        else:
            raise ValueError(a)
    if op not in ("plan", "render", "check", "test", "apply", "remove"):
        raise ValueError(op)
    if confirm is not None and op not in ("apply", "remove"):
        raise ValueError("--confirm")
    return op, resolvers, confirm, isolate


def main(argv: Sequence[str], env: Optional[Dict[str, str]] = None, runner: Optional[Runner] = None) -> int:
    env = dict(os.environ if env is None else env)
    try:
        op, res, confirm, isolate = parse(argv)
    except (ValueError, IndexError):
        print("\n".join(l for l in __doc__.splitlines() if l.startswith("  teka_egress.py")), file=sys.stderr)
        return 2
    try:
        if op == "remove":
            h = Host(env, runner)
            h.require_root_linux()
            if confirm != f"remove:{CHAIN}":
                raise Refused(f"confirmation must be exactly --confirm=remove:{CHAIN}")
            ok = True
            for rule in (JUMP, ISOLATION):
                spec = rule.split(" ", 2)[2].split()
                for _ in range(5):
                    if h.ipt("-C", "DOCKER-USER", *spec)[0] != 0:
                        break
                    ok &= h.ipt("-D", "DOCKER-USER", *spec)[0] == 0
            if h.ipt("-S", CHAIN)[0] == 0:
                ok &= h.ipt("-F", CHAIN)[0] == 0
                ok &= h.ipt("-X", CHAIN)[0] == 0
            print(f"REMOVED: {CHAIN} and its DOCKER-USER jump(s); nothing else touched" if ok else "FAILED: see iptables -S DOCKER-USER")
            return 0 if ok else 4
        resolvers = valid_resolvers(res)
        rules = render(resolvers, isolate)
        digest = ruleset_sha(rules)
        if op == "render":
            print("\n".join(rules))
            print(f"# ruleset_sha256={digest} confirm token: --confirm=egress:{digest[:12]}")
            return 0
        h = Host(env, runner)
        h.require_root_linux()
        f = h.facts()
        if op == "plan":
            for k, v in f.items():
                print(f"fact {k}={json.dumps(v)}")
            pre = h.preconditions(f)
            for p in pre:
                print(f"PRECONDITION NOT MET: {p}")
            print("\n".join(rules))
            print(f"# ruleset_sha256={digest}")
            print(f"PLAN: apply (OWNER APPROVAL) with --confirm=egress:{digest[:12]}; rollback: remove --confirm=remove:{CHAIN}")
            return 0 if not pre else 3
        if op == "check":
            _, chain_s = h.ipt("-S", CHAIN)
            _, user_s = h.ipt("-S", "DOCKER-USER")
            problems = compare(rules, chain_s, user_s) + h.preconditions(f)
            for p in problems:
                print(f"CHECK: {p}")
            print("CHECK OK: live Teka egress rules equal the rendered rule-set" if not problems else "CHECK FAILED")
            return 0 if not problems else 3
        if op == "test":
            rc, _ = h.run(["iptables-restore", "--test", "--noflush"], restore_text(rules))
            print(f"iptables-restore --test rc={rc} (no change made)")
            return 0 if rc == 0 else 3
        # apply
        if confirm != f"egress:{digest[:12]}":
            raise Refused(f"confirmation must be exactly --confirm=egress:{digest[:12]} (bound to these exact rules)")
        pre = h.preconditions(f)
        if pre:
            raise Refused("; ".join(pre))
        if f.get("teka_chain") != "absent":
            raise Refused(f"{CHAIN} already exists: run `check`, or `remove` first to replace it deliberately")
        if h.run(["iptables-restore", "--test", "--noflush"], restore_text(rules))[0] != 0:
            raise Refused("iptables-restore --test rejected the rule-set")
        done: List[str] = []
        for r in rules:
            if r.startswith("-A DOCKER-USER"):
                continue
            rc, _ = h.ipt(*_split_quoted(r))
            if rc != 0:
                h.ipt("-F", CHAIN)
                h.ipt("-X", CHAIN)
                print(f"FAILED at `{r}`; {CHAIN} removed again (jump was not inserted, traffic unaffected)", file=sys.stderr)
                return 4
            done.append(r)
        # The jump goes in LAST, at position 1, so traffic enters only a complete chain.
        for i, r in enumerate([r for r in rules if r.startswith("-A DOCKER-USER")]):
            spec = r.split(" ", 2)[2].split()
            if h.ipt("-I", "DOCKER-USER", str(i + 1), *spec)[0] != 0:
                print("FAILED inserting the jump; run remove --confirm=remove:TEKA-EGRESS", file=sys.stderr)
                return 4
        _, chain_s = h.ipt("-S", CHAIN)
        _, user_s = h.ipt("-S", "DOCKER-USER")
        problems = compare(rules, chain_s, user_s)
        print(json.dumps({"kind": "teka-egress-apply/1", "ruleset_sha256": digest, "rules": len(done), "verified": not problems}))
        return 0 if not problems else 4
    except Refused as e:
        print(f"REFUSE: {e} (nothing changed)", file=sys.stderr)
        return 3
    except ValueError as e:
        print(f"REFUSE: {e}", file=sys.stderr)
        return 3


def _split_quoted(rule: str) -> List[str]:
    """Split an iptables -S rule into argv, keeping a quoted --log-prefix value as one argument (quotes removed)."""
    out: List[str] = []
    for m in re.finditer(r'"([^"]*)"|(\S+)', rule):
        out.append(m.group(1) if m.group(1) is not None else m.group(2))
    return out


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
