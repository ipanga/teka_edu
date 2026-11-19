#!/usr/bin/env python3
"""Synthetic, fictional release fixtures for deploy/ovh/web tests (standard library only; run with ``python3 -I``).

The archive layouts mirror REAL BuildKit v0.34.2 exports observed on 2026-11-19 (release-convergence probe):
* ``--output type=docker``: ``oci-layout``, ``index.json`` (one OCI manifest descriptor with platform and
  ``io.containerd.image.name``), docker ``manifest.json`` (``Config``/``Layers`` as ``blobs/sha256/<hex>``, familiar
  ``RepoTags``), directory entries ``blobs`` and ``blobs/sha256``.
* ``--output type=oci`` with ``--sbom`` and ``--provenance=mode=max``: ``index.json`` -> one nested OCI index -> the
  image manifest + an attestation manifest (platform unknown/unknown, annotations ``vnd.docker.reference.type`` =
  ``attestation-manifest`` and ``vnd.docker.reference.digest`` = image manifest) whose config is the empty descriptor
  and whose layers are ``application/vnd.in-toto+json`` statements with ``subject: []`` (SPDX + SLSA provenance v1).
Nothing here touches Docker, the network, a database or any real release.
"""

import gzip
import hashlib
import importlib.util
import io
import json
import os
import sys
import tarfile

HERE = os.path.dirname(os.path.abspath(__file__))
TOOL = os.path.join(os.path.dirname(HERE), "teka_release.py")

REPO = "example-owner/teka_edu"
REPO_ID = 424242
APPROVER = "example-owner"
TITLES = {"web": "teka-edu-web", "migrator": "teka-edu-production-migrator"}
OCI_MANIFEST = "application/vnd.oci.image.manifest.v1+json"
OCI_INDEX = "application/vnd.oci.image.index.v1+json"


def load_tool():
    spec = importlib.util.spec_from_file_location("teka_release", TOOL)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _hex(data):
    return hashlib.sha256(data).hexdigest()


def _json(obj):
    return json.dumps(obj, separators=(",", ":"), sort_keys=True).encode()


def _add(tar, name, data=None, kind=tarfile.REGTYPE, linkname=""):
    info = tarfile.TarInfo(name)
    info.type = kind
    info.mtime = 0
    info.mode = 0o755 if kind == tarfile.DIRTYPE else 0o644
    info.linkname = linkname
    if data is not None:
        info.size = len(data)
    tar.addfile(info, io.BytesIO(data) if data is not None else None)


def image_parts(sha, title, arch="amd64", user="node", revision=None, title_label=None, env_secret=True):
    """Config, layer and manifest bytes shared by the docker and the OCI export (same image manifest digest)."""
    layer_tar = io.BytesIO()
    with tarfile.open(fileobj=layer_tar, mode="w") as inner:
        _add(inner, "app/server.js", ("// fictional fixture %s\n" % title).encode())
    layer = gzip.compress(layer_tar.getvalue(), mtime=0)
    labels = {"org.opencontainers.image.revision": sha if revision is None else revision}
    if title_label is not False:
        labels["org.opencontainers.image.title"] = title if title_label is None else title_label
    env = ["NODE_ENV=production"] + (["FIXTURE_SECRET_SENTINEL=do-not-print"] if env_secret else [])
    config = _json({
        "architecture": arch, "os": "linux", "created": "2026-11-19T00:00:00Z",
        "config": {"User": user, "Env": env, "Labels": labels},
        "rootfs": {"type": "layers", "diff_ids": ["sha256:" + _hex(layer_tar.getvalue())]},
    })
    manifest = _json({
        "schemaVersion": 2, "mediaType": OCI_MANIFEST,
        "config": {"mediaType": "application/vnd.oci.image.config.v1+json", "digest": "sha256:" + _hex(config),
                   "size": len(config)},
        "layers": [{"mediaType": "application/vnd.oci.image.layer.v1.tar+gzip", "digest": "sha256:" + _hex(layer),
                    "size": len(layer)}],
    })
    return {"config": config, "layer": layer, "manifest": manifest, "arch": arch}


def make_docker_archive(path, sha, title, parts, variant=None):
    tag = "%s:%s" % (title, sha)
    config, layer, manifest = parts["config"], parts["layer"], parts["manifest"]
    index = {"schemaVersion": 2, "mediaType": OCI_INDEX, "manifests": [{
        "mediaType": OCI_MANIFEST, "digest": "sha256:" + _hex(manifest), "size": len(manifest),
        "annotations": {"io.containerd.image.name": "docker.io/library/" + tag,
                        "org.opencontainers.image.ref.name": sha},
        "platform": {"architecture": parts["arch"], "os": "linux"}}]}
    docker_manifest = [{"Config": "blobs/sha256/" + _hex(config), "RepoTags": [tag],
                        "Layers": ["blobs/sha256/" + _hex(layer)]}]
    if variant == "two-images":
        docker_manifest.append(dict(docker_manifest[0]))
    layer_bytes = layer + b"x" if variant == "tampered-layer" else layer
    with tarfile.open(path, "w") as tar:
        _add(tar, "blobs", kind=tarfile.DIRTYPE)
        _add(tar, "blobs/sha256", kind=tarfile.DIRTYPE)
        for data in (config, manifest):
            _add(tar, "blobs/sha256/" + _hex(data), data)
        _add(tar, "blobs/sha256/" + _hex(layer), layer_bytes)
        _add(tar, "index.json", _json(index))
        _add(tar, "manifest.json", _json(docker_manifest))
        _add(tar, "oci-layout", b'{"imageLayoutVersion":"1.0.0"}')
        if variant == "traversal":
            _add(tar, "../escape", b"x")
        if variant == "symlink":
            _add(tar, "blobs/sha256/" + "0" * 64, kind=tarfile.SYMTYPE, linkname="/etc/passwd")
    return "sha256:" + _hex(config), "sha256:" + _hex(manifest)


def statement(predicate_type, predicate, subject=None):
    return _json({"_type": "https://in-toto.io/Statement/v0.1", "predicateType": predicate_type,
                  "subject": subject if subject is not None else [], "predicate": predicate})


def make_oci_archive(path, parts, variant=None, big_sbom=False):
    config, layer, manifest = parts["config"], parts["layer"], parts["manifest"]
    image_digest = "sha256:" + _hex(manifest)
    sbom_subject = None
    if variant == "foreign-subject":
        sbom_subject = [{"name": "pkg:docker/other", "digest": {"sha256": "0" * 64}}]
    if variant == "own-subject":
        sbom_subject = [{"name": "pkg:docker/teka", "digest": {"sha256": _hex(manifest)}}]
    packages = [{"name": "next", "versionInfo": "16.4.3", "supplier": "Person: Fictional (person@example.test)",
                 "originator": "Organization: Example"}]
    if big_sbom:
        packages += [{"name": "pkg%d" % i, "versionInfo": "1.0.0", "comment": "x" * 900} for i in range(6000)]
    sbom = statement("https://spdx.dev/Document", {"spdxVersion": "SPDX-2.3", "name": "sbom",
                                                     "creationInfo": {"creators": ["Tool: syft"]},
                                                     "packages": packages}, sbom_subject)
    provenance = statement("https://slsa.dev/provenance/v1",
                           {"buildDefinition": {"buildType": "https://github.com/moby/buildkit/blob/master/docs/"
                                                "attestations/slsa-definitions.md"}})
    layers = [("https://spdx.dev/Document", sbom), ("https://slsa.dev/provenance/v1", provenance)]
    if variant == "no-sbom":
        layers = layers[1:]
    if variant == "duplicate-provenance":
        layers.append(layers[1])
    if variant == "unknown-predicate":
        layers.append(("https://example.test/other", statement("https://example.test/other", {})))
    empty = b"{}"
    att_manifest = _json({
        "schemaVersion": 2, "mediaType": OCI_MANIFEST,
        "config": {"mediaType": "application/vnd.oci.empty.v1+json", "digest": "sha256:" + _hex(empty), "size": 2},
        "layers": [{"mediaType": "application/vnd.in-toto+json" if variant != "plain-layer" else "text/plain",
                    "digest": "sha256:" + _hex(data), "size": len(data),
                    "annotations": {"in-toto.io/predicate-type": ptype}} for ptype, data in layers],
    })
    reference = image_digest if variant != "wrong-reference" else "sha256:" + "0" * 64
    inner = _json({"schemaVersion": 2, "mediaType": OCI_INDEX, "manifests": [
        {"mediaType": OCI_MANIFEST, "digest": image_digest, "size": len(manifest),
         "platform": {"architecture": parts["arch"], "os": "linux"}},
        {"mediaType": OCI_MANIFEST, "digest": "sha256:" + _hex(att_manifest), "size": len(att_manifest),
         "platform": {"architecture": "unknown", "os": "unknown"},
         "annotations": {"vnd.docker.reference.digest": reference,
                         "vnd.docker.reference.type": "attestation-manifest"}}]})
    outer = {"schemaVersion": 2, "mediaType": OCI_INDEX, "manifests": [
        {"mediaType": OCI_INDEX, "digest": "sha256:" + _hex(inner), "size": len(inner),
         "annotations": {"org.opencontainers.image.created": "2026-11-19T00:00:00Z"}}]}
    blobs = [config, layer, manifest, att_manifest, inner, empty] + [data for _p, data in layers]
    with tarfile.open(path, "w") as tar:
        _add(tar, "blobs", kind=tarfile.DIRTYPE)
        _add(tar, "blobs/sha256", kind=tarfile.DIRTYPE)
        seen = set()
        for data in blobs:
            if _hex(data) not in seen:
                seen.add(_hex(data))
                _add(tar, "blobs/sha256/" + _hex(data), data)
        _add(tar, "index.json", _json(outer))
        _add(tar, "oci-layout", b'{"imageLayoutVersion":"1.0.0"}')
    return {"sbom_layer": "sha256:" + _hex(sbom), "provenance_layer": "sha256:" + _hex(provenance),
            "attestation_manifest": "sha256:" + _hex(att_manifest)}


def manifest_argv(directory, oci_dir, sha, event="workflow_dispatch", branch="release/ovh-production",
                  workflow_sha=None, workflow_ref=None, candidate_run_id=222):
    return [
        "write-manifest", "--repo", REPO, "--repo-id", str(REPO_ID), "--out-dir", directory, "--sha", sha,
        "--event", event, "--ref-branch", branch,
        "--web-docker", os.path.join(directory, "teka-web-%s.docker.tar" % sha),
        "--web-oci", os.path.join(oci_dir, "teka-web-%s.oci.tar" % sha),
        "--migrator-docker", os.path.join(directory, "teka-migrator-%s.docker.tar" % sha),
        "--migrator-oci", os.path.join(oci_dir, "teka-migrator-%s.oci.tar" % sha),
        "--quality-workflow-path", ".github/workflows/quality.yml", "--quality-job", "quality",
        "--quality-run-id", "111", "--quality-run-attempt", "1",
        "--quality-head-branch", "codex/phase4-ovh-production-readiness",
        "--workflow-ref", workflow_ref or "%s/.github/workflows/release-candidate.yml@refs/heads/%s" % (REPO, branch),
        "--workflow-sha", workflow_sha or sha, "--run-id", str(candidate_run_id), "--run-attempt", "1",
        "--buildkit-image", "moby/buildkit:buildx-stable-1@sha256:" + "c" * 64,
        "--sbom-generator", "docker/buildkit-syft-scanner:stable-1@sha256:" + "d" * 64,
        "--source-date-epoch", "1795000000",
    ]


def make_inputs(directory, oci_dir, sha, web_kw=None, oci_variant=None, docker_variant=None, oci_parts_kw=None,
                big_sbom=False):
    """Two docker archives in `directory` (only them) and two OCI archives in `oci_dir`."""
    os.makedirs(directory)
    os.makedirs(oci_dir, exist_ok=True)
    for name, title in TITLES.items():
        kw = (web_kw or {}) if name == "web" else {}
        parts = image_parts(sha, title, **kw)
        make_docker_archive(os.path.join(directory, "teka-%s-%s.docker.tar" % (name, sha)), sha, title, parts,
                            variant=docker_variant if name == "web" else None)
        oci_parts = image_parts(sha, title, **(oci_parts_kw or {})) if (oci_parts_kw and name == "web") else parts
        make_oci_archive(os.path.join(oci_dir, "teka-%s-%s.oci.tar" % (name, sha)), oci_parts,
                         variant=oci_variant if name == "web" else None, big_sbom=big_sbom and name == "web")


def run_tool(argv, api=None):
    tool = load_tool()
    out, err = io.StringIO(), io.StringIO()
    saved = sys.stdout, sys.stderr
    sys.stdout, sys.stderr = out, err
    try:
        code = tool.main(argv, api=api)
    finally:
        sys.stdout, sys.stderr = saved
    return code, out.getvalue(), err.getvalue()


def make_bundle(directory, sha, **kw):
    oci_dir = directory + ".oci"
    make_inputs(directory, oci_dir, sha)
    code, _out, err = run_tool(manifest_argv(directory, oci_dir, sha, **kw))
    if code != 0:
        raise RuntimeError("write-manifest refused the fixture: " + err)
    return directory


def approval_record(directory, approver=APPROVER, **overrides):
    tool = load_tool()
    existing = os.path.join(directory, "approval-record.json")
    if os.path.exists(existing):
        os.remove(existing)
    bundle = tool.verify_bundle(directory)
    record = {
        "schema": tool.APPROVAL_SCHEMA, "repository": REPO, "repository_id": REPO_ID,
        "commit": bundle["release_sha"], "release_branch": tool.RELEASE_BRANCH,
        "candidate": {"run_id": bundle["candidate_run_id"], "run_attempt": 1, "artifact_id": 333,
                      "artifact_name": tool.ARTIFACT_PREFIX + bundle["release_sha"],
                      "artifact_digest": "sha256:" + "a" * 64},
        "manifest_sha256": bundle["manifest_sha256"],
        "images": {name: {"tag": facts["tag"], "archive_sha256": facts["archive_sha256"],
                          "config_digest": facts["config_digest"], "manifest_digest": facts["manifest_digest"],
                          "platform": "linux/amd64"} for name, facts in bundle["images"].items()},
        "environment": {"name": "production", "required_reviewers": [approver], "can_admins_bypass": False,
                        "branch_policy": "custom:" + tool.RELEASE_BRANCH, "prevent_self_review": False},
        "approval": {"run_id": 444, "run_attempt": 1, "workflow_sha": bundle["release_sha"],
                     "approvers": [{"login": approver, "id": 7}]},
        "scope": "fixture",
    }
    for key, value in overrides.items():
        section, _, field = key.partition("__")
        if field:
            record[section][field] = value
        else:
            record[section] = value
    return record


def write_approval(directory, **overrides):
    record = approval_record(directory, **overrides)
    path = os.path.join(directory, "approval-record.json")
    with open(path, "w") as handle:
        json.dump(record, handle, indent=2, sort_keys=True)
    return _hex(open(path, "rb").read())
