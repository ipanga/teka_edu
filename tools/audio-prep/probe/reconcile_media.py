"""Phase 07-B.1 task 6: reconcile « 4,499 files unchanged » with the two January intro clips re-worded to @2.

    python3 -I tools/audio-prep/probe/reconcile_media.py --repo <worktree> --out <dir>

Read-only inputs: the committed sound registry (docs/v2-phase06/sound-registry/sound-registry.tsv), the media-version
bumps (docs/v2-january/media/media-versions.json), the current lesson files (content/v2/<month>/<date>/<grade>.json),
the six media-root manifests whose sha256 name the owner-preview media-store folders, and the media-store files.
Writes reconciliation.json + RECONCILIATION-TABLES.md into --out. Standard library only.
"""
import argparse
import csv
from hashlib import sha256
import json
from pathlib import Path

EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
STORE = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/media-store")
ROOTS = {
    "september": EV / "v2-september-2026/media-root",
    "october": EV / "v2-october-2026/media-root-v1",
    "november": EV / "v2-november-2026/media-root-v5",
    "december": EV / "v2-december-2026-r3/media-root",
    "january-v1": EV / "v2-january-2027/media-root-v1",
    "january-v2": EV / "v2-january-2027/media-root-v2",
}


def fsha(p):
    return sha256(Path(p).read_bytes()).hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    repo, out = Path(a.repo), Path(a.out)
    out.mkdir(parents=True, exist_ok=True)

    reg = list(csv.DictReader(open(repo / "docs/v2-phase06/sound-registry/sound-registry.tsv", encoding="utf-8"),
                              delimiter="\t"))
    reg_sha = {r["sha256"] for r in reg}
    reg_refs = {}
    for r in reg:
        for m in r["mediaRefs"].split(","):
            if m:
                reg_refs[m] = r["sha256"]
    bumps = json.loads((repo / "docs/v2-january/media/media-versions.json").read_text(encoding="utf-8"))["audio"]

    # manifests (named by their sha256 in the media store)
    manifests = {}
    for name, root in ROOTS.items():
        mf = root / "manifest.json"
        msha = fsha(mf)
        assets = json.loads(mf.read_text(encoding="utf-8"))["assets"]
        audio = {"%s@%s" % (x["mediaId"], x["version"]): x["sha256"] for x in assets if x["kind"] == "audio"}
        ext = {x["sha256"]: {"audio/mpeg": ".mp3"}.get(x["mime"], ".wav") for x in assets if x["kind"] == "audio"}
        folder = STORE / msha
        present = sum(1 for s in set(audio.values()) if (folder / (s + ext[s])).exists())
        manifests[name] = {"manifestSha256": msha, "storeFolder": str(folder), "storeFolderExists": folder.is_dir(),
                           "audioRefs": len(audio), "audioUniqueSha": len(set(audio.values())),
                           "audioFilesPresentInStore": present, "refs": audio}
    listed = (STORE / "manifests.txt").read_text().split()

    # current lesson references
    refs = {}
    for f in sorted((repo / "content/v2").glob("*/*/*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        if "media" not in d:
            continue
        for r in d["media"]["requests"]:
            if r["kind"] == "audio":
                refs.setdefault("%s@%s" % (r["mediaId"], r["version"]), []).append(
                    {"lessonId": d["lessonId"], "date": d["fixture"]["plannedDate"], "file": str(f.relative_to(repo))})
    all_manifest_refs = {}
    for name, m in manifests.items():
        for k, s in m["refs"].items():
            all_manifest_refs.setdefault(k, set()).add(s)
    active = {}
    unresolved = []
    for k in refs:
        s = all_manifest_refs.get(k)
        if not s:
            unresolved.append(k)
        else:
            active[k] = sorted(s)
    active_sha = {s for v in active.values() for s in v}

    # the @2 bumps
    bump_rows = []
    for mid, ver in bumps.items():
        for v in range(1, ver + 1):
            k = "%s@%d" % (mid, v)
            shas = sorted(all_manifest_refs.get(k, []))
            bump_rows.append({"ref": k, "sha256": shas, "inRegistry": [s in reg_sha for s in shas],
                              "registryRef": reg_refs.get(k), "referencedByCurrentLessons": k in refs,
                              "lessons": refs.get(k, [])})
    manifest_sha_all = {s for m in manifests.values() for s in m["refs"].values()}
    new_not_in_registry = sorted(manifest_sha_all - reg_sha)
    in_registry_not_active = sorted(reg_sha - active_sha)
    res = {
        "schema": "teka-v2-media-reconciliation-07b1/1",
        "registry": {"rows": len(reg), "uniqueSha": len(reg_sha), "mediaRefs": len(reg_refs)},
        "storeManifestsListed": listed,
        "manifests": {k: {kk: vv for kk, vv in v.items() if kk != "refs"} for k, v in manifests.items()},
        "manifestAudio": {"refsAllRoots": sum(m["audioRefs"] for m in manifests.values()),
                          "distinctRefs": len(all_manifest_refs), "uniqueSha": len(manifest_sha_all)},
        "currentLessons": {"audioRefs": len(refs), "resolved": len(active), "unresolved": unresolved,
                           "uniqueShaReferenced": len(active_sha),
                           "referencedShaInRegistry": len(active_sha & reg_sha),
                           "referencedShaNotInRegistry": sorted(active_sha - reg_sha)},
        "versionBumps": bump_rows,
        "shaInManifestsNotInRegistry": new_not_in_registry,
        "registryShaNotReferencedNow": {"count": len(in_registry_not_active), "sample": in_registry_not_active[:10]},
        "historicalUnchanged": {"registryFilesStillInSomeManifest": len(reg_sha & manifest_sha_all),
                                "registryFilesNoLongerInAnyManifest": sorted(reg_sha - manifest_sha_all)},
    }
    (out / "reconciliation.json").write_text(json.dumps(res, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps({k: v for k, v in res.items() if k not in ("manifests",)}, ensure_ascii=False, indent=1)[:4000])


if __name__ == "__main__":
    main()
