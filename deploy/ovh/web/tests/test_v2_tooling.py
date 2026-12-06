#!/usr/bin/env python3
"""Contract tests for the Phase 05-C V2 release tooling (standard library only; text-level; ``python3 -I``).

They pin the agreement between teka-release.sh, the reviewed Compose overlay, the one-shot signed-operator Compose file, the
application's own constants (src/server/v2/feature.ts, pilot/media.ts) and the operator (scripts/v2/release-lib.ts). The
behaviour of teka-release.sh itself is tested by test-teka-release.sh (fake Docker, disposable container). Local only.
"""

import json
import os
import re
import unittest

WEB_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OVH = os.path.dirname(WEB_DIR)
ROOT = os.path.dirname(os.path.dirname(OVH))


def read(*parts):
    with open(os.path.join(ROOT, *parts)) as handle:
        return handle.read()


def strip_comments(text):
    return "\n".join(line for line in text.split("\n") if not line.lstrip().startswith("#"))


TOOL = read("deploy", "ovh", "web", "teka-release.sh")
DBOPS = read("deploy", "ovh", "web", "teka-dbops.sh")
OVERLAY = read("deploy", "ovh", "compose.v2-release.yaml")
OPERATOR = read("deploy", "ovh", "compose.migrator-v2.yaml")
MIGRATOR = read("deploy", "ovh", "compose.migrator.yaml")
BASE = read("deploy", "ovh", "compose.production.yaml")
FEATURE = read("src", "server", "v2", "feature.ts")
MEDIA = read("src", "server", "v2", "pilot", "media.ts")
LIB = read("scripts", "v2", "release-lib.ts")
OPERATOR_TS = read("scripts", "operator", "v2-release.ts")
RUNBOOK = read("docs", "v2-phase05c", "PRODUCTION-RUNBOOK.md")


def const(text, name):
    return re.search(r'export const %s = "([^"]+)"' % name, text).group(1)


class OverlayContract(unittest.TestCase):
    def test_flag_values_are_the_applications(self):
        self.assertIn("TEKA_V2_RELEASE_OPT_IN=canonical_pilot", TOOL)
        self.assertIn("TEKA_V2_RELEASE_CONFIRM_OPT_IN=invited_households_only", TOOL)
        self.assertEqual(const(FEATURE, "V2_RELEASE_FLAG"), "canonical_pilot")
        self.assertEqual(const(FEATURE, "V2_RELEASE_CONFIRM"), "invited_households_only")

    def test_overlay_variables_are_the_applications(self):
        for env in (const(MEDIA, "PILOT_MEDIA_RELEASE_ROOT_ENV"), const(MEDIA, "PILOT_MEDIA_RELEASE_COMMON_ENV"), "TEKA_V2_RELEASE", "TEKA_V2_RELEASE_CONFIRM"):
            self.assertRegex(OVERLAY, r"(?m)^      %s: " % env, env)

    def test_defaults_are_disabled(self):
        self.assertIn("TEKA_V2_RELEASE: ${TEKA_V2_RELEASE_OPT_IN:-}", OVERLAY)
        self.assertIn("TEKA_V2_RELEASE_CONFIRM: ${TEKA_V2_RELEASE_CONFIRM_OPT_IN:-}", OVERLAY)
        self.assertIn("${TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256_OPT_IN:-}", OVERLAY)

    def test_mount_is_read_only_digest_store_and_matches_the_tool(self):
        target = re.search(r"target: (\S+)", OVERLAY).group(1)
        self.assertEqual(target, "/srv/teka-v2-release-media")
        self.assertIn("TEKA_V2_RELEASE_MEDIA_ROOT: " + target, OVERLAY)
        self.assertIn("V2_MOUNT=" + target, TOOL)
        self.assertIn("read_only: true", OVERLAY)
        self.assertIn("create_host_path: false", OVERLAY)
        self.assertEqual(OVERLAY.count("type: bind"), 1)

    def test_overlay_changes_nothing_else(self):
        code = strip_comments(OVERLAY)
        for key in ("image:", "ports:", "privileged", "cap_add", "network_mode", "networks:", "secrets:", "mem_limit", "cpus", "user:", "env_file", "build:", "TEKA_V2_FOUNDATION"):
            self.assertNotIn(key, code, key)
        self.assertEqual(re.findall(r"^  (\w+):$", code, re.M), ["web"])

    def test_base_compose_has_no_v2(self):
        self.assertNotIn("TEKA_V2", BASE)
        self.assertNotIn("v2-release", BASE)


class ToolContract(unittest.TestCase):
    code = strip_comments(TOOL)

    def test_commands_and_confirmations(self):
        for fragment in ("  v2-enable)", "  v2-disable)", "v2-${id:7:12}", "--confirm=v2-disable"):
            self.assertIn(fragment, self.code)

    def test_overlay_is_pinned_and_named_once(self):
        self.assertEqual(self.code.count("compose.v2-release"), 1)
        self.assertIn("V2_OVERLAY_SHA256", self.code)
        # Behaviour, not a count: every overlay use layers on the base file, and the pin is verified in the tool.
        uses = [l for l in self.code.split("\n") if "compose -p" in l and '"$V2_OVERLAY"' in l]
        self.assertGreaterEqual(len(uses), 1)
        for l in uses:
            self.assertIn('-f "$COMPOSE_FILE" -f "$V2_OVERLAY"', l)  # [ -f "$V2_OVERLAY" ] file tests are not uses
        self.assertIn('= "$V2_OVERLAY_PIN"', self.code)

    def test_close_precedes_every_base_only_recreate(self):
        restore = self.code.split("restore_previous() {", 1)[1].split("\n}\n", 1)[0]
        self.assertLess(restore.index("v2_close restore"), restore.index("teka_compose"))
        deploy = self.code.split("  deploy)", 1)[1].split("  rollback)", 1)[0]
        self.assertLess(deploy.index("v2_close deploy"), deploy.index('write_kv "$STATE/previous"'))
        self.assertLess(deploy.index("v2_close deploy"), deploy.index('teka_compose "$next" up'))

    def test_deploy_and_restore_never_use_the_overlay(self):
        for block in (self.code.split("  deploy)", 1)[1].split("  rollback)", 1)[0], self.code.split("restore_previous() {", 1)[1].split("\n}\n", 1)[0]):
            self.assertNotIn("v2_compose", block)
            self.assertNotIn("V2_OVERLAY", block)

    def test_release_tool_runs_no_operator_or_database_work(self):
        for word in ("v2-release.ts", "tsx", "compose.migrator", "psql", "TEKA_V2_RELEASE_PRODUCTION"):
            self.assertNotIn(word, self.code, word)

    def test_enable_consumes_no_approval(self):
        enable = self.code.split("  v2-enable)", 1)[1].split("  v2-disable)", 1)[0]
        self.assertNotIn("consume ", enable)
        self.assertNotIn("first_release_gate", enable)
        self.assertIn("begin_mutation", enable)  # same lock as load/deploy/rollback


class OperatorComposeContract(unittest.TestCase):
    code = strip_comments(OPERATOR)

    def test_entrypoint_is_fixed_to_the_production_operator(self):
        self.assertIn('entrypoint: ["node_modules/.bin/tsx", "scripts/operator/v2-release.ts", "--production"]', self.code)
        self.assertIn("--production", OPERATOR_TS)
        self.assertNotIn("sh", re.findall(r'entrypoint: \[(.*)\]', self.code)[0].replace("tsx", ""))

    def test_environment_matches_the_operator_guard(self):
        self.assertEqual(const(LIB, "PRODUCTION_OPT_IN_VALUE"), "canonical_production_owner_signed")
        self.assertIn("TEKA_V2_RELEASE_PRODUCTION: canonical_production_owner_signed", self.code)
        self.assertEqual(const(LIB, "PRODUCTION_OPT_IN_ENV"), "TEKA_V2_RELEASE_PRODUCTION")
        self.assertEqual(const(LIB, "PRODUCTION_APPROVER_KEY_ENV"), "TEKA_V2_PRODUCTION_APPROVER_KEY_SHA256")
        self.assertIn("TEKA_V2_PRODUCTION_APPROVER_KEY_SHA256: ${TEKA_V2_PRODUCTION_APPROVER_KEY_SHA256:?", self.code)
        self.assertIn("TEKA_EXPECTED_SYSTEM_IDENTIFIER: ${TEKA_EXPECTED_SYSTEM_IDENTIFIER:?", self.code)
        self.assertIn("TEKA_ENV: production", self.code)
        self.assertIn("TEKA_CONFIRM_DATABASE: teka_production", self.code)

    def test_no_rehearsal_gate_or_database_override(self):
        for word in ("TEKA_V2_RELEASE_EXERCISE", "DATABASE_URL", "DATABASE_MIGRATOR_URL", "PGSSL", "NODE_TLS", "NODE_EXTRA_CA_CERTS", "PGHOST", "env_file", "ports:", "privileged", "network_mode", "cap_add"):
            self.assertNotIn(word, self.code, word)

    def test_same_hardening_secrets_and_network_as_the_migrator(self):
        for line in ('pull_policy: never', 'user: "1000:1000"', "read_only: true", "cap_drop: [ALL]", 'security_opt: ["no-new-privileges:true"]',
                     "mem_limit: 384m", "memswap_limit: 384m", "cpus: 0.5", "pids_limit: 128", "networks: [teka-prod-db-egress]",
                     "source: teka_migrator_database_url", "target: teka_db_ca.pem", "name: teka-prod-dbops"):
            self.assertIn(line, self.code, line)
            self.assertIn(line, strip_comments(MIGRATOR), line)
        self.assertNotIn("admin", self.code.lower())

    def test_inputs_and_media_are_read_only_binds_that_must_exist(self):
        self.assertEqual(self.code.count("type: bind"), 2)
        self.assertEqual(self.code.count("read_only: true"), 3)  # root filesystem + two binds
        self.assertEqual(self.code.count("create_host_path: false"), 2)
        self.assertIn("target: /srv/teka-v2-release-media", self.code)
        self.assertIn("target: /v2in", self.code)

    def test_one_shot_interactive(self):
        self.assertIn("tty: true", self.code)
        self.assertIn("stdin_open: true", self.code)
        self.assertNotIn("restart:", self.code)
        self.assertNotIn("container_name", self.code)


class MigratorImageClosure(unittest.TestCase):
    """The production-migrator image must carry what the signed operator imports at run time (and nothing broad)."""

    dockerfile = strip_comments(read("Dockerfile"))
    stage = dockerfile.split("AS production-migrator", 1)[1].split("\nFROM ", 1)[0]
    package = json.loads(read("tools", "production-migrator", "package.json"))
    lock = json.loads(read("tools", "production-migrator", "package-lock.json"))["packages"]
    root_lock = json.loads(read("package-lock.json"))["packages"]

    def closure_sources(self):
        """Operator + library + everything under src/ that the image copies (src is copied whole)."""
        texts = [OPERATOR_TS, LIB, read("scripts", "db", "production", "production-db.ts")]
        for base, _, names in os.walk(os.path.join(ROOT, "src")):
            texts += [open(os.path.join(base, n)).read() for n in names if n.endswith(".ts")]
        return "\n".join(texts)

    def test_every_imported_package_is_declared_and_locked_identically(self):
        used = set(re.findall(r'from "((?:@[^/"]+/)?[^./@"][^/"]*)', self.closure_sources())) - {"node"}
        used = {u for u in used if not u.startswith("node:")}
        runtime = used & set(self.root_lock_names())
        for name in ("pg", "zod", "drizzle-orm"):
            self.assertIn(name, self.package["dependencies"], name)
            entry = self.lock["node_modules/" + name]
            self.assertEqual(entry["version"], self.root_lock["node_modules/" + name]["version"], name)
            self.assertEqual(entry["integrity"], self.root_lock["node_modules/" + name]["integrity"], name)
        for name in runtime & {"pg", "zod", "drizzle-orm"}:
            self.assertIn(name, self.package["dependencies"], name)
        self.assertEqual(self.package["dependencies"]["zod"], "4.6.7")

    def root_lock_names(self):
        return [k[len("node_modules/"):] for k in self.root_lock if k.startswith("node_modules/") and k.count("node_modules/") == 1]

    def test_operator_import_closure_has_no_undeclared_package(self):
        # Operator, library and the production database module import only these packages (plus node: builtins).
        direct = "\n".join([OPERATOR_TS, LIB, read("scripts", "db", "production", "production-db.ts")])
        for name in set(re.findall(r'from "((?:@[^/"]+/)?[^./@"][^/"]*)', direct)):
            if name.startswith("node:"):
                continue
            self.assertIn(name, self.package["dependencies"], "imported but not in the migrator manifest: " + name)

    def test_foundations_directory_is_copied_exactly(self):
        self.assertRegex(self.stage, r"(?m)^COPY content/v2/foundations \./content/v2/foundations$")
        self.assertIn(const(read("src", "server", "v2", "application", "importer.ts"), "FOUNDATIONS_DIR"), "content/v2/foundations")
        self.assertNotRegex(self.stage, r"(?m)^COPY (content|\.|public|docs)\s")
        self.assertNotRegex(self.stage, r"(?m)^COPY\s+(content|content/|content/v2|content/v2/)\s")

    def test_operator_files_are_copied_without_test_helpers_or_broad_dirs(self):
        for f in ("scripts/operator/v2-release.ts", "scripts/v2/release-lib.ts"):
            self.assertIn("COPY %s ./%s" % (f, f), self.stage, f)
        self.assertNotRegex(self.stage, r"(?m)^COPY\s+(scripts|tests|e2e|tools)(/\s|\s)")
        for banned in ("tests", "e2e", "public", "content/v2/media", "drizzle-kit"):
            self.assertNotIn(" %s " % banned, self.stage)

    def test_lock_checker_still_requires_root_identity(self):
        checker = read("tools", "production-migrator", "check-lock.mjs")
        self.assertIn('["drizzle-orm", "pg", "tsx", "zod"]', checker)
        self.assertIn("not in root lock", checker)


def shell_function(text, name):
    one_line = re.search(r"(?m)^" + re.escape(name) + r"\(\) \{[^\n]*\}( #[^\n]*)?$", text)
    if one_line:
        return one_line.group(0)
    match = re.search(r"(?ms)^" + re.escape(name) + r"\(\) \{[^\n]*\n.*?^\}$", text)
    return match.group(0) if match else None


class DbopsLauncherContract(unittest.TestCase):
    """B1/B2 (Phase 05-C closure): teka-dbops.sh is the only launcher of the two migrator Compose files."""

    code = strip_comments(DBOPS)

    def test_shared_helpers_are_byte_identical_to_the_release_tool(self):
        for name in ("trusted", "conf_get", "conf_opt", "is_image_id", "is_sha", "is_hex64", "kv_get", "kv_has",
                     "proc_start", "image_local_id", "image_meta", "approval_mode", "lock_owner_bytes", "lock_publish"):
            mine, theirs = shell_function(DBOPS, name), shell_function(TOOL, name)
            self.assertIsNotNone(mine, name)
            self.assertEqual(mine, theirs, name)

    def test_same_ambient_environment_scrub(self):
        scrub = "COMPOSE_*|DOCKER_*|BUILDX_*|BUILDKIT_*|TEKA_*|PYTHON*|LD_*|BASH_ENV|ENV|CDPATH|GLOBIGNORE|RELEASE_*) unset"
        self.assertIn(scrub, TOOL)
        self.assertIn(scrub, DBOPS)

    def test_image_comes_only_from_verified_evidence(self):
        self.assertIn('ev="$STATE/approved/$sha.env"', self.code)
        self.assertIn('mig=$(kv_get "$ev" MIGRATOR_IMAGE_ID)', self.code)
        self.assertIn('is_image_id "$mig" || die', self.code)
        self.assertIn('"$MIGRATOR_TITLE:$sha" || true)" = "$mig" ] || die', self.code)
        self.assertEqual(self.code.count("TEKA_MIGRATOR_IMAGE="), 1)
        self.assertIn('TEKA_MIGRATOR_IMAGE="$MIG"', self.code)

    def test_both_compose_files_are_pinned_and_rendered(self):
        for key in ("MIGRATOR_COMPOSE_SHA256", "V2_OPERATOR_COMPOSE_SHA256"):
            self.assertIn(key, self.code)
        self.assertIn("config --images", self.code)
        self.assertIn('[ "$out" = "$MIG" ] || die', self.code)
        self.assertIn("--env-file /dev/null", self.code)

    def test_input_is_confined_and_symlink_free(self):
        body = shell_function(DBOPS, "input_dir")
        for fragment in ('INPUT_BASE="$ROOT/operator-input"', 'pwd -P', '-type l', '-perm -002', '! -user "$EUID_NOW"'):
            self.assertIn(fragment, DBOPS if fragment.startswith("INPUT_BASE") else body, fragment)

    def test_separate_lock_and_web_lock_respected(self):
        self.assertIn('LOCK="$STATE/.dbops-lock"', self.code)
        self.assertIn('[ ! -e "$STATE/.lock" ] || die', self.code)

    def test_own_lock_is_taken_before_the_web_lock_is_checked(self):
        # post-closure review 2: acquire-then-check in both tools, so interleaved operations never both proceed
        body = shell_function(DBOPS, "take_lock")
        self.assertLess(body.index('lock_publish "$LOCK"'), body.index('trap release_lock EXIT'))
        self.assertLess(body.index('trap release_lock EXIT'), body.index('[ ! -e "$STATE/.lock" ] || die'))
        for cmd in ("deploy)", "v2-enable)"):
            branch = TOOL[TOOL.index("\n  " + cmd):]
            self.assertLess(branch.index("begin_mutation"), branch.index("no_dbops"), cmd)

    def test_captures_that_can_refuse_end_the_capture(self):
        # post-closure review 3: errexit is off inside $(...); a refusal there must not degrade to an empty value
        self.assertIn('common=$(conf_opt V2_COMMON_MANIFEST_SHA256 "") || exit 1', DBOPS)
        self.assertIn("root=$(conf_get V2_MEDIA_ROOT) || exit 1", DBOPS)
        self.assertIn("mode=$(approval_mode) || exit 1", DBOPS)
        self.assertEqual(len(re.findall(r"(?m)^\s*local mode\b", strip_comments(shell_function(DBOPS, "migrator_image")))), 0)

    def test_compose_files_name_the_launcher_and_no_manual_form(self):
        for text in (MIGRATOR, OPERATOR):
            self.assertIn("teka-dbops.sh", text)
            self.assertNotIn("--env-file <root>/dbops.env", text)


class LockRecoveryContract(unittest.TestCase):
    """Post-closure review 1/10: v2-disable moves aside only the lock instance it judged, and never nests a put-back."""

    body = shell_function(TOOL, "lock_recover_stale")

    def test_single_observation_and_serialised(self):
        self.assertIn("flock -n 8", self.body)
        self.assertEqual(self.body.count("lock_owner_bytes \"$STATE/.lock\""), 1)
        self.assertIn('holder=$(lock_holder_of "$bytes")', self.body)
        self.assertNotIn("find \"$STATE/.lock\" -maxdepth 0 -mmin", self.body)

    def test_moves_are_no_clobber_and_identity_checked(self):
        self.assertEqual(len(re.findall(r"\bmv -n -T ", self.body)), 2)
        self.assertIsNone(re.search(r"\bmv (?!-n -T )", self.body))
        self.assertIn('[ "$(lock_id "$aside" || true)" != "$id" ]', self.body)


class LockPublicationContract(unittest.TestCase):
    """Second post-closure review (after 4476507): only complete locks are published; the dry run judges like the real run."""

    def test_lock_is_published_complete_by_a_no_clobber_rename(self):
        body = shell_function(TOOL, "lock_publish")
        self.assertIsNotNone(body)
        body = strip_comments(body)
        self.assertIn('local tmp="$1.new.$$"', body)
        self.assertLess(body.index('mkdir -- "$tmp"'), body.index('> "$tmp/owner"'))
        self.assertLess(body.index('> "$tmp/owner"'), body.index('mv -n -T -- "$tmp" "$1"'))
        self.assertIn('[ ! -e "$tmp" ] && [ "$(lock_owner_bytes "$1")" = "$rec" ]', body)
        self.assertIn("return 2", body)

    def test_no_tool_creates_a_lock_name_directly(self):
        for text in (strip_comments(TOOL), strip_comments(DBOPS)):
            self.assertIsNone(re.search(r'mkdir [^\n]*"\$(STATE/\.lock|LOCK)"', text))
            self.assertNotIn('> "$STATE/.lock/owner"', text)
            self.assertNotIn('> "$LOCK/owner"', text)
        self.assertIn('lock_publish "$STATE/.lock"', shell_function(TOOL, "take_lock"))

    def test_dry_run_uses_the_real_judgement(self):
        disable = TOOL[TOOL.index("\n  v2-disable)"):]
        self.assertIn('lock_recover_stale "$RECOVER" 0', disable)
        self.assertIn('lock_recover_stale "$RECOVER" 1', disable)
        body = shell_function(TOOL, "lock_recover_stale")
        self.assertLess(body.index('stale lock moved aside by v2-disable'), body.index("rc=0; take_lock || rc=$?\n  exec 8>&-\n  if"))


class RunbookContract(unittest.TestCase):
    def test_no_manual_overlay_command(self):
        # Executable command lines only; prose may name the overlay while explaining that the tool replaces the manual step.
        for l in RUNBOOK.split("\n"):
            if l.lstrip().startswith(("docker compose", "$ docker compose")):
                self.assertNotIn("compose.v2-release", l, l)
        self.assertNotIn("dc_over", RUNBOOK)

    def test_documents_the_interface(self):
        for fragment in ("v2-enable", "v2-disable", "V2_MEDIA_ROOT", "V2_OVERLAY_SHA256", "releases/v2.env", "compose.migrator-v2.yaml", "Known gaps"):
            self.assertIn(fragment, RUNBOOK, fragment)

    def test_no_secret_shaped_values(self):
        self.assertIsNone(re.search(r"postgres(ql)?://[^\s<]+:[^\s<]+@", RUNBOOK))
        self.assertIsNone(re.search(r"BEGIN [A-Z ]*PRIVATE KEY", RUNBOOK))


if __name__ == "__main__":
    unittest.main()
