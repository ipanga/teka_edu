#!/usr/bin/env python3
"""Policy tests for the release workflows (standard library only; text-level, no YAML library; ``python3 -I``).

They pin the security-relevant shape of .github/workflows/release-candidate.yml and release-approval.yml and their
agreement with deploy/ovh/web/teka_release.py. Local only: this is NOT a GitHub run (Gate D items stay unverified).
"""

import os
import re
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fixtures  # noqa: E402

T = fixtures.load_tool()
WEB_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(WEB_DIR)))
WORKFLOWS = os.path.join(ROOT, ".github", "workflows")
CANDIDATE = os.path.join(WORKFLOWS, "release-candidate.yml")
APPROVAL = os.path.join(WORKFLOWS, "release-approval.yml")


def read(path):
    with open(path) as handle:
        return handle.read()


def jobs(text):
    """Map job id -> its text block (top-level `jobs:` children at two-space indent)."""
    body = text.split("\njobs:\n", 1)[1]
    found = {}
    for match in re.finditer(r"^  ([a-z][a-z0-9_-]*):\n((?:    .*\n|\s*\n)*)", body, re.M):
        found[match.group(1)] = match.group(2)
    return found


def run_blocks(text):
    """Every `run:` script (block scalars and single lines)."""
    lines = text.split("\n")
    blocks = []
    i = 0
    while i < len(lines):
        match = re.match(r"^(\s*)(?:- )?run: ?(.*)$", lines[i])
        if match:
            indent = len(match.group(1))
            head = match.group(2).strip()
            if head in ("|", ">-", ">", "|-"):
                body = []
                i += 1
                while i < len(lines) and (not lines[i].strip() or len(lines[i]) - len(lines[i].lstrip()) > indent):
                    body.append(lines[i])
                    i += 1
                blocks.append("\n".join(body))
                continue
            blocks.append(head)
        i += 1
    return blocks


class CommonPolicy(unittest.TestCase):
    def each(self):
        for path in (CANDIDATE, APPROVAL):
            yield os.path.basename(path), read(path)

    def test_least_privilege_and_no_secrets(self):
        for name, text in self.each():
            with self.subTest(name):
                self.assertRegex(text, r"\npermissions: \{\}\n", "top-level permissions must be empty")
                self.assertNotIn("secrets.", text)
                self.assertNotIn("id-token", text)
                self.assertNotIn("packages: write", text)
                self.assertNotIn("contents: write", text)
                self.assertNotIn("pull_request_target", text)
                for job, block in jobs(text).items():
                    self.assertRegex(block, r"\n    permissions:", "%s job %s lacks explicit permissions" % (name, job))
                    self.assertIn("runs-on: ubuntu-24.04", block)

    def test_actions_pinned_by_sha(self):
        for name, text in self.each():
            for ref in re.findall(r"uses: (\S+)", text):
                with self.subTest(name=name, ref=ref):
                    self.assertRegex(ref, r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+@[0-9a-f]{40}$")
            for block in re.findall(r"uses: actions/checkout@\S+.*\n(?:.*\n){0,3}", text):
                self.assertIn("persist-credentials: false", block)

    def test_no_expression_injection_or_remote_action_in_run(self):
        forbidden = re.compile(r"\b(ssh|scp|rsync|curl|wget|docker (push|login)|gh (workflow|release|secret)|"
                               r"compose|kubectl|registry|--push|type=registry)\b")
        for name, text in self.each():
            blocks = run_blocks(text)
            self.assertEqual(len(blocks), text.count("run: "), "a run: block was not parsed in %s" % name)
            self.assertTrue(any("python3 -I" in block for block in blocks))
            for block in blocks:
                with self.subTest(name=name, block=block[:60]):
                    self.assertNotIn("${{", block, "inputs/contexts must reach scripts through env:")
                    self.assertIsNone(forbidden.search(block))

    def test_tool_path_and_constants_agree(self):
        for name, text in self.each():
            self.assertIn("TOOL: deploy/ovh/web/teka_release.py", text)
            self.assertIn("RELEASE_BRANCH: " + T.RELEASE_BRANCH, text)
        self.assertTrue(os.path.isfile(os.path.join(ROOT, "deploy", "ovh", "web", "teka_release.py")))
        self.assertEqual(T.CANDIDATE_WORKFLOW_PATH, ".github/workflows/release-candidate.yml")

    def test_no_duplicate_release_tooling_in_the_tree(self):
        # In the repository the release workflows sit beside the (unchanged-gate) quality workflow, and nothing else.
        self.assertEqual(sorted(f for f in os.listdir(WORKFLOWS)),
                         ["quality.yml", "release-approval.yml", "release-candidate.yml"])
        for duplicate in ("ops/ovh", "scripts/release/oci-attestations.py",
                          ".github/workflows/ovh-candidate.yml", ".github/workflows/ovh-production-approval.yml"):
            self.assertFalse(os.path.exists(os.path.join(ROOT, duplicate)), duplicate)


class CandidatePolicy(unittest.TestCase):
    text = read(CANDIDATE)

    def test_triggers(self):
        on = self.text.split("\non:\n", 1)[1].split("\npermissions:", 1)[0]
        self.assertIn('branches:\n      - "codex/phase4-ovh-production-readiness"\n  workflow_dispatch:', on)
        self.assertNotIn("pull_request", on)
        self.assertNotIn("schedule", on)

    def test_job_names_are_the_tool_contract(self):
        found = jobs(self.text)
        self.assertEqual(sorted(found), sorted(T.CANDIDATE_JOBS))
        for job, block in found.items():
            self.assertIn("    name: %s\n" % job, block)
            self.assertNotIn("environment:", block)

    def test_two_targets_attested_and_pinned(self):
        build = jobs(self.text)["build"]
        self.assertIn("for target in runtime production-migrator", build)
        for name, target, title in T.IMAGES:
            self.assertIn(title, build)
        self.assertIn("--provenance=mode=max", build)
        self.assertIn('--sbom="generator=$SBOM_GENERATOR"', build)
        self.assertIn("--provenance=false --sbom=false --tag", build)
        self.assertIn("type=docker,dest=out/", build)
        self.assertIn('type=oci,dest=$RUNNER_TEMP/oci/', build)
        for key in ("BUILDKIT_IMAGE", "SBOM_GENERATOR"):
            value = re.search(r"\n  %s: (\S+)\n" % key, self.text).group(1)
            self.assertRegex(value, T.IMAGE_REF_RE.pattern)
        self.assertIn("overwrite: false", build)
        self.assertIn("write-manifest", build)

    def test_gate_binds_dispatch_to_branch_head_and_workflow(self):
        gate = jobs(self.text)["gate"]
        for needle in ('[ "$GITHUB_SHA" = "$sha" ]', '[ "$GITHUB_WORKFLOW_SHA" = "$sha" ]',
                       'refs/heads/$RELEASE_BRANCH', 'refs/heads/$REHEARSAL_BRANCH', "check-quality-run"):
            self.assertIn(needle, gate)
        self.assertIn("--expect-attempt", jobs(self.text)["recheck"])

    def test_quality_pattern_accepts_only_phase4_branches(self):
        pattern = re.compile(re.search(r"QUALITY_BRANCH_PATTERN: '([^']+)'", self.text).group(1))
        self.assertTrue(pattern.match("codex/phase4-ovh-production-readiness"))
        for branch in ("main", "codex/phase3e-x", "codex/phase4-x\n", "codex/phase4/../main"):
            self.assertIsNone(pattern.match(branch), branch)


class ApprovalPolicy(unittest.TestCase):
    text = read(APPROVAL)

    def test_manual_only(self):
        on = self.text.split("\non:\n", 1)[1].split("\npermissions:", 1)[0]
        self.assertTrue(on.lstrip().startswith("workflow_dispatch:"))
        self.assertNotRegex(on, r"\n  (push|pull_request|schedule|workflow_run)")

    def test_environment_only_on_the_no_permission_approve_job(self):
        found = jobs(self.text)
        self.assertEqual(sorted(found), ["approve", "prerequisites", "record"])
        code = "\n".join(line for line in self.text.split("\n") if not line.lstrip().startswith("#"))
        self.assertEqual(len(re.findall(r"^\s*environment:", code, re.M)), 1)
        self.assertIn("environment: production", found["approve"])
        self.assertIn("permissions: {}", found["approve"])
        self.assertIn("needs: prerequisites", found["approve"])
        self.assertIn("needs: [prerequisites, approve]", found["record"])
        self.assertNotIn("uses:", found["approve"])

    def test_prerequisites_before_environment_and_recorded_approval_required(self):
        found = jobs(self.text)
        self.assertIn("check-approval-prerequisites", found["prerequisites"])
        self.assertIn("digest-mismatch: error", found["prerequisites"])
        self.assertIn("record-approval", found["record"])
        self.assertIn("digest-mismatch: error", found["record"])
        self.assertIn("overwrite: false", found["record"])
        self.assertIn("record_sha256", found["record"])
        for key in ("web_archive_sha256", "web_image_id", "migrator_archive_sha256", "migrator_image_id"):
            self.assertIn("inputs.%s" % key, found["prerequisites"])

    def test_approver_is_an_individual_login(self):
        login = re.search(r"\n  PRODUCTION_APPROVER: (\S+)\n", self.text).group(1)
        self.assertRegex(login, T.LOGIN_RE.pattern)


QUALITY = os.path.join(WORKFLOWS, "quality.yml")
LAB_TESTS = os.path.join(ROOT, "tests", "integration", "production-purpose.test.ts")


class QualityPolicy(unittest.TestCase):
    """quality.yml must carry every mandatory gate the release tool requires (QUALITY_REQUIRED_STEPS), and the
    production-purpose lab must stay a separate, disposable, loopback-only cluster with scoped clean-up."""

    text = read(QUALITY)

    def test_mandatory_jobs_and_named_steps_exist_exactly_once(self):
        found = jobs(self.text)
        self.assertEqual(sorted(found), sorted(T.QUALITY_REQUIRED_JOBS))
        for job, names in T.QUALITY_REQUIRED_STEPS:
            for name in names:
                with self.subTest(job=job, step=name):
                    self.assertEqual(found[job].count("      - name: %s\n" % name), 1)
                    self.assertEqual(self.text.count("- name: %s\n" % name), 1)

    def test_no_secret_write_permission_or_deploy_verb(self):
        self.assertIn("\npermissions:\n  contents: read\n", self.text)
        self.assertNotIn("secrets.", self.text)
        self.assertNotIn("id-token", self.text)
        self.assertNotRegex(self.text, r"(packages|contents|actions): write")
        self.assertNotIn("pull_request_target", self.text)
        self.assertNotIn("environment:", self.text)
        for ref in re.findall(r"uses: (\S+)", self.text):
            self.assertRegex(ref, r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+@[0-9a-f]{40}$")
        forbidden = re.compile(r"\b(ssh|scp|rsync|curl|wget|docker (push|login|pull)|gh |kubectl|--push)\b")
        for block in run_blocks(self.text):
            with self.subTest(block=block[:60]):
                self.assertNotIn("${{", block)
                self.assertIsNone(forbidden.search(block))

    def test_lab_is_a_separate_disposable_loopback_cluster(self):
        lab = jobs(self.text)["production-purpose-lab"]
        self.assertNotIn("postgres:\n", lab.split("    env:\n", 1)[0], "the lab job must not use a service cluster")
        for needle in ("-c cluster_name=teka_s3_lab", "--tmpfs /var/lib/postgresql/data", '-p "127.0.0.1:$LAB_PORT:5432"',
                       'ss -Hltn "( sport = :$LAB_PORT )"', "-e POSTGRES_PASSWORD -e POSTGRES_USER",
                       'TEKA_PRODUCTION_PURPOSE_LAB: "1"', "tests/integration/production-purpose.test.ts",
                       "c.total===21&&c.passed===21&&c.failed===0&&c.pending===0&&c.todo===0",
                       "        if: always()\n", 'docker rm -f -v "$LAB_CONTAINER"', "teka_s3_lab|0"):
            self.assertIn(needle, lab)
        # The password never reaches argv: `-e NAME` without a value, the value only in the environment.
        self.assertNotRegex(lab, r"-e POSTGRES_PASSWORD=")
        self.assertIn("LAB_LABEL: teka.lab=s3-production-purpose", lab)
        self.assertIn('= "s3-production-purpose" ]', lab)
        self.assertNotIn("prune", lab)

    def test_the_lab_file_has_exactly_the_21_required_cases(self):
        text = read(LAB_TESTS)
        self.assertEqual(len(re.findall(r"^\s*(?:it|test)(?:\.each|\.skip|\.only|\.todo)?\(", text, re.M)), 21)
        self.assertNotRegex(text, r"\b(?:it|test|describe)\.(?:only|todo)\(")
        self.assertIn("current_setting('cluster_name')", text)
        self.assertIn('!== "teka_s3_lab"', text)

    def test_ops_job_runs_every_pure_suite_offline(self):
        ops = jobs(self.text)["release-ops-tests"]
        self.assertNotIn("services:", ops)
        for needle in ("python3 -I deploy/ovh/web/tests/test_teka_release.py",
                       "python3 -I deploy/ovh/web/tests/test_workflows.py",
                       "python3 -I deploy/ovh/backup/tests/run_all.py", "--with-network-suites",
                       'TEKA_MIGRATIONS_GUARD_SHALLOW_CLONE: "1"',
                       "--network none --hostname vps-test", "/src/deploy/ovh/web/tests/test-teka-release.sh",
                       "bash -n"):
            self.assertIn(needle, ops)


if __name__ == "__main__":
    unittest.main(verbosity=1)
