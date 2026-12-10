#!/usr/bin/env python3
"""Teka Edu - OVH release evidence tool (standard library only; always run with ``python3 -I``).

ONE file, used with the same code in three places:

* GitHub Actions: ``.github/workflows/release-candidate.yml`` (quality-run proof, offline inspection of the two
  BuildKit image archives, SBOM / provenance extraction, release manifest) and ``.github/workflows/release-approval.yml``
  (environment-protection proof, candidate run and artifact binding, GitHub's recorded approval, approval record).
  Read-only REST calls with the job's own ``GITHUB_TOKEN``; allowlisted fields only.
* The owner's Mac: ``unpack`` (verify the downloaded artifact zips against the approval artifact digest shown by GitHub,
  extract safely, verify the bundle).
* The WEB VPS, through ``deploy/ovh/web/teka-release.sh``: ``verify-bundle`` before every load / deploy / rollback.

Two images per release, built by BuildKit from the same commit:
  web       Dockerfile target ``runtime``              label title ``teka-edu-web``
  migrator  Dockerfile target ``production-migrator``  label title ``teka-edu-production-migrator``
Only ``web`` is ever deployed by the WEB tool. The migrator is loaded (identity-checked) for separately authorised
owner operations.

Privacy: API responses are never printed or stored; only ids, digests, paths, branch names, conclusions and the
approver's login / numeric id leave this module. Commit authors, actors, approval comments, image environment
variables and person keys of the SBOM are never emitted.

Exit codes: 0 ok, 2 refused (fail closed), 64 usage error.
"""

import argparse
import base64
import calendar
import hashlib
import io
import json
import os
import re
import stat
import subprocess
import sys
import tarfile
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile

API_URL = "https://api.github.com"
API_VERSION = "2022-11-28"

SHA_RE = re.compile(r"^[0-9a-f]{40}\Z")
DIGEST_RE = re.compile(r"^sha256:[0-9a-f]{64}\Z")
HEX64_RE = re.compile(r"^[0-9a-f]{64}\Z")
ID_RE = re.compile(r"^[1-9][0-9]{0,19}\Z")
REPO_RE = re.compile(r"^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}\Z")
BRANCH_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}\Z")
LOGIN_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\Z")
WORKFLOW_PATH_RE = re.compile(r"^\.github/workflows/[A-Za-z0-9._-]+\.ya?ml\Z")
IMAGE_REF_RE = re.compile(r"^[a-z0-9][a-z0-9._/-]{0,120}(?::[A-Za-z0-9._-]{1,128})?@sha256:[0-9a-f]{64}\Z")
OUTPUT_VALUE_RE = re.compile(r"^[A-Za-z0-9:._/@-]{1,200}\Z")
BLOB_RE = re.compile(r"^blobs/sha256/[0-9a-f]{64}\Z")

# Fixed release identity (the workflows and the WEB tool must agree; tests/test_workflows.py checks it).
CANDIDATE_SCHEMA = "teka-release-candidate/2"
APPROVAL_SCHEMA = "teka-release-approval/1"
RELEASE_BRANCH = "release/ovh-production"
CANDIDATE_WORKFLOW_PATH = ".github/workflows/release-candidate.yml"
CANDIDATE_JOBS = ("gate", "build", "recheck")
ARTIFACT_PREFIX = "teka-release-candidate-"
IMAGES = (
    ("web", "runtime", "teka-edu-web"),
    ("migrator", "production-migrator", "teka-edu-production-migrator"),
)
EXPECTED_USER = "node"
REVISION_LABEL = "org.opencontainers.image.revision"
TITLE_LABEL = "org.opencontainers.image.title"
SPDX_PREFIX = "https://spdx.dev/Document"
SLSA_PREFIX = "https://slsa.dev/provenance/"
OCI_INDEX_TYPE = "application/vnd.oci.image.index.v1+json"
OCI_MANIFEST_TYPES = (
    "application/vnd.oci.image.manifest.v1+json",
    "application/vnd.docker.distribution.manifest.v2+json",
)
SMALL_BLOB_LIMIT = 4 * 1024 * 1024
ATTESTATION_LIMIT = 64 * 1024 * 1024
ROOT_USERS = ("", "root", "0", "0:0", "root:root", "root:0", "0:root")
SBOM_PERSONAL_KEYS = ("author", "authors", "email", "contact", "supplier", "originator", "manufacturer",
                      "maintainers")
SUMS_FILE = "SHA256SUMS"
APPROVAL_FILE = "approval-record.json"

# Owner-signed OFFLINE approval (P3; owner directive « Final launch unblocking » §3). A SEPARATE approval kind for the
# first OVHcloud release only: an owner-held, passphrase-protected ed25519 key signs the exact record bytes with
# `ssh-keygen -Y sign`; the WEB host verifies them against a root-owned, SHA-256-pinned allowed_signers before
# `docker load` AND again before `deploy`. It is NEVER a GitHub Environment reviewer approval and never claims to be.
OFFLINE_APPROVAL_FILE = "offline-approval.json"
OFFLINE_SIG_FILE = "offline-approval.json.sig"
OFFLINE_FILES = (OFFLINE_APPROVAL_FILE, OFFLINE_SIG_FILE)
OFFLINE_SCHEMA = "teka-owner-offline-approval/1"
OFFLINE_KIND = "owner_offline_signed"
OFFLINE_NAMESPACE = "teka-release-approval@v1"
OFFLINE_PRINCIPAL = "teka-release-owner"
OFFLINE_RELEASE_SCOPE = "first-ovh-production"
# R45 (Phase 08.2; RELEASE-MODE-PROPOSAL.md option A): a LATER release by the same signed route. The record must name the
# exact release it replaces (`replaces`: the release SHA and the web image ID recorded as `current` on WEB, plus the
# commit-ancestry fact read by the writer); the WEB tool admits it only while that release is the recorded current one,
# at load AND again at deploy, under the lock. A first-scope record never carries `replaces`; the verifier outputs the
# sentinel "none" for it so that the output key set is the same for both scopes (no inferred defaults in the shell).
OFFLINE_SUBSEQUENT_SCOPE = "subsequent-ovh-production"
OFFLINE_RELEASE_SCOPES = (OFFLINE_RELEASE_SCOPE, OFFLINE_SUBSEQUENT_SCOPE)
OFFLINE_NO_REPLACES = "none"
# R45 review MINOR-1 (proposal §4b): the last migration the approved release may apply, SIGNED. Required in the subsequent
# scope, optional in the first scope (the 2026-11 first record predates it); the verifier outputs it ("none" when absent),
# teka-release.sh records it as EXPECTED_FINAL_TAG in the evidence, and teka-dbops.sh refuses a `migrate` whose
# operator-typed --expect-final-tag differs from it.
FINAL_TAG_RE = re.compile(r"\A[0-9]{4}_[a-z0-9_]{1,64}\Z")
OFFLINE_NO_FINAL_TAG = "none"
OFFLINE_TARGET_NAME = "teka-edu-production"
OFFLINE_OPERATIONS = (["load"], ["deploy", "load"])
OFFLINE_MAX_VALIDITY_SECONDS = 24 * 3600
OFFLINE_CLOCK_SKEW_SECONDS = 300
OFFLINE_RECORD_LIMIT = 64 * 1024
OFFLINE_SIG_LIMIT = 8 * 1024
SSH_KEYGEN = "/usr/bin/ssh-keygen"
QUALITY_WORKFLOW_PATH = ".github/workflows/quality.yml"
# Same value as QUALITY_BRANCH_PATTERN in release-candidate.yml (tests/test_workflows.py pins the agreement).
QUALITY_BRANCH_PATTERN = r"^codex/phase4[A-Za-z0-9._-]*\Z"
# The 1991c13 push-rehearsal artifact: never approvable, refused by identity as well as by its manifest flag.
REHEARSAL_ONLY_ARTIFACT_IDS = (14508553283,)
REHEARSAL_ONLY_ARTIFACT_DIGESTS = ("sha256:f2c9b233616a3658ac27e9aa4dc416af6b2a654aa1d10eff31c441d0865263bd",)
APPROVAL_ID_RE = re.compile(r"^[0-9a-f]{32}\Z")
UTC_RE = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z\Z")
HOSTNAME_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,62}\Z")
FINGERPRINT_RE = re.compile(r"^SHA256:[A-Za-z0-9+/]{43}\Z")
ALLOWED_SIGNERS_RE = re.compile(r'^teka-release-owner namespaces="teka-release-approval@v1" ssh-ed25519 '
                                r'([A-Za-z0-9+/]{68})(?: [A-Za-z0-9@._-]{1,64})?\n?\Z')
ED25519_BLOB_PREFIX = b"\x00\x00\x00\x0bssh-ed25519\x00\x00\x00\x20"
SIGNATURE_RE = re.compile(r"^-----BEGIN SSH SIGNATURE-----\n(?:[A-Za-z0-9+/=]{1,76}\n){1,40}"
                          r"-----END SSH SIGNATURE-----\n?\Z")

# Mandatory quality gates of a release candidate (owner directive 2026-11-19, QA #14). Every listed job must exist in
# the quality run and succeed, and every listed step must appear exactly once in its job with conclusion `success`
# (never skipped). Removing or renaming one in quality.yml makes EVERY candidate ineligible; every OTHER job and step
# of the run must still succeed too (check_jobs). tests/test_workflows.py pins the agreement with quality.yml.
# P3 QA (owner directive 7196d5f5): the audit, privacy / diagnostic, pedagogy and monthly content coverage + reviewed
# SHA-256 gates are named explicitly too, so a candidate whose run lacks or skips any of them is never approvable.
QUALITY_REQUIRED_STEPS = (
    ("quality", (
        "Pedagogy baseline check (accepted files, both validators; pinned-PDF hashes SKIPPED)",
        "Assert test-runner isolation (root graph and clean production-only install)",
        "PostgreSQL error-log privacy (no statement, parameter or row values)",
        "Security audit (production dependency tree, fails on high or critical)",
        "Production-migrator dependency gate (lock parity with root, install, audit fails on high or critical)",
        "Test-runner security audit (tools/test-runner lockfile; visible, not production)",
        "Typecheck",
        "Lint",
        "Unit tests",
        "Monthly content validation (September 2026, all slots required)",
        "Monthly content tools strict typecheck (tools/content/tsconfig.json)",
        "Monthly upload-candidate assembly (body discarded, summary only)",
        "Monthly content validation (October and November 2026, all slots required)",
        "Monthly upload candidates bound to their reviewed SHA-256 (browser and API, bodies never printed)",
        "Migrations on a clean database (and idempotent re-run)",
        "Curriculum import on the clean database (and verified idempotent re-run)",
        "Integration tests (real PostgreSQL 17, row-level security as teka_app)",
        "Production build",
        "Mail provider bundle scan (client chunks)",
        "Integration privacy gate (non-secret sentinels, deliberate failures)",
        "End-to-end tests (real Next server, PostgreSQL, Mailpit, Chromium)",
        "Editorial end-to-end tests (separate fixture-mode server and database)",
        "Canonical-rehearsal end-to-end tests (separate sealed rehearsal server and database)",
    )),
    ("production-purpose-lab", (
        "Start the dedicated disposable lab cluster (cluster_name=teka_s3_lab, tmpfs, screened loopback port)",
        "Lab cluster identity guard (teka_s3_lab, no teka_dev / teka_ci / teka_production yet)",
        "PostgreSQL error-log privacy on the lab cluster (no statement, parameter or row values)",
        "Production-purpose lab suite (exactly 21 cases, all passed)",
    )),
    ("release-ops-tests", (
        "Shell syntax of every deploy/ovh script (bash -n)",
        "Release evidence tool and workflow policy tests (teka_release.py)",
        "Backup, restore and network unit tests (MOCK age / zstd; offline)",
        "WEB release tool shell suite (disposable container, no network, fake docker)",
    )),
)
QUALITY_REQUIRED_JOBS = tuple(job for job, _steps in QUALITY_REQUIRED_STEPS)

# Release-branch protection (P3 QA, owner directive 7196d5f5, Codex resolution of the GitHub Pro finding): ONE exact,
# repository-owned, ACTIVE ruleset created before the release branch exists. It is the ONLY accepted protection kind
# for the offline approval: no classic branch protection fallback, no `.protected` flag, no
# `/branches/{b}/protection` call. Shape = G_PRO_POST_SUBSCRIPTION.md §2 / live receipt of ruleset 27648102.
PROTECTION_KIND = "repository_ruleset"
RULESET_NAME = "release-ovh-production"
RULESET_REF = "refs/heads/" + RELEASE_BRANCH
GITHUB_ACTIONS_APP_ID = 15368
RULESET_RULE_TYPES = ("deletion", "non_fast_forward", "required_status_checks")
RULESET_REQUIRED_CHECKS = tuple({"context": job, "integration_id": GITHUB_ACTIONS_APP_ID}
                                for job in sorted(QUALITY_REQUIRED_JOBS))
RULESET_STATUS_PARAMETERS = {
    "strict_required_status_checks_policy": False,
    "do_not_enforce_on_create": False,
    "required_status_checks": [dict(item) for item in RULESET_REQUIRED_CHECKS],
}
# The applied ruleset (G_RULESET_APPLIED.md: POST 201 at 2026-11-19T15:04:15Z, live GET /rulesets/27648102 identical,
# effective rules all from 27648102). The owner types it on the Mac; the Mac AND the WEB verifier refuse any other id.
# Recreating the ruleset (new id) therefore needs a reviewed code change: there is no unpinned mode.
APPROVED_RULESET_ID = 27648102
# Official artifact ZIP read on the owner's Mac (never on WEB): bounded, stored / deflated members only.
ZIP_MEMBER_LIMIT = 8 * 1024 * 1024 * 1024
ZIP_TOTAL_LIMIT = 16 * 1024 * 1024 * 1024


class Refused(Exception):
    """A release check failed. The message never contains secret or personal values."""


# --------------------------------------------------------------------------------------------- small helpers


def need(cond, message):
    if not cond:
        raise Refused(message)


def valid(regex, value, what):
    need(isinstance(value, str) and regex.match(value) is not None, "invalid %s" % what)
    return value


def as_int(value, what):
    need(isinstance(value, int) and not isinstance(value, bool) and value > 0, "invalid %s" % what)
    return value


def sha256_file(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def canonical_json(obj):
    return (json.dumps(obj, indent=2, sort_keys=True, ensure_ascii=True) + "\n").encode("ascii")


def parse_json_bytes(data, what):
    try:
        return json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise Refused("unparseable %s" % what)


def load_json_file(path, limit=SMALL_BLOB_LIMIT):
    need(not os.path.islink(path), "refusing symlink %s" % os.path.basename(path))
    need(os.path.isfile(path), "missing file %s" % os.path.basename(path))
    need(os.path.getsize(path) <= limit, "file too large %s" % os.path.basename(path))
    with open(path, "rb") as handle:
        return parse_json_bytes(handle.read(), os.path.basename(path))


def archive_name(name, sha):
    return "teka-%s-%s.docker.tar" % (name, sha)


def sbom_name(name, sha):
    return "teka-%s-%s.sbom.spdx.json" % (name, sha)


def provenance_name(name, sha):
    return "teka-%s-%s.provenance.json" % (name, sha)


def manifest_name(sha):
    return "release-manifest-%s.json" % sha


def bundle_files(sha):
    names = {manifest_name(sha), SUMS_FILE}
    for name, _target, _title in IMAGES:
        names.update((archive_name(name, sha), sbom_name(name, sha), provenance_name(name, sha)))
    return names


# --------------------------------------------------------------------------------------------- GitHub REST access


class GitHubApi(object):
    """Minimal read-only client: GET only, fixed official API host, token from the environment."""

    def __init__(self, token, base=API_URL, opener=None):
        need(base == API_URL, "API base must be %s" % API_URL)
        need(isinstance(token, str) and len(token) >= 20, "GitHub token missing")
        self._token = token
        self._opener = opener or urllib.request.build_opener()

    def get(self, path, query=None):
        need(path.startswith("/repos/"), "unexpected API path")
        url = API_URL + path
        if query:
            url += "?" + urllib.parse.urlencode(sorted(query.items()))
        request = urllib.request.Request(url, method="GET")
        request.add_header("Accept", "application/vnd.github+json")
        request.add_header("Authorization", "Bearer " + self._token)
        request.add_header("X-GitHub-Api-Version", API_VERSION)
        request.add_header("User-Agent", "teka-edu-release-check")
        try:
            with self._opener.open(request, timeout=30) as response:
                body = response.read(8 * 1024 * 1024 + 1)
        except urllib.error.HTTPError as error:
            raise Refused("GitHub API %s returned HTTP %d" % (path.split("?")[0], error.code))
        except (urllib.error.URLError, OSError):
            raise Refused("GitHub API %s unreachable" % path.split("?")[0])
        need(len(body) <= 8 * 1024 * 1024, "GitHub API response too large")
        return parse_json_bytes(body, "GitHub API %s response" % path.split("?")[0])


def repo_path(repo, suffix):
    valid(REPO_RE, repo, "repository")
    return "/repos/%s%s" % (repo, suffix)


def check_same_repository(run, repo, repo_id):
    repository = run.get("repository") or {}
    head_repository = run.get("head_repository") or {}
    need(repository.get("full_name") == repo, "run belongs to another repository")
    need(repository.get("id") == repo_id, "run repository id mismatch")
    need(head_repository.get("full_name") == repo and head_repository.get("id") == repo_id,
         "run head repository is not this repository (fork or transfer)")


def run_path_matches(run, workflow_path):
    path = run.get("path")
    return isinstance(path, str) and (path == workflow_path or path.startswith(workflow_path + "@"))


def check_workflow_identity(api, repo, run, workflow_path):
    need(run_path_matches(run, workflow_path), "run is not %s" % workflow_path)
    workflow_id = run.get("workflow_id")
    need(isinstance(workflow_id, int), "run has no workflow id")
    workflow = api.get(repo_path(repo, "/actions/workflows/%d" % workflow_id))
    need(workflow.get("path") == workflow_path, "workflow id does not resolve to %s" % workflow_path)
    need(workflow.get("state") == "active", "workflow %s is not active" % workflow_path)


def check_required_steps(job, required_names):
    """Each required step name appears exactly once in the job and succeeded (a skipped mandatory gate is a refusal)."""
    steps = job.get("steps") or []
    need(isinstance(steps, list), "unexpected step listing")
    for name in required_names:
        found = [step for step in steps if isinstance(step, dict) and step.get("name") == name]
        need(len(found) == 1 and found[0].get("status") == "completed" and found[0].get("conclusion") == "success",
             "mandatory quality step missing, skipped or failed: %s / %s" % (job.get("name"), name))
    return len(required_names)


def check_jobs(api, repo, run_id, run_attempt, required, optional=(), required_steps=()):
    jobs = api.get(repo_path(repo, "/actions/runs/%d/attempts/%d/jobs" % (run_id, run_attempt)),
                   {"per_page": "100"})
    listed = jobs.get("jobs")
    need(isinstance(listed, list) and jobs.get("total_count") == len(listed) and len(listed) <= 100,
         "unexpected job listing")
    seen = {}
    for job in listed:
        name = job.get("name")
        need(isinstance(name, str), "job without name")
        need(name not in seen, "duplicate job name %s" % name)
        need(job.get("run_attempt") in (None, run_attempt), "job from another attempt")
        seen[name] = job
    for name in required:
        need(name in seen, "required job %s missing" % name)
    for name, job in seen.items():
        need(job.get("status") == "completed", "job %s not completed" % name)
        if name in optional and job.get("conclusion") == "skipped":
            continue
        need(job.get("conclusion") == "success", "job %s did not succeed" % name)
        for step in job.get("steps") or []:
            need(step.get("status") == "completed" and step.get("conclusion") in ("success", "skipped"),
                 "a step of job %s did not succeed" % name)
    for name, names in required_steps:
        need(name in seen, "required job %s missing" % name)
        check_required_steps(seen[name], names)
    return sorted(seen)


def check_ancestry(api, repo, sha, branch):
    valid(BRANCH_RE, branch, "branch")
    head = urllib.parse.quote(branch, safe="/")
    compare = api.get(repo_path(repo, "/compare/%s...%s" % (sha, head)))
    need(compare.get("status") in ("identical", "ahead") and compare.get("behind_by") == 0,
         "commit is not contained in %s" % branch)
    branch_info = api.get(repo_path(repo, "/branches/%s" % head))
    need(branch_info.get("name") == branch, "branch lookup mismatch")
    head_sha = (branch_info.get("commit") or {}).get("sha")
    valid(SHA_RE, head_sha, "branch head")
    return {"head_sha": head_sha, "protected": branch_info.get("protected") is True}


def check_quality_run(api, repo, repo_id, sha, run_id, branch, workflow_path, job_name, branch_pattern,
                      expect_attempt=None):
    """`branch` is the ref the candidate is built from (release branch, or the rehearsal branch on push)."""
    valid(SHA_RE, sha, "commit")
    valid(WORKFLOW_PATH_RE, workflow_path, "quality workflow path")
    pattern = re.compile(branch_pattern)
    run = api.get(repo_path(repo, "/actions/runs/%d" % run_id))
    need(run.get("id") == run_id, "quality run id mismatch")
    check_same_repository(run, repo, repo_id)
    check_workflow_identity(api, repo, run, workflow_path)
    need(run.get("event") == "push", "quality run must be a push run (pull_request runs test a merge commit)")
    need(run.get("head_sha") == sha, "quality run tested another commit")
    need(run.get("status") == "completed" and run.get("conclusion") == "success", "quality run is not a success")
    head_branch = run.get("head_branch")
    need(isinstance(head_branch, str) and BRANCH_RE.match(head_branch) and pattern.match(head_branch),
         "quality run branch is not an approved quality branch")
    attempt = as_int(run.get("run_attempt"), "quality run attempt")
    if expect_attempt is not None:
        need(attempt == expect_attempt, "quality run was re-run since verification")
    # The caller's job name can only name one of the fixed mandatory jobs; it never replaces the fixed set.
    need(job_name in QUALITY_REQUIRED_JOBS, "quality job %s is not a mandatory quality job" % job_name)
    jobs = check_jobs(api, repo, run_id, attempt, required=QUALITY_REQUIRED_JOBS,
                      required_steps=QUALITY_REQUIRED_STEPS)
    ancestry = check_ancestry(api, repo, sha, branch)
    return {
        "workflow_path": workflow_path, "job": job_name, "jobs": jobs, "run_id": run_id, "run_attempt": attempt,
        "required_jobs": list(QUALITY_REQUIRED_JOBS),
        "required_steps_verified": sum(len(names) for _job, names in QUALITY_REQUIRED_STEPS),
        "event": "push", "head_branch": head_branch, "head_sha": sha, "conclusion": "success",
        "candidate_branch": branch, "candidate_branch_head": ancestry["head_sha"],
        "candidate_branch_protected": ancestry["protected"],
    }


def check_candidate_run(api, repo, repo_id, sha, run_id):
    run = api.get(repo_path(repo, "/actions/runs/%d" % run_id))
    need(run.get("id") == run_id, "candidate run id mismatch")
    check_same_repository(run, repo, repo_id)
    check_workflow_identity(api, repo, run, CANDIDATE_WORKFLOW_PATH)
    need(run.get("event") == "workflow_dispatch",
         "candidate run was not manually dispatched (a push rehearsal is never approvable)")
    need(run.get("head_branch") == RELEASE_BRANCH, "candidate run was not dispatched on %s" % RELEASE_BRANCH)
    need(run.get("head_sha") == sha, "candidate run built another commit")
    need(run.get("status") == "completed" and run.get("conclusion") == "success", "candidate run is not a success")
    attempt = as_int(run.get("run_attempt"), "candidate run attempt")
    jobs = check_jobs(api, repo, run_id, attempt, required=CANDIDATE_JOBS)
    return {"run_id": run_id, "run_attempt": attempt, "workflow_path": CANDIDATE_WORKFLOW_PATH, "jobs": jobs}


def check_artifact(api, repo, artifact_id, run_id, sha):
    artifact = api.get(repo_path(repo, "/actions/artifacts/%d" % artifact_id))
    need(artifact.get("id") == artifact_id, "artifact id mismatch")
    expected_name = ARTIFACT_PREFIX + sha
    need(artifact.get("name") == expected_name, "artifact name is not %s" % expected_name)
    need(artifact.get("expired") is False, "artifact expired")
    workflow_run = artifact.get("workflow_run") or {}
    need(workflow_run.get("id") == run_id, "artifact was not produced by the candidate run")
    need(workflow_run.get("head_sha") == sha, "artifact head commit mismatch")
    digest = valid(DIGEST_RE, artifact.get("digest"), "artifact digest")
    return {"artifact_id": artifact_id, "artifact_name": expected_name, "artifact_digest": digest,
            "size_in_bytes": as_int(artifact.get("size_in_bytes"), "artifact size")}


def check_environment(api, repo, environment, approver):
    """Proof that the environment is CONFIGURED with owner protection, not merely auto-created by a job reference."""
    need(re.match(r"^[A-Za-z0-9_-]{1,64}\Z", environment) is not None, "invalid environment name")
    valid(LOGIN_RE, approver, "approver login")
    env = api.get(repo_path(repo, "/environments/%s" % environment))
    need(env.get("name") == environment, "environment lookup mismatch")
    rules = env.get("protection_rules")
    need(isinstance(rules, list), "environment has no protection rules")
    reviewer_rules = [rule for rule in rules if isinstance(rule, dict) and rule.get("type") == "required_reviewers"]
    need(len(reviewer_rules) == 1, "environment %s has no required-reviewers rule" % environment)
    reviewers = []
    for item in reviewer_rules[0].get("reviewers") or []:
        reviewer = item.get("reviewer") or {}
        if item.get("type") == "User" and isinstance(reviewer.get("login"), str):
            reviewers.append(reviewer["login"])
        else:
            raise Refused("only individual user reviewers are accepted for %s" % environment)
    need(approver in reviewers, "%s is not a required reviewer of %s" % (approver, environment))
    need(env.get("can_admins_bypass") is False, "administrators can bypass the %s protection" % environment)
    policy = env.get("deployment_branch_policy")
    need(isinstance(policy, dict), "environment %s accepts every branch" % environment)
    if policy.get("protected_branches") is True:
        branch_rule = "protected_branches"
    else:
        need(policy.get("custom_branch_policies") is True, "environment branch policy missing")
        listed = api.get(repo_path(repo, "/environments/%s/deployment-branch-policies" % environment),
                         {"per_page": "100"})
        policies = listed.get("branch_policies")
        need(isinstance(policies, list) and len(policies) == 1, "environment must allow exactly one branch")
        only = policies[0]
        need(only.get("name") == RELEASE_BRANCH and only.get("type", "branch") == "branch",
             "environment branch policy is not exactly %s" % RELEASE_BRANCH)
        branch_rule = "custom:" + RELEASE_BRANCH
    return {"name": environment, "required_reviewers": sorted(reviewers), "can_admins_bypass": False,
            "branch_policy": branch_rule,
            "prevent_self_review": reviewer_rules[0].get("prevent_self_review") is True}


def check_approvals(api, repo, run_id, environment, approver):
    approvals = api.get(repo_path(repo, "/actions/runs/%d/approvals" % run_id))
    need(isinstance(approvals, list), "unexpected approvals listing")
    approved = []
    for item in approvals:
        names = [env.get("name") for env in (item.get("environments") or []) if isinstance(env, dict)]
        if environment not in names:
            continue
        need(item.get("state") == "approved", "a review of %s was not an approval" % environment)
        user = item.get("user") or {}
        need(user.get("login") == approver and isinstance(user.get("id"), int),
             "the %s approval was not given by %s" % (environment, approver))
        approved.append({"login": user["login"], "id": user["id"]})
    need(approved, "no recorded approval for %s: the environment gate did not run, this is NOT an approval"
         % environment)
    return approved


# --------------------------------------------------------------------------------------------- image archives


def _member_kind(member, allow_docker_meta):
    name = member.name
    if name.startswith("./"):
        name = name[2:]
    name = name.rstrip("/") if member.isdir() else name
    need(name and not name.startswith("/") and ".." not in name.split("/"), "unsafe archive member path")
    if member.isdir():
        need(name in ("blobs", "blobs/sha256"), "unexpected archive directory")
        return name, "dir"
    need(member.isfile(), "archive member is not a regular file (link or device refused)")
    meta = ("index.json", "oci-layout") + (("manifest.json", "repositories") if allow_docker_meta else ())
    if name in meta:
        return name, "meta"
    need(BLOB_RE.match(name) is not None, "unexpected archive member")
    return name, "blob"


def _read_layout(path, allow_docker_meta, keep_limit):
    """Hash every blob against its content-addressed name; keep small blobs and metadata in memory."""
    need(not os.path.islink(path) and os.path.isfile(path), "archive missing or a symlink")
    blobs, small, meta = {}, {}, {}
    try:
        with tarfile.open(path, mode="r:") as archive:
            for member in archive:
                name, kind = _member_kind(member, allow_docker_meta)
                if kind == "dir":
                    continue
                need(name not in meta and name.rsplit("/", 1)[-1] not in blobs, "duplicate archive member")
                handle = archive.extractfile(member)
                digest = hashlib.sha256()
                kept = io.BytesIO() if member.size <= keep_limit else None
                for chunk in iter(lambda: handle.read(1024 * 1024), b""):
                    digest.update(chunk)
                    if kept is not None:
                        kept.write(chunk)
                if kind == "meta":
                    need(kept is not None and member.size <= SMALL_BLOB_LIMIT, "archive metadata too large")
                    meta[name] = kept.getvalue()
                else:
                    hex_name = name.rsplit("/", 1)[1]
                    need(digest.hexdigest() == hex_name, "blob content does not match its digest")
                    blobs[hex_name] = member.size
                    if kept is not None:
                        small[hex_name] = kept.getvalue()
    except tarfile.TarError:
        raise Refused("archive is not a valid tar file")
    return blobs, small, meta


def inspect_archive(path):
    """Verify a loadable image archive (``buildx --output type=docker``) WITHOUT loading it.

    Every blob is hashed; the docker ``manifest.json`` and the OCI ``index.json`` must describe exactly one
    linux/amd64, non-root image whose config digest is the image identity. Returns allowlisted metadata only.
    """
    blobs, small, meta = _read_layout(path, True, SMALL_BLOB_LIMIT)
    need("manifest.json" in meta and "index.json" in meta, "archive lacks manifest.json or index.json")
    docker_manifest = parse_json_bytes(meta["manifest.json"], "manifest.json")
    need(isinstance(docker_manifest, list) and len(docker_manifest) == 1, "archive must hold exactly one image")
    entry = docker_manifest[0]
    config_path = entry.get("Config")
    need(isinstance(config_path, str) and BLOB_RE.match(config_path), "manifest.json config path invalid")
    config_hex = config_path.rsplit("/", 1)[1]
    need(config_hex in small, "config blob missing")
    layer_paths = entry.get("Layers")
    need(isinstance(layer_paths, list) and layer_paths, "manifest.json lists no layers")
    layer_hexes = []
    for layer in layer_paths:
        need(isinstance(layer, str) and BLOB_RE.match(layer), "layer path invalid")
        layer_hexes.append(layer.rsplit("/", 1)[1])
        need(layer_hexes[-1] in blobs, "layer blob missing")
    repo_tags = entry.get("RepoTags")
    need(isinstance(repo_tags, list) and all(isinstance(tag, str) for tag in repo_tags), "RepoTags invalid")

    index = parse_json_bytes(meta["index.json"], "index.json")
    need(index.get("schemaVersion") == 2, "index.json schema invalid")
    manifests = index.get("manifests")
    need(isinstance(manifests, list) and len(manifests) == 1, "index.json must reference exactly one manifest")
    descriptor = manifests[0]
    need(descriptor.get("mediaType") in OCI_MANIFEST_TYPES, "index.json references a nested index or attestation")
    manifest_digest = valid(DIGEST_RE, descriptor.get("digest"), "manifest digest")
    manifest_hex = manifest_digest.split(":", 1)[1]
    need(manifest_hex in small and blobs.get(manifest_hex) == descriptor.get("size"), "manifest blob missing")
    image_manifest = parse_json_bytes(small[manifest_hex], "image manifest")
    need(image_manifest.get("mediaType", descriptor.get("mediaType")) == descriptor.get("mediaType"),
         "manifest media type mismatch")
    config_descriptor = image_manifest.get("config") or {}
    need(config_descriptor.get("digest") == "sha256:" + config_hex, "manifest config digest differs from manifest.json")
    need(config_descriptor.get("size") == blobs[config_hex], "config size mismatch")
    manifest_layers = [layer.get("digest") for layer in image_manifest.get("layers") or []]
    need(manifest_layers == ["sha256:" + value for value in layer_hexes], "layer list differs between manifests")

    config = parse_json_bytes(small[config_hex], "image config")
    need(config.get("architecture") == "amd64" and config.get("os") == "linux", "image is not linux/amd64")
    platform = descriptor.get("platform")
    if platform is not None:
        need(platform.get("architecture") == "amd64" and platform.get("os") == "linux", "descriptor platform mismatch")
    rootfs = config.get("rootfs") or {}
    need(rootfs.get("type") == "layers" and len(rootfs.get("diff_ids") or []) == len(layer_hexes),
         "rootfs does not match the layer list")
    runtime = config.get("config") or {}
    user = runtime.get("User", "")
    need(isinstance(user, str) and user not in ROOT_USERS, "image runs as root")
    labels = runtime.get("Labels") or {}
    revision = labels.get(REVISION_LABEL)
    need(isinstance(revision, str) and SHA_RE.match(revision), "image revision label missing")
    title = labels.get(TITLE_LABEL)
    return {
        "config_digest": "sha256:" + config_hex,
        "manifest_digest": manifest_digest,
        "repo_tags": sorted(repo_tags),
        "platform": "linux/amd64",
        "revision_label": revision,
        "title_label": title if isinstance(title, str) else None,
        "user": user,
        "layer_count": len(layer_hexes),
    }


def check_image_facts(info, sha, title):
    need(info["revision_label"] == sha, "image %s revision label is not the release commit" % title)
    need(info["title_label"] == title, "image title label is not %s" % title)
    need(info["user"] == EXPECTED_USER, "image %s user is not %s" % (title, EXPECTED_USER))
    need(info["repo_tags"] == ["%s:%s" % (title, sha)], "archive image tag is not %s:%s" % (title, sha))


def _statement_subject_ok(statement, image_hex):
    """True when the in-toto subject is the image, or EMPTY.

    BuildKit (verified with v0.34.2, 2026-11-19) writes attestation statements into an OCI layout with ``subject: []``
    and binds them to the image only through the attestation manifest annotation ``vnd.docker.reference.digest``.
    An empty subject is therefore accepted only together with that reference (checked in inspect_oci_attestations) and,
    in a bundle, with the recorded attestation-layer / attestation-manifest digests. A NON-empty subject naming anything
    other than the image is always refused.
    """
    subjects = statement.get("subject")
    if not isinstance(subjects, list):
        return False
    for subject in subjects:
        digest = (subject or {}).get("digest") or {}
        if digest.get("sha256") != image_hex:
            return False
    return True


def _extract_blob(path, hex_name, limit):
    """Re-read ONE content-addressed blob (already hash-checked by _read_layout) larger than the in-memory limit."""
    with tarfile.open(path, mode="r:") as archive:
        for member in archive:
            name = member.name[2:] if member.name.startswith("./") else member.name
            if name == "blobs/sha256/" + hex_name and member.isfile():
                need(member.size <= limit, "attestation blob too large")
                data = archive.extractfile(member).read()
                need(hashlib.sha256(data).hexdigest() == hex_name, "blob content changed while reading")
                return data
    raise Refused("blob missing")


def inspect_oci_attestations(path):
    """Read a BuildKit OCI archive (``--output type=oci`` with SBOM + provenance attestations) without extracting it.

    Exactly one linux/amd64 image and exactly one attestation manifest that references it (annotation
    ``vnd.docker.reference.digest``); exactly one SPDX SBOM and one SLSA provenance in-toto statement in it, whose
    subject is that image manifest or empty (BuildKit's OCI layout form). Returns the config digest (to be compared with
    the loadable archive), the image manifest digest, the attestation manifest digest and the two statements.
    """
    blobs, small, meta = _read_layout(path, False, SMALL_BLOB_LIMIT)
    need("index.json" in meta, "OCI archive lacks index.json")

    def blob(digest, what, limit=SMALL_BLOB_LIMIT):
        valid(DIGEST_RE, digest, what)
        hex_name = digest.split(":", 1)[1]
        need(hex_name in blobs, "%s blob missing" % what)
        if hex_name in small:
            return small[hex_name]
        need(limit > SMALL_BLOB_LIMIT, "%s blob too large" % what)
        return _extract_blob(path, hex_name, limit)

    manifests = parse_json_bytes(meta["index.json"], "index.json").get("manifests")
    depth = 0
    while isinstance(manifests, list) and len(manifests) == 1 and manifests[0].get("mediaType") == OCI_INDEX_TYPE:
        depth += 1
        need(depth <= 2, "OCI index nesting too deep")
        manifests = parse_json_bytes(blob(manifests[0].get("digest"), "index"), "nested index").get("manifests")
    need(isinstance(manifests, list), "OCI index has no manifests")
    images = [m for m in manifests if (m.get("platform") or {}).get("os") == "linux"
              and (m.get("platform") or {}).get("architecture") == "amd64"
              and m.get("mediaType") in OCI_MANIFEST_TYPES]
    need(len(images) == 1, "expected exactly one linux/amd64 image in the OCI archive")
    image_digest = valid(DIGEST_RE, images[0].get("digest"), "image manifest digest")
    others = [m for m in manifests if m is not images[0]]
    need(len(others) == 1, "expected exactly one attestation manifest")
    annotations = others[0].get("annotations") or {}
    need(annotations.get("vnd.docker.reference.type") == "attestation-manifest"
         and annotations.get("vnd.docker.reference.digest") == image_digest,
         "attestation manifest does not reference the image")
    image_manifest = parse_json_bytes(blob(image_digest, "image manifest"), "image manifest")
    config_digest = valid(DIGEST_RE, (image_manifest.get("config") or {}).get("digest"), "config digest")
    attestation_digest = valid(DIGEST_RE, others[0].get("digest"), "attestation manifest digest")
    att_manifest = parse_json_bytes(blob(attestation_digest, "attestation manifest"), "attestation manifest")
    image_hex = image_digest.split(":", 1)[1]
    found = {}
    for layer in att_manifest.get("layers") or []:
        need(layer.get("mediaType") == "application/vnd.in-toto+json", "attestation layer is not an in-toto statement")
        predicate = (layer.get("annotations") or {}).get("in-toto.io/predicate-type", "")
        if isinstance(predicate, str) and predicate.startswith(SPDX_PREFIX):
            kind = "sbom"
        elif isinstance(predicate, str) and predicate.startswith(SLSA_PREFIX):
            kind = "provenance"
        else:
            raise Refused("unexpected attestation type in the OCI archive")
        need(kind not in found, "duplicate %s attestation" % kind)
        raw = blob(layer.get("digest"), kind, ATTESTATION_LIMIT)
        statement = parse_json_bytes(raw, kind + " statement")
        need(statement.get("predicateType") == predicate, "%s predicate type mismatch" % kind)
        need(_statement_subject_ok(statement, image_hex), "%s attestation subject is not the image" % kind)
        found[kind] = {"raw": raw, "statement": statement, "layer_digest": layer.get("digest"),
                       "predicate_type": predicate}
    need(set(found) == {"sbom", "provenance"}, "SBOM or provenance attestation missing")
    return {"config_digest": config_digest, "manifest_digest": image_digest, "attestation_manifest_digest":
            attestation_digest, "sbom": found["sbom"], "provenance": found["provenance"]}


def sanitize_statement(statement):
    """Drop person-related keys (author, e-mail, supplier, originator...) from an SBOM statement. Returns count."""
    removed = [0]

    def walk(node):
        if isinstance(node, dict):
            for key in list(node):
                if key.lower() in SBOM_PERSONAL_KEYS:
                    del node[key]
                    removed[0] += 1
                else:
                    walk(node[key])
        elif isinstance(node, list):
            for item in node:
                walk(item)

    walk(statement)
    return removed[0]


# --------------------------------------------------------------------------------------------- manifest / bundle


def write_manifest(args):
    sha = valid(SHA_RE, args.sha, "commit")
    out_dir = args.out_dir
    need(os.path.isdir(out_dir) and not os.path.islink(out_dir), "output directory missing")
    expected_start = {archive_name(name, sha) for name, _t, _l in IMAGES}
    need(set(os.listdir(out_dir)) == expected_start, "output directory must hold exactly the two image archives")
    branch = valid(BRANCH_RE, args.ref_branch, "candidate branch")
    need(args.event in ("workflow_dispatch", "push"), "unexpected event")
    if args.event == "workflow_dispatch":
        need(branch == RELEASE_BRANCH, "a dispatched candidate must come from %s" % RELEASE_BRANCH)
    expected_ref = "%s/%s@refs/heads/%s" % (args.repo, CANDIDATE_WORKFLOW_PATH, branch)
    need(args.workflow_ref == expected_ref, "candidate workflow ref is not %s" % expected_ref)
    need(args.workflow_sha == sha, "candidate tooling did not come from the release commit")
    valid(IMAGE_REF_RE, args.buildkit_image, "BuildKit image pin")
    valid(IMAGE_REF_RE, args.sbom_generator, "SBOM generator image pin")
    rehearsal = not (args.event == "workflow_dispatch" and branch == RELEASE_BRANCH)

    images = {}
    for name, target, title in IMAGES:
        docker_path = getattr(args, name + "_docker")
        oci_path = getattr(args, name + "_oci")
        need(os.path.abspath(docker_path) == os.path.abspath(os.path.join(out_dir, archive_name(name, sha))),
             "%s archive is not in the output directory" % name)
        need(os.path.dirname(os.path.abspath(oci_path)) != os.path.abspath(out_dir),
             "the attested OCI archive must stay outside the uploaded directory")
        info = inspect_archive(docker_path)
        check_image_facts(info, sha, title)
        oci = inspect_oci_attestations(oci_path)
        need(oci["config_digest"] == info["config_digest"], "%s docker and OCI exports differ" % name)
        # Same BuildKit inputs give the same image manifest in both exports (verified with BuildKit v0.34.2): the
        # attestations then cover exactly the manifest `docker load` installs. Anything else fails closed.
        need(oci["manifest_digest"] == info["manifest_digest"], "%s attested manifest is not the loadable one" % name)
        sbom_statement = oci["sbom"]["statement"]
        removed = sanitize_statement(sbom_statement)
        sbom_path = os.path.join(out_dir, sbom_name(name, sha))
        with open(sbom_path, "xb") as handle:
            handle.write(canonical_json(sbom_statement))
        provenance_path = os.path.join(out_dir, provenance_name(name, sha))
        with open(provenance_path, "xb") as handle:
            handle.write(oci["provenance"]["raw"])
        images[name] = {
            "target": target,
            "title": title,
            "tag": "%s:%s" % (title, sha),
            "platform": "linux/amd64",
            "user": info["user"],
            "config_digest": info["config_digest"],
            "manifest_digest": info["manifest_digest"],
            "oci_manifest_digest": oci["manifest_digest"],
            "attestation_manifest_digest": oci["attestation_manifest_digest"],
            "layer_count": info["layer_count"],
            "archive": {"file": archive_name(name, sha), "size": os.path.getsize(docker_path),
                        "sha256": sha256_file(docker_path)},
            "sbom": {"file": sbom_name(name, sha), "sha256": sha256_file(sbom_path),
                     "predicate_type": oci["sbom"]["predicate_type"],
                     "attestation_layer_digest": oci["sbom"]["layer_digest"],
                     "personal_keys_removed": removed},
            "provenance": {"file": provenance_name(name, sha), "sha256": sha256_file(provenance_path),
                           "predicate_type": oci["provenance"]["predicate_type"],
                           "attestation_layer_digest": oci["provenance"]["layer_digest"]},
        }
    manifest = {
        "schema": CANDIDATE_SCHEMA,
        "repository": args.repo,
        "repository_id": args.repo_id,
        "commit": sha,
        "event": args.event,
        "candidate_branch": branch,
        "rehearsal": rehearsal,
        "quality": {
            "workflow_path": valid(WORKFLOW_PATH_RE, args.quality_workflow_path, "quality workflow path"),
            "job": args.quality_job,
            "run_id": parse_id(args.quality_run_id, "quality run id"),
            "run_attempt": parse_id(args.quality_run_attempt, "quality run attempt"),
            "event": "push",
            "head_branch": valid(BRANCH_RE, args.quality_head_branch, "quality head branch"),
            # Proven by check-quality-run in the gate and recheck jobs before / after this build.
            "mandatory_jobs": list(QUALITY_REQUIRED_JOBS),
        },
        "candidate": {
            "workflow_path": CANDIDATE_WORKFLOW_PATH,
            "workflow_ref": args.workflow_ref,
            "workflow_sha": args.workflow_sha,
            "run_id": parse_id(args.run_id, "run id"),
            "run_attempt": parse_id(args.run_attempt, "run attempt"),
        },
        "build": {
            "platform": "linux/amd64",
            "buildkit_image": args.buildkit_image,
            "sbom_generator": args.sbom_generator,
            "source_date_epoch": parse_id(args.source_date_epoch, "source date epoch"),
            "registry": None,
            "published": False,
            "deployed": False,
            "reproducibility": "byte reproducibility NOT claimed",
        },
        "images": images,
    }
    with open(os.path.join(out_dir, manifest_name(sha)), "xb") as handle:
        handle.write(canonical_json(manifest))
    names = sorted(bundle_files(sha) - {SUMS_FILE})
    with open(os.path.join(out_dir, SUMS_FILE), "x") as handle:
        handle.writelines("%s  %s\n" % (sha256_file(os.path.join(out_dir, name)), name) for name in names)
    return verify_bundle(out_dir, expect_sha=sha, repo=args.repo)


def read_sums(directory):
    path = os.path.join(directory, SUMS_FILE)
    need(not os.path.islink(path) and os.path.isfile(path) and os.path.getsize(path) < 8192, "SHA256SUMS invalid")
    entries = {}
    with open(path, "r") as handle:
        for line in handle:
            match = re.match(r"^([0-9a-f]{64})  ([A-Za-z0-9._-]{1,120})\n\Z", line)
            need(match is not None, "SHA256SUMS line invalid")
            need(match.group(2) not in entries, "SHA256SUMS duplicate")
            entries[match.group(2)] = match.group(1)
    return entries


def _find_sha(directory):
    found = [n for n in os.listdir(directory) if re.match(r"^release-manifest-[0-9a-f]{40}\.json\Z", n)]
    need(len(found) == 1, "bundle must hold exactly one release manifest")
    return found[0][len("release-manifest-"):-len(".json")]


def verify_bundle(directory, expect_sha=None, expect=None, require_approval=False, repo=None,
                  approval_record_sha256=None, offline=None, now=None):
    """Verify a candidate bundle directory (and, when present or required, its approval record).

    ``expect`` maps an image name to owner-supplied values {"archive_sha256": hex, "image_id": "sha256:..."};
    ``approval_record_sha256`` is the record hash the owner read in the protected approval run summary.
    ``offline`` (a dict, see verify_offline_approval) selects the SEPARATE owner-signed offline approval kind instead;
    the two kinds are mutually exclusive and the GitHub path below is unchanged.
    """
    need(os.path.isdir(directory) and not os.path.islink(directory), "bundle directory missing")
    sha = expect_sha if expect_sha is not None else _find_sha(directory)
    valid(SHA_RE, sha, "commit")
    present = set(os.listdir(directory))
    expected = bundle_files(sha)
    need(manifest_name(sha) in present, "bundle is for another commit (manifest missing)")
    in_dir_offline = present & set(OFFLINE_FILES)
    if offline is not None:
        need(not require_approval and approval_record_sha256 is None,
             "a GitHub approval and an offline approval were both requested (ambiguous)")
        need(APPROVAL_FILE not in present, "bundle carries a GitHub approval record: an offline approval is ambiguous")
        approval_dir = offline.get("approval_dir")
        need(isinstance(approval_dir, str) and os.path.isdir(approval_dir) and not os.path.islink(approval_dir),
             "offline approval directory missing")
        if in_dir_offline:
            need(in_dir_offline == set(OFFLINE_FILES) and os.path.abspath(approval_dir)
                 == os.path.abspath(directory), "an offline approval in the bundle is not the one being verified")
        else:
            need(set(os.listdir(approval_dir)) == set(OFFLINE_FILES),
                 "offline approval directory must hold exactly %s" % " and ".join(OFFLINE_FILES))
    else:
        need(not in_dir_offline, "bundle carries an offline approval: verify it in offline-approval mode")
    present -= in_dir_offline
    need(present <= expected | {APPROVAL_FILE}, "unexpected file in bundle")
    need(expected <= present, "bundle file missing")
    for name in present:
        need(not os.path.islink(os.path.join(directory, name)), "symlink in bundle")
    sums = read_sums(directory)
    need(set(sums) == expected - {SUMS_FILE}, "SHA256SUMS does not list exactly the bundle files")
    for name in sorted(sums):
        need(sha256_file(os.path.join(directory, name)) == sums[name], "%s hash mismatch" % name)
    manifest = load_json_file(os.path.join(directory, manifest_name(sha)))
    need(manifest.get("schema") == CANDIDATE_SCHEMA, "unknown manifest schema")
    need(manifest.get("commit") == sha, "manifest is for another commit")
    if repo is not None:
        need(manifest.get("repository") == repo, "bundle is for another repository")
    rehearsal = manifest.get("rehearsal")
    need(rehearsal in (True, False), "manifest rehearsal flag invalid")
    entries = manifest.get("images") or {}
    need(sorted(entries) == sorted(name for name, _t, _l in IMAGES), "manifest image set invalid")
    if expect:
        need(set(expect) <= set(entries), "unknown image in expectations")
    result_images = {}
    for name, target, title in IMAGES:
        entry = entries[name]
        need(entry.get("target") == target and entry.get("title") == title, "%s target / title mismatch" % name)
        archive = entry.get("archive") or {}
        need(archive.get("file") == archive_name(name, sha), "%s archive name mismatch" % name)
        need(archive.get("sha256") == sums[archive_name(name, sha)], "%s archive SHA-256 mismatch" % name)
        archive_path = os.path.join(directory, archive_name(name, sha))
        need(os.path.getsize(archive_path) == archive.get("size"), "%s archive size mismatch" % name)
        oci_digest = valid(DIGEST_RE, entry.get("oci_manifest_digest"), "%s OCI manifest digest" % name)
        valid(DIGEST_RE, entry.get("attestation_manifest_digest"), "%s attestation manifest digest" % name)
        for kind, file_name in (("sbom", sbom_name(name, sha)), ("provenance", provenance_name(name, sha))):
            facts = entry.get(kind) or {}
            need(facts.get("sha256") == sums[file_name], "%s %s hash mismatch" % (name, kind))
            valid(DIGEST_RE, facts.get("attestation_layer_digest"), "%s %s attestation layer digest" % (name, kind))
            statement = load_json_file(os.path.join(directory, file_name), limit=ATTESTATION_LIMIT)
            need(_statement_subject_ok(statement, oci_digest.split(":", 1)[1]),
                 "%s %s subject is not the image" % (name, kind))
        # The provenance is kept byte-for-byte: it must be exactly the attested layer of the recorded attestation manifest.
        need("sha256:" + sums[provenance_name(name, sha)] == entry["provenance"]["attestation_layer_digest"],
             "%s provenance is not the attested statement" % name)
        info = inspect_archive(archive_path)
        check_image_facts(info, sha, title)
        need(info["config_digest"] == entry.get("config_digest"), "%s image config digest mismatch" % name)
        need(info["manifest_digest"] == entry.get("manifest_digest"), "%s image manifest digest mismatch" % name)
        need(oci_digest == info["manifest_digest"], "%s attested manifest is not the loadable one" % name)
        if expect and name in expect:
            want = expect[name]
            need(archive["sha256"] == want.get("archive_sha256"), "%s archive SHA-256 is not the expected one" % name)
            need(info["config_digest"] == want.get("image_id"), "%s image ID is not the expected one" % name)
        result_images[name] = {"tag": "%s:%s" % (title, sha), "archive_file": archive_name(name, sha),
                               "archive_sha256": archive["sha256"], "config_digest": info["config_digest"],
                               "manifest_digest": info["manifest_digest"]}
    result = {
        "release_sha": sha,
        "repository": manifest.get("repository"),
        "rehearsal": rehearsal,
        "manifest_sha256": sums[manifest_name(sha)],
        "candidate_run_id": (manifest.get("candidate") or {}).get("run_id"),
        "images": result_images,
        "approved": False,
    }
    if offline is not None:
        result.update(verify_offline_approval(offline, result, manifest, now=now))
        return result
    approval_path = os.path.join(directory, APPROVAL_FILE)
    if approval_record_sha256 is not None:
        valid(HEX64_RE, approval_record_sha256, "approval record SHA-256")
        need(require_approval, "an approval record hash needs --require-approval")
    if require_approval or os.path.exists(approval_path):
        need(os.path.exists(approval_path), "approval record missing: this candidate is NOT approved")
        record_hash = sha256_file(approval_path)
        if approval_record_sha256 is not None:
            need(record_hash == approval_record_sha256,
                 "approval record is not the one shown by the protected approval run")
        record = load_json_file(approval_path)
        verify_approval_record(record, result)
        result["approved"] = True
        result["approval_record_sha256"] = record_hash
        result["approval_run_id"] = record["approval"]["run_id"]
        result["approvers"] = [item["login"] for item in record["approval"]["approvers"]]
    return result


def verify_approval_record(record, bundle):
    need(record.get("schema") == APPROVAL_SCHEMA, "unknown approval schema")
    need(bundle["rehearsal"] is False, "a rehearsal candidate can never be approved")
    need(record.get("repository") == bundle["repository"], "approval is for another repository")
    need(record.get("commit") == bundle["release_sha"], "approval is for another commit")
    need(record.get("manifest_sha256") == bundle["manifest_sha256"], "approval is for another manifest")
    candidate = record.get("candidate") or {}
    need(candidate.get("run_id") == bundle["candidate_run_id"], "approval is for another candidate run")
    valid(DIGEST_RE, candidate.get("artifact_digest"), "approval artifact digest")
    images = record.get("images") or {}
    need(sorted(images) == sorted(bundle["images"]), "approval image set mismatch")
    for name, facts in bundle["images"].items():
        approved = images.get(name) or {}
        need(approved.get("archive_sha256") == facts["archive_sha256"], "approval is for another %s archive" % name)
        need(approved.get("config_digest") == facts["config_digest"], "approval is for another %s image config" % name)
        need(approved.get("manifest_digest") == facts["manifest_digest"],
             "approval is for another %s image manifest" % name)
    approval = record.get("approval") or {}
    as_int(approval.get("run_id"), "approval run id")
    approvers = approval.get("approvers")
    need(isinstance(approvers, list) and approvers, "approval record has no approver")
    environment = record.get("environment") or {}
    reviewers = environment.get("required_reviewers")
    need(environment.get("can_admins_bypass") is False and isinstance(reviewers, list) and reviewers,
         "approval record lacks environment protection proof")
    for item in approvers:
        valid(LOGIN_RE, item.get("login"), "approver login")
        need(item.get("login") in reviewers, "approver is not a required reviewer")


# --------------------------------------------------------------------------------------------- offline approval (P3)


def utc_text(seconds):
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(int(seconds)))


def utc_seconds(text, what):
    valid(UTC_RE, text, what)
    try:
        return calendar.timegm(time.strptime(text, "%Y-%m-%dT%H:%M:%SZ"))
    except ValueError:
        raise Refused("invalid %s" % what)


def _no_duplicate_keys(pairs):
    seen = {}
    for key, value in pairs:
        need(key not in seen, "duplicate key in offline approval record")
        seen[key] = value
    return seen


def _refuse_constant(_name):
    raise Refused("non-finite number in offline approval record")


def exact_keys(obj, keys, what):
    need(isinstance(obj, dict) and set(obj) == set(keys), "%s fields are not exactly the expected set" % what)
    return obj


def parse_offline_record(data):
    """Strict parse: UTF-8 JSON object, no duplicate keys, bytes EXACTLY the canonical encoding that was signed."""
    try:
        record = json.loads(data.decode("utf-8"), object_pairs_hook=_no_duplicate_keys,
                            parse_constant=_refuse_constant)
    except (UnicodeDecodeError, ValueError):
        raise Refused("unparseable offline approval record")
    need(isinstance(record, dict), "offline approval record is not an object")
    need(canonical_json(record) == data, "offline approval record is not in canonical form (ambiguous bytes)")
    return record


def _regular_file(path, what, limit, owner_uid=None):
    try:
        info = os.lstat(path)
    except OSError:
        raise Refused("%s missing" % what)
    need(stat.S_ISREG(info.st_mode), "%s is not a regular file (symlink or special file refused)" % what)
    need(info.st_size <= limit, "%s too large" % what)
    if owner_uid is not None:
        need(info.st_uid == owner_uid, "%s is not owned by the operator" % what)
        need(info.st_mode & 0o022 == 0, "%s is group- or world-writable" % what)
    return info


def read_allowed_signers(path, pin_sha256):
    """The root-owned, SHA-256-pinned allowed_signers: exactly ONE ed25519 key for the dedicated principal and namespace.

    Owner = the effective user running the verifier (root on WEB, enforced by teka-release.sh); the containing
    directory must be owned by that user and not group/world-writable. Returns the key's SHA256 fingerprint.
    """
    valid(HEX64_RE, pin_sha256, "allowed_signers SHA-256 pin")
    uid = os.geteuid()
    parent = os.path.dirname(os.path.abspath(path))
    parent_info = os.lstat(parent)
    need(stat.S_ISDIR(parent_info.st_mode) and parent_info.st_uid == uid and parent_info.st_mode & 0o022 == 0,
         "allowed_signers directory is not operator-owned or is group/world-writable")
    _regular_file(path, "allowed_signers", 4096, owner_uid=uid)
    with open(path, "rb") as handle:
        data = handle.read(4097)
    need(hashlib.sha256(data).hexdigest() == pin_sha256,
         "allowed_signers does not match its pinned SHA-256 (owner key changed or corrupted)")
    try:
        text = data.decode("ascii")
    except UnicodeDecodeError:
        raise Refused("allowed_signers is not ASCII")
    match = ALLOWED_SIGNERS_RE.match(text)
    need(match is not None, "allowed_signers must be exactly one line: %s namespaces=\"%s\" ssh-ed25519 <key>"
         % (OFFLINE_PRINCIPAL, OFFLINE_NAMESPACE))
    try:
        blob = base64.b64decode(match.group(1), validate=True)
    except (ValueError, TypeError):
        raise Refused("allowed_signers key is not valid base64")
    need(len(blob) == len(ED25519_BLOB_PREFIX) + 32 and blob.startswith(ED25519_BLOB_PREFIX),
         "allowed_signers key is not an ed25519 public key")
    return "SHA256:" + base64.b64encode(hashlib.sha256(blob).digest()).decode("ascii").rstrip("=")


def verify_ssh_signature(data, sig_path, signers_path, fingerprint):
    """`ssh-keygen -Y verify` over the EXACT record bytes (stdin): dedicated principal and namespace, empty environment,
    no shell. Success needs exit 0 AND the pinned key's fingerprint in ssh-keygen's report."""
    _regular_file(sig_path, "offline approval signature", OFFLINE_SIG_LIMIT)
    with open(sig_path, "rb") as handle:
        sig = handle.read(OFFLINE_SIG_LIMIT + 1)
    try:
        sig_text = sig.decode("ascii")
    except UnicodeDecodeError:
        raise Refused("offline approval signature is not ASCII armor")
    need(SIGNATURE_RE.match(sig_text) is not None and sig_text.count("-----BEGIN") == 1,
         "offline approval signature must be exactly one SSH SIGNATURE block (ambiguous signature refused)")
    need(os.path.isfile(SSH_KEYGEN) and not os.path.islink(SSH_KEYGEN), "%s missing on this host" % SSH_KEYGEN)
    try:
        proc = subprocess.run([SSH_KEYGEN, "-Y", "verify", "-f", signers_path, "-I", OFFLINE_PRINCIPAL,
                               "-n", OFFLINE_NAMESPACE, "-s", sig_path],
                              input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                              env={"PATH": "/usr/bin:/bin", "LC_ALL": "C"}, timeout=30, check=False)
    except (OSError, subprocess.SubprocessError):
        raise Refused("ssh-keygen could not verify the offline approval signature")
    report = (proc.stdout + proc.stderr).decode("utf-8", "replace")
    need(proc.returncode == 0 and ("key " + fingerprint) in report,
         "owner signature does not verify (key, principal, namespace or record bytes differ)")


def check_offline_record(record, bundle, manifest, target_name, target_hostname, operation, now):
    """Every binding of the signed record against the verified bundle, its manifest and the WEB target."""
    need(isinstance(record.get("schema"), str) and record.get("schema") == OFFLINE_SCHEMA,
         "unknown offline approval schema (no other version or downgrade is accepted)")
    scope = record.get("release_scope")
    need(isinstance(scope, str) and scope in OFFLINE_RELEASE_SCOPES,
         "approval scope is not one of %s" % ", ".join(OFFLINE_RELEASE_SCOPES))
    keys = ("schema", "approval_kind", "github_environment_approval", "approval_id", "repository",
            "repository_id", "release_branch", "release_branch_protection", "release_scope", "target",
            "web_operations", "commit", "candidate", "quality", "manifest_sha256", "images", "signer",
            "statement", "created_utc", "expires_utc")
    # `replaces` is REQUIRED for the subsequent scope and FORBIDDEN for the first scope (exact key sets, both ways);
    # `expected_final_tag` is REQUIRED for the subsequent scope and optional for the first scope.
    if scope == OFFLINE_SUBSEQUENT_SCOPE:
        keys += ("replaces", "expected_final_tag")
    elif "expected_final_tag" in record:
        keys += ("expected_final_tag",)
    exact_keys(record, keys, "offline approval record")
    if "expected_final_tag" in record:
        valid(FINAL_TAG_RE, record["expected_final_tag"], "expected final migration tag")
    need(record["approval_kind"] == OFFLINE_KIND, "approval kind is not %s" % OFFLINE_KIND)
    need(record["github_environment_approval"] is False,
         "an offline record never claims a GitHub Environment reviewer approval")
    valid(APPROVAL_ID_RE, record["approval_id"], "approval id")
    sha = bundle["release_sha"]
    need(bundle["rehearsal"] is False and manifest.get("rehearsal") is False,
         "a rehearsal candidate can never be approved")
    need(manifest.get("event") == "workflow_dispatch" and manifest.get("candidate_branch") == RELEASE_BRANCH,
         "candidate was not dispatched on %s" % RELEASE_BRANCH)
    need(record["repository"] == bundle["repository"], "approval is for another repository")
    need(record["repository_id"] == manifest.get("repository_id") and isinstance(record["repository_id"], int),
         "approval is for another repository id")
    need(record["release_branch"] == RELEASE_BRANCH, "approval is for another release branch")
    check_protection_evidence(record["release_branch_protection"], record["repository"], sha)
    if scope == OFFLINE_SUBSEQUENT_SCOPE:
        check_replaces(record["replaces"], sha)
    target = exact_keys(record["target"], ("name", "hostname"), "target")
    need(target["name"] == OFFLINE_TARGET_NAME and target_name == OFFLINE_TARGET_NAME,
         "approval is for another target")
    valid(HOSTNAME_RE, target_hostname, "target hostname")
    need(target["hostname"] == target_hostname, "approval is for another host")
    need(record["web_operations"] in OFFLINE_OPERATIONS, "approval web operations invalid")
    need(operation in record["web_operations"], "approval does not allow the WEB operation %s" % operation)
    need(record["commit"] == sha, "approval is for another commit")
    candidate = exact_keys(record["candidate"], ("run_id", "run_attempt", "workflow_path", "event", "head_branch",
                           "jobs", "artifact_id", "artifact_name", "artifact_digest"), "candidate")
    built = manifest.get("candidate") or {}
    need(candidate["run_id"] == built.get("run_id") and candidate["run_id"] == bundle["candidate_run_id"],
         "approval is for another candidate run")
    need(candidate["run_attempt"] == built.get("run_attempt"), "approval is for another candidate run attempt")
    need(candidate["workflow_path"] == CANDIDATE_WORKFLOW_PATH and candidate["event"] == "workflow_dispatch"
         and candidate["head_branch"] == RELEASE_BRANCH and candidate["jobs"] == sorted(CANDIDATE_JOBS),
         "approval candidate run facts invalid")
    as_int(candidate["artifact_id"], "artifact id")
    need(candidate["artifact_id"] not in REHEARSAL_ONLY_ARTIFACT_IDS, "the rehearsal artifact is never approvable")
    need(candidate["artifact_name"] == ARTIFACT_PREFIX + sha, "approval artifact name invalid")
    valid(DIGEST_RE, candidate["artifact_digest"], "approval artifact digest")
    need(candidate["artifact_digest"] not in REHEARSAL_ONLY_ARTIFACT_DIGESTS,
         "the rehearsal artifact is never approvable")
    quality = exact_keys(record["quality"], ("run_id", "run_attempt", "workflow_path", "head_branch", "jobs"),
                         "quality")
    tested = manifest.get("quality") or {}
    need(quality["run_id"] == tested.get("run_id"), "approval is for another quality run")
    need(quality["run_attempt"] == tested.get("run_attempt"), "approval is for another quality run attempt")
    need(quality["workflow_path"] == QUALITY_WORKFLOW_PATH == tested.get("workflow_path")
         and quality["head_branch"] == tested.get("head_branch")
         and isinstance(quality["head_branch"], str) and re.match(QUALITY_BRANCH_PATTERN, quality["head_branch"])
         and quality["jobs"] == sorted(QUALITY_REQUIRED_JOBS), "approval quality run facts invalid")
    need(record["manifest_sha256"] == bundle["manifest_sha256"], "approval is for another manifest")
    images = exact_keys(record["images"], [name for name, _t, _l in IMAGES], "images")
    for name, facts in bundle["images"].items():
        approved = exact_keys(images[name], ("archive_sha256", "config_digest", "manifest_digest"), name)
        need(approved["archive_sha256"] == facts["archive_sha256"], "approval is for another %s archive" % name)
        need(approved["config_digest"] == facts["config_digest"], "approval is for another %s image config" % name)
        need(approved["manifest_digest"] == facts["manifest_digest"], "approval is for another %s image manifest" % name)
    signer = exact_keys(record["signer"], ("principal", "namespace", "key_fingerprint"), "signer")
    need(signer["principal"] == OFFLINE_PRINCIPAL and signer["namespace"] == OFFLINE_NAMESPACE,
         "approval signer principal or namespace invalid")
    valid(FINGERPRINT_RE, signer["key_fingerprint"], "signer key fingerprint")
    statement = record["statement"]
    need(isinstance(statement, str) and 0 < len(statement) <= 500 and statement.isprintable()
         and sha[:12] in statement, "approval statement must name the first 12 hex of the commit")
    if scope == OFFLINE_SUBSEQUENT_SCOPE:
        replaced = record["replaces"]
        need(replaced["release_sha"][:12] in statement,
             "a subsequent-release statement must also name the first 12 hex of the release it replaces")
        for name, facts in bundle["images"].items():
            need(replaced["web_image_id"] not in (facts["config_digest"], facts["manifest_digest"]),
                 "the replaced web image is one of the images being approved (not a replacement)")
    created = utc_seconds(record["created_utc"], "approval creation time")
    expires = utc_seconds(record["expires_utc"], "approval expiry time")
    need(0 < expires - created <= OFFLINE_MAX_VALIDITY_SECONDS, "approval validity must be > 0 and at most 24 h")
    need(created <= now + OFFLINE_CLOCK_SKEW_SECONDS, "approval was created in the future (clock or record invalid)")
    need(now < expires, "approval expired")
    return signer["key_fingerprint"]


def check_replaces(replaces, sha):
    """The `replaces` object of a subsequent-scope record: the exact WEB `current` it may replace (checked against the
    host by teka-release.sh under the lock) and the ancestry fact the writer read from GitHub (signed, not re-read)."""
    replaces = exact_keys(replaces, ("release_sha", "web_image_id", "ahead_by"), "replaces")
    valid(SHA_RE, replaces["release_sha"], "replaced release")
    need(replaces["release_sha"] != sha, "a release cannot replace itself")
    valid(DIGEST_RE, replaces["web_image_id"], "replaced web image id")
    ahead = replaces["ahead_by"]
    need(isinstance(ahead, int) and not isinstance(ahead, bool) and 1 <= ahead <= 1000000,
         "replaces.ahead_by must be a positive integer (the commit descends from the replaced release)")
    return replaces


def verify_offline_approval(offline, bundle, manifest, now=None):
    """Verify the owner-signed offline approval for ONE WEB operation. ``offline`` keys: approval_dir, record_sha256,
    allowed_signers, allowed_signers_sha256, target_name, target_hostname, operation."""
    exact_keys(offline, ("approval_dir", "record_sha256", "allowed_signers", "allowed_signers_sha256", "target_name",
                         "target_hostname", "operation"), "offline verification request")
    need(offline["operation"] in ("load", "deploy"), "unknown WEB operation")
    valid(HEX64_RE, offline["record_sha256"], "offline approval record SHA-256")
    directory = offline["approval_dir"]
    need(isinstance(directory, str) and os.path.isdir(directory) and not os.path.islink(directory),
         "offline approval directory missing")
    record_path = os.path.join(directory, OFFLINE_APPROVAL_FILE)
    sig_path = os.path.join(directory, OFFLINE_SIG_FILE)
    _regular_file(record_path, "offline approval record", OFFLINE_RECORD_LIMIT)
    with open(record_path, "rb") as handle:
        data = handle.read(OFFLINE_RECORD_LIMIT + 1)
    record_hash = hashlib.sha256(data).hexdigest()
    need(record_hash == offline["record_sha256"], "offline approval record is not the one the owner named")
    fingerprint = read_allowed_signers(offline["allowed_signers"], offline["allowed_signers_sha256"])
    verify_ssh_signature(data, sig_path, offline["allowed_signers"], fingerprint)
    record = parse_offline_record(data)
    now = int(time.time()) if now is None else int(now)
    signed_by = check_offline_record(record, bundle, manifest, offline["target_name"], offline["target_hostname"],
                                     offline["operation"], now)
    need(signed_by == fingerprint, "approval names another signing key than the pinned allowed_signers key")
    return {"approved": True, "approval_kind": OFFLINE_KIND, "offline_approval_sha256": record_hash,
            "approval_id": record["approval_id"], "approval_expires_utc": record["expires_utc"],
            "web_operation": offline["operation"], "web_operations": list(record["web_operations"]),
            "release_protection_kind": PROTECTION_KIND,
            "release_ruleset_id": record["release_branch_protection"]["ruleset_id"],
            "release_scope": record["release_scope"],
            "replaces_release": (record.get("replaces") or {}).get("release_sha", OFFLINE_NO_REPLACES),
            "replaces_image": (record.get("replaces") or {}).get("web_image_id", OFFLINE_NO_REPLACES),
            "expected_final_tag": record.get("expected_final_tag", OFFLINE_NO_FINAL_TAG)}


def same_json(left, right):
    """Type-exact structural equality (JSON `false` never equals `0`, `1` never equals `true`)."""
    return canonical_json(left) == canonical_json(right)


def protection_evidence(repo, sha, ruleset_id, check_run_ids):
    """The ONLY release-branch protection evidence an offline record may carry (signed, then re-checked on WEB).
    ``evidence_issuer`` names exactly where it was read: the GitHub REST host and the GitHub Actions app."""
    return {
        "kind": PROTECTION_KIND,
        "evidence_issuer": {"api_url": API_URL, "check_app_id": GITHUB_ACTIONS_APP_ID},
        "ruleset_id": ruleset_id,
        "ruleset_name": RULESET_NAME,
        "source_type": "Repository",
        "source": repo,
        "target": "branch",
        "enforcement": "active",
        "bypass_actors": [],
        "current_user_can_bypass": "never",
        "ref_include": [RULESET_REF],
        "ref_exclude": [],
        "rules": list(RULESET_RULE_TYPES),
        "effective_rules": list(RULESET_RULE_TYPES),
        "required_status_checks": [dict(item) for item in RULESET_REQUIRED_CHECKS],
        "strict_required_status_checks_policy": False,
        "do_not_enforce_on_create": False,
        "branch_head": sha,
        "required_check_runs": [{"context": job, "check_run_id": check_run_ids[job],
                                 "app_id": GITHUB_ACTIONS_APP_ID, "conclusion": "success"}
                                for job in sorted(QUALITY_REQUIRED_JOBS)],
    }


def check_protection_evidence(protection, repo, sha):
    """WEB (and Mac self-check): the signed protection object is EXACTLY the approved ruleset shape for this commit."""
    need(isinstance(protection, dict) and protection.get("kind") == PROTECTION_KIND,
         "approval does not attest the approved release ruleset (classic or other protection kinds are refused)")
    ruleset_id = as_int(protection.get("ruleset_id"), "release ruleset id")
    need(ruleset_id == APPROVED_RULESET_ID, "approval names another ruleset than the approved one")
    runs = protection.get("required_check_runs")
    need(isinstance(runs, list) and len(runs) == len(QUALITY_REQUIRED_JOBS)
         and all(isinstance(item, dict) for item in runs), "approval required check runs invalid")
    ids = {}
    for item in runs:
        ids[item.get("context")] = as_int(item.get("check_run_id"), "required check run id")
    need(sorted(ids, key=str) == sorted(QUALITY_REQUIRED_JOBS), "approval required check runs invalid")
    need(same_json(protection, protection_evidence(repo, sha, ruleset_id, ids)),
         "approval does not attest exactly the approved release ruleset (issuer, scope, enforcement, bypass, rules, "
         "checks, app or branch head differ)")
    return ruleset_id


def _protection_get(api, path, query=None):
    try:
        return api.get(path, query)
    except Refused as error:
        raise Refused("release branch protection cannot be proved (%s)" % error)


def _sorted_status_parameters(parameters):
    """Required-check parameters with the check list in context order (GitHub keeps insertion order)."""
    need(isinstance(parameters, dict), "release ruleset required_status_checks parameters missing")
    checks = parameters.get("required_status_checks")
    need(isinstance(checks, list) and all(isinstance(item, dict) for item in checks),
         "release ruleset required status checks unreadable")
    copy_ = dict(parameters)
    copy_["required_status_checks"] = sorted(checks, key=lambda item: str(item.get("context")))
    return copy_


def check_release_ruleset(api, repo, repo_id, sha, ruleset_id, quality_run_id, quality_attempt):
    """Owner's Mac, read-only: release/ovh-production is governed by EXACTLY the approved repository ruleset, the
    effective rules GitHub enforces on that ref are exactly its three rules (an overlapping ruleset adds rules and
    refuses), its head is ``sha``, and the three required checks are the latest GitHub Actions check runs of the exact
    verified quality run attempt. Unrelated rulesets that do not touch the ref are tolerated. No classic protection,
    `/protection` call or `.protected` fallback."""
    ruleset_id = as_int(ruleset_id, "release ruleset id")
    need(ruleset_id == APPROVED_RULESET_ID, "ruleset %d is not the approved release ruleset" % ruleset_id)
    # 1. Exactly one listed ruleset (own or inherited) is the reviewed one, by id AND by name; it is repository-owned.
    listing = _protection_get(api, repo_path(repo, "/rulesets"), {"includes_parents": "true", "per_page": "100"})
    need(isinstance(listing, list) and len(listing) < 100 and all(isinstance(item, dict) for item in listing),
         "release branch protection cannot be proved (ruleset listing unreadable or truncated)")
    by_id = [item for item in listing if item.get("id") == ruleset_id]
    by_name = [item for item in listing if item.get("name") == RULESET_NAME]
    need(len(by_id) == 1 and len(by_name) == 1 and by_id[0] is by_name[0],
         "release branch protection cannot be proved (exactly one reviewed release ruleset is required)")
    summary = by_id[0]
    need(summary.get("target") == "branch" and summary.get("source_type") == "Repository"
         and summary.get("source") == repo, "the repository ruleset is not the approved release ruleset")
    need(summary.get("enforcement") == "active", "the release ruleset is not active")
    # 2. Its exact definition (repository-level endpoint, so current_user_can_bypass is reported).
    detail = _protection_get(api, repo_path(repo, "/rulesets/%d" % ruleset_id), {"includes_parents": "true"})
    need(isinstance(detail, dict) and detail.get("id") == ruleset_id and detail.get("name") == RULESET_NAME
         and detail.get("target") == "branch" and detail.get("source_type") == "Repository"
         and detail.get("source") == repo, "release ruleset lookup mismatch")
    need(detail.get("enforcement") == "active", "the release ruleset is not active")
    need("bypass_actors" in detail and same_json(detail.get("bypass_actors"), []),
         "the release ruleset has bypass actors (or they cannot be read)")
    need(detail.get("current_user_can_bypass") == "never", "the release ruleset can be bypassed")
    need(same_json(detail.get("conditions"), {"ref_name": {"include": [RULESET_REF], "exclude": []}}),
         "the release ruleset scope is not exactly %s" % RULESET_REF)
    rules = detail.get("rules")
    need(isinstance(rules, list) and all(isinstance(rule, dict) for rule in rules),
         "release ruleset rules unreadable")
    need(sorted(str(rule.get("type")) for rule in rules) == list(RULESET_RULE_TYPES),
         "the release ruleset rules are not exactly %s" % ", ".join(RULESET_RULE_TYPES))
    for rule in rules:
        if rule["type"] == "required_status_checks":
            need(set(rule) == {"type", "parameters"}
                 and same_json(_sorted_status_parameters(rule["parameters"]), RULESET_STATUS_PARAMETERS),
                 "the release ruleset required checks are not exactly %s (GitHub Actions app %d, strict false, "
                 "enforced on create)" % (", ".join(sorted(QUALITY_REQUIRED_JOBS)), GITHUB_ACTIONS_APP_ID))
        else:
            need(set(rule) == {"type"}, "release ruleset rule %s carries unexpected parameters" % rule["type"])
    # 3. The rules GitHub actually enforces on the branch: exactly these three, all from this ruleset.
    effective = _protection_get(api, repo_path(repo, "/rules/branches/%s"
                                               % urllib.parse.quote(RELEASE_BRANCH, safe="")), {"per_page": "100"})
    need(isinstance(effective, list) and all(isinstance(rule, dict) for rule in effective),
         "effective release branch rules unreadable")
    need(sorted(str(rule.get("type")) for rule in effective) == list(RULESET_RULE_TYPES),
         "the effective rules of %s are not exactly %s" % (RELEASE_BRANCH, ", ".join(RULESET_RULE_TYPES)))
    origin = {"ruleset_source_type": "Repository", "ruleset_source": repo, "ruleset_id": ruleset_id}
    for rule in effective:
        need(all(rule.get(key) == value for key, value in origin.items()),
             "effective rule %s does not come from the approved ruleset" % rule["type"])
        if rule["type"] == "required_status_checks":
            need(set(rule) == set(origin) | {"type", "parameters"}
                 and same_json(_sorted_status_parameters(rule["parameters"]), RULESET_STATUS_PARAMETERS),
                 "the effective required checks of %s are not the approved ones" % RELEASE_BRANCH)
        else:
            need(set(rule) == set(origin) | {"type"}, "effective rule %s carries unexpected parameters" % rule["type"])
    # 4. Exact branch head from the ordinary branch endpoint (its `protected` flag is deliberately NOT used).
    ancestry = check_ancestry(api, repo, sha, RELEASE_BRANCH)
    need(ancestry["head_sha"] == sha, "the release branch head is not the release commit")
    # 5. The required checks that satisfy the ruleset are the check runs of the exact verified quality run.
    check_run_ids = check_required_check_runs(api, repo, repo_id, sha, quality_run_id, quality_attempt)
    evidence = protection_evidence(repo, sha, ruleset_id, check_run_ids)
    check_protection_evidence(evidence, repo, sha)
    return evidence


def check_required_check_runs(api, repo, repo_id, sha, run_id, run_attempt):
    """Each mandatory quality job's check run (from the job listing of the exact run attempt) is GitHub's LATEST
    GitHub Actions (app 15368) check run of that name on ``sha`` (documented ``filter=latest``, exactly one), completed
    and successful, in that run's check suite. A historical failed attempt superseded by this successful attempt does
    not block; an ambiguous, pending, unsuccessful or foreign latest result refuses."""
    run = api.get(repo_path(repo, "/actions/runs/%d" % run_id))
    need(run.get("id") == run_id and run.get("head_sha") == sha and run.get("run_attempt") == run_attempt,
         "quality run changed since verification")
    check_same_repository(run, repo, repo_id)
    suite_id = as_int(run.get("check_suite_id"), "quality run check suite id")
    jobs = api.get(repo_path(repo, "/actions/runs/%d/attempts/%d/jobs" % (run_id, run_attempt)), {"per_page": "100"})
    listed = jobs.get("jobs") if isinstance(jobs, dict) else None
    need(isinstance(listed, list), "unexpected job listing")
    url_re = re.compile(r"^%s/repos/%s/check-runs/([1-9][0-9]{0,19})\Z" % (re.escape(API_URL), re.escape(repo)))
    wanted = {}
    for job in listed:
        if isinstance(job, dict) and job.get("name") in QUALITY_REQUIRED_JOBS:
            need(job["name"] not in wanted, "duplicate quality job %s" % job["name"])
            need(job.get("run_attempt") in (None, run_attempt), "quality job %s is from another attempt" % job["name"])
            match = url_re.match(str(job.get("check_run_url")))
            need(match is not None, "quality job %s has no check run of this repository" % job["name"])
            wanted[job["name"]] = int(match.group(1))
    need(sorted(wanted) == sorted(QUALITY_REQUIRED_JOBS), "a mandatory quality job has no check run")
    for context, check_run_id in sorted(wanted.items()):
        listing = api.get(repo_path(repo, "/commits/%s/check-runs" % sha),
                          {"check_name": context, "app_id": str(GITHUB_ACTIONS_APP_ID), "filter": "latest",
                           "per_page": "100"})
        runs = listing.get("check_runs") if isinstance(listing, dict) else None
        need(isinstance(runs, list) and all(isinstance(item, dict) for item in runs)
             and listing.get("total_count") == len(runs), "unexpected check run listing")
        same_name = [item for item in runs if item.get("name") == context
                     and (item.get("app") or {}).get("id") == GITHUB_ACTIONS_APP_ID]
        need(len(same_name) == 1, "the latest required check %s on the commit is missing or ambiguous" % context)
        item = same_name[0]
        need(item.get("id") == check_run_id,
             "the latest required check %s is not the check run of the verified quality attempt" % context)
        need(item.get("head_sha") == sha and (item.get("check_suite") or {}).get("id") == suite_id,
             "required check %s belongs to another commit or run" % context)
        need(item.get("status") == "completed" and item.get("conclusion") == "success",
             "required check %s is not successful on the commit" % context)
    return wanted


def official_zip_members(zip_path, artifact_digest, sha):
    """Owner's Mac: hash the official artifact ZIP once (it must be the digest GitHub records) and stream every member
    through SHA-256 from the SAME open file. Exactly the candidate bundle files, flat names, regular, unencrypted,
    stored / deflated, size-bounded; nothing is extracted. Returns {name: (sha256 hex, size)}."""
    valid(DIGEST_RE, artifact_digest, "artifact digest")
    need(not os.path.islink(zip_path) and os.path.isfile(zip_path), "candidate zip missing")
    expected = bundle_files(sha)
    members = {}
    with open(zip_path, "rb") as handle:
        whole = hashlib.sha256()
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            whole.update(chunk)
        need("sha256:" + whole.hexdigest() == artifact_digest,
             "downloaded candidate zip does not match the typed artifact digest")
        handle.seek(0)
        try:
            with zipfile.ZipFile(handle) as archive:
                infos = archive.infolist()
                names = [info.filename for info in infos]
                need(len(names) == len(set(names)) and set(names) == expected,
                     "official artifact zip does not hold exactly the candidate bundle files")
                total = 0
                for info in infos:
                    name = info.filename
                    need(not info.is_dir() and "/" not in name and "\\" not in name, "unsafe artifact zip member")
                    need((info.external_attr >> 16) & 0o170000 in (0, 0o100000),
                         "artifact zip member is not a regular file")
                    need(info.flag_bits & 0x1 == 0, "encrypted artifact zip member")
                    need(info.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED),
                         "unsupported artifact zip compression")
                    need(0 <= info.file_size <= ZIP_MEMBER_LIMIT, "artifact zip member too large")
                    total += info.file_size
                    need(total <= ZIP_TOTAL_LIMIT, "artifact zip too large")
                    digest, size = hashlib.sha256(), 0
                    with archive.open(info) as source:
                        for chunk in iter(lambda: source.read(1024 * 1024), b""):
                            size += len(chunk)
                            need(size <= info.file_size, "artifact zip member larger than declared")
                            digest.update(chunk)
                    need(size == info.file_size, "artifact zip member shorter than declared")
                    members[name] = (digest.hexdigest(), size)
        except (zipfile.BadZipFile, zipfile.LargeZipFile, EOFError, OSError, NotImplementedError, RuntimeError,
                ValueError):
            raise Refused("official artifact zip unreadable or corrupt")
    return members


def check_bundle_is_official_zip(bundle_dir, members, bundle, sha):
    """Every candidate file the owner is about to approve is byte-identical to the official artifact ZIP member, and
    the values the record signs (manifest hash, archive hashes) are the ZIP's own."""
    for name in sorted(bundle_files(sha)):
        path = os.path.join(bundle_dir, name)
        _regular_file(path, name, ZIP_MEMBER_LIMIT)
        want_hex, want_size = members[name]
        need(os.path.getsize(path) == want_size and sha256_file(path) == want_hex,
             "bundle file %s is not byte-identical to the official artifact zip" % name)
    need(members[manifest_name(sha)][0] == bundle["manifest_sha256"],
         "bundle manifest is not the official artifact's manifest")
    for name, facts in bundle["images"].items():
        need(members[archive_name(name, sha)][0] == facts["archive_sha256"],
             "bundle %s archive is not the official artifact's archive" % name)


def unpack_candidate(candidate_zip, artifact_digest, out_dir):
    """Owner's Mac: the candidate zip downloaded from GitHub, checked against the artifact digest GitHub shows, extracted
    safely into a NEW directory and verified. A rehearsal candidate is refused."""
    valid(DIGEST_RE, artifact_digest, "artifact digest")
    need(artifact_digest not in REHEARSAL_ONLY_ARTIFACT_DIGESTS, "the rehearsal artifact is never approvable")
    need(not os.path.exists(out_dir), "output directory must not exist (a new empty directory is created)")
    need(not os.path.islink(candidate_zip) and os.path.isfile(candidate_zip), "candidate zip missing")
    need("sha256:" + sha256_file(candidate_zip) == artifact_digest,
         "candidate zip does not match the artifact digest from GitHub")
    with zipfile.ZipFile(candidate_zip) as archive:
        manifests = [n for n in archive.namelist() if re.match(r"^release-manifest-[0-9a-f]{40}\.json\Z", n)]
    need(len(manifests) == 1, "candidate zip must hold exactly one release manifest")
    sha = manifests[0][len("release-manifest-"):-len(".json")]
    os.makedirs(out_dir, mode=0o700)
    safe_extract_zip(candidate_zip, out_dir, sorted(bundle_files(sha)))
    result = verify_bundle(out_dir, expect_sha=sha)
    need(result["rehearsal"] is False, "a rehearsal candidate can never be approved")
    return result


def write_offline_approval(api, args, now=None):
    """Owner's Mac: re-verify the bundle, read the OFFICIAL GitHub metadata read-only with the owner's own token, and
    write the unsigned record (new file). The owner then signs it with ``ssh-keygen -Y sign``; no tool ever holds the
    key or its passphrase."""
    sha = valid(SHA_RE, args.sha, "commit")
    expect = {}
    for name in ("web", "migrator"):
        expect[name] = {"archive_sha256": valid(HEX64_RE, getattr(args, name + "_archive_sha256"),
                                                name + " archive sha256"),
                        "image_id": valid(DIGEST_RE, getattr(args, name + "_image_id"), name + " image id")}
    bundle = verify_bundle(args.bundle_dir, expect_sha=sha, expect=expect, repo=args.repo)
    need(bundle["rehearsal"] is False, "a rehearsal candidate can never be approved")
    need(bundle["approved"] is False, "candidate bundle already carries an approval")
    manifest = load_json_file(os.path.join(args.bundle_dir, manifest_name(sha)))
    need(manifest.get("event") == "workflow_dispatch" and manifest.get("candidate_branch") == RELEASE_BRANCH,
         "candidate was not dispatched on %s" % RELEASE_BRANCH)
    candidate_run_id = parse_id(args.candidate_run_id, "candidate run id")
    candidate_attempt = parse_id(args.candidate_run_attempt, "candidate run attempt")
    quality_run_id = parse_id(args.quality_run_id, "quality run id")
    quality_attempt = parse_id(args.quality_run_attempt, "quality run attempt")
    artifact_id = parse_id(args.artifact_id, "artifact id")
    need(artifact_id not in REHEARSAL_ONLY_ARTIFACT_IDS, "the rehearsal artifact is never approvable")
    artifact_digest = valid(DIGEST_RE, args.artifact_digest, "artifact digest")
    built, tested = manifest.get("candidate") or {}, manifest.get("quality") or {}
    need(built.get("run_id") == candidate_run_id and built.get("run_attempt") == candidate_attempt,
         "bundle was produced by another candidate run or attempt")
    need(tested.get("run_id") == quality_run_id and tested.get("run_attempt") == quality_attempt,
         "bundle names another quality run or attempt")
    target_hostname = valid(HOSTNAME_RE, args.target_hostname, "target hostname")
    operations = sorted(set(args.web_operations.split(",")))
    need(operations in OFFLINE_OPERATIONS, "web operations must be load or load,deploy")
    hours = parse_id(args.valid_hours, "validity hours")
    need(hours <= OFFLINE_MAX_VALIDITY_SECONDS // 3600, "validity above 24 h refused")
    fingerprint = valid(FINGERPRINT_RE, args.signer_fingerprint, "signer key fingerprint")
    statement = args.statement
    need(isinstance(statement, str) and 0 < len(statement) <= 500 and statement.isprintable()
         and sha[:12] in statement, "statement must name the first 12 hex of the commit")
    ruleset_id = parse_id(args.ruleset_id, "release ruleset id")
    scope = getattr(args, "release_scope", None)
    need(scope in OFFLINE_RELEASE_SCOPES, "--release-scope must be exactly one of %s" % ", ".join(OFFLINE_RELEASE_SCOPES))
    replaces_release = getattr(args, "replaces_release", None)
    replaces_image = getattr(args, "replaces_image", None)
    final_tag = getattr(args, "expected_final_tag", None)
    if final_tag is not None:
        valid(FINAL_TAG_RE, final_tag, "--expected-final-tag (the last migration, e.g. 0031_v2_not_assessed)")
    need(scope != OFFLINE_SUBSEQUENT_SCOPE or final_tag is not None,
         "a subsequent-release approval needs --expected-final-tag (the last migration this release may apply)")
    if scope == OFFLINE_RELEASE_SCOPE:
        need(replaces_release is None and replaces_image is None,
             "a first-release approval never names a replaced release (--replaces-* given)")
    else:
        need(replaces_release is not None and replaces_image is not None,
             "a subsequent-release approval needs --replaces-release and --replaces-image (read from WEB status)")
        valid(SHA_RE, replaces_release, "replaced release")
        need(replaces_release != sha, "a release cannot replace itself")
        valid(DIGEST_RE, replaces_image, "replaced web image id")
        need(replaces_release[:12] in statement,
             "statement must also name the first 12 hex of the release it replaces")
    # The zip the owner downloaded is the immutable input: its digest must be the one GitHub records for the artifact,
    # and EVERY bundle file being approved must be byte-identical to its member (no separately supplied tree with a
    # self-consistent alternate manifest / SBOM / provenance / SHA256SUMS is ever signed).
    members = official_zip_members(args.candidate_zip, artifact_digest, sha)
    check_bundle_is_official_zip(args.bundle_dir, members, bundle, sha)
    repository = api.get(repo_path(args.repo, ""))
    repo_id = repository.get("id")
    need(repository.get("full_name") == args.repo and isinstance(repo_id, int)
         and repo_id == manifest.get("repository_id"), "repository identity mismatch")
    candidate = check_candidate_run(api, args.repo, repo_id, sha, candidate_run_id)
    need(candidate["run_attempt"] == candidate_attempt, "candidate run attempt changed (re-run since build)")
    quality = check_quality_run(api, args.repo, repo_id, sha, quality_run_id, RELEASE_BRANCH, QUALITY_WORKFLOW_PATH,
                                "quality", QUALITY_BRANCH_PATTERN, expect_attempt=quality_attempt)
    need(quality["head_branch"] == tested.get("head_branch"), "quality run branch differs from the manifest")
    protection = check_release_ruleset(api, args.repo, repo_id, sha, ruleset_id, quality_run_id, quality_attempt)
    artifact = check_artifact(api, args.repo, artifact_id, candidate_run_id, sha)
    need(artifact["artifact_digest"] == artifact_digest, "GitHub records another digest for this artifact")
    replaces = None
    if scope == OFFLINE_SUBSEQUENT_SCOPE:
        # Lineage (proposal §4b): the approved commit must DESCEND from the release it replaces (strictly ahead, never
        # behind / diverged / identical). A hotfix that does not descend needs a reviewed code change, not a flag.
        try:
            lineage = api.get(repo_path(args.repo, "/compare/%s...%s" % (replaces_release, sha)))
        except Refused as error:
            raise Refused("cannot prove that the commit descends from the replaced release (%s)" % error)
        need(isinstance(lineage, dict),
             "cannot prove that the commit descends from the replaced release (compare response is not an object)")
        ahead = lineage.get("ahead_by")
        need(lineage.get("status") == "ahead" and lineage.get("behind_by") == 0 and isinstance(ahead, int)
             and not isinstance(ahead, bool) and ahead >= 1,
             "the commit does not descend from the replaced release (GitHub compare is not strictly ahead)")
        replaces = check_replaces({"release_sha": replaces_release, "web_image_id": replaces_image, "ahead_by": ahead},
                                  sha)
        for name, facts in bundle["images"].items():
            need(replaces_image not in (facts["config_digest"], facts["manifest_digest"]),
                 "the replaced web image is one of the images being approved (not a replacement)")
    now = int(time.time()) if now is None else int(now)
    record = {
        "schema": OFFLINE_SCHEMA,
        "approval_kind": OFFLINE_KIND,
        "github_environment_approval": False,
        "approval_id": os.urandom(16).hex(),
        "repository": args.repo,
        "repository_id": repo_id,
        "release_branch": RELEASE_BRANCH,
        "release_branch_protection": protection,
        "release_scope": scope,
        "target": {"name": OFFLINE_TARGET_NAME, "hostname": target_hostname},
        "web_operations": operations,
        "commit": sha,
        "candidate": {"run_id": candidate_run_id, "run_attempt": candidate_attempt,
                      "workflow_path": CANDIDATE_WORKFLOW_PATH, "event": "workflow_dispatch",
                      "head_branch": RELEASE_BRANCH, "jobs": sorted(CANDIDATE_JOBS), "artifact_id": artifact_id,
                      "artifact_name": artifact["artifact_name"], "artifact_digest": artifact_digest},
        "quality": {"run_id": quality_run_id, "run_attempt": quality_attempt, "workflow_path": QUALITY_WORKFLOW_PATH,
                    "head_branch": quality["head_branch"], "jobs": sorted(QUALITY_REQUIRED_JOBS)},
        "manifest_sha256": bundle["manifest_sha256"],
        "images": {name: {"archive_sha256": facts["archive_sha256"], "config_digest": facts["config_digest"],
                          "manifest_digest": facts["manifest_digest"]} for name, facts in bundle["images"].items()},
        "signer": {"principal": OFFLINE_PRINCIPAL, "namespace": OFFLINE_NAMESPACE, "key_fingerprint": fingerprint},
        "statement": statement,
        "created_utc": utc_text(now),
        "expires_utc": utc_text(now + hours * 3600),
    }
    if replaces is not None:
        record["replaces"] = replaces
    if final_tag is not None:
        record["expected_final_tag"] = final_tag
    out = args.out or os.path.join(args.bundle_dir, OFFLINE_APPROVAL_FILE)
    data = canonical_json(record)
    try:
        fd = os.open(out, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644)
    except OSError:
        raise Refused("offline approval output must be a new file (never overwritten)")
    with os.fdopen(fd, "wb") as handle:
        handle.write(data)
    return {"offline_approval": out, "offline_approval_sha256": hashlib.sha256(data).hexdigest(),
            "approval_id": record["approval_id"], "expires_utc": record["expires_utc"], "commit": sha,
            "release_scope": scope, "replaces_release": replaces_release or OFFLINE_NO_REPLACES,
            "expected_final_tag": final_tag or OFFLINE_NO_FINAL_TAG,
            "sign_with": "ssh-keygen -Y sign -f <owner key> -n %s %s" % (OFFLINE_NAMESPACE, out)}


# --------------------------------------------------------------------------------------------- owner unpack (Mac)


def safe_extract_zip(zip_path, target, allowed_names):
    with zipfile.ZipFile(zip_path) as archive:
        names = archive.namelist()
        need(len(names) == len(set(names)) and set(names) <= set(allowed_names), "unexpected file in artifact zip")
        for info in archive.infolist():
            need(not info.is_dir() and "/" not in info.filename and "\\" not in info.filename,
                 "unsafe artifact zip member")
            mode = (info.external_attr >> 16) & 0o170000
            need(mode in (0, 0o100000), "artifact zip member is not a regular file")
            destination = os.path.join(target, info.filename)
            need(not os.path.exists(destination), "refusing to overwrite %s" % info.filename)
            with archive.open(info) as source, open(destination, "xb") as sink:
                for chunk in iter(lambda: source.read(1024 * 1024), b""):
                    sink.write(chunk)
        return names


def unpack(candidate_zip, approval_zip, approval_artifact_digest, out_dir):
    need(DIGEST_RE.match(approval_artifact_digest or "") is not None, "approval artifact digest required")
    need(not os.path.exists(out_dir), "output directory must not exist (a new empty directory is created)")
    need("sha256:" + sha256_file(approval_zip) == approval_artifact_digest,
         "approval zip does not match the approval artifact digest from GitHub")
    os.makedirs(out_dir, mode=0o700)
    safe_extract_zip(approval_zip, out_dir, [APPROVAL_FILE])
    record = load_json_file(os.path.join(out_dir, APPROVAL_FILE))
    need(record.get("schema") == APPROVAL_SCHEMA, "unknown approval schema")
    sha = valid(SHA_RE, record.get("commit"), "approval commit")
    candidate_digest = valid(DIGEST_RE, (record.get("candidate") or {}).get("artifact_digest"), "artifact digest")
    need("sha256:" + sha256_file(candidate_zip) == candidate_digest,
         "candidate zip does not match the artifact digest bound by the approval")
    safe_extract_zip(candidate_zip, out_dir, sorted(bundle_files(sha)))
    return verify_bundle(out_dir, expect_sha=sha, require_approval=True)


# --------------------------------------------------------------------------------------------- CLI


def emit(payload, out_path=None, github_output=None, outputs=None, outputs_file=None):
    data = canonical_json(payload)
    lines = []
    for key, value in sorted((outputs or {}).items()):
        text = str(value)
        need(re.match(r"^[a-z][a-z0-9_]{0,39}\Z", key) and OUTPUT_VALUE_RE.match(text), "unsafe output value")
        lines.append("%s=%s\n" % (key, text))
    outputs_fd = None
    if outputs_file:
        # WEB tool contract (deploy/ovh/web/teka-release.sh): a NEW file of strict key=value lines, never appended to.
        try:
            outputs_fd = os.open(outputs_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        except OSError:
            raise Refused("outputs file must be a new file")
    if out_path:
        fd = os.open(out_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644)
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
    else:
        sys.stdout.write(data.decode("ascii"))
    if github_output and lines:
        with open(github_output, "a") as handle:
            handle.writelines(lines)
    if outputs_fd is not None:
        with os.fdopen(outputs_fd, "w") as handle:
            handle.writelines(lines)


def bundle_outputs(result):
    outputs = {"release_sha": result["release_sha"], "manifest_sha256": result["manifest_sha256"],
               "rehearsal": str(result["rehearsal"]).lower(), "approved": str(result["approved"]).lower()}
    if result.get("approval_kind") == OFFLINE_KIND:
        # Offline kind: its own keys only (never approval_record_sha256, which names a GitHub-recorded approval).
        for key in ("approval_kind", "offline_approval_sha256", "approval_id", "approval_expires_utc",
                    "web_operation", "release_scope", "replaces_release", "replaces_image", "expected_final_tag"):
            outputs[key] = result[key]
    elif result["approved"]:
        outputs["approval_record_sha256"] = result["approval_record_sha256"]
    for name, facts in sorted(result["images"].items()):
        outputs[name + "_archive_sha256"] = facts["archive_sha256"]
        outputs[name + "_config_digest"] = facts["config_digest"]
        outputs[name + "_manifest_digest"] = facts["manifest_digest"]
    return outputs


def api_from_env():
    need(os.environ.get("GITHUB_API_URL", API_URL) == API_URL, "GITHUB_API_URL is not %s" % API_URL)
    return GitHubApi(os.environ.get("GH_TOKEN", ""))


def parse_id(text, what):
    if isinstance(text, int) and not isinstance(text, bool):
        text = str(text)
    valid(ID_RE, text, what)
    return int(text)


def build_parser():
    parser = argparse.ArgumentParser(prog="teka_release.py", description=__doc__.split("\n")[0])
    sub = parser.add_subparsers(dest="command")

    def common(p):
        p.add_argument("--repo", required=True)
        p.add_argument("--repo-id", required=True)
        p.add_argument("--out")
        p.add_argument("--github-output")

    p = sub.add_parser("check-quality-run")
    common(p)
    for name in ("--sha", "--run-id", "--branch", "--workflow-path", "--job", "--branch-pattern"):
        p.add_argument(name, required=True)
    p.add_argument("--expect-attempt")

    p = sub.add_parser("check-approval-prerequisites")
    common(p)
    for name in ("--sha", "--candidate-run-id", "--artifact-id", "--environment", "--approver"):
        p.add_argument(name, required=True)

    p = sub.add_parser("record-approval")
    common(p)
    for name in ("--bundle-dir", "--sha", "--candidate-run-id", "--artifact-id", "--environment", "--approver",
                 "--approval-run-id", "--approval-run-attempt", "--approval-workflow-sha"):
        p.add_argument(name, required=True)

    p = sub.add_parser("write-manifest")
    common(p)
    for name in ("--out-dir", "--sha", "--event", "--ref-branch", "--web-docker", "--web-oci", "--migrator-docker",
                 "--migrator-oci", "--quality-workflow-path", "--quality-job", "--quality-run-id",
                 "--quality-run-attempt", "--quality-head-branch", "--workflow-ref", "--workflow-sha", "--run-id",
                 "--run-attempt", "--buildkit-image", "--sbom-generator", "--source-date-epoch"):
        p.add_argument(name, required=True)

    p = sub.add_parser("verify-archive")
    p.add_argument("archive")

    p = sub.add_parser("verify-bundle")
    p.add_argument("bundle_dir")
    p.add_argument("--sha")
    p.add_argument("--repo")
    p.add_argument("--require-approval", action="store_true")
    p.add_argument("--approval-record-sha256")
    for name in ("web", "migrator"):
        p.add_argument("--%s-archive-sha256" % name)
        p.add_argument("--%s-image-id" % name)
    p.add_argument("--github-output")
    p.add_argument("--outputs-file")
    # Offline owner-signed approval (all seven together, never with --require-approval / --approval-record-sha256).
    for name in OFFLINE_CLI:
        p.add_argument(name)

    p = sub.add_parser("unpack")
    for name in ("--candidate-zip", "--approval-zip", "--approval-artifact-digest", "--out-dir"):
        p.add_argument(name, required=True)

    p = sub.add_parser("unpack-candidate")
    for name in ("--candidate-zip", "--artifact-digest", "--out-dir"):
        p.add_argument(name, required=True)

    p = sub.add_parser("write-offline-approval")
    p.add_argument("bundle_dir")
    for name in ("--sha", "--repo", "--candidate-zip", "--artifact-id", "--artifact-digest", "--candidate-run-id",
                 "--candidate-run-attempt", "--quality-run-id", "--quality-run-attempt", "--target-hostname",
                 "--web-operations", "--valid-hours", "--signer-fingerprint", "--statement",
                 "--web-archive-sha256", "--web-image-id", "--migrator-archive-sha256", "--migrator-image-id",
                 "--ruleset-id", "--release-scope"):
        p.add_argument(name, required=True)
    p.add_argument("--replaces-release")
    p.add_argument("--replaces-image")
    p.add_argument("--expected-final-tag")
    p.add_argument("--out")
    return parser


OFFLINE_CLI = ("--offline-approval-dir", "--offline-approval-sha256", "--allowed-signers", "--allowed-signers-sha256",
               "--target-name", "--target-hostname", "--web-operation")


def offline_request(args):
    """The seven offline options of verify-bundle: all or none (a partial request is refused, never defaulted)."""
    values = {name: getattr(args, name[2:].replace("-", "_")) for name in OFFLINE_CLI}
    given = [name for name, value in values.items() if value is not None]
    if not given:
        return None
    need(len(given) == len(OFFLINE_CLI), "offline approval needs all of %s" % " ".join(OFFLINE_CLI))
    return {"approval_dir": values["--offline-approval-dir"], "record_sha256": values["--offline-approval-sha256"],
            "allowed_signers": values["--allowed-signers"],
            "allowed_signers_sha256": values["--allowed-signers-sha256"],
            "target_name": values["--target-name"], "target_hostname": values["--target-hostname"],
            "operation": values["--web-operation"]}


def main(argv=None, api=None):
    parser = build_parser()
    args = parser.parse_args(argv)
    if not args.command:
        parser.print_usage(sys.stderr)
        return 64
    try:
        if getattr(args, "repo", None) is not None:
            valid(REPO_RE, args.repo, "repository")
        if getattr(args, "repo_id", None) is not None:
            args.repo_id = parse_id(args.repo_id, "repository id")
        return dispatch(args, api)
    except Refused as error:
        sys.stderr.write("REFUSED: %s\n" % error)
        return 2


def dispatch(args, api):
    command = args.command
    if command == "check-quality-run":
        valid(SHA_RE, args.sha, "commit")
        run_id = parse_id(args.run_id, "quality run id")
        expect = parse_id(args.expect_attempt, "expected attempt") if args.expect_attempt else None
        api = api or api_from_env()
        evidence = check_quality_run(api, args.repo, args.repo_id, args.sha, run_id, args.branch,
                                     args.workflow_path, args.job, args.branch_pattern, expect)
        emit(evidence, args.out, args.github_output, {
            "quality_run_id": evidence["run_id"],
            "quality_run_attempt": evidence["run_attempt"],
            "quality_head_branch": evidence["head_branch"],
            "candidate_branch_protected": str(evidence["candidate_branch_protected"]).lower(),
        })
        sys.stderr.write("quality run %d attempt %d on %s: success, commit contained in %s\n" % (
            evidence["run_id"], evidence["run_attempt"], evidence["head_branch"], evidence["candidate_branch"]))
        return 0
    if command in ("check-approval-prerequisites", "record-approval"):
        valid(SHA_RE, args.sha, "commit")
        run_id = parse_id(args.candidate_run_id, "candidate run id")
        artifact_id = parse_id(args.artifact_id, "artifact id")
        api = api or api_from_env()
        environment = check_environment(api, args.repo, args.environment, args.approver)
        ancestry = check_ancestry(api, args.repo, args.sha, RELEASE_BRANCH)
        need(ancestry["protected"], "release branch %s is not protected" % RELEASE_BRANCH)
        need(ancestry["head_sha"] == args.sha, "the release branch head is not the release commit")
        candidate = check_candidate_run(api, args.repo, args.repo_id, args.sha, run_id)
        artifact = check_artifact(api, args.repo, artifact_id, run_id, args.sha)
        if command == "check-approval-prerequisites":
            emit({"environment": environment, "candidate": candidate, "artifact": artifact}, args.out,
                 args.github_output, {"artifact_digest": artifact["artifact_digest"],
                                      "candidate_run_attempt": candidate["run_attempt"]})
            return 0
        approval_run_id = parse_id(args.approval_run_id, "approval run id")
        approvers = check_approvals(api, args.repo, approval_run_id, args.environment, args.approver)
        bundle = verify_bundle(args.bundle_dir, expect_sha=args.sha, repo=args.repo)
        need(bundle["rehearsal"] is False, "a rehearsal candidate can never be approved")
        need(bundle["candidate_run_id"] == run_id, "bundle was produced by another candidate run")
        need(bundle["approved"] is False, "candidate bundle must not already carry an approval")
        manifest = load_json_file(os.path.join(args.bundle_dir, manifest_name(args.sha)))
        valid(SHA_RE, args.approval_workflow_sha, "approval workflow sha")
        need(args.approval_workflow_sha == args.sha, "approval tooling did not come from the release commit")
        record = {
            "schema": APPROVAL_SCHEMA,
            "repository": args.repo,
            "repository_id": args.repo_id,
            "commit": args.sha,
            "release_branch": RELEASE_BRANCH,
            "candidate": {"run_id": run_id, "run_attempt": candidate["run_attempt"], "artifact_id": artifact_id,
                          "artifact_name": artifact["artifact_name"], "artifact_digest": artifact["artifact_digest"]},
            "quality": manifest.get("quality"),
            "manifest_sha256": bundle["manifest_sha256"],
            "images": {name: {"tag": facts["tag"], "archive_sha256": facts["archive_sha256"],
                              "config_digest": facts["config_digest"], "manifest_digest": facts["manifest_digest"],
                              "platform": "linux/amd64"}
                       for name, facts in bundle["images"].items()},
            "environment": environment,
            "approval": {"run_id": approval_run_id,
                         "run_attempt": parse_id(args.approval_run_attempt, "approval run attempt"),
                         "workflow_sha": args.approval_workflow_sha, "approvers": approvers},
            "scope": "Approval of THESE two images for Teka Edu only: the web image may be deployed by the "
                     "owner-operated WEB tool; the migrator image may be loaded. It authorises no database "
                     "provisioning, migration, seal, secret, network, proxy or other-site change; each stays a "
                     "separate owner authorisation.",
        }
        emit(record, args.out)
        return 0
    if command == "write-manifest":
        result = write_manifest(args)
        outputs = bundle_outputs(result)
        emit(result, None, args.github_output, outputs)
        return 0
    if command == "verify-archive":
        emit(inspect_archive(args.archive))
        return 0
    if command == "verify-bundle":
        if args.sha:
            valid(SHA_RE, args.sha, "commit")
        expect = {}
        for name in ("web", "migrator"):
            archive_sha = getattr(args, name + "_archive_sha256")
            image_id = getattr(args, name + "_image_id")
            if archive_sha is not None or image_id is not None:
                expect[name] = {"archive_sha256": valid(HEX64_RE, archive_sha, name + " archive sha256"),
                                "image_id": valid(DIGEST_RE, image_id, name + " image id")}
        offline = offline_request(args)
        if offline is not None:
            need(args.sha is not None and args.repo is not None, "offline approval needs --sha and --repo")
        result = verify_bundle(args.bundle_dir, args.sha, expect or None, args.require_approval, args.repo,
                               args.approval_record_sha256, offline=offline)
        want_outputs = args.github_output or args.outputs_file
        emit(result, None, args.github_output, bundle_outputs(result) if want_outputs else None, args.outputs_file)
        return 0
    if command == "unpack":
        emit(unpack(args.candidate_zip, args.approval_zip, args.approval_artifact_digest, args.out_dir))
        return 0
    if command == "unpack-candidate":
        emit(unpack_candidate(args.candidate_zip, args.artifact_digest, args.out_dir))
        return 0
    if command == "write-offline-approval":
        valid(REPO_RE, args.repo, "repository")
        api = api or api_from_env()
        emit(write_offline_approval(api, args))
        return 0
    raise Refused("unknown command")


if __name__ == "__main__":
    sys.exit(main())
