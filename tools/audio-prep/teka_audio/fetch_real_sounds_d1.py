"""Phase 07-D.1: download the selected real animal-sound candidates (host, network; never inside the toolbox).

    python3 -I tools/audio-prep/teka_audio/fetch_real_sounds_d1.py <EV07D1>/real-sounds [--dry-run]

Only sources that allow a plain download without login, form or antibot step: Wikimedia Commons (API + upload
server) and the Internet Archive (metadata API + /download/). Each file goes to its own new directory
originals/<id>/ with source.json (licence as stated by the source, author, page, description, the source's checksum
and ours). An existing directory is never overwritten. The agent does not listen: « real vs imitation » is judged
from the source metadata only and written in source.json (realVsImitationEvidence).
"""
import hashlib
import json
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

UA = "audio-licence-research-script/1.0 (local, low volume)"
COMMONS = "https://commons.wikimedia.org/w/api.php"

CANDIDATES = [
    {"id": "chien-e1", "sound": "chien", "site": "Internet Archive", "item": "Designers-Choice-Collection-Animals",
     "file": "ANIMALS/DOG/ANMLDog-Samsung Galaxy Smartphone, CU_Large Dog, Barking_The Designer's Choice_GNRL1.wav",
     "realVsImitationEvidence": "Collection description: animals « recorded, edited and designed by Nicholas A. Judy »; "
     "the file name states the device (Samsung Galaxy smartphone, close-up) and « Large Dog, Barking »; the same collection "
     "labels its imitations explicitly (« Snake Hiss, Simulated, Vocal », « Human Imitation »), this one is not so labelled.",
     "suitability": "large dog barking, 4.6 s, smartphone close-up; tone (aggressive or not) unknown until listened."},
    {"id": "chien-e2", "sound": "chien", "site": "Internet Archive", "item": "Designers-Choice-Collection-Animals",
     "file": "ANIMALS/DOG/ANMLDog_Jasper Barking, Yipping_The Designer's Choice_GNRL1.wav",
     "realVsImitationEvidence": "Same collection and evidence as chien-e1; « Jasper » is the dog's name (other files: "
     "« Jasper Panting », « Jasper Whimper »); not labelled as imitation or designed.",
     "suitability": "small dog « Jasper » barking and yipping, 8.8 s; probably higher-pitched, friendlier than chien-e1 (metadata only)."},
    {"id": "chien-e3", "sound": "chien", "site": "Wikimedia Commons", "title": "File:Perro ladrando.ogg",
     "realVsImitationEvidence": "Own work (« {{own}} ») by Armartinell, 2020-07-03, description « Perro mediano ladrando y "
     "bufando al interior de una casa » (medium-size dog barking and huffing inside a house); categories Dogs barking, "
     "Audio files of animal sounds.",
     "suitability": "medium dog barking + huffing indoors; CC BY-SA 4.0 (attribution + share-alike)."},
    {"id": "chien-e4", "sound": "chien", "site": "Wikimedia Commons", "title": "File:Dog barking.webm",
     "realVsImitationEvidence": "Own work by Dr. Nono YesMaybe, 2019-12-02, « A dog barking. », category Dogs barking.",
     "suitability": "dog barking (WebM audio); CC BY-SA 4.0; content length/tone unknown until listened."},
    {"id": "chien-e5", "sound": "chien", "site": "Wikimedia Commons", "title": "File:Rottweiler Barking.oga",
     "realVsImitationEvidence": "Own work by MichaeltheFox8621, 2018-09-06, « A medium rottweiler barking at the field. », "
     "categories Dogs barking, Rottweiler.",
     "suitability": "rottweiler barking outdoors; the spec asks for a NON-aggressive tone: may not fit (to judge by listening). CC BY-SA 4.0."},
    {"id": "chevre-e1", "sound": "chevre", "site": "Internet Archive", "item": "aporee_11915_13992",
     "file": "RoderWieseanOrtsausgangZiegen.mp3",
     "realVsImitationEvidence": "radio aporee field recording by Frank Schulte, 2011-09-17, « A group of goats on a meadow in "
     "a corral nearby the road. The sounds of them bleating and eating grass. In the distance … passing traffic » "
     "(trilingual description, project « Klangraum Our »).",
     "suitability": "goat herd bleating + grazing, distant traffic; 3 min soundscape: the page plays an AUTOMATIC excerpt "
     "(loudest 3 s by short-term energy, chosen by a script, not by listening); CC BY-SA 3.0 (attribution + share-alike).",
     "autoExcerptMs": 3000},
    {"id": "serpent-e1", "sound": "serpent", "site": "Wikimedia Commons", "title": "File:Rattlesnake.ogg",
     "realVsImitationEvidence": "US Fish and Wildlife Service recording (« Rattlesnake sound, taken from "
     "http://www.fws.gov/video/sound.htm », {{PD-USGov-FWS}}), category Audio files of animal sounds from the USFWS.",
     "suitability": "A RATTLE (tail buzz), NOT a hiss: does not match « serpent qui siffle » / [s:]; offered only so the "
     "owner can decide whether a rattlesnake fits a lesson. Public domain (US federal government work)."},
]


def get(url, binary=False):
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=120) as r:
                data = r.read()
            time.sleep(3)
            return data if binary else json.loads(data)
        except urllib.error.HTTPError as e:
            if e.code in (429, 503):
                time.sleep(int(e.headers.get("Retry-After", "15")))
                continue
            raise
    raise RuntimeError("giving up: " + url)


def commons_meta(title):
    p = {"action": "query", "titles": title, "prop": "imageinfo|revisions", "rvprop": "content", "rvslots": "main",
         "iiprop": "url|size|sha1|mime|extmetadata", "format": "json", "maxlag": "5"}
    d = get(COMMONS + "?" + urllib.parse.urlencode(p))
    pg = list(d["query"]["pages"].values())[0]
    ii, wt = pg["imageinfo"][0], pg["revisions"][0]["slots"]["main"]["*"]
    em = {k: v.get("value") for k, v in ii["extmetadata"].items()}
    import re
    strip = lambda s: re.sub(r"<[^>]+>", "", s or "").strip()
    templates = re.findall(r"\{\{((?:self\|)?(?:cc-[^}]+|PD-[^}]+|cc0[^}]*))\}\}", wt, re.I)
    name = title.split(":", 1)[1]
    return {"url": ii["url"], "sha1": ii["sha1"], "size": ii["size"], "mime": ii["mime"],
            "meta": {"site": "Wikimedia Commons", "sourcePage": "https://commons.wikimedia.org/wiki/" + urllib.parse.quote(title.replace(" ", "_")),
                     "directUrl": ii["url"], "title": title, "author": strip(em.get("Artist")) or None,
                     "licenseShortName": em.get("LicenseShortName"), "licenseUrl": em.get("LicenseUrl"),
                     "attributionRequired": em.get("AttributionRequired"),
                     "attribution": '"%s" by %s, %s, via Wikimedia Commons (%s)' % (
                         name, strip(em.get("Artist")) or "unknown author", em.get("LicenseShortName"),
                         "https://commons.wikimedia.org/wiki/" + urllib.parse.quote(title.replace(" ", "_"))),
                     "description": strip(em.get("ImageDescription")), "licensingTemplatesInWikitext": templates,
                     "wikitextExcerpt": wt[:1200]}, "filename": name.replace(" ", "_")}


def ia_meta(item, fname):
    d = get("https://archive.org/metadata/" + urllib.parse.quote(item))
    m = d["metadata"]
    f = [x for x in d["files"] if x["name"] == fname][0]
    import re
    strip = lambda s: re.sub(r"<[^>]+>", " ", s if isinstance(s, str) else json.dumps(s, ensure_ascii=False))
    url = "https://archive.org/download/%s/%s" % (urllib.parse.quote(item), urllib.parse.quote(fname))
    lic = m.get("licenseurl")
    short = {"https://creativecommons.org/publicdomain/zero/1.0/": "CC0",
             "http://creativecommons.org/licenses/by-sa/3.0/": "CC BY-SA 3.0",
             "http://creativecommons.org/publicdomain/mark/1.0/": "Public Domain Mark 1.0"}.get(lic, lic)
    creator = m.get("creator")
    return {"url": url, "sha1": f.get("sha1"), "size": int(f["size"]), "mime": f.get("format"),
            "meta": {"site": "Internet Archive", "sourcePage": "https://archive.org/details/" + item, "directUrl": url,
                     "title": m.get("title"), "itemFile": fname, "author": creator if isinstance(creator, str) else json.dumps(creator),
                     "uploader": "(recorded in item metadata; not copied)", "licenseShortName": short, "licenseUrl": lic,
                     "attributionRequired": "false" if short in ("CC0", "Public Domain Mark 1.0") else "true",
                     "attribution": '"%s" by %s, %s, via the Internet Archive (%s)' % (
                         m.get("title"), creator, short, "https://archive.org/details/" + item),
                     "description": " ".join(strip(m.get("description", "")).split())[:1500],
                     "date": m.get("date"), "collection": m.get("collection")},
            "filename": fname.split("/")[-1].replace(" ", "_").replace(",", "").replace("'", "")}


def main(root, dry):
    root = Path(root)
    (root / "originals").mkdir(parents=True, exist_ok=True)
    log = []
    for c in CANDIDATES:
        d = root / "originals" / c["id"]
        if d.exists():
            log.append("%s: exists, skipped (never overwritten)" % c["id"])
            continue
        info = commons_meta(c["title"]) if c["site"] == "Wikimedia Commons" else ia_meta(c["item"], c["file"])
        log.append("%s: %s | %s | %s bytes | %s" % (c["id"], info["meta"]["licenseShortName"], info["url"], info["size"], info["mime"]))
        if dry:
            continue
        data = get(info["url"], binary=True)
        sha1 = hashlib.sha1(data).hexdigest()
        if info["sha1"] and sha1 != info["sha1"]:
            raise SystemExit("%s: sha1 mismatch %s != %s" % (c["id"], sha1, info["sha1"]))
        d.mkdir(parents=True)
        f = d / info["filename"]
        f.write_bytes(data)
        try:
            ftype = subprocess.run(["file", "-b", str(f)], capture_output=True, text=True, timeout=30).stdout.strip()
        except Exception as e:  # noqa: BLE001
            ftype = "file(1) failed: %s" % e
        meta = {"sound": c["sound"],
                "nature": "genuine animal recording according to the source metadata (not listened to by the agent)",
                **info["meta"], "downloadedAtUtc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "file": info["filename"], "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data),
                "sourceReportedBytes": info["size"], "sourceSha1": info["sha1"], "computedSha1": sha1,
                "sourceSha1Matches": sha1 == info["sha1"], "mime": info["mime"], "fileCommand": ftype,
                "agentListened": False, "realVsImitationEvidence": c["realVsImitationEvidence"],
                "notes": "Free licence is not rights clearance; owner confirms per file (gate G4 open). Original untouched.",
                "suitability": c["suitability"], "phase": "07-D.1"}
        if c.get("autoExcerptMs"):
            meta["autoExcerptMs"] = c["autoExcerptMs"]
        (d / "source.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        log.append("   saved %s sha256 %s sha1-match %s" % (f.name, meta["sha256"], meta["sourceSha1Matches"]))
    print("\n".join(log))


if __name__ == "__main__":
    main(sys.argv[1], "--dry-run" in sys.argv)
