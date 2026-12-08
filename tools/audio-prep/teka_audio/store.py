"""Append-only media store: content-addressed files; new bytes never overwrite old ones.

Layout:  <root>/audio/<sha256>.wav   <root>/provenance/<sha256>.json   <root>/index.jsonl (one line per put)
Rules:
  * a file name is its sha256, so different bytes always get a different file;
  * an existing file is never rewritten: identical bytes are accepted as a no-op (re-render), and a provenance file
    for existing bytes is kept; a second provenance with different content goes to <sha256>.<n>.json;
  * approvals and listening decisions are attached to a sha256 and never transfer to other bytes.
"""
from hashlib import sha256
import json
from pathlib import Path


class StoreError(RuntimeError):
    pass


class AppendOnlyStore:
    def __init__(self, root):
        self.root = Path(root)
        (self.root / "audio").mkdir(parents=True, exist_ok=True)
        (self.root / "provenance").mkdir(parents=True, exist_ok=True)

    def put(self, data, provenance):
        d = sha256(data).hexdigest()
        if provenance["output"]["sha256"] != d:
            raise StoreError("provenance sha256 does not match the bytes")
        wav = self.root / "audio" / (d + ".wav")
        if wav.exists():
            if sha256(wav.read_bytes()).hexdigest() != d:
                raise StoreError("existing file %s is corrupt; refusing to touch it" % wav)
            new_file = False
        else:
            tmp = wav.with_suffix(".tmp")
            tmp.write_bytes(data)
            tmp.rename(wav)
            new_file = True
        body = json.dumps(provenance, ensure_ascii=False, indent=1) + "\n"
        pdir = self.root / "provenance"
        target = pdir / (d + ".json")
        n = 1
        while target.exists():
            old = json.loads(target.read_text(encoding="utf-8"))
            if {k: v for k, v in old.items() if k != "createdAt"} == {k: v for k, v in provenance.items() if k != "createdAt"}:
                break
            n += 1
            target = pdir / ("%s.%d.json" % (d, n))
        else:
            target.write_text(body, encoding="utf-8")
        with open(self.root / "index.jsonl", "a", encoding="utf-8") as f:
            f.write(json.dumps({"sha256": d, "assetKey": provenance["assetKey"], "newFile": new_file,
                                "provenance": target.name, "createdAt": provenance["createdAt"]}, ensure_ascii=False) + "\n")
        return wav, target
