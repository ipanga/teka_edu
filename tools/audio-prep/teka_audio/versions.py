"""id@version registry (Phase 08.2, review finding m5): one id@version names exactly one byte set, forever.

Phase 08 correction loops gave BOTH attempts of one media the same `newRef` (« …@2 » for attempt 1 and attempt 2,
different bytes: 110 such refs over corrections/ and liaison-forbidden/). A tool keyed on id@version could then load
the wrong bytes. From 08.2 on:
  * every NEW render (every attempt) gets its own version, allocated above every version ever seen for that media id
    (originals, Phase 08 candidates, content references, earlier 08.2 allocations);
  * identical bytes for the same media id reuse their existing version (content-addressed, idempotent);
  * binding an existing id@version to different bytes is refused (VersionConflict);
  * resolving a legacy id@version that already names two byte sets raises AmbiguousRef: the caller must key by sha256.
The registry is an append-only JSONL file (one line per allocation); history is never rewritten.
"""
from collections import defaultdict
import json
from pathlib import Path


class VersionConflict(RuntimeError):
    pass


class AmbiguousRef(LookupError):
    pass


def split_ref(ref):
    mid, v = ref.rsplit("@", 1)
    return mid, int(v)


class VersionRegistry:
    def __init__(self, path=None):
        self.path = Path(path) if path else None
        self.bind = defaultdict(set)          # "id@v" -> {sha256}
        self.max_v = defaultdict(int)         # id -> highest version seen
        self.by_sha = {}                      # (id, sha) -> "id@v" (08.2 allocations and unique legacy refs)
        self.sources = defaultdict(set)
        if self.path and self.path.exists():
            for line in self.path.read_text(encoding="utf-8").splitlines():
                if line.strip():
                    r = json.loads(line)
                    self._add(r["ref"], r["sha256"], "registry")

    def _add(self, ref, sha, source):
        mid, v = split_ref(ref)
        self.bind[ref].add(sha)
        self.sources[ref].add(source)
        self.max_v[mid] = max(self.max_v[mid], v)
        self.by_sha.setdefault((mid, sha), ref)

    def observe(self, ref, sha, source):
        """Record a binding that already exists elsewhere (legacy data). Collisions are kept, never resolved."""
        self._add(ref, sha, source)

    def legacy_collisions(self):
        return {ref: sorted(s) for ref, s in self.bind.items() if len(s) > 1}

    def resolve(self, ref):
        s = self.bind.get(ref)
        if not s:
            raise KeyError(ref)
        if len(s) > 1:
            raise AmbiguousRef("%s names %d different files: key by sha256" % (ref, len(s)))
        return next(iter(s))

    def allocate(self, media_id, sha, note=""):
        """New bytes for media_id -> a fresh, never-used id@version (or the existing one for identical bytes)."""
        hit = self.by_sha.get((media_id, sha))
        if hit and self.bind[hit] == {sha}:
            return hit
        ref = "%s@%d" % (media_id, self.max_v[media_id] + 1)
        if self.bind.get(ref):
            raise VersionConflict("%s is already bound" % ref)  # defensive: cannot happen with max_v
        self._add(ref, sha, "registry")
        if self.path:
            with open(self.path, "a", encoding="utf-8") as f:
                f.write(json.dumps({"ref": ref, "sha256": sha, "note": note}, ensure_ascii=False) + "\n")
        return ref

    def bind_existing(self, ref, sha):
        """Assert that ref names sha; refuse to make it name other bytes."""
        s = self.bind.get(ref)
        if s and s != {sha}:
            raise VersionConflict("%s already names %s; refusing %s" % (ref, sorted(s), sha))
        if not s:
            raise VersionConflict("%s was never allocated; use allocate()" % ref)
        return ref


def load_legacy(reg, ev):
    """Observe every id@version binding known from Phase 08 (originals + both correction loops)."""
    ev = Path(ev)
    qa = ev / "phase08/audioqa"
    for it in json.loads((qa / "batch/results.json").read_text(encoding="utf-8"))["items"]:
        reg.observe(it["id"], it["sha256"], "phase08 batch results")
    for loop in ("corrections", "liaison-forbidden"):
        p = qa / loop / "renders.jsonl"
        if p.exists():
            for line in p.read_text(encoding="utf-8").splitlines():
                if line.strip():
                    r = json.loads(line)
                    if r.get("newRef") and r.get("sha256"):
                        reg.observe(r["newRef"], r["sha256"], "phase08 %s a%s" % (loop, r.get("attempt")))
    return reg
