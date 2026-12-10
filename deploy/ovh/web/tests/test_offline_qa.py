#!/usr/bin/env python3
"""P3 QA regressions for deploy/ovh/web/teka_release.py (standard library only; offline; ``python3 -I``).

Owner directive 7196d5f5 / launch_final_p3_qa_controls.txt:
* release-branch protection = ONE exact, active, repository-owned ruleset + its effective rules (no classic
  `/protection`, no `.protected` flag), required checks pinned to the GitHub Actions app and bound to the check runs of
  the exact quality run;
* at signing, every bundle file is byte-identical to the official artifact ZIP member (alternate, internally consistent
  manifest / provenance / SBOM / SHA256SUMS bytes are refused);
* the audit, privacy / diagnostic, pedagogy and monthly content coverage + hash gates are mandatory named steps.

Fictional metadata only (example-owner/teka_edu, ids 9001 / 7001...). No network, no key, no ssh-keygen, no Docker.
"""

import contextlib
import copy
import io
import json
import os
import shutil
import sys
import tempfile
import time
import unittest
import warnings
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fixtures  # noqa: E402
from test_teka_release import base_routes  # noqa: E402  (pure route data)

T = fixtures.load_tool()


class FakeApi(object):
    """Read-only GitHub stand-in raising THIS module's T.Refused (each load_tool() has its own exception class).

    The commit check-runs listing honours the documented ``check_name`` / ``app_id`` / ``filter=latest`` query (latest =
    highest id per name and app here); ``latest=False`` simulates a provider answer that is NOT reduced to one result
    (ambiguous latest), which the verifier must refuse rather than pick from."""

    def __init__(self, routes, latest=True):
        self.routes = routes
        self.calls = []
        self.queries = []
        self.latest = latest

    def get(self, path, query=None):
        self.calls.append(path)
        self.queries.append((path, dict(query or {})))
        if path not in self.routes:
            raise T.Refused("GitHub API %s returned HTTP 404" % path)
        body = copy.deepcopy(self.routes[path])
        if path.endswith("/check-runs") and isinstance(body, dict) and query:
            runs = body.get("check_runs") or []
            if "check_name" in query:
                runs = [r for r in runs if r.get("name") == query["check_name"]]
            if "app_id" in query:
                runs = [r for r in runs if str((r.get("app") or {}).get("id")) == query["app_id"]]
            if query.get("filter") == "latest" and self.latest:
                newest = {}
                for r in runs:
                    key = (r.get("name"), (r.get("app") or {}).get("id"))
                    if key not in newest or r.get("id", 0) > newest[key].get("id", 0):
                        newest[key] = r
                runs = list(newest.values())
            body = {"total_count": len(runs) if body.get("total_count") == len(body.get("check_runs") or [])
                    else body.get("total_count"), "check_runs": runs}
        return body


SHA = "1" * 40
OTHER = "2" * 40
R = fixtures.REPO
RID = fixtures.REPO_ID
RSID = 9001
APP = 15368
SUITE = 5550
HOST = "vps-test"
FPR = "SHA256:" + "A" * 43
CHECK_IDS = {"quality": 7001, "production-purpose-lab": 7002, "release-ops-tests": 7003}
P = "/repos/%s" % R
RULESETS = P + "/rulesets"
DETAIL = P + "/rulesets/%d" % RSID
EFFECTIVE = P + "/rules/branches/release%2Fovh-production"
BRANCH = P + "/branches/release/ovh-production"
CHECK_RUNS = P + "/commits/%s/check-runs" % SHA
JOBS = P + "/actions/runs/111/attempts/1/jobs"


class ErrApi(FakeApi):
    """FakeApi that answers chosen paths with an HTTP error (e.g. 403 « Upgrade to GitHub Pro »)."""

    def __init__(self, routes, errors):
        FakeApi.__init__(self, routes)
        self.errors = errors

    def get(self, path, query=None):
        if path in self.errors:
            self.calls.append(path)
            raise T.Refused("GitHub API %s returned HTTP %d" % (path, self.errors[path]))
        return FakeApi.get(self, path, query)


def status_parameters():
    # Same order as the prepared POST body (G_PRO_POST_SUBSCRIPTION.md §2), i.e. NOT sorted.
    return {"strict_required_status_checks_policy": False, "do_not_enforce_on_create": False,
            "required_status_checks": [{"context": c, "integration_id": APP}
                                       for c in ("quality", "production-purpose-lab", "release-ops-tests")]}


def ruleset_routes(sha=SHA, artifact_digest="sha256:" + "a" * 64):
    """Official GET shapes (fictional values) for an applied §2 ruleset, a ruleset-only branch and its check runs."""
    routes = base_routes(sha, artifact_digest)
    routes[P] = {"full_name": R, "id": RID, "private": True}
    links = {"self": {"href": "https://api.github.com/repos/%s/rulesets/%d" % (R, RSID)}}
    common = {"id": RSID, "name": "release-ovh-production", "target": "branch", "source_type": "Repository",
              "source": R, "enforcement": "active", "node_id": "RRS_fictional", "_links": links,
              "created_at": "2026-11-19T10:00:00Z", "updated_at": "2026-11-19T10:00:00Z"}
    routes[RULESETS] = [dict(common)]
    routes[DETAIL] = dict(common, bypass_actors=[], current_user_can_bypass="never",
                          conditions={"ref_name": {"include": ["refs/heads/release/ovh-production"], "exclude": []}},
                          rules=[{"type": "deletion"}, {"type": "non_fast_forward"},
                                 {"type": "required_status_checks", "parameters": status_parameters()}])
    origin = {"ruleset_source_type": "Repository", "ruleset_source": R, "ruleset_id": RSID}
    routes[EFFECTIVE] = [dict(origin, type="deletion"), dict(origin, type="non_fast_forward"),
                         dict(origin, type="required_status_checks", parameters=status_parameters())]
    # Ruleset-only branch: the `protected` flag is deliberately false here to prove it is never relied on.
    routes[BRANCH] = {"name": "release/ovh-production", "commit": {"sha": sha}, "protected": False}
    routes[P + "/actions/runs/111"]["check_suite_id"] = SUITE
    for job in routes[JOBS]["jobs"]:
        job["id"] = CHECK_IDS[job["name"]]
        job["check_run_url"] = "https://api.github.com/repos/%s/check-runs/%d" % (R, CHECK_IDS[job["name"]])
    actions = {"id": APP, "slug": "github-actions"}
    runs = [{"id": CHECK_IDS[name], "name": name, "head_sha": sha, "status": "completed", "conclusion": "success",
             "app": actions, "check_suite": {"id": SUITE}} for name in sorted(CHECK_IDS)]
    runs.append({"id": 8001, "name": "gate", "head_sha": sha, "status": "completed", "conclusion": "success",
                 "app": actions, "check_suite": {"id": 5551}})
    routes[CHECK_RUNS] = {"total_count": len(runs), "check_runs": runs}
    return routes


def ruleset(routes):
    return T.check_release_ruleset(FakeApi(routes), R, RID, SHA, RSID, 111, 1)


def write_zip(path, directory, names=None, compression=zipfile.ZIP_DEFLATED, extra=None, mode=None):
    with zipfile.ZipFile(path, "w", compression) as archive:
        for name in names if names is not None else sorted(os.listdir(directory)):
            if mode is None:
                archive.write(os.path.join(directory, name), name)
            else:
                info = zipfile.ZipInfo(name)
                info.external_attr = mode << 16
                with open(os.path.join(directory, name), "rb") as handle:
                    archive.writestr(info, handle.read())
        for name, data in (extra or {}).items():
            archive.writestr(name, data)
    return "sha256:" + T.sha256_file(path)


def rewrite_sums(directory, sums):
    with open(os.path.join(directory, T.SUMS_FILE), "w") as handle:
        handle.writelines("%s  %s\n" % (sums[name], name) for name in sorted(sums))


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="teka-p3-qa-")
        self.saved_pin = T.APPROVED_RULESET_ID
        T.APPROVED_RULESET_ID = RSID  # fictional id for the duration of one test; production pin restored after

    def tearDown(self):
        T.APPROVED_RULESET_ID = self.saved_pin
        shutil.rmtree(self.tmp)

    def path(self, *parts):
        return os.path.join(self.tmp, *parts)

    def refused(self, fn, *args, **kw):
        with self.assertRaises(T.Refused) as ctx:
            fn(*args, **kw)
        return str(ctx.exception)


class Signing(Base):
    """A fictional official candidate: bundle dir, the official zip of exactly its files, matching GitHub routes."""

    def setUp(self):
        Base.setUp(self)
        self.bundle = fixtures.make_bundle(self.path("bundle"), SHA)
        self.zip = self.path("candidate.zip")
        self.digest = write_zip(self.zip, self.bundle)
        self.routes = ruleset_routes(artifact_digest=self.digest)
        self.now = int(time.time())

    def argv(self, bundle=None, zip_path=None, digest=None, out="offline-approval.json", ruleset_id=str(RSID)):
        images = T.verify_bundle(self.bundle)["images"]
        argv = ["write-offline-approval", bundle or self.bundle, "--sha", SHA, "--repo", R,
                "--candidate-zip", zip_path or self.zip, "--artifact-id", "333", "--artifact-digest",
                digest or self.digest, "--candidate-run-id", "222", "--candidate-run-attempt", "1",
                "--quality-run-id", "111", "--quality-run-attempt", "1", "--target-hostname", HOST,
                "--web-operations", "load,deploy", "--valid-hours", "4", "--signer-fingerprint", FPR,
                "--statement", "Fictional owner approval of %s for the first release" % SHA[:12],
                "--release-scope", "first-ovh-production", "--out", self.path(out)]
        for name in ("web", "migrator"):
            argv += ["--%s-archive-sha256" % name, images[name]["archive_sha256"],
                     "--%s-image-id" % name, images[name]["config_digest"]]
        if ruleset_id is not None:
            argv += ["--ruleset-id", ruleset_id]
        return argv

    def write(self, api=None, **kw):
        args = T.build_parser().parse_args(self.argv(**kw))
        return T.write_offline_approval(api or FakeApi(self.routes), args, now=self.now)

    def web_check(self, record, operation="deploy"):
        bundle = T.verify_bundle(self.bundle)
        with open(os.path.join(self.bundle, T.manifest_name(SHA))) as handle:
            manifest = json.load(handle)
        return T.check_offline_record(record, bundle, manifest, T.OFFLINE_TARGET_NAME, HOST, operation, self.now)


# ------------------------------------------------------------------------------------------------- ruleset proof (Mac)


class RulesetProofTest(Base):
    def test_exact_ruleset_is_proved_without_classic_endpoint_or_protected_flag(self):
        api = FakeApi(ruleset_routes())
        evidence = T.check_release_ruleset(api, R, RID, SHA, RSID, 111, 1)
        self.assertEqual(evidence["kind"], "repository_ruleset")
        self.assertEqual(evidence["ruleset_id"], RSID)
        self.assertEqual(evidence["required_status_checks"], [
            {"context": "production-purpose-lab", "integration_id": APP},
            {"context": "quality", "integration_id": APP},
            {"context": "release-ops-tests", "integration_id": APP}])
        self.assertEqual([item["check_run_id"] for item in evidence["required_check_runs"]], [7002, 7001, 7003])
        self.assertEqual(evidence["branch_head"], SHA)
        self.assertFalse(any(call.endswith("/protection") for call in api.calls), api.calls)
        for needed in (RULESETS, DETAIL, EFFECTIVE, BRANCH, CHECK_RUNS):
            self.assertIn(needed, api.calls)
        self.assertNotIn("example.test", json.dumps(evidence))

    def test_classic_protection_is_never_a_fallback(self):
        routes = ruleset_routes()
        del routes[RULESETS]
        routes[BRANCH]["protected"] = True
        routes[BRANCH.replace("/branches/release/", "/branches/release%2F") + "/protection"] = {
            "allow_force_pushes": {"enabled": False}, "allow_deletions": {"enabled": False},
            "enforce_admins": {"enabled": True}, "required_status_checks": {"contexts": sorted(CHECK_IDS)}}
        routes[BRANCH + "/protection"] = routes[BRANCH.replace("/branches/release/", "/branches/release%2F")
                                                + "/protection"]
        api = FakeApi(routes)
        self.assertIn("cannot be proved", self.refused(T.check_release_ruleset, api, R, RID, SHA, RSID, 111, 1))
        self.assertFalse(any(call.endswith("/protection") for call in api.calls))

    def test_plan_or_permission_errors_refuse(self):
        for path, code in ((RULESETS, 403), (RULESETS, 404), (DETAIL, 404), (EFFECTIVE, 403)):
            with self.subTest(path=path, code=code):
                api = ErrApi(ruleset_routes(), {path: code})
                message = self.refused(T.check_release_ruleset, api, R, RID, SHA, RSID, 111, 1)
                self.assertIn("cannot be proved", message)

    def test_ruleset_refusals(self):
        def summary(edit):
            return lambda r: edit(r[RULESETS][0])

        def detail(edit):
            return lambda r: edit(r[DETAIL])

        def detail_rule(kind, edit):
            return lambda r: edit([x for x in r[DETAIL]["rules"] if x["type"] == kind][0])

        def detail_checks(edit):
            return lambda r: edit([x for x in r[DETAIL]["rules"] if x["type"] == "required_status_checks"][0]
                                  ["parameters"])

        other_rs = {"id": 9002, "name": "other", "target": "branch", "source_type": "Repository", "source": R,
                    "enforcement": "active"}
        cases = {
            "no ruleset": lambda r: r.update({RULESETS: []}),
            "second ruleset with the reviewed name": lambda r: r[RULESETS].append(
                dict(other_rs, name="release-ovh-production")),
            "reviewed id listed twice": lambda r: r[RULESETS].append(dict(r[RULESETS][0])),
            "ruleset listing truncated (100 entries)": lambda r: r[RULESETS].extend(
                dict(other_rs, id=10000 + i, name="unrelated-%d" % i) for i in range(99)),
            "other name": summary(lambda s: s.update(name="release")),
            "other id": summary(lambda s: s.update(id=9002)),
            "org-owned": summary(lambda s: s.update(source_type="Organization")),
            "other source": summary(lambda s: s.update(source="someone/else")),
            "evaluate (list)": summary(lambda s: s.update(enforcement="evaluate")),
            "disabled (list)": summary(lambda s: s.update(enforcement="disabled")),
            "disabled (detail)": detail(lambda d: d.update(enforcement="disabled")),
            "tag target": detail(lambda d: d.update(target="tag")),
            "bypass actor": detail(lambda d: d.update(bypass_actors=[
                {"actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always"}])),
            "bypass hidden": detail(lambda d: d.pop("bypass_actors")),
            "current user can bypass": detail(lambda d: d.update(current_user_can_bypass="always")),
            "bypass status absent": detail(lambda d: d.pop("current_user_can_bypass")),
            "wildcard scope": detail(lambda d: d["conditions"]["ref_name"].update(include=["refs/heads/release/*"])),
            "default branch scope": detail(lambda d: d["conditions"]["ref_name"].update(include=["~DEFAULT_BRANCH"])),
            "two refs": detail(lambda d: d["conditions"]["ref_name"]["include"].append("refs/heads/main")),
            "exclude": detail(lambda d: d["conditions"]["ref_name"].update(exclude=["refs/heads/x"])),
            "extra condition": detail(lambda d: d["conditions"].update(repository_name={"include": ["~ALL"]})),
            "no deletion rule": detail(lambda d: d.update(rules=[x for x in d["rules"] if x["type"] != "deletion"])),
            "no non_fast_forward": detail(lambda d: d.update(rules=[x for x in d["rules"]
                                                                    if x["type"] != "non_fast_forward"])),
            "extra update rule": detail(lambda d: d["rules"].append({"type": "update"})),
            "duplicate deletion": detail(lambda d: d["rules"].append({"type": "deletion"})),
            "deletion with parameters": detail_rule("deletion", lambda x: x.update(parameters={})),
            "strict true": detail_checks(lambda p: p.update(strict_required_status_checks_policy=True)),
            "strict as 0": detail_checks(lambda p: p.update(strict_required_status_checks_policy=0)),
            "not enforced on create": detail_checks(lambda p: p.update(do_not_enforce_on_create=True)),
            "create flag absent": detail_checks(lambda p: p.pop("do_not_enforce_on_create")),
            "other app": detail_checks(lambda p: p["required_status_checks"][1].update(integration_id=1)),
            "any app": detail_checks(lambda p: p["required_status_checks"][2].pop("integration_id")),
            "missing check": detail_checks(lambda p: p["required_status_checks"].pop()),
            "extra check": detail_checks(lambda p: p["required_status_checks"].append(
                {"context": "build", "integration_id": APP})),
            "renamed check": detail_checks(lambda p: p["required_status_checks"][0].update(context="Quality")),
        }
        for label, edit in cases.items():
            with self.subTest(label):
                routes = ruleset_routes()
                edit(routes)
                self.refused(ruleset, routes)

    def test_effective_rule_refusals(self):
        def eff(edit):
            return lambda r: edit(r[EFFECTIVE])

        cases = {
            "no effective rule": eff(lambda e: e.clear()),
            "missing non_fast_forward": eff(lambda e: e.pop(1)),
            "missing required checks": eff(lambda e: e.pop(2)),
            "from another ruleset": eff(lambda e: e[0].update(ruleset_id=9002)),
            "from the organization": eff(lambda e: e[1].update(ruleset_source_type="Organization")),
            "from another repository": eff(lambda e: e[2].update(ruleset_source="someone/else")),
            "extra effective rule": eff(lambda e: e.append({"type": "required_linear_history",
                                                            "ruleset_source_type": "Repository",
                                                            "ruleset_source": R, "ruleset_id": 9002})),
            "effective other app": eff(lambda e: e[2]["parameters"]["required_status_checks"][0].update(
                integration_id=99)),
            "effective strict": eff(lambda e: e[2]["parameters"].update(strict_required_status_checks_policy=True)),
        }
        for label, edit in cases.items():
            with self.subTest(label):
                routes = ruleset_routes()
                edit(routes)
                self.refused(ruleset, routes)

    def test_unrelated_rulesets_are_tolerated_overlapping_ones_refused(self):
        unrelated = [
            {"id": 9002, "name": "default-branch-hygiene", "target": "branch", "source_type": "Repository",
             "source": R, "enforcement": "active"},
            {"id": 9003, "name": "tags", "target": "tag", "source_type": "Repository", "source": R,
             "enforcement": "evaluate"},
            {"id": 9004, "name": "org-baseline", "target": "branch", "source_type": "Organization",
             "source": "example-org", "enforcement": "disabled"},
        ]
        routes = ruleset_routes()
        routes[RULESETS] = unrelated[:1] + routes[RULESETS] + unrelated[1:]
        evidence = ruleset(routes)  # they do not touch the release ref: its effective rules are still exactly ours
        self.assertEqual(evidence["ruleset_id"], RSID)
        # The same unrelated ruleset, once it also targets the release ref, adds an effective rule -> refused.
        for label, extra in (("adds a rule", {"type": "required_linear_history"}),
                             ("duplicates a rule", {"type": "deletion"}),
                             ("adds its own checks", {"type": "required_status_checks",
                                                      "parameters": status_parameters()})):
            with self.subTest(label):
                overlap = copy.deepcopy(routes)
                overlap[EFFECTIVE].append(dict(extra, ruleset_source_type="Repository", ruleset_source=R,
                                               ruleset_id=9002))
                self.refused(ruleset, overlap)

    def rerun_routes(self, first_conclusion="failure"):
        """Quality run 111: attempt 1 (check runs 7001..7003) ended ``first_conclusion``; attempt 2 (7101..7103)
        succeeded. GitHub keeps both sets of check runs on the commit, in the run's single check suite."""
        routes = ruleset_routes()
        routes[P + "/actions/runs/111"]["run_attempt"] = 2
        jobs2 = copy.deepcopy(routes[JOBS])
        for job in jobs2["jobs"]:
            job["run_attempt"] = 2
            job["id"] = CHECK_IDS[job["name"]] + 100
            job["check_run_url"] = "https://api.github.com/repos/%s/check-runs/%d" % (R, job["id"])
        routes[P + "/actions/runs/111/attempts/2/jobs"] = jobs2
        runs = routes[CHECK_RUNS]["check_runs"]
        for item in [x for x in runs if x["name"] in CHECK_IDS]:
            item["conclusion"] = first_conclusion
            runs.append(dict(item, id=item["id"] + 100, conclusion="success"))
        routes[CHECK_RUNS]["total_count"] = len(runs)
        return routes

    def test_successful_rerun_is_bound_to_its_exact_latest_attempt(self):
        for first in ("failure", "cancelled"):
            with self.subTest(first):
                api = FakeApi(self.rerun_routes(first))
                evidence = T.check_release_ruleset(api, R, RID, SHA, RSID, 111, 2)
                self.assertEqual(sorted(x["check_run_id"] for x in evidence["required_check_runs"]),
                                 [7101, 7102, 7103])
                check_queries = [q for path, q in api.queries if path == CHECK_RUNS]
                self.assertEqual(sorted(q["check_name"] for q in check_queries), sorted(CHECK_IDS))
                for q in check_queries:
                    self.assertEqual((q["filter"], q["app_id"]), ("latest", str(APP)))
        # The superseded failed attempt itself is never acceptable (the run now reports attempt 2) ...
        self.assertIn("changed since verification",
                      self.refused(T.check_release_ruleset, FakeApi(self.rerun_routes()), R, RID, SHA, RSID, 111, 1))
        # ... and a job listing of attempt 2 that still points at attempt 1's check runs is not the latest result.
        routes = self.rerun_routes()
        for job in routes[P + "/actions/runs/111/attempts/2/jobs"]["jobs"]:
            job["check_run_url"] = "https://api.github.com/repos/%s/check-runs/%d" % (R, CHECK_IDS[job["name"]])
        self.assertIn("not the check run of the verified quality attempt",
                      self.refused(T.check_release_ruleset, FakeApi(routes), R, RID, SHA, RSID, 111, 2))
        # A provider answer that is not reduced to ONE latest result is ambiguous -> refused, never picked from.
        self.assertIn("missing or ambiguous", self.refused(
            T.check_release_ruleset, FakeApi(self.rerun_routes(), latest=False), R, RID, SHA, RSID, 111, 2))
        # The successful re-run, then a later failing (or pending) re-run of the same check: latest is not success.
        for status, conclusion in (("completed", "failure"), ("in_progress", None)):
            with self.subTest(status):
                routes = self.rerun_routes()
                routes[CHECK_RUNS]["check_runs"].append(
                    {"id": 7201, "name": "quality", "head_sha": SHA, "status": status, "conclusion": conclusion,
                     "app": {"id": APP}, "check_suite": {"id": SUITE}})
                routes[CHECK_RUNS]["total_count"] += 1
                self.refused(T.check_release_ruleset, FakeApi(routes), R, RID, SHA, RSID, 111, 2)
        # A job listed for the attempt but reporting another attempt is refused.
        routes = self.rerun_routes()
        routes[P + "/actions/runs/111/attempts/2/jobs"]["jobs"][0]["run_attempt"] = 1
        self.assertIn("another attempt", self.refused(T.check_release_ruleset, FakeApi(routes), R, RID, SHA, RSID,
                                                      111, 2))

    def test_branch_head_and_check_run_refusals(self):
        def runs(edit):
            return lambda r: edit(r[CHECK_RUNS]["check_runs"])

        def named(name, **changes):
            return runs(lambda rs: [x.update(changes) for x in rs if x["name"] == name])

        def jobs(edit):
            return lambda r: edit(r[JOBS]["jobs"])

        cases = {
            "branch head moved": lambda r: r[BRANCH]["commit"].update(sha=OTHER),
            "branch missing": lambda r: r.pop(BRANCH),
            "check run by another app": named("quality", app={"id": 1, "slug": "spoofer"}),
            "check run failed": named("release-ops-tests", conclusion="failure"),
            "check run skipped": named("production-purpose-lab", conclusion="skipped"),
            "check run pending": named("quality", status="in_progress", conclusion=None),
            "check run other commit": named("quality", head_sha=OTHER),
            "check run other suite": named("quality", check_suite={"id": 1}),
            "a later failing re-run of the same check": runs(lambda rs: rs.append(
                {"id": 7101, "name": "quality", "head_sha": SHA, "status": "completed", "conclusion": "failure",
                 "app": {"id": APP}, "check_suite": {"id": 5560}})),
            "check run listing truncated": lambda r: r[CHECK_RUNS].update(total_count=999),
            "check run url of another repo": jobs(lambda js: js[0].update(
                check_run_url="https://api.github.com/repos/someone/else/check-runs/7001")),
            "check run url on another host": jobs(lambda js: js[0].update(
                check_run_url="https://api.example.test/repos/%s/check-runs/7001" % R)),
            "no check run url": jobs(lambda js: js[1].pop("check_run_url")),
            "quality run re-run": lambda r: r[P + "/actions/runs/111"].update(run_attempt=2),
            "no check suite id": lambda r: r[P + "/actions/runs/111"].pop("check_suite_id"),
        }
        for label, edit in cases.items():
            with self.subTest(label):
                routes = ruleset_routes()
                edit(routes)
                self.refused(ruleset, routes)
        # A spoofed same-name status from another app is IGNORED (not counted, not failing): the ruleset pins app 15368.
        routes = ruleset_routes()
        routes[CHECK_RUNS]["check_runs"].append({"id": 9999, "name": "quality", "head_sha": SHA, "status": "completed",
                                                 "conclusion": "failure", "app": {"id": 1}, "check_suite": {"id": 1}})
        routes[CHECK_RUNS]["total_count"] += 1
        ruleset(routes)

    def test_pinned_ruleset_id(self):
        # Production configuration: exclusively the applied ruleset of G_RULESET_APPLIED.md, never unpinned.
        self.assertEqual(self.saved_pin, 27648102)
        self.assertEqual(T.RULESET_NAME, "release-ovh-production")
        self.assertEqual(T.RULESET_REF, "refs/heads/release/ovh-production")
        self.assertEqual(T.GITHUB_ACTIONS_APP_ID, 15368)
        ruleset(ruleset_routes())
        T.APPROVED_RULESET_ID = 9002
        self.assertIn("not the approved", self.refused(ruleset, ruleset_routes()))
        T.APPROVED_RULESET_ID = None
        self.refused(ruleset, ruleset_routes())


# ------------------------------------------------------------------------------------------------- record (Mac -> WEB)


class SignedProtectionEvidenceTest(Signing):
    def record(self):
        out = self.write()["offline_approval"]
        with open(out, "rb") as handle:
            return T.parse_offline_record(handle.read())

    def test_record_binds_kind_id_and_exact_shape_and_web_accepts_it(self):
        record = self.record()
        protection = record["release_branch_protection"]
        self.assertEqual(protection["kind"], "repository_ruleset")
        self.assertEqual(protection["ruleset_id"], RSID)
        self.assertEqual(protection["branch_head"], SHA)
        self.assertEqual(self.web_check(record), FPR)
        text = json.dumps(record)
        self.assertNotIn("example.test", text)
        self.assertNotIn("someone", text)

    def test_ruleset_id_is_a_required_owner_input(self):
        with self.assertRaises(SystemExit), contextlib.redirect_stderr(io.StringIO()) as err:
            T.build_parser().parse_args(self.argv(ruleset_id=None))
        self.assertIn("--ruleset-id", err.getvalue())
        self.assertIn("invalid", self.refused(self.write, ruleset_id="0"))
        self.assertIn("not the approved", self.refused(self.write, ruleset_id="9002"))
        self.assertFalse(os.path.exists(self.path("offline-approval.json")))

    def test_web_refuses_classic_or_altered_protection(self):
        good = self.record()

        def prot(edit):
            def apply(record):
                edit(record["release_branch_protection"])
            return apply

        classic = {"protected": True, "allow_force_pushes": False, "allow_deletions": False, "enforce_admins": True,
                   "required_checks": sorted(CHECK_IDS)}
        cases = {
            "classic shape (pre-QA P3)": lambda rec: rec.update(release_branch_protection=classic),
            "classic kind": prot(lambda p: p.update(kind="classic_branch_protection")),
            "evaluate": prot(lambda p: p.update(enforcement="evaluate")),
            "bypass": prot(lambda p: p.update(bypass_actors=[{"actor_id": 1, "actor_type": "OrganizationAdmin",
                                                             "bypass_mode": "always"}])),
            "can bypass": prot(lambda p: p.update(current_user_can_bypass="pull_requests_only")),
            "scope": prot(lambda p: p.update(ref_include=["refs/heads/release/*"])),
            "exclude": prot(lambda p: p.update(ref_exclude=["refs/heads/x"])),
            "rules": prot(lambda p: p.update(rules=["deletion", "required_status_checks"])),
            "effective": prot(lambda p: p.update(effective_rules=["deletion"])),
            "other app": prot(lambda p: p["required_status_checks"][0].update(integration_id=1)),
            "strict": prot(lambda p: p.update(strict_required_status_checks_policy=True)),
            "strict as 0": prot(lambda p: p.update(strict_required_status_checks_policy=0)),
            "create bypass": prot(lambda p: p.update(do_not_enforce_on_create=True)),
            "id as text": prot(lambda p: p.update(ruleset_id=str(RSID))),
            "id as bool": prot(lambda p: p.update(ruleset_id=True)),
            "other head": prot(lambda p: p.update(branch_head=OTHER)),
            "check run other app": prot(lambda p: p["required_check_runs"][0].update(app_id=1)),
            "check run skipped": prot(lambda p: p["required_check_runs"][1].update(conclusion="skipped")),
            "check run duplicated": prot(lambda p: p["required_check_runs"].__setitem__(
                2, dict(p["required_check_runs"][0]))),
            "issuer missing": prot(lambda p: p.pop("evidence_issuer")),
            "issuer other host": prot(lambda p: p["evidence_issuer"].update(api_url="https://ghe.example.test/api/v3")),
            "issuer other app": prot(lambda p: p["evidence_issuer"].update(check_app_id=1)),
            "extra key": prot(lambda p: p.update(note="x")),
            "missing key": prot(lambda p: p.pop("effective_rules")),
            "other source": prot(lambda p: p.update(source="someone/else")),
        }
        for label, edit in cases.items():
            with self.subTest(label):
                record = copy.deepcopy(good)
                edit(record)
                self.refused(self.web_check, record)
        T.APPROVED_RULESET_ID = 9002
        self.assertIn("another ruleset", self.refused(self.web_check, copy.deepcopy(good)))


# ------------------------------------------------------------------------------------------------- official ZIP binding


class OfficialZipEquivalenceTest(Signing):
    def alternate(self):
        alt = self.path("alternate")
        shutil.copytree(self.bundle, alt)
        return alt

    def assert_alternate_refused(self, alt):
        # The alternate tree is internally consistent: the bundle verifier alone accepts it.
        self.assertFalse(T.verify_bundle(alt, expect_sha=SHA, repo=R)["rehearsal"])
        message = self.refused(self.write, bundle=alt)
        self.assertIn("byte-identical to the official artifact zip", message)
        self.assertFalse(os.path.exists(self.path("offline-approval.json")))

    def test_official_bundle_is_signed(self):
        result = self.write()
        self.assertTrue(os.path.exists(result["offline_approval"]))

    def test_altered_manifest_and_provenance_with_recomputed_sums_same_zip_and_digests(self):
        alt = self.alternate()
        prov = os.path.join(alt, T.provenance_name("web", SHA))
        with open(prov, "wb") as handle:
            handle.write(fixtures.statement("https://slsa.dev/provenance/v1",
                                            {"buildDefinition": {"buildType": "https://example.test/forged"}}))
        new_hex = T.sha256_file(prov)
        manifest_path = os.path.join(alt, T.manifest_name(SHA))
        with open(manifest_path) as handle:
            manifest = json.load(handle)
        manifest["images"]["web"]["provenance"]["sha256"] = new_hex
        manifest["images"]["web"]["provenance"]["attestation_layer_digest"] = "sha256:" + new_hex
        with open(manifest_path, "wb") as handle:
            handle.write(T.canonical_json(manifest))
        sums = T.read_sums(alt)
        sums[T.provenance_name("web", SHA)] = new_hex
        sums[T.manifest_name(SHA)] = T.sha256_file(manifest_path)
        rewrite_sums(alt, sums)
        # Same images (archive hashes, config and manifest digests) and the same official zip / artifact digest.
        self.assertEqual(T.verify_bundle(alt)["images"], T.verify_bundle(self.bundle)["images"])
        self.assert_alternate_refused(alt)

    def test_altered_sbom_with_recomputed_sums(self):
        alt = self.alternate()
        sbom = os.path.join(alt, T.sbom_name("migrator", SHA))
        with open(sbom, "rb") as handle:
            statement = json.loads(handle.read())
        statement["predicate"]["packages"] = []
        with open(sbom, "wb") as handle:
            handle.write(T.canonical_json(statement))
        manifest_path = os.path.join(alt, T.manifest_name(SHA))
        with open(manifest_path) as handle:
            manifest = json.load(handle)
        manifest["images"]["migrator"]["sbom"]["sha256"] = T.sha256_file(sbom)
        with open(manifest_path, "wb") as handle:
            handle.write(T.canonical_json(manifest))
        sums = T.read_sums(alt)
        sums[T.sbom_name("migrator", SHA)] = T.sha256_file(sbom)
        sums[T.manifest_name(SHA)] = T.sha256_file(manifest_path)
        rewrite_sums(alt, sums)
        self.assert_alternate_refused(alt)

    def test_reordered_sha256sums_bytes(self):
        alt = self.alternate()
        sums_path = os.path.join(alt, T.SUMS_FILE)
        with open(sums_path) as handle:
            lines = handle.readlines()
        with open(sums_path, "w") as handle:
            handle.writelines(reversed(lines))
        self.assert_alternate_refused(alt)

    def test_zip_shape_refusals(self):
        names = sorted(os.listdir(self.bundle))
        cases = {
            "typed digest is not the zip": lambda p: (self.zip, "sha256:" + "0" * 64),
            "extra member": lambda p: (p, write_zip(p, self.bundle, extra={"notes.txt": b"x"})),
            "missing member": lambda p: (p, write_zip(p, self.bundle, names=names[1:])),
            "nested member": lambda p: (p, write_zip(p, self.bundle, names=names[1:],
                                                     extra={"x/" + names[0]: b"x"})),
            "symlink member": lambda p: (p, write_zip(p, self.bundle, mode=0o120777)),
            "not a zip": lambda p: (p, self._not_a_zip(p)),
        }
        for label, make in cases.items():
            with self.subTest(label):
                zip_path, digest = make(self.path(label.replace(" ", "-") + ".zip"))
                self.refused(self.write, zip_path=zip_path, digest=digest)
                self.assertFalse(os.path.exists(self.path("offline-approval.json")))

    def _not_a_zip(self, path):
        with open(path, "wb") as handle:
            handle.write(b"PK\x03\x04 not really a zip")
        return "sha256:" + T.sha256_file(path)

    def test_duplicate_member_refused(self):
        path = self.path("dup.zip")
        with zipfile.ZipFile(path, "w") as archive, warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)  # the duplicate name is the point of this test
            for name in sorted(os.listdir(self.bundle)):
                archive.write(os.path.join(self.bundle, name), name)
            archive.writestr(T.SUMS_FILE, b"shadow")
        digest = "sha256:" + T.sha256_file(path)
        self.assertIn("exactly the candidate bundle files", self.refused(self.write, zip_path=path, digest=digest))

    def test_corrupt_member_crc_refused(self):
        path = self.path("stored.zip")
        write_zip(path, self.bundle, compression=zipfile.ZIP_STORED)
        with open(os.path.join(self.bundle, T.SUMS_FILE), "rb") as handle:
            needle = handle.read()
        with open(path, "rb") as handle:
            data = bytearray(handle.read())
        offset = data.find(needle)
        self.assertGreater(offset, 0)
        data[offset] ^= 0x01
        with open(path, "wb") as handle:
            handle.write(bytes(data))
        digest = "sha256:" + T.sha256_file(path)
        self.assertIn("unreadable or corrupt", self.refused(self.write, zip_path=path, digest=digest))

    def test_symlinked_zip_refused(self):
        link = self.path("link.zip")
        os.symlink(self.zip, link)
        self.assertIn("candidate zip missing", self.refused(self.write, zip_path=link))


# ------------------------------------------------------------------------------------------------- named quality gates


class NamedQualityGateTest(unittest.TestCase):
    ADDED = {
        "quality": (
            "Pedagogy baseline check (accepted files, both validators; pinned-PDF hashes SKIPPED)",
            "Assert test-runner isolation (root graph and clean production-only install)",
            "PostgreSQL error-log privacy (no statement, parameter or row values)",
            "Security audit (production dependency tree, fails on high or critical)",
            "Production-migrator dependency gate (lock parity with root, install, audit fails on high or critical)",
            "Test-runner security audit (tools/test-runner lockfile; visible, not production)",
            "Monthly content validation (September 2026, all slots required)",
            "Monthly content tools strict typecheck (tools/content/tsconfig.json)",
            "Monthly upload-candidate assembly (body discarded, summary only)",
            "Monthly content validation (October and November 2026, all slots required)",
            "Monthly upload candidates bound to their reviewed SHA-256 (browser and API, bodies never printed)",
            "Curriculum import on the clean database (and verified idempotent re-run)",
        ),
        "production-purpose-lab": (
            "PostgreSQL error-log privacy on the lab cluster (no statement, parameter or row values)",
        ),
    }

    def run_quality(self, routes):
        return T.check_quality_run(FakeApi(routes), R, RID, SHA, 111, "release/ovh-production",
                                   ".github/workflows/quality.yml", "quality", r"^codex/phase4[A-Za-z0-9._-]*\Z")

    def test_added_gates_are_mandatory_by_exact_name(self):
        required = dict(T.QUALITY_REQUIRED_STEPS)
        self.assertEqual(sorted(required), sorted(CHECK_IDS))
        for job, names in self.ADDED.items():
            for name in names:
                self.assertIn(name, required[job])
        # Clean-up / artifact steps (if: always()) are deliberately NOT mandatory names.
        flat = [name for names in required.values() for name in names]
        self.assertNotIn("Keep test result summaries", flat)
        self.assertNotIn("Remove the lab cluster (scoped to its name and label)", flat)
        self.assertEqual(len(flat), len(set(flat)))
        self.run_quality(base_routes())

    def test_each_added_gate_missing_skipped_renamed_or_duplicated_refuses(self):
        for job, names in self.ADDED.items():
            for name in names:
                for mode in ("skipped", "missing", "renamed", "duplicated", "failed"):
                    with self.subTest(job=job, step=name[:40], mode=mode):
                        routes = base_routes()
                        listing = routes[JOBS]["jobs"]
                        steps = [j for j in listing if j["name"] == job][0]["steps"]
                        step = [s for s in steps if s["name"] == name][0]
                        if mode == "skipped":
                            step["conclusion"] = "skipped"
                        elif mode == "missing":
                            steps.remove(step)
                        elif mode == "renamed":
                            step["name"] = name + " "
                        elif mode == "duplicated":
                            steps.append(dict(step))
                        else:
                            step["conclusion"] = "failure"
                        with self.assertRaises(T.Refused):
                            self.run_quality(routes)


if __name__ == "__main__":
    unittest.main(verbosity=1)
