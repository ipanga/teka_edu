#!/usr/bin/env python3
"""TEKA V2 Phase 05: backup / restore rehearsal on the isolated FICTIONAL runtime only.

Usage: python3 -I docs/v2-phase05/recovery.py guard
       python3 -I docs/v2-phase05/recovery.py rehearse --supervisor-token <token printed by guard>
See recovery.md. `guard` opens no database connection. `rehearse` only reads the source database,
creates ONE new database and ONE new output directory, and never drops, cleans or overwrites anything.
Row values are never printed: only counts, digests, durations and fixed codes.
"""

import argparse
import datetime
import hashlib
import json
import os
import re
import stat
import subprocess
import sys
import tarfile
import time
from urllib.parse import unquote, urlsplit

sys.dont_write_bytecode = True

POINTER = "/private/tmp/teka-v2-phase05-active"
SCRATCH_RE = re.compile(r"/private/tmp/teka-v2-phase05[.A-Za-z0-9_-]*(/[A-Za-z0-9._-]+)*")
HOST, PORT = "127.0.0.1", 45530
SOURCE_DB = "teka_test_phase05_readiness"
TARGET_PREFIX = "teka_test_p05_restore_"
MEDIA_VAR = "TEKA_V2_PILOT_MEDIA_ROOT"
MEDIA_NAME_RE = re.compile(r"([0-9a-f]{64})\.(png|webp|mp3|ogg|wav)")
EXT = {"image/webp": "webp", "image/png": "png", "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/wav": "wav"}


class Refusal(Exception):
    """Fixed codes only: safe to print."""


def require(condition, code):
    if not condition:
        raise Refusal(code)


def sha_bytes(data):
    return hashlib.sha256(data).hexdigest()


def sha_file(path):
    digest = hashlib.sha256()
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as handle:
        require(stat.S_ISREG(os.fstat(handle.fileno()).st_mode), "file:not_regular")
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


# ---------------------------------------------------------------- guard (no database)

def discover_scratch(pointer=POINTER):
    require(os.path.lexists(pointer), "pointer:absent")
    require(os.lstat(pointer).st_uid == os.getuid(), "pointer:foreign_owner")
    if os.path.isdir(pointer):
        scratch = os.path.realpath(pointer)
    else:
        with open(pointer, "rb") as handle:
            text = handle.read(1024).decode("utf-8").strip()
        require(text.startswith("/") and "\n" not in text, "pointer:not_one_absolute_path")
        if os.path.basename(text) == "runtime-env.sh":
            text = os.path.dirname(text)
        scratch = os.path.realpath(text)
    require(SCRATCH_RE.fullmatch(scratch) and os.path.isdir(scratch), "scratch:not_a_phase05_directory")
    require(os.stat(scratch).st_uid == os.getuid(), "scratch:foreign_owner")
    return scratch


def read_runtime_env(scratch):
    """Sources runtime-env.sh in an otherwise empty environment; returns (file sha256, variables)."""
    path = os.path.join(scratch, "runtime-env.sh")
    info = os.lstat(path)
    require(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and not info.st_mode & 0o022,
            "runtime_env:unsafe_file")
    digest = sha_file(path)
    result = subprocess.run(
        ["/bin/bash", "--noprofile", "--norc", "-c", 'set -a; . "$1" >/dev/null 2>&1 || exit 3; /usr/bin/env -0', "_", path],
        env={"PATH": "/usr/bin:/bin", "HOME": scratch}, cwd=scratch, capture_output=True, timeout=30)
    require(result.returncode == 0, "runtime_env:source_failed")
    pairs = (item.split("=", 1) for item in result.stdout.decode("utf-8").split("\0") if "=" in item)
    return digest, {k: v for k, v in pairs}


def parse_pg_url(value, code):
    url = urlsplit(value)
    require(url.scheme in ("postgres", "postgresql") and not url.query and not url.fragment, f"{code}:url_shape")
    require(url.hostname == HOST and url.port == PORT, f"{code}:not_{HOST}:{PORT}")
    require(url.username and re.fullmatch(r"/[a-z0-9_]+", url.path), f"{code}:user_or_database")
    return {"user": unquote(url.username), "password": unquote(url.password or ""), "database": url.path[1:]}


def guard(admin_var="DATABASE_ADMIN_URL", pointer=POINTER):
    scratch = discover_scratch(pointer)
    env_sha, env = read_runtime_env(scratch)
    require(env.get("TEKA_ENV") in ("test", "ci"), "env:TEKA_ENV_not_test_or_ci")
    urls = {k: v for k, v in env.items() if v.startswith(("postgres://", "postgresql://"))}
    parsed = {k: parse_pg_url(v, f"env:{k}") for k, v in urls.items()}
    for name, url in parsed.items():
        require(url["database"] in ("postgres", SOURCE_DB), f"env:{name}:unexpected_database")
    require(admin_var in parsed, f"env:{admin_var}_missing (postgres URL variables: {','.join(sorted(parsed)) or 'none'})")
    require("DATABASE_URL" in parsed and parsed["DATABASE_URL"]["database"] == SOURCE_DB, "env:DATABASE_URL_not_source")
    media = env.get(MEDIA_VAR, "")
    require(media and os.path.realpath(media) == media and media.startswith(scratch + os.sep) and os.path.isdir(media),
            "env:media_root_not_resolved_inside_scratch")
    token = sha_bytes(f"{scratch}\0{env_sha}\0{sha_file(os.path.abspath(__file__))}".encode())[:24]
    return {"scratch": scratch, "env": env, "admin": parsed[admin_var], "media": media, "token": token,
            "variables": sorted(k for k in env if k.startswith(("TEKA_", "DATABASE_", "PG")))}


# ---------------------------------------------------------------- PostgreSQL helpers

class Pg:
    def __init__(self, admin, bin_dir, log):
        self.admin, self.bin, self.log = admin, bin_dir, log

    def env(self, database):
        return {"PATH": "/usr/bin:/bin", "PGHOST": HOST, "PGPORT": str(PORT), "PGUSER": self.admin["user"],
                "PGPASSWORD": self.admin["password"], "PGDATABASE": database, "PGCONNECT_TIMEOUT": "10",
                "PGOPTIONS": "-c TimeZone=UTC -c DateStyle=ISO -c extra_float_digits=3 -c bytea_output=hex"}

    def run(self, tool, args, database, step, stdin=None, ok=True):
        result = subprocess.run([os.path.join(self.bin, tool), *args], env=self.env(database),
                                input=stdin, capture_output=True, timeout=900)
        if result.returncode != 0:
            # Server messages may quote row values: private log only.
            with open(self.log, "ab") as handle:
                handle.write(f"--- {step}\n".encode() + result.stderr)
            if ok:
                raise Refusal(f"{step}:failed (see private log)")
        return result

    def sql(self, database, text, step, ok=True):
        return self.run("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-f", "-"],
                        database, step, text.encode(), ok)

    def value(self, database, text, step):
        return self.sql(database, text, step).stdout.decode().strip()

    def json(self, database, query, step):
        return json.loads(self.value(database, f"select coalesce(json_agg(q), '[]') from ({query}) q;", step))


def quote(identifier):
    return '"' + identifier.replace('"', '""') + '"'


USER_SCHEMAS = "n.nspname not in ('pg_catalog','information_schema') and n.nspname not like 'pg\\_%'"


def data_digests(pg, database):
    """{relation: [rows, sha256 of the sorted per-row sha256]} for every user table and sequence."""
    out = {}
    relations = pg.json(database, "select n.nspname s, c.relname r, c.relkind k from pg_class c join pg_namespace n "
                        f"on n.oid=c.relnamespace where c.relkind in ('r','S') and {USER_SCHEMAS} order by 1,2",
                        "digest:list")
    require(any(x["s"] == "teka_v2_pilot" for x in relations), "digest:pilot_schema_absent")
    for item in relations:
        name = f"{quote(item['s'])}.{quote(item['r'])}"
        if item["k"] == "S":
            query = f"select last_value::text || '|' || is_called::text from {name};"
            out[f"seq:{item['s']}.{item['r']}"] = [1, sha_bytes(pg.value(database, query, "digest:sequence").encode())]
            continue
        query = ("set row_security = off; select count(*)::text || '|' || encode(sha256(convert_to("
                 "coalesce(string_agg(h, '' order by h), ''), 'UTF8')), 'hex') from (select encode(sha256("
                 f"convert_to(t::text, 'UTF8')), 'hex') h from only {name} t) x;")
        count, digest = pg.value(database, query, "digest:table").split("|")
        out[f"{item['s']}.{item['r']}"] = [int(count), digest]
    return out


def schema_digest(pg, database):
    text = pg.run("pg_dump", ["--schema-only"], database, "schema_digest").stdout.decode()
    # \restrict lines carry a random key per run; comment lines are not schema.
    kept = [l for l in text.splitlines() if l and not l.startswith(("--", "\\restrict", "\\unrestrict"))]
    return sha_bytes("\n".join(kept).encode())


def database_acl(pg, name):
    return pg.value("postgres", "select coalesce((select string_agg(a::text, ',' order by a::text) from unnest(datacl) a), '')"
                    f" || '|' || pg_get_userbyid(datdba) from pg_database where datname = '{name}';", "acl")


def orphan_check(pg, database):
    """Every foreign key re-checked by anti-join (MATCH SIMPLE), plus unvalidated constraints."""
    keys = pg.json(database, """
      select c.conrelid::regclass::text child, c.confrelid::regclass::text parent, c.convalidated valid,
             (select json_agg(a.attname order by k.i) from unnest(c.conkey) with ordinality k(n,i)
                join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.n) cc,
             (select json_agg(a.attname order by k.i) from unnest(c.confkey) with ordinality k(n,i)
                join pg_attribute a on a.attrelid=c.confrelid and a.attnum=k.n) pc
        from pg_constraint c where c.contype='f' and c.conparentid=0""", "orphans:list")
    orphans, invalid = 0, 0
    for key in keys:
        present = " and ".join(f"c.{quote(a)} is not null" for a in key["cc"])
        match = " and ".join(f"p.{quote(b)} = c.{quote(a)}" for a, b in zip(key["cc"], key["pc"]))
        # regclass::text is already a quoted identifier.
        orphans += int(pg.value(database, f"set row_security = off; select count(*) from {key['child']} c where {present} "
                                          f"and not exists (select 1 from {key['parent']} p where {match});", "orphans:check"))
        invalid += 0 if key["valid"] else 1
    return {"foreignKeys": len(keys), "orphanRows": orphans, "unvalidated": invalid}


# ---------------------------------------------------------------- media

def media_inventory(root):
    """{name: sha256} of a flat media root; digest-named files must hash to their name."""
    out = {}
    for name in sorted(os.listdir(root)):
        path = os.path.join(root, name)
        require(stat.S_ISREG(os.lstat(path).st_mode), "media:non_regular_entry")
        out[name] = sha_file(path)
        match = MEDIA_NAME_RE.fullmatch(name)
        require(match is None or match.group(1) == out[name], "media:digest_name_mismatch")
    require("manifest.json" in out, "media:manifest_absent")
    return out


def load_manifest(root):
    with open(os.path.join(root, "manifest.json"), "rb") as handle:
        return json.load(handle)


def verify_manifest(root):
    assets = load_manifest(root)["assets"]
    refs = {}
    for entry in assets:
        path = os.path.join(root, f"{entry['sha256']}.{EXT[entry['mime']]}")
        require(os.path.isfile(path) and not os.path.islink(path), "media:manifest_file_missing")
        require(os.path.getsize(path) == entry["bytes"] and sha_file(path) == entry["sha256"], "media:manifest_file_differs")
        key = (entry["mediaId"], entry["version"])
        require(key not in refs, "media:duplicate_ref")
        refs[key] = entry["sha256"]
    return refs


def archive_media(source, out_dir):
    before = media_inventory(source)
    archive = os.path.join(out_dir, "media.tar")
    started = time.monotonic()
    with open(archive, "xb") as raw, tarfile.open(fileobj=raw, mode="w") as tar:
        for name in before:
            tar.add(os.path.join(source, name), arcname=name, recursive=False)
    packed = time.monotonic()
    restored = os.path.join(out_dir, "media-restored")
    os.mkdir(restored, 0o700)
    with tarfile.open(archive, mode="r") as tar:
        for member in tar.getmembers():
            require(member.isfile() and member.name in before, "media:unexpected_archive_member")
            with open(os.path.join(restored, member.name), "xb") as target:
                source_handle = tar.extractfile(member)
                for block in iter(lambda: source_handle.read(1 << 20), b""):
                    target.write(block)
    finished = time.monotonic()
    require(media_inventory(restored) == before, "media:restored_hashes_differ")
    require(media_inventory(source) == before, "media:source_changed_during_rehearsal")
    refs = verify_manifest(restored)
    return refs, {"files": len(before), "manifestEntries": len(refs), "manifestSha256": before["manifest.json"],
                  "archiveBytes": os.path.getsize(archive), "archiveSha256": sha_file(archive),
                  "archiveSeconds": round(packed - started, 3), "extractSeconds": round(finished - packed, 3)}


def pin_check(pg, database, refs):
    """Every media ref pinned by any lesson edition resolves, exactly, in the restored manifest."""
    pins = pg.json(database, """
      select distinct (v.id is not null) visible, p->>'mediaId' m, (p->>'version')::int v, p->>'sha256' h
        from teka_v2_pilot.lesson_edition e
        left join teka_v2_pilot.visible_edition vv on vv.edition_id = e.id
        left join lateral (select vv.edition_id id) v on true,
             lateral jsonb_path_query(e.content, 'strict $.** ? (exists (@.mediaId))') p""", "pins")
    bad = [p for p in pins if refs.get((p["m"], p["v"])) != p["h"]]
    result = {"pinnedRefs": len(pins), "visiblePinnedRefs": sum(1 for p in pins if p["visible"]), "unresolved": len(bad)}
    require(result["visiblePinnedRefs"] > 0, "pins:none_found_check_is_vacuous")
    require(not bad, f"pins:unresolved:{len(bad)}")
    return result


# ---------------------------------------------------------------- authorization, history, interruption

# The real request context (src/server/db/context.ts): three transaction-local settings, then
# public.teka_ctx_user() re-validates the auth_session row (migration 0008). Ids are never printed.
CANDIDATES = """
  select s.id::text sid, s.user_id::text uid,
         (select count(*) from teka_v2_pilot.lesson_attempt a where a.household_id not in
            (select m.household_id from public.household_membership m
              where m.user_id = s.user_id and m.status = 'active')) foreign_rows
    from public.auth_session s
   where s.expires_at > now() and exists (select 1 from public.household_membership m
           join teka_v2_pilot.lesson_attempt a on a.household_id = m.household_id
          where m.user_id = s.user_id and m.status = 'active')
   order by 3 desc, s.expires_at desc, s.id limit 50"""


def context_check(pg, database):
    """Reads as teka_app with an existing fixture session. Never creates, extends or edits a session."""
    candidates = pg.json(database, CANDIDATES, "authorization:sessions")
    result = {"candidateSessions": len(candidates), "usableSession": False, "ownRowsVisible": 0,
              "otherHouseholdRowsExisting": 0, "otherHouseholdRowsVisible": 0,
              "ownAccess": "NOT_PROVEN_no_usable_unexpired_session",
              "otherHouseholdIsolation": "NOT_PROVEN_no_usable_unexpired_session"}
    for item in candidates:
        sid, uid = item["sid"], item["uid"]
        require(all(re.fullmatch(r"[0-9a-f-]{36}", v) for v in (sid, uid)), "authorization:id_shape")
        households = pg.value(database, "select coalesce(string_agg(m.household_id::text, ','), '') from public.household_membership m "
                              f"where m.user_id = '{uid}' and m.status = 'active';", "authorization:households")
        member = f"a.household_id = any (string_to_array('{households}', ',')::uuid[])"
        probe = "\n".join((
            "begin;",
            "set local role teka_app;",
            f"select set_config('teka.session_id', '{sid}', true), set_config('teka.user_id', '{uid}', true),",
            "       set_config('teka.ctx_xact', pg_current_xact_id()::text, true) \\g /dev/null",
            f"select coalesce(public.teka_ctx_user() = '{uid}'::uuid, false)::text",
            f"       || '|' || count(*) filter (where {member}) || '|' || count(*) filter (where not ({member}))",
            "  from teka_v2_pilot.lesson_attempt a;",
            "rollback;",
        ))
        usable, own, other = pg.value(database, probe, "authorization:context").split("|")
        if usable != "true":
            continue
        require(int(other) == 0, "authorization:other_household_rows_visible")
        result.update(usableSession=True, ownRowsVisible=int(own), otherHouseholdRowsExisting=item["foreign_rows"])
        # Zero visible rows proves nothing unless such rows exist and this session can read its own.
        if not int(own):
            result["ownAccess"] = result["otherHouseholdIsolation"] = "NOT_PROVEN_no_own_rows_visible"
            continue
        result["ownAccess"] = "PROVEN"
        result["otherHouseholdIsolation"] = ("PROVEN" if item["foreign_rows"]
                                             else "NOT_PROVEN_no_other_household_attempts")
        break
    return result


def runtime_checks(pg, database):
    context = context_check(pg, database)
    attempts = int(pg.value(database, "select count(*) from teka_v2_pilot.lesson_attempt;", "authorization:total"))
    anonymous = pg.value(database, "begin; set local role teka_app; select (select count(*) from teka_v2_pilot.lesson_attempt)"
                         " + (select count(*) from teka_v2_pilot.attempt_event); rollback;", "authorization:anonymous")
    gaps = pg.value(database, "set row_security = off; select count(*) from teka_v2_pilot.lesson_attempt a where a.revision <> "
                    "(select count(*) from teka_v2_pilot.attempt_event e where e.attempt_id = a.id and e.revision between 1 and a.revision);",
                    "history:gaps")
    events = int(pg.value(database, "select count(*) from teka_v2_pilot.attempt_event;", "history:count"))
    mutation = pg.sql(database, "begin; update teka_v2_pilot.attempt_event set revision = revision; rollback;",
                      "history:mutation_expected_to_fail", ok=False)
    result = {
        "purposeClass": pg.value(database, "select public.teka_database_purpose_class();", "purpose"),
        "appRowsWithoutContext": int(anonymous),
        "attempts": attempts,
        "anonymousCheck": "PROVEN" if attempts else "NOT_PROVEN_no_attempts",
        "requestContext": context,
        "attemptsWithHistoryGaps": int(gaps),
        "historyEvents": events,
        "historyUpdateRefused": bool(events and mutation.returncode != 0 and b"immutable" in mutation.stderr),
    }
    require(result["appRowsWithoutContext"] == 0, "authorization:rows_visible_without_context")
    require(result["attemptsWithHistoryGaps"] == 0, "history:gaps")
    require(not events or result["historyUpdateRefused"], "history:update_not_refused")
    return result


# Migration 0025: a withdrawal is an edition_event insert; its two triggers validate it and remove the pointer.
EVENT_COLUMNS = {"edition_id", "seq", "kind", "content_sha256", "supersedes_edition_id", "resume_policy",
                 "reason", "actor_user_id", "actor_role"}
EVENT_CHECKS = {"edition_event_kind_check", "edition_event_resume_policy_check", "edition_event_reason_check",
                "edition_event_actor_role_check", "edition_event_shape"}
EVENT_TRIGGERS = {"edition_event_guard", "edition_event_after"}
REASON = "phase05 interrupted rehearsal"


def withdrawal_preflight(pg, database):
    table = "'teka_v2_pilot.edition_event'::regclass"
    for wanted, query, code in (
            (EVENT_COLUMNS, f"select attname n from pg_attribute where attrelid = {table} and attnum > 0 and not attisdropped",
             "interrupt:columns_missing"),
            (EVENT_CHECKS, f"select conname n from pg_constraint where conrelid = {table} and contype = 'c' and convalidated",
             "interrupt:check_constraints_missing"),
            (EVENT_TRIGGERS, f"select tgname n from pg_trigger where tgrelid = {table} and tgenabled in ('O','A')",
             "interrupt:triggers_missing")):
        require(wanted <= {x["n"] for x in pg.json(database, query, "interrupt:catalog")}, code)
    require(int(pg.value(database, "select count(*) from teka_v2_pilot.visible_edition;", "interrupt:visible")) > 0,
            "interrupt:no_visible_edition")
    require(pg.value(database, f"select count(*) from teka_v2_pilot.edition_event where reason = '{REASON}';",
                     "interrupt:prior") == "0", "interrupt:marker_already_present")


def interrupted_withdrawal(pg, database):
    """RESTORE TARGET ONLY: a withdrawal whose connection dies before COMMIT leaves pointer and audit as they were."""
    require(database.startswith(TARGET_PREFIX), "interrupt:not_a_restore_target")
    withdrawal_preflight(pg, database)
    state = ("select coalesce((select string_agg(e::text, ';' order by e::text) from teka_v2_pilot.edition_event e), '') || '#' || "
             "coalesce((select string_agg(v::text, ';' order by v::text) from teka_v2_pilot.visible_edition v), '');")
    before = pg.value(database, state, "interrupt:before")
    result = pg.sql(database, f"""
      begin;
      create temp table p05_pick on commit drop as
        select e.id, e.content_sha256, e.created_by_user_id from teka_v2_pilot.visible_edition v
          join teka_v2_pilot.lesson_edition e on e.id = v.edition_id order by e.id limit 1;
      insert into teka_v2_pilot.edition_event (edition_id, kind, content_sha256, resume_policy, reason, actor_user_id, actor_role)
      select id, 'withdrawn', content_sha256, 'resume_allowed', '{REASON}', created_by_user_id, 'editorial_owner' from p05_pick;
      select 'moved=' || (
        (select count(*) from p05_pick) = 1
        and (select count(*) from teka_v2_pilot.edition_event e join p05_pick p on p.id = e.edition_id
              where e.kind = 'withdrawn' and e.reason = '{REASON}') = 1
        and not exists (select 1 from teka_v2_pilot.visible_edition v join p05_pick p on p.id = v.edition_id));
      select pg_terminate_backend(pg_backend_pid());
      commit;
    """, "interrupt:expected_to_fail", ok=False)
    require(result.returncode != 0 and b"moved=true" in result.stdout and b"terminating connection" in result.stderr,
            "interrupt:not_exercised (see private log)")
    require(pg.value(database, state, "interrupt:after") == before, "interrupt:pointer_or_audit_changed")
    return {"pointerRemovedAndEventAppendedInTransaction": True, "withdrawalKilledBeforeCommit": True,
            "pointerAndAuditUnchanged": True}


# ---------------------------------------------------------------- rehearsal

def rehearse(context, bin_dir):
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dt%H%M%S")
    target = TARGET_PREFIX + stamp
    out_dir = os.path.join(context["scratch"], f"recovery-{stamp}")
    os.umask(0o077)
    os.mkdir(out_dir, 0o700)  # fails if present
    pg = Pg(context["admin"], bin_dir, os.path.join(out_dir, "private-errors.log"))
    report = {"result": "failed", "source": SOURCE_DB, "target": target, "outDir": out_dir, "step": "preflight"}
    try:
        identity = pg.value(SOURCE_DB, "select current_database() || '|' || current_setting('server_version_num') || '|' || "
                            "(select (rolsuper)::text from pg_roles where rolname = current_user);", "preflight")
        database, version, superuser = identity.split("|")
        require(database == SOURCE_DB and superuser == "true", "preflight:identity_or_not_superuser")
        client = pg.run("pg_dump", ["--version"], SOURCE_DB, "preflight").stdout.decode()
        major = int(re.search(r"\) (\d+)", client).group(1))
        require(major >= int(version) // 10000, "preflight:pg_dump_older_than_server")
        report["serverVersionNum"], report["pgDumpMajor"] = int(version), major
        require(pg.value("postgres", f"select count(*) from pg_database where datname = '{target}';", "preflight") == "0",
                "target:already_exists")

        report["step"] = "source_digests"
        before = data_digests(pg, SOURCE_DB)
        source_schema = schema_digest(pg, SOURCE_DB)

        report["step"] = "dump"
        dump = os.path.join(out_dir, "source.dump")
        started = time.monotonic()
        pg.run("pg_dump", ["--format=custom", f"--file={dump}"], SOURCE_DB, "dump")
        report["dumpSeconds"] = round(time.monotonic() - started, 3)
        report["dumpBytes"], report["dumpSha256"] = os.path.getsize(dump), sha_file(dump)

        report["step"] = "create_target"
        pg.sql("postgres", f"create database {target} owner teka_migrator encoding 'UTF8' template template0;", "create_target")
        pg.sql("postgres", f"revoke all on database {target} from public; grant connect, temporary on database {target} "
                           f"to teka_migrator; grant connect on database {target} to teka_app;", "grants")

        report["step"] = "restore"
        started = time.monotonic()
        pg.run("pg_restore", ["--exit-on-error", "--single-transaction", f"--dbname={target}", dump], target, "restore")
        report["restoreSeconds"] = round(time.monotonic() - started, 3)

        report["step"] = "compare"
        restored = data_digests(pg, target)
        after = data_digests(pg, SOURCE_DB)
        report["sourceChangedRelations"] = sorted(k for k in set(before) | set(after) if before.get(k) != after.get(k))
        report["otherSourceConnections"] = int(pg.value("postgres", "select count(*) from pg_stat_activity where datname = "
                                                        f"'{SOURCE_DB}' and pid <> pg_backend_pid();", "compare:connections"))
        require(not report["sourceChangedRelations"], "compare:source_changed_during_rehearsal")
        differing = sorted(k for k in set(before) | set(restored) if before.get(k) != restored.get(k))
        report["relations"] = before
        report["differingRelations"] = differing
        require(not differing, f"compare:differing_relations:{len(differing)}")
        require(schema_digest(pg, target) == source_schema, "compare:schema_differs")
        report["schemaSha256"] = source_schema
        require(database_acl(pg, target) == database_acl(pg, SOURCE_DB), "compare:database_acl_or_owner_differs")
        settings = "select count(*) from pg_db_role_setting s join pg_database d on d.oid = s.setdatabase where d.datname = '%s';"
        require(pg.value("postgres", settings % SOURCE_DB, "settings") == "0", "compare:source_has_database_settings_not_dumped")

        report["step"] = "media"
        refs, report["media"] = archive_media(context["media"], out_dir)
        report["step"] = "integrity"
        report["foreignKeys"] = orphan_check(pg, target)
        require(report["foreignKeys"]["orphanRows"] == 0 and report["foreignKeys"]["unvalidated"] == 0, "integrity:orphans")
        report["pins"] = pin_check(pg, target, refs)
        report["step"] = "runtime"
        # The source is never mutation-probed.
        report["restoredRuntime"] = runtime_checks(pg, target)
        report["step"] = "interrupt"
        report["interruptedWithdrawal"] = interrupted_withdrawal(pg, target)
        require(data_digests(pg, SOURCE_DB) == before, "final:source_changed")
        report["result"], report["step"] = "passed", "done"
    except Refusal as refusal:
        report["refusal"] = str(refusal)
    finally:
        with open(os.path.join(out_dir, "report.json"), "x") as handle:
            json.dump(report, handle, indent=2, sort_keys=True)
    summary = {k: v for k, v in report.items() if k != "relations"}
    summary["relationCount"] = len(report.get("relations", {}))
    summary["totalRows"] = sum(v[0] for k, v in report.get("relations", {}).items() if not k.startswith("seq:"))
    print(json.dumps(summary, indent=2, sort_keys=True))
    return 0 if report["result"] == "passed" else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("guard", "rehearse"))
    parser.add_argument("--supervisor-token")
    parser.add_argument("--admin-url-var", default="DATABASE_ADMIN_URL")
    parser.add_argument("--pg-bin", default="/opt/homebrew/bin")
    args = parser.parse_args()
    try:
        context = guard(args.admin_url_var)
        if args.command == "guard":
            print(json.dumps({"scratch": context["scratch"], "source": SOURCE_DB, "server": f"{HOST}:{PORT}",
                              "media": context["media"], "variableNames": context["variables"],
                              "token": context["token"], "databaseConnections": 0}, indent=2))
            return 0
        require(args.supervisor_token == context["token"], "supervisor_token:absent_or_stale")
        return rehearse(context, args.pg_bin)
    except Refusal as refusal:
        print(f"[recovery] refused: {refusal}", file=sys.stderr)
    except (OSError, subprocess.TimeoutExpired, ValueError, KeyError) as error:
        print(f"[recovery] failed: {type(error).__name__}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
