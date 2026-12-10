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


class ComposeProtection(unittest.TestCase):
    def test_web_is_capped_and_hardened(self):
        y = read("compose.production.yaml")
        for needle in ("mem_limit: 512m", "memswap_limit: 512m", "cpus: 0.75", "pids_limit: 256", "read_only: true", "cap_drop: [ALL]",
                       "no-new-privileges:true", "pull_policy: never", "container_name: tootiye-prod-web", "name: tootiye-prod",
                       'max-size: "10m"'):
            self.assertIn(needle, y, needle)

    def test_migrators_are_capped(self):
        for f in ("compose.migrator.yaml", "compose.migrator-v2.yaml"):
            y = read(f)
            self.assertIn("mem_limit: 384m", y, f)
            self.assertIn("cpus: 0.5", y, f)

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
    DESTRUCTIVE = re.compile(r"\b(system\s+prune|volume\s+(rm|prune)|network\s+(rm|prune)|image\s+(rm|prune)|rmi\b|compose\b[^\n]*\s(down|rm)\b|"
                             r"DROP\s+DATABASE|ALTER\s+SYSTEM|systemctl\s+(stop|disable|restart)\s+(?!teka))", re.I)

    def test_release_and_db_tools_never_name_a_neighbour_or_a_destructive_verb(self):
        for f in self.TOOLS:
            code = "\n".join(code_lines(read(f)))
            self.assertIsNone(NEIGHBOURS.search(code), f)
            m = self.DESTRUCTIVE.search(code)
            self.assertIsNone(m, (f, m and m.group(0)))

    def test_guard_lists_name_neighbours_only_to_refuse_them(self):
        for f in ("backup/teka_restore_rehearsal.py", "backup/teka_backup_receipt.py"):
            for l in code_lines(re.sub(r'"""[\s\S]*?"""', "", read(f))):
                if NEIGHBOURS.search(l):
                    self.assertRegex(l, r"FORBIDDEN|forbidden|refus|Refus", (f, l[:120]))

    def test_db_provisioning_is_teka_only(self):
        sql = "\n".join(l for l in read("db/provision-teka-production.sql").splitlines() if not l.lstrip().startswith("--"))
        for m in re.finditer(r"(?i)(CREATE\s+ROLE|CREATE\s+DATABASE|ON\s+DATABASE|ALTER\s+ROLE)\s+(\w+)", sql):
            self.assertTrue(m.group(2).startswith("teka_") or m.group(2).upper() == "TEKA_PRODUCTION", m.group(0))
        for attr in ("NOSUPERUSER", "NOCREATEDB", "NOCREATEROLE", "NOREPLICATION", "NOBYPASSRLS"):
            self.assertEqual(len(re.findall(r"CREATE ROLE teka_\w+\s+WITH[^;]*" + attr, sql)), 4, attr)
        self.assertIn("CONNECTION LIMIT 16", sql)  # database-wide cap: cannot exhaust the shared cluster's connections
        hba = [l for l in code_lines(read("db/pg_hba.teka.conf"))]
        self.assertTrue(all(l.split()[1] == "teka_production" for l in hba), hba)


if __name__ == "__main__":
    unittest.main(verbosity=2)
