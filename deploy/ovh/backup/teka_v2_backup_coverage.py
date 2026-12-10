#!/usr/bin/env python3
"""Teka Edu Phase 08.3: V2 schema backup coverage check (READ-ONLY, local; prepared for the owner-authorized session).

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

    python3 -I teka_v2_backup_coverage.py [--repo DIR] [--toc pg_restore-l.txt]

Prints one JSON line; exit 0 covered | 1 a gap (listed) | 2 usage. It reads files only: no database, no network.
"""
import argparse
import json
import os
import re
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


def check(repo, toc=None):
    classified = set(broker.V2_KEPT_TABLES) | set(broker.V2_TOGGLE_TABLES)
    created, schemas, dropped = migration_tables(repo)
    v2_created = {t for t in created if t.split(".", 1)[0] in broker.V2_SCHEMAS or t.split(".", 1)[0] in schemas}
    gaps = {
        "created_not_classified": sorted(v2_created - classified - dropped),
        "classified_not_created": sorted(classified - v2_created),
        "schema_not_in_broker": sorted(schemas - set(broker.V2_SCHEMAS)),
        "dropped_or_renamed_v2_tables": sorted(dropped & v2_created),
    }
    res = {"schema": "teka-v2-backup-coverage/1", "v2Schemas": sorted(broker.V2_SCHEMAS), "migrationTables": len(v2_created),
           "classified": len(classified)}
    if toc:
        listed = toc_tables(toc)
        v2_listed = [t for t in listed if t.split(".", 1)[0] in broker.V2_SCHEMAS]
        gaps["classified_without_table_data"] = sorted(classified - set(v2_listed))
        gaps["table_data_not_classified"] = sorted(set(v2_listed) - classified)
        gaps["table_data_duplicated"] = sorted({t for t in v2_listed if v2_listed.count(t) > 1})
        res["tocTableData"] = len(listed)
        res["tocV2TableData"] = len(v2_listed)
    res["gaps"] = {k: v for k, v in gaps.items() if v}
    res["covered"] = not res["gaps"]
    return res


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=os.path.abspath(os.path.join(HERE, "..", "..", "..")))
    ap.add_argument("--toc")
    a = ap.parse_args(argv)
    if a.toc and not os.path.isfile(a.toc):
        print(json.dumps({"error": "toc_not_found"}))
        return 2
    res = check(a.repo, a.toc)
    print(json.dumps(res, sort_keys=True))
    return 0 if res["covered"] else 1


if __name__ == "__main__":
    sys.exit(main())
