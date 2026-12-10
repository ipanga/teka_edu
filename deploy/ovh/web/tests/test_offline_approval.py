#!/usr/bin/env python3
"""Tests of the owner-signed OFFLINE release approval (P3) in deploy/ovh/web/teka_release.py.

Standard library only; offline; run with ``python3 -I``. Every key is a DISPOSABLE, FICTIONAL ed25519 key generated
per test in a temporary directory with ``ssh-keygen -t ed25519 -N ''`` and deleted afterwards. No real owner key, no
GitHub call (a fake read-only API), no Docker, no host. Imported by test_teka_release.py so the unchanged CI step runs
these cases too.
"""

import copy
import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import types
import unittest
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fixtures  # noqa: E402

T = fixtures.load_tool()
SHA = "1" * 40
R = fixtures.REPO
RID = fixtures.REPO_ID
HOST = "vps-test"
WEB_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(WEB_DIR)))
KEYGEN_ENV = {"PATH": "/usr/bin:/bin", "LC_ALL": "C"}


class FakeApi(object):
    """Read-only GitHub stand-in: exact path -> JSON; anything else is an HTTP 404 refusal (like a 403 / 404)."""

    def __init__(self, routes):
        self.routes = routes
        self.calls = []

    def get(self, path, query=None):
        self.calls.append(path)
        if path not in self.routes:
            raise T.Refused("GitHub API %s returned HTTP 404" % path)
        return copy.deepcopy(self.routes[path])


CHECK_IDS = {"quality": 7001, "production-purpose-lab": 7002, "release-ops-tests": 7003}
SUITE = 5550


def quality_jobs(attempt=1):
    listed = []
    for job, names in T.QUALITY_REQUIRED_STEPS:
        steps = [{"name": "Check out", "status": "completed", "conclusion": "success"}]
        steps += [{"name": n, "status": "completed", "conclusion": "success"} for n in names]
        check_id = CHECK_IDS[job] + 100 * (attempt - 1)
        listed.append({"name": job, "status": "completed", "conclusion": "success", "run_attempt": attempt,
                       "id": check_id, "check_run_url": "https://api.github.com/repos/%s/check-runs/%d" % (R, check_id),
                       "steps": steps})
    return {"total_count": len(listed), "jobs": listed}


def release_ruleset_routes(table, sha=SHA, ruleset_id=None):
    """Official GET shapes (fictional values) of the applied exact-ref ruleset (G_RULESET_APPLIED.md), a ruleset-only
    release branch (`protected: false`, deliberately never relied on) and the latest check runs of quality run 111."""
    ruleset_id = T.APPROVED_RULESET_ID if ruleset_id is None else ruleset_id
    p = "/repos/%s" % R
    params = {"strict_required_status_checks_policy": False, "do_not_enforce_on_create": False,
              "required_status_checks": [{"context": c, "integration_id": T.GITHUB_ACTIONS_APP_ID}
                                         for c in ("quality", "production-purpose-lab", "release-ops-tests")]}
    common = {"id": ruleset_id, "name": T.RULESET_NAME, "target": "branch", "source_type": "Repository",
              "source": R, "enforcement": "active"}
    table[p + "/rulesets"] = [dict(common)]
    table[p + "/rulesets/%d" % ruleset_id] = dict(
        common, bypass_actors=[], current_user_can_bypass="never",
        conditions={"ref_name": {"include": [T.RULESET_REF], "exclude": []}},
        rules=[{"type": "deletion"}, {"type": "non_fast_forward"},
               {"type": "required_status_checks", "parameters": copy.deepcopy(params)}])
    origin = {"ruleset_source_type": "Repository", "ruleset_source": R, "ruleset_id": ruleset_id}
    table[p + "/rules/branches/release%2Fovh-production"] = [
        dict(origin, type="deletion"), dict(origin, type="non_fast_forward"),
        dict(origin, type="required_status_checks", parameters=copy.deepcopy(params))]
    table[p + "/branches/release/ovh-production"] = {"name": "release/ovh-production", "commit": {"sha": sha},
                                                     "protected": False}
    table[p + "/actions/runs/111"]["check_suite_id"] = SUITE
    actions = {"id": T.GITHUB_ACTIONS_APP_ID, "slug": "github-actions"}
    runs = [{"id": CHECK_IDS[n], "name": n, "head_sha": sha, "status": "completed", "conclusion": "success",
             "app": actions, "check_suite": {"id": SUITE}} for n in sorted(CHECK_IDS)]
    table[p + "/commits/%s/check-runs" % sha] = {"total_count": len(runs), "check_runs": runs}
    return table


def candidate_jobs(attempt=1):
    return {"total_count": 3, "jobs": [{"name": n, "status": "completed", "conclusion": "success",
                                        "run_attempt": attempt, "steps": []} for n in ("gate", "build", "recheck")]}


def routes(artifact_digest):
    repo = {"full_name": R, "id": RID}
    table = {
        "/repos/%s" % R: {"full_name": R, "id": RID, "private": True, "owner": {"email": "person@example.test"}},
        "/repos/%s/compare/%s...release/ovh-production" % (R, SHA): {"status": "identical", "behind_by": 0},
        "/repos/%s/actions/runs/111" % R: {
            "id": 111, "repository": repo, "head_repository": repo, "path": ".github/workflows/quality.yml",
            "workflow_id": 9, "event": "push", "head_sha": SHA, "status": "completed", "conclusion": "success",
            "head_branch": "codex/phase4-ovh-production-readiness", "run_attempt": 1,
            "actor": {"login": "someone", "email": "person@example.test"}},
        "/repos/%s/actions/workflows/9" % R: {"path": ".github/workflows/quality.yml", "state": "active"},
        "/repos/%s/actions/runs/111/attempts/1/jobs" % R: quality_jobs(),
        "/repos/%s/actions/runs/222" % R: {
            "id": 222, "repository": repo, "head_repository": repo, "path": ".github/workflows/release-candidate.yml",
            "workflow_id": 10, "event": "workflow_dispatch", "head_sha": SHA, "status": "completed",
            "conclusion": "success", "head_branch": "release/ovh-production", "run_attempt": 1},
        "/repos/%s/actions/workflows/10" % R: {"path": ".github/workflows/release-candidate.yml", "state": "active"},
        "/repos/%s/actions/runs/222/attempts/1/jobs" % R: candidate_jobs(),
        "/repos/%s/actions/artifacts/333" % R: {
            "id": 333, "name": "teka-release-candidate-" + SHA, "expired": False,
            "workflow_run": {"id": 222, "head_sha": SHA}, "digest": artifact_digest, "size_in_bytes": 1000},
    }
    return release_ruleset_routes(table)


def read_bytes(path):
    with open(path, "rb") as handle:
        return handle.read()


def read_text(path):
    with open(path) as handle:
        return handle.read()


def sha_of(path):
    return hashlib.sha256(read_bytes(path)).hexdigest()


def keygen(directory, name):
    path = os.path.join(directory, name)
    subprocess.run(["/usr/bin/ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "fictional-fixture", "-f", path],
                   check=True, env=KEYGEN_ENV, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                   stderr=subprocess.PIPE)
    with open(path + ".pub") as handle:
        kind, b64 = handle.read().split()[:2]
    return path, kind, b64


def sign(key, path, namespace=T.OFFLINE_NAMESPACE):
    sig = path + ".sig"
    if os.path.exists(sig):
        os.remove(sig)
    subprocess.run(["/usr/bin/ssh-keygen", "-Y", "sign", "-f", key, "-n", namespace, path], check=True,
                   env=KEYGEN_ENV, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    return sig


def write_signers(path, kind, b64, principal=T.OFFLINE_PRINCIPAL, namespace=T.OFFLINE_NAMESPACE, extra=""):
    if os.path.exists(path):
        os.chmod(path, 0o644)
    with open(path, "w") as handle:
        handle.write('%s namespaces="%s" %s %s fixture\n%s' % (principal, namespace, kind, b64, extra))
    os.chmod(path, 0o444)
    with open(path, "rb") as handle:
        return hashlib.sha256(handle.read()).hexdigest()


class OfflineBase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="teka-offline-test-")
        self.keys = os.path.join(self.tmp, "keys")
        os.makedirs(self.keys, mode=0o700)
        self.owner, kind, b64 = keygen(self.keys, "owner")
        self.other, okind, ob64 = keygen(self.keys, "other")
        self.owner_line, self.other_line = (kind, b64), (okind, ob64)
        self.kit = os.path.join(self.tmp, "kit")
        os.makedirs(self.kit, mode=0o700)
        self.signers = os.path.join(self.kit, "allowed_signers")
        self.pin = write_signers(self.signers, kind, b64)
        self.fingerprint = T.read_allowed_signers(self.signers, self.pin)
        self.bundle = fixtures.make_bundle(os.path.join(self.tmp, "bundle"), SHA)
        self.zip = os.path.join(self.tmp, "candidate.zip")
        with zipfile.ZipFile(self.zip, "w") as archive:
            for name in sorted(os.listdir(self.bundle)):
                archive.write(os.path.join(self.bundle, name), name)
        self.digest = "sha256:" + T.sha256_file(self.zip)
        self.facts = T.verify_bundle(self.bundle)["images"]
        self.now = int(time.time())

    def tearDown(self):
        for base, dirs, files in os.walk(self.tmp):
            for name in dirs + files:
                path = os.path.join(base, name)
                if not os.path.islink(path):
                    os.chmod(path, 0o700)
        shutil.rmtree(self.tmp)

    def args(self, **over):
        values = dict(
            bundle_dir=self.bundle, sha=SHA, repo=R, candidate_zip=self.zip, artifact_id="333",
            artifact_digest=self.digest, candidate_run_id="222", candidate_run_attempt="1", quality_run_id="111",
            quality_run_attempt="1", target_hostname=HOST, web_operations="load,deploy", valid_hours="2",
            signer_fingerprint=self.fingerprint, statement="J'approuve la mise en production de %s" % SHA[:12],
            web_archive_sha256=self.facts["web"]["archive_sha256"], web_image_id=self.facts["web"]["config_digest"],
            migrator_archive_sha256=self.facts["migrator"]["archive_sha256"],
            migrator_image_id=self.facts["migrator"]["config_digest"], ruleset_id=str(T.APPROVED_RULESET_ID),
            release_scope="first-ovh-production", replaces_release=None, replaces_image=None, expected_final_tag=None,
            out=None)
        values.update(over)
        return types.SimpleNamespace(**values)

    def api(self, edit=None):
        table = routes(self.digest)
        if edit:
            edit(table)
        return FakeApi(table)

    def write(self, **over):
        return T.write_offline_approval(self.api(), self.args(**over), now=self.now - 60)

    def approve(self, key=None, namespace=T.OFFLINE_NAMESPACE):
        written = self.write()
        sign(key or self.owner, written["offline_approval"], namespace)
        return written["offline_approval_sha256"]

    def request(self, record_sha256, operation="load", hostname=HOST, approval_dir=None):
        return {"approval_dir": approval_dir or self.bundle, "record_sha256": record_sha256,
                "allowed_signers": self.signers, "allowed_signers_sha256": self.pin,
                "target_name": T.OFFLINE_TARGET_NAME, "target_hostname": hostname, "operation": operation}

    def verify(self, record_sha256, now=None, **kw):
        return T.verify_bundle(self.bundle, expect_sha=SHA, repo=R, offline=self.request(record_sha256, **kw), now=now)

    def refused(self, fn, *args, **kw):
        with self.assertRaises(T.Refused) as ctx:
            fn(*args, **kw)
        return str(ctx.exception)

    def record_path(self):
        return os.path.join(self.bundle, T.OFFLINE_APPROVAL_FILE)

    def record(self):
        with open(self.record_path(), "rb") as handle:
            return json.loads(handle.read().decode())

    def resign(self, record=None, data=None, key=None):
        """Replace the record (any content, signed by the given key) and return its hash."""
        path = self.record_path()
        if data is None:
            data = T.canonical_json(record)
        with open(path, "wb") as handle:
            handle.write(data)
        sign(key or self.owner, path)
        return hashlib.sha256(data).hexdigest()


# ------------------------------------------------------------------------------------------------- positive path


class PositiveTest(OfflineBase):
    def test_load_and_deploy_verify_with_fictional_owner_key(self):
        record_sha = self.approve()
        for op in ("load", "deploy"):
            result = self.verify(record_sha, operation=op)
            self.assertTrue(result["approved"])
            self.assertEqual(result["approval_kind"], "owner_offline_signed")
            self.assertEqual(result["offline_approval_sha256"], record_sha)
            self.assertEqual(result["web_operation"], op)
            self.assertNotIn("approval_record_sha256", result)

    def test_record_is_a_separate_kind_and_carries_no_personal_data(self):
        self.approve()
        record = self.record()
        self.assertIs(record["github_environment_approval"], False)
        self.assertEqual(record["approval_kind"], "owner_offline_signed")
        self.assertEqual(record["release_scope"], "first-ovh-production")
        protection = record["release_branch_protection"]
        self.assertEqual(protection["kind"], "repository_ruleset")
        self.assertEqual(protection["ruleset_id"], 27648102)
        self.assertEqual(protection["evidence_issuer"], {"api_url": "https://api.github.com", "check_app_id": 15368})
        self.assertEqual([c["context"] for c in protection["required_status_checks"]],
                         sorted(["quality", "production-purpose-lab", "release-ops-tests"]))
        self.assertEqual(protection["branch_head"], SHA)
        for classic in ("protected", "allow_force_pushes", "allow_deletions", "enforce_admins", "required_checks"):
            self.assertNotIn(classic, protection)
        self.assertEqual(record["candidate"]["artifact_digest"], self.digest)
        self.assertEqual((record["candidate"]["run_attempt"], record["quality"]["run_attempt"]), (1, 1))
        text = read_text(self.record_path())
        for private in ("example.test", "someone", "BEGIN OPENSSH PRIVATE KEY"):
            self.assertNotIn(private, text)

    def test_each_written_record_is_fresh(self):
        first = self.write(out=os.path.join(self.tmp, "a.json"))
        second = self.write(out=os.path.join(self.tmp, "b.json"))
        self.assertNotEqual(first["approval_id"], second["approval_id"])
        self.assertNotEqual(first["offline_approval_sha256"], second["offline_approval_sha256"])
        self.refused(self.write, out=os.path.join(self.tmp, "a.json"))  # never overwrites

    def test_verification_is_read_only_and_repeatable(self):
        record_sha = self.approve()
        before = {n: T.sha256_file(os.path.join(self.bundle, n)) for n in os.listdir(self.bundle)}
        self.verify(record_sha)
        self.verify(record_sha)
        after = {n: T.sha256_file(os.path.join(self.bundle, n)) for n in os.listdir(self.bundle)}
        self.assertEqual(before, after)

    def test_separate_root_only_approval_directory(self):
        record_sha = self.approve()
        store = os.path.join(self.tmp, "approvals")
        os.makedirs(store, mode=0o700)
        bundle_copy = os.path.join(self.tmp, "bundle-copy")
        os.makedirs(bundle_copy, mode=0o700)
        for name in os.listdir(self.bundle):
            shutil.copy(os.path.join(self.bundle, name), store if name in T.OFFLINE_FILES else bundle_copy)
        result = T.verify_bundle(bundle_copy, expect_sha=SHA, repo=R,
                                 offline=self.request(record_sha, approval_dir=store))
        self.assertTrue(result["approved"])
        open(os.path.join(store, "extra"), "w").close()
        self.refused(T.verify_bundle, bundle_copy, expect_sha=SHA, repo=R,
                     offline=self.request(record_sha, approval_dir=store))

    def test_cli_outputs_contract(self):
        record_sha = self.approve()
        outputs = os.path.join(self.tmp, "outputs")
        code, _o, err = fixtures.run_tool(self.cli(record_sha, outputs))
        self.assertEqual(code, 0, err)
        values = dict(line.split("=", 1) for line in read_text(outputs).splitlines())
        for key, want in (("approved", "true"), ("rehearsal", "false"), ("approval_kind", "owner_offline_signed"),
                          ("offline_approval_sha256", record_sha), ("web_operation", "deploy"), ("release_sha", SHA)):
            self.assertEqual(values[key], want)
        self.assertNotIn("approval_record_sha256", values)

    def cli(self, record_sha, outputs, drop=None, extra=()):
        argv = ["verify-bundle", self.bundle, "--sha", SHA, "--repo", R, "--offline-approval-dir", self.bundle,
                "--offline-approval-sha256", record_sha, "--allowed-signers", self.signers,
                "--allowed-signers-sha256", self.pin, "--target-name", T.OFFLINE_TARGET_NAME,
                "--target-hostname", HOST, "--web-operation", "deploy", "--outputs-file", outputs] + list(extra)
        if drop:
            i = argv.index(drop)
            del argv[i:i + 2]
        return argv

    def test_cli_partial_or_mixed_requests_refused(self):
        record_sha = self.approve()
        for i, drop in enumerate(T.OFFLINE_CLI):
            with self.subTest(drop):
                code, _o, err = fixtures.run_tool(self.cli(record_sha, os.path.join(self.tmp, "o%d" % i), drop=drop))
                self.assertEqual(code, 2, err)
        code, _o, err = fixtures.run_tool(self.cli(record_sha, os.path.join(self.tmp, "ox"),
                                                   extra=["--require-approval"]))
        self.assertEqual(code, 2)
        self.assertIn("both requested", err)


# ------------------------------------------------------------------------------------------------- signature and key


class SignatureTest(OfflineBase):
    def test_wrong_key_namespace_principal(self):
        self.assertIn("does not verify", self.refused(self.verify, self.approve(key=self.other)))
        os.remove(self.record_path())
        os.remove(self.record_path() + ".sig")
        self.assertIn("does not verify", self.refused(self.verify, self.approve(namespace="git")))
        self.pin = write_signers(self.signers, *self.owner_line, principal="someone-else")
        self.assertIn("exactly one line", self.refused(self.verify, sha_of(self.record_path())))

    def test_tampered_record_one_byte(self):
        record_sha = self.approve()
        data = bytearray(read_bytes(self.record_path()))
        index = data.index(b"J'approuve") + 2
        data[index] = ord("A")
        with open(self.record_path(), "wb") as handle:
            handle.write(bytes(data))
        new_sha = hashlib.sha256(bytes(data)).hexdigest()
        self.assertIn("not the one the owner named", self.refused(self.verify, record_sha))
        self.assertIn("does not verify", self.refused(self.verify, new_sha))

    def test_signature_of_another_record(self):
        other = self.write(out=os.path.join(self.tmp, "other.json"))
        sign(self.owner, other["offline_approval"])
        self.approve()
        shutil.copy(other["offline_approval"] + ".sig", self.record_path() + ".sig")
        self.assertIn("does not verify", self.refused(self.verify, sha_of(self.record_path())))

    def test_ambiguous_missing_or_linked_signature(self):
        record_sha = self.approve()
        sig = self.record_path() + ".sig"
        good = read_text(sig)
        with open(sig, "w") as handle:
            handle.write(good + good)
        self.assertIn("exactly one SSH SIGNATURE block", self.refused(self.verify, record_sha))
        os.remove(sig)
        self.refused(self.verify, record_sha)  # in the bundle: an incomplete offline pair
        store = os.path.join(self.tmp, "store")
        os.makedirs(store, mode=0o700)
        shutil.copy(self.record_path(), store)
        os.remove(self.record_path())
        self.assertIn("must hold exactly", self.refused(self.verify, record_sha, approval_dir=store))
        target = os.path.join(self.tmp, "real.sig")
        with open(target, "w") as handle:
            handle.write(good)
        os.symlink(target, os.path.join(store, T.OFFLINE_SIG_FILE))
        self.assertIn("symlink", self.refused(self.verify, record_sha, approval_dir=store))
        os.remove(os.path.join(store, T.OFFLINE_SIG_FILE))
        shutil.copy(target, os.path.join(store, T.OFFLINE_SIG_FILE))
        self.assertTrue(self.verify(record_sha, approval_dir=store)["approved"])  # control: the real file verifies

    def test_allowed_signers_pin_ownership_and_format(self):
        record_sha = self.approve()
        kind, b64 = self.owner_line
        cases = {
            "pin mismatch (owner key file changed)": lambda: setattr(self, "pin", "0" * 64),
            "two keys (ambiguous)": lambda: setattr(self, "pin", write_signers(
                self.signers, kind, b64, extra='teka-release-owner namespaces="teka-release-approval@v1" %s %s\n'
                % self.other_line)),
            "another namespace option": lambda: setattr(self, "pin", write_signers(self.signers, kind, b64,
                                                                                     namespace="git")),
            "not ed25519": lambda: setattr(self, "pin", write_signers(self.signers, "ssh-rsa", b64)),
            "corrupted key bytes": lambda: setattr(self, "pin", write_signers(
                self.signers, kind, b64[:30] + ("B" if b64[30] != "B" else "C") + b64[31:])),
            "replaced by another key (owner key substitution)": lambda: setattr(
                self, "pin", write_signers(self.signers, *self.other_line)),
            "group-writable": lambda: os.chmod(self.signers, 0o664),
            "directory world-writable": lambda: os.chmod(self.kit, 0o777),
        }
        for label, mutate in cases.items():
            with self.subTest(label):
                saved_pin = self.pin
                mutate()
                self.refused(self.verify, record_sha)
                os.chmod(self.kit, 0o700)
                self.pin = write_signers(self.signers, kind, b64)
                self.assertEqual(self.pin, saved_pin)
                self.verify(record_sha)  # restored: valid again
        os.remove(self.signers)
        target = os.path.join(self.tmp, "elsewhere")
        write_signers(target, kind, b64)
        os.symlink(target, self.signers)
        self.assertIn("symlink", self.refused(self.verify, record_sha))


# ------------------------------------------------------------------------------------------------- record content


class RecordTest(OfflineBase):
    def mutated(self, edit):
        for name in T.OFFLINE_FILES:
            path = os.path.join(self.bundle, name)
            if os.path.exists(path):
                os.remove(path)
        self.approve()
        record = self.record()
        edit(record)
        return self.resign(record)

    def test_time_window(self):
        record_sha = self.approve()
        record = self.record()
        expires = T.utc_seconds(record["expires_utc"], "x")
        created = T.utc_seconds(record["created_utc"], "x")
        self.assertIn("expired", self.refused(self.verify, record_sha, now=expires))
        self.assertIn("future", self.refused(self.verify, record_sha, now=created - 301))
        self.verify(record_sha, now=created - 299)
        for label, edit in (("validity above 24 h", lambda r: r.update(expires_utc=T.utc_text(created + 86401))),
                            ("validity zero", lambda r: r.update(expires_utc=r["created_utc"])),
                            ("impossible date", lambda r: r.update(expires_utc="2026-13-40T00:00:00Z"))):
            with self.subTest(label):
                sha = self.mutated(edit)
                self.refused(self.verify, sha, now=created + 10)

    def test_bindings(self):
        rehearsal_digest = T.REHEARSAL_ONLY_ARTIFACT_DIGESTS[0]
        cases = {
            "schema downgrade /0": lambda r: r.update(schema="teka-owner-offline-approval/0"),
            "GitHub record schema": lambda r: r.update(schema=T.APPROVAL_SCHEMA),
            "other kind": lambda r: r.update(approval_kind="github_environment"),
            "claims GitHub approval": lambda r: r.update(github_environment_approval=True),
            "unknown extra field": lambda r: r.update(note="x"),
            "missing field": lambda r: r.pop("statement"),
            "bad approval id": lambda r: r.update(approval_id="xyz"),
            "commit": lambda r: r.update(commit="2" * 40),
            "repository": lambda r: r.update(repository="other/repo"),
            "repository id": lambda r: r.update(repository_id=1),
            "release branch": lambda r: r.update(release_branch="main"),
            "classic protection shape": lambda r: r.update(release_branch_protection={
                "protected": True, "allow_force_pushes": False, "allow_deletions": False, "enforce_admins": True,
                "required_checks": sorted(CHECK_IDS)}),
            "ruleset evaluate only": lambda r: r["release_branch_protection"].update(enforcement="evaluate"),
            "ruleset bypass": lambda r: r["release_branch_protection"].update(current_user_can_bypass="always"),
            "ruleset rule missing": lambda r: r["release_branch_protection"].update(rules=["deletion"]),
            "ruleset other id": lambda r: r["release_branch_protection"].update(ruleset_id=27648103),
            "issuer other host": lambda r: r["release_branch_protection"]["evidence_issuer"].update(
                api_url="https://github.example.test/api/v3"),
            "issuer other app": lambda r: r["release_branch_protection"]["evidence_issuer"].update(check_app_id=1),
            "check missing": lambda r: r["release_branch_protection"]["required_check_runs"].pop(),
            "release scope": lambda r: r.update(release_scope="any-release"),
            "target name": lambda r: r["target"].update(name="other"),
            "target host": lambda r: r["target"].update(hostname="vps-other"),
            "operations invalid": lambda r: r.update(web_operations=["deploy"]),
            "candidate run": lambda r: r["candidate"].update(run_id=999),
            "candidate attempt": lambda r: r["candidate"].update(run_attempt=2),
            "candidate event": lambda r: r["candidate"].update(event="push"),
            "artifact digest is the rehearsal": lambda r: r["candidate"].update(artifact_digest=rehearsal_digest),
            "artifact id is the rehearsal": lambda r: r["candidate"].update(artifact_id=14508553283),
            "artifact name": lambda r: r["candidate"].update(artifact_name="teka-release-candidate-" + "2" * 40),
            "quality run": lambda r: r["quality"].update(run_id=112),
            "quality attempt": lambda r: r["quality"].update(run_attempt=2),
            "quality branch": lambda r: r["quality"].update(head_branch="main"),
            "manifest": lambda r: r.update(manifest_sha256="0" * 64),
            "web archive": lambda r: r["images"]["web"].update(archive_sha256="0" * 64),
            "web config": lambda r: r["images"]["web"].update(config_digest="sha256:" + "0" * 64),
            "migrator manifest": lambda r: r["images"]["migrator"].update(manifest_digest="sha256:" + "0" * 64),
            "signer principal": lambda r: r["signer"].update(principal="someone"),
            "signer namespace": lambda r: r["signer"].update(namespace="git"),
            "signer other key": lambda r: r["signer"].update(key_fingerprint="SHA256:" + "A" * 43),
            "statement without the commit": lambda r: r.update(statement="J'approuve"),
        }
        for label, edit in cases.items():
            with self.subTest(label):
                for name in T.OFFLINE_FILES:
                    path = os.path.join(self.bundle, name)
                    if os.path.exists(path):
                        os.remove(path)
                sha = self.mutated(edit)
                self.refused(self.verify, sha)

    def test_target_host_and_operation_at_verification(self):
        record_sha = self.approve()
        self.assertIn("another host", self.refused(self.verify, record_sha, hostname="vps-other"))
        os.remove(self.record_path())
        os.remove(self.record_path() + ".sig")
        written = self.write(web_operations="load")
        sign(self.owner, written["offline_approval"])
        sha = written["offline_approval_sha256"]
        self.verify(sha, operation="load")
        self.assertIn("does not allow the WEB operation deploy", self.refused(self.verify, sha, operation="deploy"))

    def test_non_canonical_or_duplicate_keys(self):
        self.approve()
        record = self.record()
        compact = json.dumps(record, sort_keys=True).encode()
        self.assertIn("canonical", self.refused(self.verify, self.resign(data=compact)))
        text = T.canonical_json(record).decode()
        duplicated = text.replace('"commit": "%s",' % SHA, '"commit": "%s",\n  "commit": "%s",' % ("2" * 40, SHA), 1)
        self.assertIn("duplicate key", self.refused(self.verify, self.resign(data=duplicated.encode())))


# ------------------------------------------------------------------------------------------------- kinds and rehearsal


class KindTest(OfflineBase):
    def test_both_kinds_or_mixed_files_refused(self):
        record_sha = self.approve()
        fixtures_record = os.path.join(self.bundle, T.APPROVAL_FILE)
        with open(fixtures_record, "w") as handle:
            handle.write("{}")
        self.assertIn("ambiguous", self.refused(self.verify, record_sha))
        os.remove(fixtures_record)
        self.assertIn("both", self.refused(T.verify_bundle, self.bundle, expect_sha=SHA, repo=R,
                                           require_approval=True, offline=self.request(record_sha)))
        # GitHub-mode verification of a bundle carrying an offline approval refuses instead of ignoring it.
        self.assertIn("offline-approval mode", self.refused(T.verify_bundle, self.bundle, require_approval=True))
        self.assertIn("offline-approval mode", self.refused(T.verify_bundle, self.bundle))

    def test_rehearsal_is_permanently_ineligible(self):
        rehearsal = fixtures.make_bundle(os.path.join(self.tmp, "rehearsal"), SHA, event="push",
                                         branch="codex/phase4-ovh-production-readiness")
        self.assertIn("rehearsal", self.refused(self.write, bundle_dir=rehearsal))
        # A record copied next to a rehearsal bundle (even correctly signed) is refused too.
        record_sha = self.approve()
        for name in T.OFFLINE_FILES:
            shutil.copy(os.path.join(self.bundle, name), os.path.join(rehearsal, name))
        offline = self.request(record_sha, approval_dir=rehearsal)
        self.assertIn("rehearsal", self.refused(T.verify_bundle, rehearsal, expect_sha=SHA, repo=R, offline=offline))
        for name in T.OFFLINE_FILES:
            os.remove(os.path.join(self.bundle, name))
        self.assertIn("never approvable", self.refused(self.write, artifact_id=str(T.REHEARSAL_ONLY_ARTIFACT_IDS[0])))


# ------------------------------------------------------------------------------------------------- owner-side live checks


class OwnerLiveEvidenceTest(OfflineBase):
    def live(self, edit=None, **over):
        for name in T.OFFLINE_FILES:
            path = os.path.join(self.bundle, name)
            if os.path.exists(path):
                os.remove(path)
        return T.write_offline_approval(self.api(edit), self.args(**over), now=self.now)

    def test_branch_protection_must_be_proved(self):
        # The release ref is protected ONLY by the exact-ref repository ruleset (no classic fallback): the
        # ruleset-only branch reports `protected: false`, the classic endpoint is never called.
        p = "/repos/%s" % R
        branch = p + "/branches/release/ovh-production"
        detail = p + "/rulesets/%d" % T.APPROVED_RULESET_ID
        effective = p + "/rules/branches/release%2Fovh-production"
        api = self.api()
        T.write_offline_approval(api, self.args(), now=self.now)  # control (live() removes the record again)
        self.assertFalse(any(call.endswith("/protection") for call in api.calls), api.calls)

        def classic_only(t):
            t.pop(p + "/rulesets")
            t[branch]["protected"] = True
            t[branch + "/protection"] = {"allow_force_pushes": {"enabled": False},
                                         "allow_deletions": {"enabled": False}, "enforce_admins": {"enabled": True}}

        cases = {
            "classic protection only (no fallback)": (classic_only, "cannot be proved"),
            "ruleset list 403 / 404": (lambda t: t.pop(p + "/rulesets"), "cannot be proved"),
            "ruleset detail 404": (lambda t: t.pop(detail), "cannot be proved"),
            "effective rules 404": (lambda t: t.pop(effective), "cannot be proved"),
            "ruleset evaluate only": (lambda t: t[detail].update(enforcement="evaluate"), "not active"),
            "ruleset bypass actor": (lambda t: t[detail].update(bypass_actors=[{"actor_id": 5}]), "bypass"),
            "no deletion rule": (lambda t: t[detail].update(rules=t[detail]["rules"][1:]), "not exactly"),
            "overlapping ruleset adds a rule": (lambda t: t[effective].append(
                {"type": "update", "ruleset_source_type": "Repository", "ruleset_source": R, "ruleset_id": 1}),
                "effective rules"),
            "branch head moved": (lambda t: t[branch]["commit"].update(sha="2" * 40), "head"),
        }
        for label, (edit, message) in cases.items():
            with self.subTest(label):
                self.assertIn(message, self.refused(self.live, edit))
        self.assertIn("not the approved", self.refused(self.live, ruleset_id="27648103"))

    def test_runs_attempts_artifact_and_downloaded_zip(self):
        def rerun_candidate(t):
            t["/repos/%s/actions/runs/222" % R]["run_attempt"] = 2
            t["/repos/%s/actions/runs/222/attempts/2/jobs" % R] = candidate_jobs(2)

        def rerun_quality(t):
            t["/repos/%s/actions/runs/111" % R]["run_attempt"] = 2
            t["/repos/%s/actions/runs/111/attempts/2/jobs" % R] = quality_jobs(2)

        artifact = "/repos/%s/actions/artifacts/333" % R
        cases = {
            "candidate re-run since build": (rerun_candidate, {}, "attempt changed"),
            "quality re-run since build": (rerun_quality, {}, "re-run"),
            "candidate was a push rehearsal": (
                lambda t: t["/repos/%s/actions/runs/222" % R].update(event="push"), {}, "rehearsal"),
            "artifact digest differs on GitHub": (
                lambda t: t[artifact].update(digest="sha256:" + "0" * 64), {}, "another digest"),
            "artifact expired": (lambda t: t[artifact].update(expired=True), {}, "expired"),
            "repository id differs": (lambda t: t["/repos/%s" % R].update(id=5), {}, "repository identity"),
            "typed digest is not the zip": (None, {"artifact_digest": "sha256:" + "0" * 64}, "downloaded"),
            "typed candidate attempt": (None, {"candidate_run_attempt": "2"}, "candidate run"),
            "typed quality run": (None, {"quality_run_id": "112"}, "quality run"),
            "typed image id": (None, {"web_image_id": "sha256:" + "0" * 64}, "expected"),
            "validity above 24 h": (None, {"valid_hours": "25"}, "24 h"),
            "deploy without load": (None, {"web_operations": "deploy"}, "load or load,deploy"),
            "statement without commit": (None, {"statement": "J'approuve"}, "12 hex"),
        }
        for label, (edit, over, message) in cases.items():
            with self.subTest(label):
                self.assertIn(message, self.refused(self.live, edit, **over))

    def test_unpack_candidate(self):
        out = os.path.join(self.tmp, "unpacked")
        result = T.unpack_candidate(self.zip, self.digest, out)
        self.assertFalse(result["rehearsal"])
        self.assertEqual(stat.S_IMODE(os.stat(out).st_mode), 0o700)
        self.refused(T.unpack_candidate, self.zip, self.digest, out)  # never reuses a directory
        self.refused(T.unpack_candidate, self.zip, "sha256:" + "0" * 64, os.path.join(self.tmp, "u2"))
        self.refused(T.unpack_candidate, self.zip, T.REHEARSAL_ONLY_ARTIFACT_DIGESTS[0], os.path.join(self.tmp, "u3"))
        rehearsal = fixtures.make_bundle(os.path.join(self.tmp, "rehearsal"), SHA, event="push",
                                         branch="codex/phase4-ovh-production-readiness")
        rzip = os.path.join(self.tmp, "rehearsal.zip")
        with zipfile.ZipFile(rzip, "w") as archive:
            for name in sorted(os.listdir(rehearsal)):
                archive.write(os.path.join(rehearsal, name), name)
        self.assertIn("rehearsal", self.refused(T.unpack_candidate, rzip, "sha256:" + T.sha256_file(rzip),
                                                os.path.join(self.tmp, "u4")))

    def test_cli_write_then_sign_then_verify(self):
        code, out, err = fixtures.run_tool(
            ["write-offline-approval", self.bundle, "--sha", SHA, "--repo", R, "--candidate-zip", self.zip,
             "--artifact-id", "333", "--artifact-digest", self.digest, "--candidate-run-id", "222",
             "--candidate-run-attempt", "1", "--quality-run-id", "111", "--quality-run-attempt", "1",
             "--target-hostname", HOST, "--web-operations", "load,deploy", "--valid-hours", "1",
             "--signer-fingerprint", self.fingerprint, "--statement", "OK %s" % SHA[:12],
             "--web-archive-sha256", self.facts["web"]["archive_sha256"],
             "--web-image-id", self.facts["web"]["config_digest"],
             "--migrator-archive-sha256", self.facts["migrator"]["archive_sha256"],
             "--migrator-image-id", self.facts["migrator"]["config_digest"],
             "--ruleset-id", str(T.APPROVED_RULESET_ID), "--release-scope", "first-ovh-production"], api=self.api())
        self.assertEqual(code, 0, err)
        written = json.loads(out)
        sign(self.owner, written["offline_approval"])
        self.assertTrue(self.verify(written["offline_approval_sha256"], operation="deploy")["approved"])


# ------------------------------------------------------------------------------------------------- R45 subsequent scope

PREV = "a" * 40                      # fictional release that is `current` on the fictional WEB host
PREV_IMAGE = "sha256:" + "f" * 64    # its web image ID as WEB `status` reports it (fictional)
SUBSEQUENT = "subsequent-ovh-production"


TAG = "0031_v2_not_assessed"


class SubsequentScopeTest(OfflineBase):
    """R45 (Phase 08.2): a later release by the signed route, bound to the exact release it replaces."""

    def statement(self):
        return "J'approuve %s en remplacement de %s" % (SHA[:12], PREV[:12])

    def lineage(self, status="ahead", ahead=3, behind=0):
        def edit(table):
            table["/repos/%s/compare/%s...%s" % (R, PREV, SHA)] = {"status": status, "ahead_by": ahead,
                                                                    "behind_by": behind}
        return edit

    def clear(self):
        for name in T.OFFLINE_FILES:
            path = os.path.join(self.bundle, name)
            if os.path.exists(path):
                os.remove(path)

    def write_sub(self, edit=None, **over):
        self.clear()
        values = dict(release_scope=SUBSEQUENT, replaces_release=PREV, replaces_image=PREV_IMAGE,
                      statement=self.statement(), expected_final_tag=TAG)
        values.update(over)
        api = self.api(edit if edit is not None else self.lineage())
        return T.write_offline_approval(api, self.args(**values), now=self.now - 60)

    def approve_sub(self):
        written = self.write_sub()
        sign(self.owner, written["offline_approval"])
        return written["offline_approval_sha256"]

    def test_subsequent_record_verifies_and_names_what_it_replaces(self):
        record_sha = self.approve_sub()
        record = self.record()
        self.assertEqual(record["release_scope"], SUBSEQUENT)
        self.assertEqual(record["replaces"], {"release_sha": PREV, "web_image_id": PREV_IMAGE, "ahead_by": 3})
        for op in ("load", "deploy"):
            result = self.verify(record_sha, operation=op)
            self.assertTrue(result["approved"])
            self.assertEqual((result["release_scope"], result["replaces_release"], result["replaces_image"],
                              result["expected_final_tag"]), (SUBSEQUENT, PREV, PREV_IMAGE, TAG))
        self.assertEqual(record["expected_final_tag"], TAG)

    def test_first_scope_outputs_the_none_sentinel(self):
        result = self.verify(self.approve())
        self.assertEqual((result["release_scope"], result["replaces_release"], result["replaces_image"],
                          result["expected_final_tag"]), ("first-ovh-production", "none", "none", "none"))

    def test_first_scope_may_bind_a_final_tag(self):
        self.clear()
        written = self.write(expected_final_tag=TAG)
        sign(self.owner, written["offline_approval"])
        self.assertEqual(self.record()["expected_final_tag"], TAG)
        self.assertEqual(self.verify(written["offline_approval_sha256"])["expected_final_tag"], TAG)

    def test_lineage_response_that_is_not_an_object_is_refused(self):
        for body in ([], "ahead", None, 3):
            with self.subTest(repr(body)):
                def edit(table, body=body):
                    table["/repos/%s/compare/%s...%s" % (R, PREV, SHA)] = body
                self.assertIn("not an object", self.refused(self.write_sub, edit))

    def test_validity_is_still_at_most_24_hours(self):
        self.assertIn("24 h", self.refused(self.write_sub, valid_hours="25"))
        record_sha = self.approve_sub()
        expires = T.utc_seconds(self.record()["expires_utc"], "x")
        self.assertIn("expired", self.refused(self.verify, record_sha, now=expires))

    def test_writer_refusals(self):
        web = self.facts["web"]
        cases = {
            "scope missing": ({"release_scope": None}, "--release-scope"),
            "scope unknown": ({"release_scope": "any-release"}, "--release-scope"),
            "subsequent without replaces": ({"replaces_release": None, "replaces_image": None}, "--replaces-release"),
            "subsequent without image": ({"replaces_image": None}, "--replaces-release"),
            "first with replaces": ({"release_scope": "first-ovh-production"}, "never names a replaced"),
            "replaces itself": ({"replaces_release": SHA, "statement": "OK %s" % SHA[:12]}, "itself"),
            "replaced release malformed": ({"replaces_release": "xyz"}, "replaced release"),
            "replaced image malformed": ({"replaces_image": "sha256:xyz"}, "replaced web image"),
            "statement lacks the replaced release": ({"statement": "OK %s" % SHA[:12]}, "replaces"),
            "replaced image is the new web image": ({"replaces_image": web["config_digest"]}, "being approved"),
            "replaced image is the new web manifest": ({"replaces_image": web["manifest_digest"]}, "being approved"),
            "subsequent without a final tag": ({"expected_final_tag": None}, "--expected-final-tag"),
            "final tag malformed": ({"expected_final_tag": "0031"}, "expected-final-tag"),
            "final tag with a path": ({"expected_final_tag": "0031_x/../y"}, "expected-final-tag"),
            "final tag uppercase": ({"expected_final_tag": "0031_V2"}, "expected-final-tag"),
        }
        for label, (over, message) in cases.items():
            with self.subTest(label):
                self.assertIn(message, self.refused(self.write_sub, **over))

    def test_writer_requires_strict_descent(self):
        for label, edit in (("diverged", self.lineage("diverged", 2, 1)), ("behind", self.lineage("behind", 0, 2)),
                            ("identical", self.lineage("identical", 0, 0)), ("ahead but behind_by", self.lineage(
                                "ahead", 2, 1)), ("ahead_by bool", self.lineage("ahead", True, 0)),
                            ("compare unavailable", lambda t: None)):
            with self.subTest(label):
                self.assertIn("descend", self.refused(self.write_sub, edit))

    def test_record_refusals(self):
        record_sha = self.approve_sub()
        signed = self.record()
        self.verify(record_sha)  # control

        def first_with_replaces(r):
            r["release_scope"] = "first-ovh-production"

        def subsequent_without_replaces(r):
            r.pop("replaces")

        cases = {
            "first scope carrying replaces (scope swap)": first_with_replaces,
            "subsequent without replaces": subsequent_without_replaces,
            "replaces extra key": lambda r: r["replaces"].update(lineage="trust me"),
            "replaces missing key": lambda r: r["replaces"].pop("ahead_by"),
            "ahead_by zero": lambda r: r["replaces"].update(ahead_by=0),
            "ahead_by bool": lambda r: r["replaces"].update(ahead_by=True),
            "ahead_by text": lambda r: r["replaces"].update(ahead_by="3"),
            "replaced release malformed": lambda r: r["replaces"].update(release_sha="A" * 40),
            "replaces itself": lambda r: r["replaces"].update(release_sha=SHA),
            "replaced image malformed": lambda r: r["replaces"].update(web_image_id="f" * 64),
            "replaced image is the approved web image": lambda r: r["replaces"].update(
                web_image_id=self.facts["web"]["config_digest"]),
            "statement lacks the replaced release": lambda r: r.update(statement="OK %s" % SHA[:12]),
            "unknown scope": lambda r: r.update(release_scope="subsequent"),
            "subsequent without a final tag": lambda r: r.pop("expected_final_tag"),
            "final tag malformed": lambda r: r.update(expected_final_tag="31_v2"),
            "final tag not text": lambda r: r.update(expected_final_tag=31),
            "final tag with newline": lambda r: r.update(expected_final_tag="0031_v2\n"),
        }
        for label, edit in cases.items():
            with self.subTest(label):
                record = copy.deepcopy(signed)
                edit(record)
                self.refused(self.verify, self.resign(record))

    def test_first_scope_record_with_replaces_added_is_refused(self):
        record_sha = self.approve()
        self.verify(record_sha)
        record = self.record()
        record["replaces"] = {"release_sha": PREV, "web_image_id": PREV_IMAGE, "ahead_by": 1}
        self.refused(self.verify, self.resign(record))

    def test_cli_write_subsequent_then_verify_outputs(self):
        self.clear()
        code, out, err = fixtures.run_tool(
            ["write-offline-approval", self.bundle, "--sha", SHA, "--repo", R, "--candidate-zip", self.zip,
             "--artifact-id", "333", "--artifact-digest", self.digest, "--candidate-run-id", "222",
             "--candidate-run-attempt", "1", "--quality-run-id", "111", "--quality-run-attempt", "1",
             "--target-hostname", HOST, "--web-operations", "load,deploy", "--valid-hours", "24",
             "--signer-fingerprint", self.fingerprint, "--statement", self.statement(),
             "--web-archive-sha256", self.facts["web"]["archive_sha256"],
             "--web-image-id", self.facts["web"]["config_digest"],
             "--migrator-archive-sha256", self.facts["migrator"]["archive_sha256"],
             "--migrator-image-id", self.facts["migrator"]["config_digest"],
             "--ruleset-id", str(T.APPROVED_RULESET_ID), "--release-scope", SUBSEQUENT,
             "--replaces-release", PREV, "--replaces-image", PREV_IMAGE, "--expected-final-tag", TAG],
            api=self.api(self.lineage()))
        self.assertEqual(code, 0, err)
        written = json.loads(out)
        self.assertEqual((written["release_scope"], written["replaces_release"]), (SUBSEQUENT, PREV))
        sign(self.owner, written["offline_approval"])
        outputs = os.path.join(self.tmp, "outputs-sub")
        code, _o, err = fixtures.run_tool(PositiveTest.cli(self, written["offline_approval_sha256"], outputs))
        self.assertEqual(code, 0, err)
        values = dict(line.split("=", 1) for line in read_text(outputs).splitlines())
        self.assertEqual((values["release_scope"], values["replaces_release"], values["replaces_image"],
                          values["expected_final_tag"]), (SUBSEQUENT, PREV, PREV_IMAGE, TAG))
        # the CLI without --release-scope is a usage error (never defaulted to either scope)
        self.clear()
        parser = T.build_parser()
        full = ["write-offline-approval", self.bundle, "--sha", SHA, "--repo", R, "--candidate-zip", self.zip,
                "--artifact-id", "333", "--artifact-digest", self.digest, "--candidate-run-id", "222",
                "--candidate-run-attempt", "1", "--quality-run-id", "111", "--quality-run-attempt", "1",
                "--target-hostname", HOST, "--web-operations", "load,deploy", "--valid-hours", "1",
                "--signer-fingerprint", self.fingerprint, "--statement", self.statement(),
                "--web-archive-sha256", "0" * 64, "--web-image-id", PREV_IMAGE, "--migrator-archive-sha256", "0" * 64,
                "--migrator-image-id", PREV_IMAGE, "--ruleset-id", "1"]
        self.assertEqual(parser.parse_args(full + ["--release-scope", SUBSEQUENT]).release_scope, SUBSEQUENT)
        with open(os.devnull, "w") as quiet:
            saved, T.sys.stderr = T.sys.stderr, quiet
            try:
                with self.assertRaises(SystemExit):
                    parser.parse_args(full)  # --release-scope is required: never defaulted to either scope
            finally:
                T.sys.stderr = saved


# ------------------------------------------------------------------------------------------------- shell contract


class OfflineContractTest(OfflineBase):
    def real_outputs(self):
        record_sha = self.approve()
        outputs = os.path.join(self.tmp, "outputs")
        code, _o, err = fixtures.run_tool(PositiveTest.cli(self, record_sha, outputs))
        self.assertEqual(code, 0, err)
        return dict(line.split("=", 1) for line in read_text(outputs).splitlines())

    def test_shell_offline_reads_only_keys_the_verifier_writes(self):
        real = self.real_outputs()
        shell = read_text(os.path.join(WEB_DIR, "teka-release.sh"))
        keys = set(re.findall(r'kv_get "\$f" ([a-z0-9_]+)', shell))
        keys.update(re.findall(r'kv_get "\$outs/outputs" ([a-z0-9_]+)', shell))
        self.assertTrue({"approval_kind", "offline_approval_sha256", "web_operation", "web_config_digest"} <= keys)
        self.assertTrue(keys <= set(real), keys - set(real))

    def test_fake_replays_exactly_the_real_offline_key_set(self):
        real = self.real_outputs()
        test_sh = read_text(os.path.join(WEB_DIR, "tests", "test-teka-release.sh"))
        block = re.search(r'cat > "\$F/verifier\.offline\.outputs" <<OFFLINE\n(.*?)\nOFFLINE', test_sh, re.S).group(1)
        self.assertEqual(set(re.findall(r"^([a-z0-9_]+)=", block, re.M)), set(real))

    def test_shell_copies_exactly_the_candidate_files(self):
        shell = read_text(os.path.join(WEB_DIR, "teka-release.sh"))
        body = re.search(r"offline_bundle_files\(\) \{.*?\n\}", shell, re.S).group(0)
        names = set(n.replace("$1", SHA) for n in re.findall(r'"?([A-Za-z0-9$._-]+\.(?:json|tar)|SHA256SUMS)"?', body))
        self.assertEqual(names, T.bundle_files(SHA))

    def test_quality_branch_pattern_matches_the_candidate_workflow(self):
        workflow = read_text(os.path.join(ROOT, ".github", "workflows", "release-candidate.yml"))
        self.assertIn("QUALITY_BRANCH_PATTERN: '%s'" % T.QUALITY_BRANCH_PATTERN, workflow)

    def test_github_environment_path_is_unchanged(self):
        # The offline kind never fills the GitHub record and the GitHub verifier never accepts an offline record.
        self.approve()
        self.assertIn("unknown approval schema", self.refused(T.verify_approval_record, self.record(),
                                                              {"rehearsal": False}))


if __name__ == "__main__":
    unittest.main(verbosity=1)
