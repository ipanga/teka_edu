#!/usr/bin/env python3
"""OVH production readiness: read an OCI image archive written by `docker buildx build --output type=oci` with
`--sbom=true --provenance=mode=max` and write, next to it:
  <name>.sbom.spdx.json        the SPDX SBOM attestation statement for the linux/amd64 image
  <name>.provenance.json       the SLSA provenance attestation statement
  <name>.oci-facts.json        image manifest digest and config digest (= the `docker load` image ID)
Standard library only; reads the archive, never executes or extracts its layers. Usage: oci-attestations.py ARCHIVE NAME
"""
import hashlib
import json
import sys
import tarfile


def main(archive: str, name: str) -> None:
    with tarfile.open(archive) as t:
        def blob(digest: str) -> bytes:
            algo, hexd = digest.split(":", 1)
            if algo != "sha256" or len(hexd) != 64:
                raise SystemExit("unexpected digest")
            f = t.extractfile(f"blobs/sha256/{hexd}")
            if f is None:
                raise SystemExit("missing blob")
            data = f.read()
            if hashlib.sha256(data).hexdigest() != hexd:
                raise SystemExit("blob digest mismatch")
            return data

        index = json.loads(t.extractfile("index.json").read())
        # buildx wraps the image index in index.json; follow nested indexes.
        manifests = index["manifests"]
        while len(manifests) == 1 and manifests[0]["mediaType"].endswith("image.index.v1+json"):
            manifests = json.loads(blob(manifests[0]["digest"]))["manifests"]
        images = [m for m in manifests if m.get("platform", {}).get("os") == "linux" and m["platform"].get("architecture") == "amd64"]
        if len(images) != 1:
            raise SystemExit("expected exactly one linux/amd64 image")
        image = images[0]
        manifest = json.loads(blob(image["digest"]))
        config_digest = manifest["config"]["digest"]
        att = [m for m in manifests if m.get("annotations", {}).get("vnd.docker.reference.digest") == image["digest"]]
        if len(att) != 1:
            raise SystemExit("expected exactly one attestation manifest")
        att_manifest = json.loads(blob(att[0]["digest"]))
        found = {}
        for layer in att_manifest["layers"]:
            pred = layer.get("annotations", {}).get("in-toto.io/predicate-type", "")
            if pred.startswith("https://spdx.dev/Document"):
                found["sbom"] = blob(layer["digest"])
            elif pred.startswith("https://slsa.dev/provenance/"):
                found["provenance"] = blob(layer["digest"])
        if set(found) != {"sbom", "provenance"}:
            raise SystemExit("SBOM or provenance attestation missing")
    with open(f"{name}.sbom.spdx.json", "wb") as f:
        f.write(found["sbom"])
    with open(f"{name}.provenance.json", "wb") as f:
        f.write(found["provenance"])
    with open(f"{name}.oci-facts.json", "w") as f:
        json.dump({"manifest_digest": image["digest"], "config_digest": config_digest}, f, indent=2)
    print(f"{name}: manifest {image['digest']} config {config_digest}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("usage: oci-attestations.py ARCHIVE NAME")
    main(sys.argv[1], sys.argv[2])
