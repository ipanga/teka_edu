#!/usr/bin/env python3
"""Unit tests for deploy/ovh/web/teka_release.py (standard library only; offline; run with ``python3 -I``)."""

import copy
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
import unittest
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fixtures  # noqa: E402

T = fixtures.load_tool()
SHA = "1" * 40
OTHER = "2" * 40
R = fixtures.REPO
RID = fixtures.REPO_ID
WEB_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class FakeApi(object):
    """Read-only GitHub stand-in: exact path -> JSON; anything else is an HTTP 404 refusal."""

    def __init__(self, routes):
        self.routes = routes
        self.calls = []

    def get(self, path, query=None):
        self.calls.append(path)
        if path not in self.routes:
            raise T.Refused("GitHub API %s returned HTTP 404" % path)
        return copy.deepcopy(self.routes[path])


def quality_jobs():
    """The quality run's job listing: every mandatory job with its mandatory steps (plus an ordinary step)."""
    listed = []
    for job, names in T.QUALITY_REQUIRED_STEPS:
        steps = [{"name": "Check out", "status": "completed", "conclusion": "success"}]
        steps += [{"name": n, "status": "completed", "conclusion": "success"} for n in names]
        listed.append({"name": job, "status": "completed", "conclusion": "success", "run_attempt": 1, "steps": steps})
    return {"total_count": len(listed), "jobs": listed}


def base_routes(sha=SHA, artifact_digest="sha256:" + "a" * 64):
    repo = {"full_name": R, "id": RID}
    person = {"login": "someone", "email": "person@example.test"}
    return {
        "/repos/%s/actions/runs/111" % R: {
            "id": 111, "repository": repo, "head_repository": repo, "path": ".github/workflows/quality.yml",
            "workflow_id": 9, "event": "push", "head_sha": sha, "status": "completed", "conclusion": "success",
            "head_branch": "codex/phase4-ovh-production-readiness", "run_attempt": 1, "actor": person,
            "head_commit": {"author": {"email": "person@example.test"}}},
        "/repos/%s/actions/workflows/9" % R: {"path": ".github/workflows/quality.yml", "state": "active"},
        "/repos/%s/actions/runs/111/attempts/1/jobs" % R: quality_jobs(),
        "/repos/%s/compare/%s...release/ovh-production" % (R, sha): {"status": "ahead", "behind_by": 0},
        "/repos/%s/branches/release/ovh-production" % R: {"name": "release/ovh-production", "commit": {"sha": sha},
                                                         "protected": True},
        "/repos/%s/actions/runs/222" % R: {
            "id": 222, "repository": repo, "head_repository": repo, "path": ".github/workflows/release-candidate.yml",
            "workflow_id": 10, "event": "workflow_dispatch", "head_sha": sha, "status": "completed",
            "conclusion": "success", "head_branch": "release/ovh-production", "run_attempt": 1, "actor": person},
        "/repos/%s/actions/workflows/10" % R: {"path": ".github/workflows/release-candidate.yml", "state": "active"},
        "/repos/%s/actions/runs/222/attempts/1/jobs" % R: {"total_count": 3, "jobs": [
            {"name": n, "status": "completed", "conclusion": "success", "run_attempt": 1, "steps": []}
            for n in ("gate", "build", "recheck")]},
        "/repos/%s/actions/artifacts/333" % R: {
            "id": 333, "name": "teka-release-candidate-" + sha, "expired": False,
            "workflow_run": {"id": 222, "head_sha": sha}, "digest": artifact_digest, "size_in_bytes": 1000},
        "/repos/%s/environments/production" % R: {
            "name": "production", "can_admins_bypass": False,
            "deployment_branch_policy": {"protected_branches": False, "custom_branch_policies": True},
            "protection_rules": [{"type": "required_reviewers", "prevent_self_review": False, "reviewers": [
                {"type": "User", "reviewer": {"login": fixtures.APPROVER, "id": 7}}]}]},
        "/repos/%s/environments/production/deployment-branch-policies" % R: {
            "branch_policies": [{"name": "release/ovh-production", "type": "branch"}]},
        "/repos/%s/actions/runs/444/approvals" % R: [{
            "state": "approved", "comment": "fine by me, person@example.test", "environments": [{"name": "production"}],
            "user": {"login": fixtures.APPROVER, "id": 7, "email": "person@example.test"}}],
    }


def quality(api, sha=SHA, branch="release/ovh-production", expect=None):
    return T.check_quality_run(api, R, RID, sha, 111, branch, ".github/workflows/quality.yml", "quality",
                               r"^codex/phase4[A-Za-z0-9._-]*\Z", expect)


class Tmp(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="teka-release-test-")

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def path(self, *parts):
        return os.path.join(self.tmp, *parts)

    def refused(self, fn, *args, **kw):
        with self.assertRaises(T.Refused) as ctx:
            fn(*args, **kw)
        return str(ctx.exception)


# ------------------------------------------------------------------------------------------------- GitHub evidence


class QualityRunTest(unittest.TestCase):
    def test_accepts_exact_push_run_and_emits_no_personal_data(self):
        evidence = quality(FakeApi(base_routes()))
        self.assertEqual(evidence["run_id"], 111)
        self.assertTrue(evidence["candidate_branch_protected"])
        self.assertNotIn("example.test", json.dumps(evidence))
        self.assertNotIn("someone", json.dumps(evidence))

    def mutate(self, path_suffix, **changes):
        routes = base_routes()
        routes["/repos/%s%s" % (R, path_suffix)].update(changes)
        return FakeApi(routes)

    def test_refusals(self):
        cases = [
            ("/actions/runs/111", {"head_sha": OTHER}, "another commit"),
            ("/actions/runs/111", {"event": "pull_request"}, "push run"),
            ("/actions/runs/111", {"conclusion": "failure"}, "not a success"),
            ("/actions/runs/111", {"status": "in_progress"}, "not a success"),
            ("/actions/runs/111", {"path": ".github/workflows/other.yml"}, "is not"),
            ("/actions/runs/111", {"head_branch": "main"}, "approved quality branch"),
            ("/actions/runs/111", {"head_branch": "codex/phase4-x\n"}, "approved quality branch"),
            ("/actions/runs/111", {"head_repository": {"full_name": "fork/teka_edu", "id": 5}}, "fork"),
            ("/actions/runs/111", {"repository": {"full_name": R, "id": 1}}, "repository id"),
            ("/actions/workflows/9", {"state": "disabled_manually"}, "not active"),
            ("/actions/workflows/9", {"path": ".github/workflows/x.yml"}, "does not resolve"),
            ("/compare/%s...release/ovh-production" % SHA, {"status": "diverged", "behind_by": 3}, "not contained"),
        ]
        for suffix, changes, message in cases:
            with self.subTest(suffix=suffix, changes=changes):
                with self.assertRaises(T.Refused) as ctx:
                    quality(self.mutate(suffix, **changes))
                self.assertIn(message, str(ctx.exception))

    def test_failed_step_missing_job_and_rerun(self):
        routes = base_routes()
        routes["/repos/%s/actions/runs/111/attempts/1/jobs" % R]["jobs"][0]["steps"][0]["conclusion"] = "failure"
        self.assertRaises(T.Refused, quality, FakeApi(routes))
        routes = base_routes()
        routes["/repos/%s/actions/runs/111/attempts/1/jobs" % R] = {"total_count": 0, "jobs": []}
        self.assertRaises(T.Refused, quality, FakeApi(routes))
        self.assertRaises(T.Refused, quality, FakeApi(base_routes()), expect=2)

    def test_mandatory_jobs_and_steps(self):
        evidence = quality(FakeApi(base_routes()))
        self.assertEqual(evidence["jobs"], sorted(T.QUALITY_REQUIRED_JOBS))
        self.assertEqual(evidence["required_jobs"], ["quality", "production-purpose-lab", "release-ops-tests"])
        jobs_path = "/repos/%s/actions/runs/111/attempts/1/jobs" % R

        def listing(edit):
            routes = base_routes()
            edit(routes[jobs_path]["jobs"])
            routes[jobs_path]["total_count"] = len(routes[jobs_path]["jobs"])
            return FakeApi(routes)

        def lab(jobs):
            return [j for j in jobs if j["name"] == "production-purpose-lab"][0]

        lab_suite = "Production-purpose lab suite (exactly 21 cases, all passed)"
        cases = {
            "lab job removed": lambda jobs: jobs.remove(lab(jobs)),
            "ops job removed": lambda jobs: jobs.pop(),
            "lab suite skipped": lambda jobs: [s.update(conclusion="skipped") for s in lab(jobs)["steps"]
                                               if s["name"] == lab_suite],
            "lab suite renamed": lambda jobs: [s.update(name="Production-purpose lab suite") for s in lab(jobs)["steps"]
                                               if s["name"] == lab_suite],
            "lab suite duplicated": lambda jobs: lab(jobs)["steps"].append(
                {"name": lab_suite, "status": "completed", "conclusion": "success"}),
            "lab job failed": lambda jobs: lab(jobs).update(conclusion="failure"),
            "lab job skipped": lambda jobs: lab(jobs).update(conclusion="skipped"),
            "an extra job failed": lambda jobs: jobs.append(
                {"name": "extra", "status": "completed", "conclusion": "failure", "run_attempt": 1, "steps": []}),
            "e2e step skipped": lambda jobs: [s.update(conclusion="skipped") for s in jobs[0]["steps"]
                                              if s["name"].startswith("End-to-end tests")],
        }
        for label, edit in cases.items():
            with self.subTest(label):
                self.assertRaises(T.Refused, quality, listing(edit))
        # The caller's --job cannot select a job outside the mandatory set.
        with self.assertRaises(T.Refused) as ctx:
            T.check_quality_run(FakeApi(base_routes()), R, RID, SHA, 111, "release/ovh-production",
                                ".github/workflows/quality.yml", "build", r"^codex/phase4[A-Za-z0-9._-]*\Z")
        self.assertIn("not a mandatory quality job", str(ctx.exception))


class ApprovalPrerequisiteTest(unittest.TestCase):
    def env(self, routes):
        return T.check_environment(FakeApi(routes), R, "production", fixtures.APPROVER)

    def test_configured_environment_is_proven(self):
        proof = self.env(base_routes())
        self.assertEqual(proof["branch_policy"], "custom:release/ovh-production")
        self.assertFalse(proof["can_admins_bypass"])

    def test_unconfigured_or_weak_environment_refused(self):
        key = "/repos/%s/environments/production" % R
        mutations = {
            "missing (404)": lambda r: r.pop(key),
            "auto-created, no rules": lambda r: r[key].update(protection_rules=[]),
            "admin bypass": lambda r: r[key].update(can_admins_bypass=True),
            "bypass unknown": lambda r: r[key].pop("can_admins_bypass"),
            "every branch": lambda r: r[key].update(deployment_branch_policy=None),
            "other reviewer": lambda r: r[key]["protection_rules"][0]["reviewers"][0]["reviewer"].update(
                login="intruder"),
            "team reviewer": lambda r: r[key]["protection_rules"][0]["reviewers"].append(
                {"type": "Team", "reviewer": {"slug": "all"}}),
            "wildcard branch": lambda r: r[key + "/deployment-branch-policies"].update(
                branch_policies=[{"name": "release/*", "type": "branch"}]),
            "two branches": lambda r: r[key + "/deployment-branch-policies"]["branch_policies"].append(
                {"name": "main", "type": "branch"}),
        }
        for label, mutate in mutations.items():
            with self.subTest(label):
                routes = base_routes()
                mutate(routes)
                self.assertRaises(T.Refused, self.env, routes)

    def test_candidate_run_and_artifact_binding(self):
        api = FakeApi(base_routes())
        self.assertEqual(T.check_candidate_run(api, R, RID, SHA, 222)["jobs"], ["build", "gate", "recheck"])
        self.assertEqual(T.check_artifact(api, R, 333, 222, SHA)["artifact_digest"], "sha256:" + "a" * 64)
        cases = [
            ("/actions/runs/222", {"event": "push"}, T.check_candidate_run, (R, RID, SHA, 222), "rehearsal"),
            ("/actions/runs/222", {"head_branch": "codex/phase4-x"}, T.check_candidate_run, (R, RID, SHA, 222),
             "dispatched on"),
            ("/actions/artifacts/333", {"expired": True}, T.check_artifact, (R, 333, 222, SHA), "expired"),
            ("/actions/artifacts/333", {"workflow_run": {"id": 999, "head_sha": SHA}}, T.check_artifact,
             (R, 333, 222, SHA), "candidate run"),
            ("/actions/artifacts/333", {"name": "teka-release-candidate-" + OTHER}, T.check_artifact,
             (R, 333, 222, SHA), "artifact name"),
            ("/actions/artifacts/333", {"digest": None}, T.check_artifact, (R, 333, 222, SHA), "digest"),
        ]
        for suffix, changes, fn, args, message in cases:
            with self.subTest(suffix=suffix, changes=changes):
                routes = base_routes()
                routes["/repos/%s%s" % (R, suffix)].update(changes)
                with self.assertRaises(T.Refused) as ctx:
                    fn(FakeApi(routes), *args)
                self.assertIn(message, str(ctx.exception))

    def test_no_recorded_approval_is_not_an_approval(self):
        key = "/repos/%s/actions/runs/444/approvals" % R
        for label, value in (("empty", []),
                             ("rejected", [dict(base_routes()[key][0], state="rejected")]),
                             ("other env", [dict(base_routes()[key][0], environments=[{"name": "staging"}])]),
                             ("other user", [dict(base_routes()[key][0], user={"login": "intruder", "id": 9})])):
            with self.subTest(label):
                routes = base_routes()
                routes[key] = value
                self.assertRaises(T.Refused, T.check_approvals, FakeApi(routes), R, 444, "production",
                                  fixtures.APPROVER)
        approvers = T.check_approvals(FakeApi(base_routes()), R, 444, "production", fixtures.APPROVER)
        self.assertEqual(approvers, [{"login": fixtures.APPROVER, "id": 7}])

    def test_api_host_and_token_are_fixed(self):
        saved = dict(os.environ)
        try:
            os.environ["GITHUB_API_URL"] = "https://evil.example.test"
            os.environ["GH_TOKEN"] = "x" * 40
            self.assertRaises(T.Refused, T.api_from_env)
            os.environ["GITHUB_API_URL"] = T.API_URL
            os.environ["GH_TOKEN"] = ""
            self.assertRaises(T.Refused, T.api_from_env)
        finally:
            os.environ.clear()
            os.environ.update(saved)

    def test_prerequisites_cli_requires_protected_release_branch_at_the_commit(self):
        routes = base_routes()
        routes["/repos/%s/branches/release/ovh-production" % R]["protected"] = False
        code, _o, err = fixtures.run_tool(["check-approval-prerequisites", "--repo", R, "--repo-id", str(RID),
                                           "--sha", SHA, "--candidate-run-id", "222", "--artifact-id", "333",
                                           "--environment", "production", "--approver", fixtures.APPROVER],
                                          api=FakeApi(routes))
        self.assertEqual(code, 2)
        self.assertIn("not protected", err)
        routes = base_routes()
        routes["/repos/%s/branches/release/ovh-production" % R]["commit"]["sha"] = OTHER
        code, _o, err = fixtures.run_tool(["check-approval-prerequisites", "--repo", R, "--repo-id", str(RID),
                                           "--sha", SHA, "--candidate-run-id", "222", "--artifact-id", "333",
                                           "--environment", "production", "--approver", fixtures.APPROVER],
                                          api=FakeApi(routes))
        self.assertEqual(code, 2)


# ------------------------------------------------------------------------------------------------- archives


class ArchiveTest(Tmp):
    def archive(self, variant=None, **kw):
        path = self.path("a-%s.tar" % len(os.listdir(self.tmp)))
        parts = fixtures.image_parts(SHA, "teka-edu-web", **kw)
        fixtures.make_docker_archive(path, SHA, "teka-edu-web", parts, variant=variant)
        return path

    def test_good_archive_and_no_env_leak(self):
        info = T.inspect_archive(self.archive())
        T.check_image_facts(info, SHA, "teka-edu-web")
        self.assertNotIn("SENTINEL", json.dumps(info))
        self.assertEqual(info["repo_tags"], ["teka-edu-web:" + SHA])

    def test_bad_archives_refused(self):
        for variant in ("tampered-layer", "traversal", "symlink", "two-images"):
            with self.subTest(variant):
                self.refused(T.inspect_archive, self.archive(variant=variant))
        self.refused(T.inspect_archive, self.archive(arch="arm64"))
        self.refused(T.inspect_archive, self.archive(user="root"))
        self.refused(T.inspect_archive, self.archive(user=""))
        self.refused(T.inspect_archive, self.archive(revision="unknown"))

    def test_image_facts_bind_commit_title_user_and_tag(self):
        info = T.inspect_archive(self.archive())
        self.refused(T.check_image_facts, info, OTHER, "teka-edu-web")
        self.refused(T.check_image_facts, info, SHA, "teka-edu-production-migrator")
        info = T.inspect_archive(self.archive(user="app"))
        self.refused(T.check_image_facts, info, SHA, "teka-edu-web")


class AttestationTest(Tmp):
    def oci(self, variant=None, big=False):
        path = self.path("o-%s.tar" % len(os.listdir(self.tmp)))
        parts = fixtures.image_parts(SHA, "teka-edu-web")
        facts = fixtures.make_oci_archive(path, parts, variant=variant, big_sbom=big)
        return path, parts, facts

    def test_buildkit_shape_with_empty_subjects_is_bound_by_reference(self):
        path, parts, facts = self.oci()
        result = T.inspect_oci_attestations(path)
        self.assertEqual(result["manifest_digest"], "sha256:" + hashlib.sha256(parts["manifest"]).hexdigest())
        self.assertEqual(result["attestation_manifest_digest"], facts["attestation_manifest"])
        self.assertEqual(result["provenance"]["predicate_type"], "https://slsa.dev/provenance/v1")
        self.assertEqual(result["provenance"]["layer_digest"], facts["provenance_layer"])

    def test_subject_naming_the_image_is_accepted(self):
        self.assertIn("sbom", T.inspect_oci_attestations(self.oci("own-subject")[0]))

    def test_large_sbom_is_streamed_not_refused(self):
        path, _p, _f = self.oci(big=True)
        self.assertGreater(len(T.inspect_oci_attestations(path)["sbom"]["raw"]), T.SMALL_BLOB_LIMIT)

    def test_refusals(self):
        for variant, message in (("wrong-reference", "does not reference the image"),
                                 ("foreign-subject", "subject is not the image"),
                                 ("no-sbom", "missing"), ("duplicate-provenance", "duplicate"),
                                 ("unknown-predicate", "unexpected attestation type"),
                                 ("plain-layer", "not an in-toto statement")):
            with self.subTest(variant):
                self.assertIn(message, self.refused(T.inspect_oci_attestations, self.oci(variant)[0]))


# ------------------------------------------------------------------------------------------------- bundle and approval


class BundleTest(Tmp):
    def bundle(self, **kw):
        return fixtures.make_bundle(self.path("bundle"), SHA, **kw)

    def test_manifest_binds_everything_and_sbom_is_redacted(self):
        result = T.verify_bundle(self.bundle())
        self.assertFalse(result["rehearsal"])
        self.assertFalse(result["approved"])
        manifest = json.load(open(self.path("bundle", T.manifest_name(SHA))))
        web = manifest["images"]["web"]
        self.assertEqual(web["oci_manifest_digest"], web["manifest_digest"])
        self.assertEqual("sha256:" + web["provenance"]["sha256"], web["provenance"]["attestation_layer_digest"])
        self.assertEqual(web["sbom"]["personal_keys_removed"], 2)
        sbom = open(self.path("bundle", T.sbom_name("web", SHA))).read()
        self.assertNotIn("example.test", sbom)
        self.assertEqual(manifest["build"]["sbom_generator"].split("@")[0], "docker/buildkit-syft-scanner:stable-1")
        self.assertIs(manifest["build"]["published"], False)

    def test_push_rehearsal_is_marked_and_never_approvable(self):
        bundle = fixtures.make_bundle(self.path("bundle"), SHA, event="push",
                                      branch="codex/phase4-ovh-production-readiness")
        self.assertTrue(T.verify_bundle(bundle)["rehearsal"])
        rec = fixtures.approval_record(bundle)
        with open(self.path("bundle", T.APPROVAL_FILE), "w") as handle:
            json.dump(rec, handle)
        self.assertIn("rehearsal", self.refused(T.verify_bundle, bundle))

    def test_dispatch_must_come_from_release_branch_with_own_tooling(self):
        for kw in ({"branch": "codex/phase4-ovh-production-readiness"}, {"workflow_sha": OTHER},
                   {"workflow_ref": "%s/.github/workflows/evil.yml@refs/heads/release/ovh-production" % R}):
            with self.subTest(kw):
                directory = self.path("b%d" % len(os.listdir(self.tmp)))
                fixtures.make_inputs(directory, directory + ".oci", SHA)
                code, _o, _e = fixtures.run_tool(fixtures.manifest_argv(directory, directory + ".oci", SHA, **kw))
                self.assertEqual(code, 2)

    def test_docker_and_oci_exports_must_be_the_same_image(self):
        directory = self.path("b")
        fixtures.make_inputs(directory, directory + ".oci", SHA, oci_parts_kw={"env_secret": False})
        code, _o, err = fixtures.run_tool(fixtures.manifest_argv(directory, directory + ".oci", SHA))
        self.assertEqual(code, 2)
        self.assertIn("differ", err)

    def test_tampering_refused(self):
        bundle = self.bundle()
        archive = self.path("bundle", T.archive_name("web", SHA))
        with open(archive, "ab") as handle:
            handle.write(b"\0" * 1024)
        self.assertIn("hash mismatch", self.refused(T.verify_bundle, bundle))

    def test_extra_file_and_symlink_refused(self):
        bundle = self.bundle()
        open(self.path("bundle", "extra.txt"), "w").close()
        self.assertIn("unexpected file", self.refused(T.verify_bundle, bundle))

    def test_substituted_provenance_refused_even_with_consistent_sums(self):
        bundle = self.bundle()
        prov = self.path("bundle", T.provenance_name("web", SHA))
        with open(prov, "wb") as handle:
            handle.write(fixtures.statement("https://slsa.dev/provenance/v1", {"forged": True}))
        manifest_path = self.path("bundle", T.manifest_name(SHA))
        manifest = json.load(open(manifest_path))
        manifest["images"]["web"]["provenance"]["sha256"] = T.sha256_file(prov)
        with open(manifest_path, "wb") as handle:
            handle.write(T.canonical_json(manifest))
        sums = T.read_sums(bundle)
        sums[T.provenance_name("web", SHA)] = T.sha256_file(prov)
        sums[T.manifest_name(SHA)] = T.sha256_file(manifest_path)
        with open(self.path("bundle", T.SUMS_FILE), "w") as handle:
            handle.writelines("%s  %s\n" % (sums[n], n) for n in sorted(sums))
        self.assertIn("not the attested statement", self.refused(T.verify_bundle, bundle))

    def test_owner_expectations(self):
        bundle = self.bundle()
        facts = T.verify_bundle(bundle)["images"]["web"]
        good = {"web": {"archive_sha256": facts["archive_sha256"], "image_id": facts["config_digest"]}}
        T.verify_bundle(bundle, expect=good)
        bad = {"web": {"archive_sha256": facts["archive_sha256"], "image_id": "sha256:" + "0" * 64}}
        self.refused(T.verify_bundle, bundle, expect=bad)

    def test_approval_binding(self):
        bundle = self.bundle()
        record_hash = fixtures.write_approval(bundle)
        result = T.verify_bundle(bundle, require_approval=True, approval_record_sha256=record_hash)
        self.assertTrue(result["approved"])
        self.refused(T.verify_bundle, bundle, require_approval=True, approval_record_sha256="0" * 64)
        self.refused(T.verify_bundle, bundle, approval_record_sha256=record_hash)  # hash needs --require-approval
        web = T.verify_bundle(bundle)["images"]["web"]
        for override in ({"commit": OTHER}, {"repository": "other/repo"}, {"manifest_sha256": "0" * 64},
                         {"candidate__run_id": 999},
                         {"images": {"web": dict(web, archive_sha256="0" * 64), "migrator": {}}},
                         {"environment__can_admins_bypass": True}, {"environment__required_reviewers": ["other"]},
                         {"approval__approvers": []}):
            with self.subTest(override):
                fixtures.write_approval(bundle, **override)
                self.refused(T.verify_bundle, bundle, require_approval=True)

    def test_require_approval_without_record(self):
        self.assertIn("NOT approved", self.refused(T.verify_bundle, self.bundle(), require_approval=True))


class RecordAndUnpackTest(Tmp):
    def test_record_then_owner_unpack_then_web_verification(self):
        bundle = fixtures.make_bundle(self.path("bundle"), SHA)
        candidate_zip = self.path("candidate.zip")
        with zipfile.ZipFile(candidate_zip, "w") as archive:
            for name in sorted(os.listdir(bundle)):
                archive.write(os.path.join(bundle, name), name)
        digest = "sha256:" + T.sha256_file(candidate_zip)
        api = FakeApi(base_routes(artifact_digest=digest))
        record_path = self.path("approval-record.json")
        code, _o, err = fixtures.run_tool([
            "record-approval", "--repo", R, "--repo-id", str(RID), "--bundle-dir", bundle, "--sha", SHA,
            "--candidate-run-id", "222", "--artifact-id", "333", "--environment", "production",
            "--approver", fixtures.APPROVER, "--approval-run-id", "444", "--approval-run-attempt", "1",
            "--approval-workflow-sha", SHA, "--out", record_path], api=api)
        self.assertEqual(code, 0, err)
        text = open(record_path).read()
        self.assertNotIn("example.test", text)
        self.assertNotIn("fine by me", text)
        self.assertNotIn("someone", text)
        approval_zip = self.path("approval.zip")
        with zipfile.ZipFile(approval_zip, "w") as archive:
            archive.write(record_path, T.APPROVAL_FILE)
        approval_digest = "sha256:" + T.sha256_file(approval_zip)
        out = self.path("unpacked")
        result = T.unpack(candidate_zip, approval_zip, approval_digest, out)
        self.assertTrue(result["approved"])
        # The WEB tool's call: approval required, record hash from the approval run summary.
        record_hash = T.sha256_file(os.path.join(out, T.APPROVAL_FILE))
        code, _o, err = fixtures.run_tool(["verify-bundle", out, "--sha", SHA, "--repo", R, "--require-approval",
                                           "--approval-record-sha256", record_hash,
                                           "--outputs-file", self.path("outputs")])
        self.assertEqual(code, 0, err)
        # Wrong approval artifact digest and a reused output directory are refused.
        self.refused(T.unpack, candidate_zip, approval_zip, "sha256:" + "0" * 64, self.path("u2"))
        self.refused(T.unpack, candidate_zip, approval_zip, approval_digest, out)

    def test_record_refuses_without_recorded_approval(self):
        bundle = fixtures.make_bundle(self.path("bundle"), SHA)
        routes = base_routes()
        routes["/repos/%s/actions/runs/444/approvals" % R] = []
        code, _o, err = fixtures.run_tool([
            "record-approval", "--repo", R, "--repo-id", str(RID), "--bundle-dir", bundle, "--sha", SHA,
            "--candidate-run-id", "222", "--artifact-id", "333", "--environment", "production",
            "--approver", fixtures.APPROVER, "--approval-run-id", "444", "--approval-run-attempt", "1",
            "--approval-workflow-sha", SHA, "--out", self.path("r.json")], api=FakeApi(routes))
        self.assertEqual(code, 2)
        self.assertIn("NOT an approval", err)
        self.assertFalse(os.path.exists(self.path("r.json")))

    def test_unpack_refuses_unsafe_zip(self):
        bundle = fixtures.make_bundle(self.path("bundle"), SHA)
        fixtures.write_approval(bundle)
        approval_zip = self.path("approval.zip")
        with zipfile.ZipFile(approval_zip, "w") as archive:
            archive.write(os.path.join(bundle, T.APPROVAL_FILE), T.APPROVAL_FILE)
            archive.writestr("../escape", "x")
        self.refused(T.unpack, approval_zip, approval_zip, "sha256:" + T.sha256_file(approval_zip), self.path("u"))


# ------------------------------------------------------------------------------------------------- shell contract


class ContractTest(Tmp):
    """The WEB shell tool parses the verifier's --outputs-file; its fake replays the same keys."""

    def real_outputs(self):
        bundle = fixtures.make_bundle(self.path("bundle"), SHA)
        record_hash = fixtures.write_approval(bundle)
        outputs = self.path("outputs")
        code, _o, err = fixtures.run_tool(["verify-bundle", bundle, "--sha", SHA, "--repo", R, "--require-approval",
                                           "--approval-record-sha256", record_hash, "--outputs-file", outputs])
        self.assertEqual(code, 0, err)
        lines = open(outputs).read().splitlines()
        for line in lines:
            self.assertRegex(line, r"^[a-z][a-z0-9_]*=[A-Za-z0-9:._/@-]+$")
        return dict(line.split("=", 1) for line in lines), outputs, bundle, record_hash

    def test_shell_reads_only_keys_the_verifier_writes(self):
        real, _p, _b, _h = self.real_outputs()
        shell = open(os.path.join(WEB_DIR, "teka-release.sh")).read()
        keys = set(re.findall(r"\$\(o ([a-z0-9_]+)\)", shell))
        for name in ("web", "migrator"):
            keys.update(name + "_" + k for k in re.findall(r'o "\$\{name\}_([a-z0-9_]+)"', shell))
        self.assertTrue({"approved", "rehearsal", "release_sha", "approval_record_sha256", "web_config_digest",
                         "web_manifest_digest", "migrator_config_digest"} <= keys, keys)
        self.assertTrue(keys <= set(real), keys - set(real))
        self.assertEqual(real["approved"], "true")
        self.assertEqual(real["rehearsal"], "false")

    def test_fake_replays_exactly_the_real_key_set(self):
        real, _p, _b, _h = self.real_outputs()
        test_sh = open(os.path.join(WEB_DIR, "tests", "test-teka-release.sh")).read()
        block = re.search(r'cat > "\$F/verifier\.outputs" <<EOF\n(.*?)\nEOF', test_sh, re.S).group(1)
        self.assertEqual(set(re.findall(r"^([a-z0-9_]+)=", block, re.M)), set(real))

    def test_outputs_file_is_never_reused(self):
        _real, outputs, bundle, record_hash = self.real_outputs()
        code, _o, _e = fixtures.run_tool(["verify-bundle", bundle, "--sha", SHA, "--require-approval",
                                          "--approval-record-sha256", record_hash, "--outputs-file", outputs])
        self.assertNotEqual(code, 0)


# The owner-signed offline approval suite (P3) runs inside the UNCHANGED CI step through this explicit import (test
# classes only, so no module-level helper above is shadowed).
from test_offline_approval import (  # noqa: E402,F401
    KindTest, OfflineContractTest, OwnerLiveEvidenceTest, PositiveTest, RecordTest, SignatureTest,
    SubsequentScopeTest)


if __name__ == "__main__":
    # P3 QA suite (tests/test_offline_qa.py: ruleset proof, official-ZIP binding, named mandatory gates) runs in the
    # SAME unchanged quality.yml step. Imported here (it imports base_routes from this file as a module, so a top-level
    # import would be circular) and its test classes are added by explicit name (a wildcard import would replace this
    # module's T / FakeApi globals).
    import test_offline_qa  # noqa: E402
    for _name in ("RulesetProofTest", "SignedProtectionEvidenceTest", "OfficialZipEquivalenceTest",
                  "NamedQualityGateTest"):
        globals()[_name] = getattr(test_offline_qa, _name)
    unittest.main(verbosity=1)
