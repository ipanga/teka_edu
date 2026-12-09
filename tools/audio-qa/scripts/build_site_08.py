#!/usr/bin/env python3
"""Phase 08 audio-QA review site builder (host python3, stdlib only).

    python3 tools/audio-qa/scripts/build_site_08.py --results <results.json> --out <site dir>

Site 08 = the BUILT 07-D.1 listening site, copied byte for byte and verified against
<EV>/phase07d1/audio/SITE-SHA256SUMS (the build is refused if any file differs), plus the new French page
« Contrôle automatique » (controle.html / controle.js / controle.css from tools/audio-prep/listening/site-08/).

Differences from 07-D.1 (also written to <out>/../site-08-manifest.json):
  * index.html: ONE line inserted after `<header class="top">` (a banner linking to controle.html). The untouched
    07-D.1 index is also kept as index-07d1.html (byte-identical to the 07-D.1 index.html).
  * new files: controle.html, controle.js, controle.css, data-08.js, qa-audio/<sha256>.<ext>, index-07d1.html.
  * symlinks of the 07-D.1 site (septembre/) are not copied (they are not part of its SITE-SHA256SUMS).

Audio: only items with status != AUTO_PASS, items with "sampled": true and their corrected candidates are copied
(real copies, never symlinks), each re-hashed; a declared sha256 that differs from the file refuses the build.
Outputs (written only when every check passed; the site is built in <out>.tmp-build then renamed):
<out>/ (site), <out>/../SITE-SHA256SUMS, <out>/../site-08-manifest.json.
The page shows automated results only: AUTO_PASS is never a human approval; no agent listened to anything.
"""
import argparse
import hashlib
import json
import os
import shutil
import sys
from pathlib import Path

EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
PREV = EV / "phase07d1" / "audio"
SRC = Path(__file__).resolve().parents[2] / "audio-prep" / "listening" / "site-08"
PAGE_FILES = ("controle.html", "controle.js", "controle.css")
MARKER = ".teka-site-08"
STATUSES = ("AUTO_PASS", "AUTO_FAIL", "HUMAN_REVIEW_REQUIRED", "UNVERIFIED")
INDEX_ANCHOR = '<header class="top">\n'
INDEX_BANNER = ('  <p class="banner banner--warn" id="banner-08">Nouveau (08) : <a href="controle.html">Contrôle '
                'automatique</a> — résultats d’une analyse automatique. AUTO_PASS n’est pas une validation humaine ; '
                'l’écoute reste obligatoire.</p>\n')
DEFAULT_NOTICE = ("AUTO_PASS n'est jamais une validation humaine : c'est le résultat d'outils automatiques. "
                  "L'écoute humaine reste obligatoire.")


def h(b):
    return hashlib.sha256(b).hexdigest()


def die(msg):
    raise SystemExit("build_site_08: REFUSÉ : " + msg)


def read_sums(path):
    out = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            sha, rel = line.split("  ", 1)
            out.append((sha, rel))
    return out


def copy_07d1(site):
    """Copy every file listed in the 07-D.1 SITE-SHA256SUMS, verifying each hash (refuse on any difference)."""
    sums = read_sums(PREV / "SITE-SHA256SUMS")
    if not sums:
        die("SITE-SHA256SUMS 07-D.1 vide")
    for sha, rel in sums:
        src = PREV / "site" / rel
        if src.is_symlink() or not src.is_file():
            die("fichier 07-D.1 absent ou lien : " + rel)
        b = src.read_bytes()
        if h(b) != sha:
            die("fichier 07-D.1 modifié depuis sa construction : " + rel)
        dst = site / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(b)
        if h(dst.read_bytes()) != sha:
            die("copie 07-D.1 altérée : " + rel)
    return sums


def page_js_object(path, var):
    t = path.read_text(encoding="utf-8")
    pre = "window.%s = " % var
    if not t.startswith(pre):
        die("format inattendu de " + str(path))
    return json.loads(t[len(pre):].rstrip().rstrip(";"))


def norm_finding(f):
    f = f if isinstance(f, dict) else {"reason": str(f)}
    t = f.get("time")
    if not (isinstance(t, (list, tuple)) and len(t) == 2 and all(isinstance(x, (int, float)) for x in t)):
        t = None
    return {"category": f.get("category") or "inconnu", "severity": f.get("severity") or "info",
            "reason": f.get("reason") or "", "time": [float(t[0]), float(t[1])] if t else None,
            "expected": f.get("expected"), "observed": f.get("observed"), "measurements": f.get("measurements")}


def put_audio(site, path, declared, copied):
    """Copy one audio file to qa-audio/<sha256>.<ext>; returns (src, sha256)."""
    p = Path(path or "")
    if not p.is_absolute() or not p.is_file():
        die("fichier audio absent (chemin absolu requis) : %r" % path)
    b = p.read_bytes()
    sha = h(b)
    if declared and declared != sha:
        die("sha256 déclaré %s ≠ fichier %s (%s)" % (declared, sha, path))
    ext = (p.suffix.lower().lstrip(".") or "bin")
    if not ext.isalnum():
        die("extension inattendue : " + path)
    name = "qa-audio/%s.%s" % (sha, ext)
    if name not in copied:
        dst = site / name
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(p, dst)  # real copy (copyfile never creates a symlink)
        if h(dst.read_bytes()) != sha:
            die("copie audio altérée : " + name)
        copied[name] = {"sha256": sha, "source": str(p), "bytes": len(b)}
    return name, sha


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--results", required=True)
    ap.add_argument("--out", required=True, help="site directory to (re)create")
    a = ap.parse_args(argv)

    out = Path(a.out).resolve()
    for forbidden in (EV / "phase07d1", EV / "phase07d", EV / "phase07c"):
        if str(out).startswith(str(forbidden)) or str(forbidden).startswith(str(out)):
            die("sortie interdite (07-D.1/07-D/07-C en lecture seule) : " + str(out))
    if "/phase07" in str(out):
        die("sortie interdite sous phase07* : " + str(out))
    for d in (out, out.with_name(out.name + ".tmp-build")):
        if d.exists() and (d.is_symlink() or not d.is_dir()):
            die("existe et n'est pas un dossier : " + str(d))
        if d.exists() and any(d.iterdir()) and not (d / MARKER).is_file():
            die("existe, non vide, et n'est pas un site 08 (marqueur %s absent) : %s" % (MARKER, d))
    final, out = out, out.with_name(out.name + ".tmp-build")  # built aside, swapped in only on success
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    (out / MARKER).write_text("site 08 construit par build_site_08.py\n", encoding="utf-8")

    rpath = Path(a.results).resolve()
    rbytes = rpath.read_bytes()
    R = json.loads(rbytes)
    if R.get("schema") != "teka-audioqa-08-results/1":
        print("build_site_08: attention : schéma inattendu %r" % R.get("schema"), file=sys.stderr)

    sums07 = copy_07d1(out)
    d1 = page_js_object(PREV / "site" / "data.js", "LISTENING_07D1")

    # index: keep the untouched copy as index-07d1.html, insert one banner line into index.html
    idx = (out / "index.html").read_text(encoding="utf-8")
    if idx.count(INDEX_ANCHOR) != 1:
        die("ancre d'insertion introuvable (ou multiple) dans index.html 07-D.1")
    shutil.copyfile(out / "index.html", out / "index-07d1.html")
    (out / "index.html").write_text(idx.replace(INDEX_ANCHOR, INDEX_ANCHOR + INDEX_BANNER, 1), encoding="utf-8")

    for f in PAGE_FILES:
        shutil.copyfile(SRC / f, out / f)

    copied = {}
    items_in = R.get("items") or []
    counts = {s: 0 for s in STATUSES}
    n_corr = 0
    shown = []
    for it in items_in:
        st = it.get("status") or "UNVERIFIED"
        if st in counts:
            counts[st] += 1
        corrected = it.get("corrected") or []
        n_corr += len(corrected)
        if st == "AUTO_PASS" and not it.get("sampled"):
            continue
        src, sha = put_audio(out, it.get("file"), it.get("sha256"), copied)
        cands = []
        for i, c in enumerate(corrected):
            csrc, csha = put_audio(out, c.get("file"), c.get("sha256"), copied)
            cands.append({"src": csrc, "sha256": csha, "attempt": c.get("attempt", i + 1),
                          "status": c.get("status") or "UNVERIFIED", "newRef": c.get("newRef"),
                          "findings": [norm_finding(f) for f in c.get("findings") or []]})
        shown.append({
            "id": it.get("id") or sha[:12], "sha256": sha, "src": src, "mime": it.get("mime"),
            "month": it.get("month") or "", "date": it.get("date") or "", "grade": it.get("grade") or "",
            "role": it.get("role") or "", "activityKinds": list(it.get("activityKinds") or []),
            "assessmentClass": it.get("assessmentClass") or "", "lessons": list(it.get("lessons") or []),
            "text": it.get("text") or "", "expected": it.get("expected") or "", "status": st,
            "sampled": bool(it.get("sampled")), "findings": [norm_finding(f) for f in it.get("findings") or []],
            "corrected": cands})

    computed = {"analysed": len(items_in), **counts, "correctedCandidates": n_corr}
    totals = dict(computed)
    totals.update({k: v for k, v in (R.get("totals") or {}).items() if isinstance(v, int)})
    data = {"schema": "teka-audioqa-08-site/1", "resultsSchema": R.get("schema"), "resultsSha256": h(rbytes),
            "generatedAt": R.get("generatedAt"), "notice": R.get("notice") or DEFAULT_NOTICE, "totals": totals,
            "itemsInResults": len(items_in), "computedFromItems": computed, "build07d1": d1.get("build"),
            "items": shown}
    build = h(json.dumps(data, ensure_ascii=False, sort_keys=True).encode("utf-8"))[:16]
    data["build"] = build
    (out / "data-08.js").write_text("window.AUDIOQA_08 = " + json.dumps(data, ensure_ascii=False, indent=1) + ";\n",
                                    encoding="utf-8")

    # final sanity: no symlink anywhere in the site
    for p in out.rglob("*"):
        if p.is_symlink():
            die("lien symbolique dans le site : " + str(p))
    files = sorted(p for p in out.rglob("*") if p.is_file() and p.name != MARKER)
    sums = ["%s  %s" % (h(p.read_bytes()), p.relative_to(out)) for p in files]
    old = dict((rel, sha) for sha, rel in sums07)
    now = dict((str(p.relative_to(out)), s.split("  ", 1)[0]) for p, s in zip(files, sums))
    changed = sorted(r for r in old if now.get(r) != old[r])
    manifest = {"build": build, "build07d1": d1.get("build"), "results": str(rpath), "resultsSha256": h(rbytes),
                "files07d1": len(old), "files07d1Identical": len(old) - len(changed), "files07d1Changed": changed,
                "index07d1Kept": "index-07d1.html", "indexInsertedLine": INDEX_BANNER,
                "added": sorted(r for r in now if r not in old), "audioCopied": copied,
                "shownItems": len(shown), "totals": totals, "computedFromItems": computed}
    if changed != ["index.html"]:
        die("différences inattendues avec 07-D.1 : %s" % changed)
    if h((out / "index-07d1.html").read_bytes()) != old["index.html"]:
        die("index-07d1.html n'est pas identique à l'index 07-D.1")
    (final.parent / "SITE-SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8")
    (final.parent / "site-08-manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n",
                                                       encoding="utf-8")
    if final.exists():
        shutil.rmtree(final)  # derived view only (marker checked above): every byte comes from 07-D.1 or the results
    out.rename(final)
    print("site 08 %s : %d fichiers 07-D.1 vérifiés (%d identiques, index.html + 1 ligne), %d fiches affichées, "
          "%d fichiers audio copiés -> %s" % (build, len(old), len(old) - 1, len(shown), len(copied), final))
    return 0


if __name__ == "__main__":
    sys.exit(main())
