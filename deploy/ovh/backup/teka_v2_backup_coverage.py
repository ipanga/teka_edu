#!/usr/bin/env python3
"""Teka Edu Phase 08.3 / 09-A: V2 schema + media backup coverage check (READ-ONLY, local; prepared for the owner-authorized session).

The nightly OVH backup takes a whole-database `pg_dump -Fc` of teka_production (teka_backup_include.py; DB-VPS script
ovh-db-backup.sh), and the recovery broker (teka_db_recovery.py) restores and reconciles a FIXED, reviewed table set.
This check proves that the two cannot silently drift as V2 grows:

  1. static  : every table created by a V2 migration (0024+) is classified by the broker (V2_KEPT_TABLES or
               V2_TOGGLE_TABLES), and every classified table is created by a migration (no stale entry); every
               V2 schema created by a migration is in teka_db_recovery.V2_SCHEMAS.
  2. --toc F : optional. F is the output of `pg_restore -l <archive>` of a dump of a database migrated to the same
               head (local teka_test_* DB, or the owner's own read-only listing of a production archive). Every
               classified V2 table must have exactly one TABLE DATA entry, and no V2-schema TABLE DATA entry may be
               unclassified (a table the broker would not reconcile).

  3. --db D : optional (Phase 09-A). D is a psql conninfo/name of a database migrated to the same head (a local
               teka_test_* DB, or production through an owner-authorized READ-ONLY session). ONE read-only transaction
               lists every table that EXISTS in the V2 schemas (the live catalog, not the regex): each must be
               classified, each classified table must exist. It also reads the distinct approved media manifest
               digests (teka_v2_release.edition_approval.media_manifest_sha256): the media the database requires.
  4. --media-snapshot S : optional, with --db or --required-media. S is a teka_media_backup.py snapshot JSON (repo
               snapshots/<UTC>.json): every required manifest digest must be a backed-up manifest directory of S, and
               the snapshot's own requiredDigests must include them (the backup was run with --required-digests).
     --required-media F : a file of manifest digests (one per line) instead of the --db read.
     --emit-required-media F : write the digests read by --db to F (the --required-digests input of the media backup).

    python3 -I teka_v2_backup_coverage.py [--repo DIR] [--toc pg_restore-l.txt] [--db CONNINFO]
        [--media-snapshot SNAP.json] [--required-media FILE] [--emit-required-media FILE]

Prints one JSON line; exit 0 covered | 1 a gap (listed) | 2 usage or database failure. Without --db it reads files
only. With --db it runs one read-only transaction (no row content is printed: table names and digests only).
"""
import argparse
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import teka_db_recovery as broker  # noqa: E402

CREATE = re.compile(r'^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?"?([a-z_][a-z0-9_]*)"?\."?([a-z_][a-z0-9_]*)"?', re.I | re.M)
SCHEMA = re.compile(r'^\s*CREATE\s+SCHEMA\s+(?:IF\s+NOT\s+EXISTS\s+)?"?([a-z_][a-z0-9_]*)"?', re.I | re.M)
DROP = re.compile(r'^\s*(?:DROP|ALTER)\s+TABLE\s+(?:IF\s+EXISTS\s+)?"?([a-z_][a-z0-9_]*)"?\."?([a-z_][a-z0-9_]*)"?\s+(?:RENAME\s+TO|;|CASCADE)', re.I | re.M)
TOC_LINE = re.compile(r"^\d+;\s*\d+\s+\d+\s+TABLE DATA\s+([a-z_][a-z0-9_]*)\s+([a-z_][a-z0-9_]*)\s")
FIRST_V2 = 24


def migration_tables(repo):
    mig = os.path.join(repo, "src", "server", "db", "migrations")
    tables, schemas, dropped = set(), set(), set()
    for name in sorted(os.listdir(mig)):
        m = re.match(r"^(\d{4})_.*\.sql$", name)
        if not m or int(m.group(1)) < FIRST_V2:
            continue
        sql = open(os.path.join(mig, name), encoding="utf-8").read()
        tables |= {"%s.%s" % (s.lower(), t.lower()) for s, t in CREATE.findall(sql)}
        schemas |= {s.lower() for s in SCHEMA.findall(sql)}
        dropped |= {"%s.%s" % (s.lower(), t.lower()) for s, t in DROP.findall(sql)}
    return tables, schemas, dropped


def toc_tables(path):
    out = []
    for line in open(path, encoding="utf-8"):
        m = TOC_LINE.match(line.strip())
        if m:
            out.append("%s.%s" % (m.group(1), m.group(2)))
    return out


DB_SQL = r"""\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
\pset pager off
SET default_transaction_read_only = on;
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '2s';
SELECT 'T ' || n.nspname || '.' || c.relname FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
 WHERE c.relkind IN ('r', 'p') AND n.nspname IN ('teka_superadmin', 'teka_v2', 'teka_v2_pilot', 'teka_v2_release') ORDER BY 1;
SELECT (pg_catalog.to_regclass('drizzle.__drizzle_migrations') IS NOT NULL) AS has_journal \gset
\if :has_journal
SELECT 'J ' || m.hash FROM drizzle.__drizzle_migrations m ORDER BY m.id;
\endif
SELECT (pg_catalog.to_regclass('teka_v2_release.edition_approval') IS NOT NULL) AS has_approval \gset
\if :has_approval
SELECT DISTINCT 'M ' || a.media_manifest_sha256 FROM teka_v2_release.edition_approval a ORDER BY 1;
\endif
COMMIT;
"""
HEX64 = re.compile(r"^[0-9a-f]{64}$")


def db_read(dbname):
    r = subprocess.run(["psql", "-X", "-q", "-w", "-d", dbname], input=DB_SQL, capture_output=True, text=True, timeout=120,
                       env=dict(os.environ, PGAPPNAME="teka-v2-backup-coverage", PGOPTIONS="-c default_transaction_read_only=on"))
    if r.returncode != 0:
        raise RuntimeError("db_read_failed")  # stderr may name the connection: never printed
    tables, media, applied = [], [], []
    for line in r.stdout.splitlines():
        if line.startswith("J "):
            if not HEX64.match(line[2:].strip()):
                raise RuntimeError("db_journal_hash_shape")
            applied.append(line[2:].strip())
            continue
        if line.startswith("T "):
            tables.append(line[2:].strip())
        elif line.startswith("M "):
            if not HEX64.match(line[2:].strip()):
                raise RuntimeError("db_media_digest_shape")
            media.append(line[2:].strip())
    return tables, media, applied


def media_gaps(required, snapshot_path):
    with open(snapshot_path, encoding="utf-8") as fh:
        snap = json.load(fh)
    if not isinstance(snap, dict) or not isinstance(snap.get("manifestDirs"), list) or not all(isinstance(d, dict) for d in snap["manifestDirs"]):
        raise ValueError("media_snapshot_shape")
    dirs = {d.get("digest") for d in snap["manifestDirs"]}
    gaps = {"required_media_not_in_snapshot": sorted(set(required) - dirs),
            "required_media_not_pinned_by_snapshot": sorted(set(required) - set(snap.get("requiredDigests") or []))}
    info = {"mediaSnapshot": os.path.basename(snapshot_path), "mediaSnapshotDirs": len(dirs), "requiredMedia": len(set(required)),
            "mediaSnapshotEncryption": snap.get("encryption"), "mediaSnapshotHasDbDump": bool(snap.get("db"))}
    return gaps, info


def check(repo, toc=None, db=None, media_snapshot=None, required_media=None, emit=None):
    classified = set(broker.V2_KEPT_TABLES) | set(broker.V2_TOGGLE_TABLES)
    since = getattr(broker, "V2_TABLE_SINCE", {})
    tree = broker.migration_chain(os.path.join(repo, "src", "server", "db", "migrations"))
    tree_tags = {c[0] for c in tree}  # migration_chain: (tag, sha256, when, bytes)
    # a table classified ahead of its migration is expected only where that migration is present (tree) / applied (db)
    not_in_tree = {t for t, tag in since.items() if tag not in tree_tags}
    created, schemas, dropped = migration_tables(repo)
    v2_created = {t for t in created if t.split(".", 1)[0] in broker.V2_SCHEMAS or t.split(".", 1)[0] in schemas}
    gaps = {
        "created_not_classified": sorted(v2_created - classified - dropped),
        "classified_not_created": sorted(classified - v2_created - not_in_tree),
        "schema_not_in_broker": sorted(schemas - set(broker.V2_SCHEMAS)),
        "dropped_or_renamed_v2_tables": sorted(dropped & v2_created),
    }
    res = {"schema": "teka-v2-backup-coverage/1", "v2Schemas": sorted(broker.V2_SCHEMAS), "migrationTables": len(v2_created),
           "classified": len(classified), "classifiedAheadOfTree": sorted(not_in_tree)}
    if toc:
        listed = toc_tables(toc)
        v2_listed = [t for t in listed if t.split(".", 1)[0] in broker.V2_SCHEMAS]
        gaps["classified_without_table_data"] = sorted(classified - set(v2_listed) - not_in_tree)
        gaps["table_data_not_classified"] = sorted(set(v2_listed) - classified)
        gaps["table_data_duplicated"] = sorted({t for t in v2_listed if v2_listed.count(t) > 1})
        res["tocTableData"] = len(listed)
        res["tocV2TableData"] = len(v2_listed)
    required = list(required_media or [])
    if db:
        live, media, applied = db_read(db)
        v2_live = set(live)
        hash_tag = {c[1]: c[0] for c in tree}
        applied_tags = {hash_tag.get(h) for h in applied}
        not_applied = {t for t, tag in since.items() if tag not in applied_tags}
        gaps["db_table_not_classified"] = sorted(v2_live - classified)
        gaps["db_classified_table_missing"] = sorted(classified - v2_live - not_applied)
        res["dbClassifiedNotYetApplied"] = sorted(not_applied)
        res["dbV2Tables"] = len(v2_live)
        res["dbApprovedMediaManifests"] = len(media)
        required += media
        if emit:
            fd = os.open(emit, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "w") as fh:
                fh.write("".join(m + "\n" for m in sorted(set(media))))
    if media_snapshot:
        mg, info = media_gaps(required, media_snapshot)
        gaps.update(mg)
        res.update(info)
    res["gaps"] = {k: v for k, v in gaps.items() if v}
    res["covered"] = not res["gaps"]
    return res


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=os.path.abspath(os.path.join(HERE, "..", "..", "..")))
    ap.add_argument("--toc")
    ap.add_argument("--db")
    ap.add_argument("--media-snapshot")
    ap.add_argument("--required-media")
    ap.add_argument("--emit-required-media")
    a = ap.parse_args(argv)
    for opt, val in (("toc", a.toc), ("media_snapshot", a.media_snapshot), ("required_media", a.required_media)):
        if val and not os.path.isfile(val):
            print(json.dumps({"error": "%s_not_found" % opt}))
            return 2
    if a.media_snapshot and not (a.db or a.required_media):
        print(json.dumps({"error": "media_snapshot_needs_db_or_required_media"}))
        return 2
    if a.emit_required_media and not a.db:
        print(json.dumps({"error": "emit_requires_db"}))
        return 2
    required = None
    if a.required_media:
        with open(a.required_media, encoding="utf-8") as fh:
            required = [l.strip() for l in fh if l.strip()]
        if not all(HEX64.match(x) for x in required):
            print(json.dumps({"error": "required_media_invalid"}))
            return 2
    try:
        res = check(a.repo, a.toc, a.db, a.media_snapshot, required, a.emit_required_media)
    except (RuntimeError, subprocess.TimeoutExpired, OSError, ValueError) as e:
        print(json.dumps({"error": str(e) if isinstance(e, RuntimeError) else type(e).__name__}))
        return 2
    print(json.dumps(res, sort_keys=True))
    return 0 if res["covered"] else 1


if __name__ == "__main__":
    sys.exit(main())
