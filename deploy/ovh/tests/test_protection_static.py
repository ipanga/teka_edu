"""Phase 09-A ops task 10 (static, offline): the Teka production kit cannot take resources from, or act on, V1's
neighbours (FootRDC, ActuRDC, SportRDC, MariaDB/WordPress) by construction.

What is checked here is the REVIEWED FILES only; the live hosts are not inspected (that needs an owner-authorized
read-only session, deploy/ovh/RUNBOOK.md §10)."""
import os
import re
import unittest

OVH = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
NEIGHBOURS = re.compile(r"footrdc|sportrdc|acturdc|mariadb|wordpress|wp-", re.I)


def read(rel):
    with open(os.path.join(OVH, rel), encoding="utf-8") as fh:
        return fh.read()


def code_lines(text):
    return [l for l in text.splitlines() if l.strip() and not l.lstrip().startswith("#")]


def services(text, keys_only=False):
    """{service name: its code lines} from the top-level `services:` block (two-space keys), comments dropped; with
    keys_only, {service: the set of its OWN (four-space) keys}, so a nested key such as a bind's read_only is not one."""
    out, cur, inside = {}, None, False
    for l in text.splitlines():
        if not l.strip() or l.lstrip().startswith("#"):
            continue
        if not l.startswith(" "):
            inside, cur = l.rstrip() == "services:", None
            continue
        m = re.match(r"^  ([a-z0-9_-]+):\s*$", l)
        if inside and m:
            cur = m.group(1)
            out[cur] = []
        elif inside and cur:
            out[cur].append((bool(re.match(r"^    [a-z_]+:", l)), l.strip()))
    if keys_only:
        return {k: {x.split(":")[0] for own, x in v if own} for k, v in out.items()}
    return {k: [x for _, x in v] for k, v in out.items()}


class ComposeProtection(unittest.TestCase):
    HARDENING = ("read_only: true", "cap_drop: [ALL]", 'security_opt: ["no-new-privileges:true"]', "pull_policy: never")

    def test_web_is_capped_and_hardened(self):
        y = read("compose.production.yaml")
        sv = services(y)
        self.assertEqual(sorted(sv), ["web"])
        for needle in ("mem_limit: 512m", "memswap_limit: 512m", "cpus: 0.75", "pids_limit: 256", "container_name: tootiye-prod-web",
                       'options: { max-size: "10m", max-file: "3" }') + self.HARDENING:
            self.assertIn(needle, sv["web"], needle)  # an exact setting line INSIDE the web service, not anywhere in the file
        self.assertIn("name: tootiye-prod", code_lines(y)[0] if code_lines(y) else "")

    def test_migrators_are_capped(self):
        for f in ("compose.migrator.yaml", "compose.migrator-v2.yaml"):
            sv = services(read(f))
            self.assertEqual(len(sv), 1, f)
            for name, lines in sv.items():
                for needle in ("mem_limit: 384m", "memswap_limit: 384m", "cpus: 0.5") + self.HARDENING:
                    self.assertIn(needle, lines, (f, name, needle))
                self.assertTrue(any(re.match(r"pids_limit: \d+$", l) and int(l.split()[1]) <= 256 for l in lines), (f, name))

    def test_v2_overlay_cannot_raise_limits_or_add_services(self):
        sv = services(read("compose.v2-release.yaml"), keys_only=True)
        self.assertEqual(sorted(sv), ["web"])
        keys = sv["web"]
        self.assertEqual(keys, {"environment", "volumes"})
        self.assertFalse(keys & {"mem_limit", "memswap_limit", "cpus", "pids_limit", "privileged", "cap_add", "network_mode", "networks",
                                 "user", "read_only", "security_opt", "ports", "devices"}, keys)

    def test_no_shared_volume_and_only_teka_networks(self):
        for f in ("compose.production.yaml", "compose.v2-release.yaml", "compose.migrator.yaml", "compose.migrator-v2.yaml"):
            y = "\n".join(code_lines(read(f)))
            self.assertIsNone(NEIGHBOURS.search(y), f)
            self.assertNotRegex(y, r"(?m)^volumes:", f)  # no named (top-level) volume anywhere
            self.assertNotRegex(y, r"network_mode|privileged|pid: host|ipc: host", f)
            self.assertGreaterEqual(len(re.findall(r"(?m)^  ([a-z0-9-]+):\n    external: true", y)), 1 if "networks:" in y else 0, f)
            for m in re.finditer(r"(?m)^  ([a-z0-9-]+):\n    external: true", y):
                self.assertIn(m.group(1), ("edge", "teka-prod-db-egress"), (f, m.group(1)))
        v2 = read("compose.v2-release.yaml")
        self.assertIn("read_only: true", v2)
        self.assertIn("create_host_path: false", v2)
        self.assertEqual(v2.count("type: bind"), 1)

    def test_v2_overlay_is_opt_in_only(self):
        v2 = read("compose.v2-release.yaml")
        for k in ("TEKA_V2_RELEASE: ${TEKA_V2_RELEASE_OPT_IN:-}", "TEKA_V2_RELEASE_CONFIRM: ${TEKA_V2_RELEASE_CONFIRM_OPT_IN:-}"):
            self.assertIn(k, v2)  # empty unless teka-release.sh v2-enable sets them: V2 off by default


class ScriptProtection(unittest.TestCase):
    TOOLS = ("web/teka-release.sh", "web/teka-dbops.sh", "backup/teka-db-snapshot-job.sh")  # rehearsal/rehearse.sh: local rig, not a production tool
    DESTRUCTIVE = re.compile(r"\b(system\s+prune|volume\s+(rm|prune)|network\s+(rm|prune)|image\s+(rm|prune)|rmi\b|compose\b[^\n]*\s(down|rm|stop|kill)\b|"
                             r"docker\s+(?:container\s+)?(stop|kill|rm|restart|pause|update)\b|"
                             r"DROP\s+(DATABASE|ROLE|OWNED)|ALTER\s+SYSTEM|systemctl\s+(stop|disable|restart|mask)\s+(?!teka))", re.I)

    def test_release_and_db_tools_never_name_a_neighbour_or_a_destructive_verb(self):
        for f in self.TOOLS:
            code = "\n".join(code_lines(read(f)))
            self.assertIsNone(NEIGHBOURS.search(code), f)
            m = self.DESTRUCTIVE.search(code)
            self.assertIsNone(m, (f, m and m.group(0)))

    def test_guard_lists_name_neighbours_only_to_refuse_them(self):
        for f in ("backup/teka_restore_rehearsal.py", "backup/teka_backup_receipt.py"):
            for l in code_lines(re.sub(r'"""[\s\S]*?"""', "", read(f))):
                if NEIGHBOURS.search(l):  # only inside a FORBIDDEN_* constant (a refusal list), nowhere else
                    self.assertRegex(l, r"^FORBIDDEN_[A-Z_]+\s*=", (f, l[:120]))

    def test_db_provisioning_is_teka_only(self):
        sql = "\n".join(l for l in read("db/provision-teka-production.sql").splitlines() if not l.lstrip().startswith("--"))
        for m in re.finditer(r"(?i)(CREATE\s+ROLE|CREATE\s+DATABASE|ON\s+DATABASE|ALTER\s+ROLE)\s+(\w+)", sql):
            self.assertTrue(m.group(2).startswith("teka_") or m.group(2).upper() == "TEKA_PRODUCTION", m.group(0))
        for attr in ("NOSUPERUSER", "NOCREATEDB", "NOCREATEROLE", "NOREPLICATION", "NOBYPASSRLS"):
            self.assertEqual(len(re.findall(r"CREATE ROLE teka_\w+\s+WITH[^;]*" + attr, sql)), 4, attr)
        self.assertIn("CONNECTION LIMIT 16", sql)  # database-wide cap: cannot exhaust the shared cluster's connections
        hba = [l for l in code_lines(read("db/pg_hba.teka.conf"))]
        self.assertTrue(all(l.split()[1] == "teka_production" for l in hba), hba)

    def test_grants_target_teka_roles_only(self):
        for f in ("db/provision-teka-production.sql", "db/provision-teka-preflight-role.sql", "db/provision-teka-recovery-preflight-role.sql"):
            sql = "\n".join(l for l in read(f).splitlines() if not l.lstrip().startswith("--"))
            grants = re.findall(r"(?is)\bGRANT\s+(.*?)\s+TO\s+(:\"role\"|\w+)", sql)
            self.assertTrue(grants, f)
            for what, to in grants:
                self.assertTrue(to.startswith("teka_") or to == ':"role"', (f, what[:60], to))
                self.assertNotRegex(what, r"(?i)\b(SUPERUSER|pg_write_all_data|pg_read_all_data|pg_execute_server_program|pg_signal_backend|"
                                          r"pg_read_server_files|pg_write_server_files|ALL\s+PRIVILEGES|INSERT|UPDATE|DELETE|TRUNCATE)\b", (f, what[:80]))
            for m in re.finditer(r"(?i)^GRANT\s+(\w+)\s+TO\b", sql, re.M):  # role memberships: Teka roles or the stats reader only
                self.assertTrue(m.group(1).startswith("teka_") or m.group(1) == "pg_read_all_stats", m.group(0))
        pre = read("db/provision-teka-preflight-role.sql")
        role = re.search(r"CREATE ROLE :\"role\" WITH ([^;]*);", pre).group(1)
        for attr in ("NOSUPERUSER", "NOCREATEDB", "NOCREATEROLE", "NOREPLICATION", "NOBYPASSRLS", "CONNECTION LIMIT 2"):
            self.assertIn(attr, role)
        self.assertIn("\\set role teka_preflight", pre)
        # TD-85: the recovery-target copy of the role is NOLOGIN, carries no password and the same limits.
        rec = read("db/provision-teka-recovery-preflight-role.sql")
        role = re.search(r"CREATE ROLE teka_preflight WITH ([^;]*);", rec).group(1)
        for attr in ("NOLOGIN", "NOSUPERUSER", "NOCREATEDB", "NOCREATEROLE", "NOREPLICATION", "NOBYPASSRLS", "CONNECTION LIMIT 2"):
            self.assertIn(attr, role)
        code = "\n".join(l for l in rec.splitlines() if not l.lstrip().startswith("--"))
        self.assertNotRegex(code, r"(?i)password|\bLOGIN\b(?<!NOLOGIN)")


if __name__ == "__main__":
    unittest.main(verbosity=2)
