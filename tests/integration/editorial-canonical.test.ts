/**
 * Phase 3E B / D on REAL PostgreSQL 17 (migration 0022): PREPARED for Root's exact SQL review and
 * runtime gate; NOT run before it (Root gate 05 item 10: no new SQL is executed anywhere first).
 *
 * - The once-sealed database PURPOSE: a fresh database only, the server-derived binding (database
 *   name AND pg_control_system().system_identifier), immutability for every role, the class of an
 *   unsealed disposable database (legacy fixture), a present-but-invalid row CLOSED (never the legacy
 *   fallback), the purpose / name pairing, and the exact privileges (no write for any runtime role,
 *   non-secret columns only, pg_control_system's default ACL unchanged).
 * - The canonical-shaped SYNTHETIC rehearsal workflow through the REAL routes (rehearsalWorld:
 *   sealed before any account, roles through the reviewed provisioner, real MFA and step-up):
 *   create (TK-PKG-2026-09-ESSAI), import (executionScope stamped), structured QA (attribution FORCED
 *   synthetic, even when « human » is requested), presentation (teka-presentation/2, no hash typed),
 *   SIMULATED decision (rehearsal_authorization, attested, words verbatim), local publication,
 *   subsets, month gate, supersession with pinned history, withdrawal / restore, races (two owners,
 *   stale presentation, revocation while waiting) and the role negatives (parents, Superadmin only).
 * - Boundaries: no owner_acceptance ever in a disposable database (the 0012 refusal still fires
 *   first), no fixture content in a sealed database, no rehearsal content in an unsealed one, a
 *   closed class refused by SQL itself (direct teka_app calls), the route closed on a class / mode
 *   mismatch.
 *
 * - Native05b corrections (still PREPARED, not run): the seal REFUSES supplied / copied bindings
 *   (also a data-only replay with triggers on) while trigger-off restores read CLOSED and the seal
 *   command refuses them; the dry run's complete eligibility; the application's class on partial
 *   schemas (closed) versus a genuine 22-migration prefix (Phase 3D rule); stored, SQL-hashed review
 *   documents (forced attribution before hashing, server-derived declarer, immutability, copied
 *   « human » documents refused); the overview's actual observation priorities; ordinary « FICTIF »
 *   words versus bracketed markers on the effective rules/2 path; stale presentations after a new
 *   finding, resolution or revision; proof expiry (also during a wait) and one-time use.
 *
 * Every staff and family account is fictional (.test). Nothing here is genuine content or a genuine
 * approval; canonical_local cannot be exercised on a disposable database by design (its seal is
 * refused here, tested), and its marker rules are covered statically (unit) and by the SQL helper.
 */
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { MIGRATIONS_FOLDER, runMigrations } from "../../scripts/db/migrate-lib";
import { sealDatabasePurpose } from "../../scripts/operator/seal-purpose-lib";
import { setLearningClock } from "../fixtures/learning/seed";
import type { ContextTx } from "@/server/db/context";
import { purposeClass } from "@/server/editorial/service";
import { reviewOverview, revisionView } from "@/server/editorial/views";
import { createHarness } from "./helpers/auth-harness";
import { setContext } from "./helpers/rls";
import { waitForLockWaiters } from "./helpers/race";
import { api } from "./helpers/learning";
import {
  age,
  closeTrackedClients,
  code,
  configureApp,
  decideRehearsal,
  ed,
  fx,
  holdTracked,
  importRehearsalMonth,
  json,
  makeReadyRehearsal,
  makeStaff,
  present,
  R_ASSET,
  R_GATE,
  REHEARSAL_OWNER_WORDS,
  rehearsalAssetBody,
  rehearsalMonthLessons,
  rehearsalWorld,
  stepUp,
  unchangedEditorial,
  type EdWorld,
  type Revision,
  type Staff,
} from "./helpers/editorial";
import { REHEARSAL_EVIDENCE_REFERENCE, REHEARSAL_WORK, rehearsalDeclaration } from "../fixtures/editorial/rehearsal";
import { REHEARSAL_PREFIX } from "@/shared/contracts/provenance";
import { createTestDb, type TestDb } from "./helpers/test-db";

afterEach(async () => {
  await closeTrackedClients();
  vi.useRealTimers();
});

/** A temporary copy of the first `count` reviewed migrations (the frozen journal prefix), as in migrations.test.ts. */
const scratch: string[] = [];
function prefixFolder(count: number): string {
  const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
  const dir = mkdtempSync(path.join(tmpdir(), "teka-mig-"));
  scratch.push(dir);
  mkdirSync(path.join(dir, "meta"));
  const entries = journal.entries.slice(0, count);
  for (const e of entries) copyFileSync(path.join(MIGRATIONS_FOLDER, `${e.tag}.sql`), path.join(dir, `${e.tag}.sql`));
  writeFileSync(path.join(dir, "meta/_journal.json"), JSON.stringify({ ...journal, entries }));
  return dir;
}
afterAll(() => {
  for (const d of scratch) rmSync(d, { recursive: true, force: true });
});

type Outcome = { ok: true; r: unknown } | { ok: false; code: string; constraint?: string };
const refused = (o: Outcome) => (o.ok ? "ok" : `${o.code}:${o.constraint ?? ""}`);

/** One statement in its own transaction on `url` (rolled back unless `commit`), outcome or SQLSTATE:constraint. */
async function attempt(url: string, statement: string, params: unknown[] = [], opts: { commit?: boolean; replica?: boolean; who?: { userId: string; sessionId: string } } = {}): Promise<Outcome> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query("begin");
    if (opts.replica) await c.query("set local session_replication_role = replica");
    if (opts.who) await setContext(c, opts.who);
    const r = await c.query(statement, params);
    await c.query(opts.commit ? "commit" : "rollback");
    return { ok: true, r: r.rows };
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    const x = e as { code?: string; constraint?: string };
    return { ok: false, code: x.code ?? "error", constraint: x.constraint };
  } finally {
    await c.end();
  }
}
const one = async <T>(url: string, statement: string, params: unknown[] = []): Promise<T> => {
  const o = await attempt(url, statement, params, { commit: true });
  if (!o.ok) throw new Error(`unexpected refusal ${refused(o)}`);
  return (o.r as T[])[0]!;
};
const klass = (url: string) => one<{ c: string }>(url, "select public.teka_database_purpose_class() as c").then((x) => x.c);

/* ------------------------------------------------------------------------ the purpose */
describe("the once-sealed database purpose (a fresh disposable database per case)", () => {
  const dbs: TestDb[] = [];
  const fresh = async (label: string) => {
    const t = await createTestDb(label);
    dbs.push(t);
    return t;
  };
  afterEach(async () => {
    for (const t of dbs.splice(0)) await t.drop();
  });

  it("an unsealed disposable database is the legacy fixture class; the seal binds THIS name and THIS cluster's system identifier, server-derived", async () => {
    const t = await fresh("purposeseal");
    expect(await klass(t.appUrl)).toBe("fictional_fixture");
    expect(await sealDatabasePurpose({ migratorUrl: t.migratorUrl, purpose: "canonical_rehearsal", execute: false })).toMatchObject({
      status: "dry_run",
      eligibleNow: true,
      blockers: [],
      currentClass: "fictional_fixture",
    });
    expect(await klass(t.appUrl)).toBe("fictional_fixture"); // the dry run changed nothing
    // Native05b (gate item 2): a caller-provided binding is REFUSED, never overwritten or re-bound,
    // whether all of them (a copied row) or any single one is supplied. (Earlier draft: the same
    // INSERT was expected to SUCCEED with the values overwritten; that expectation was wrong.)
    expect(
      refused(await attempt(t.migratorUrl, "insert into database_purpose (id, purpose, database_name, system_identifier, curriculum_revision_id, sealed_by, sealed_at) values (1, 'canonical_rehearsal', 'teka_dev', '1', 'x', 'y', now())", [], { commit: true })),
    ).toBe("23514:database_purpose_seal_binding");
    for (const [col, v] of [
      ["database_name", "current_database()"],
      ["system_identifier", "(select c.system_identifier::text from pg_control_system() c)"],
      ["curriculum_revision_id", "(select r.id from curriculum_revision r where r.sealed limit 1)"],
      ["sealed_by", "'teka_migrator'"],
      ["sealed_at", "now()"],
    ] as const) {
      expect([col, refused(await attempt(t.migratorUrl, `insert into database_purpose (id, purpose, ${col}) values (1, 'canonical_rehearsal', ${v})`, [], { commit: true }))]).toEqual([
        col,
        "23514:database_purpose_seal_binding",
      ]);
    }
    expect(await one<{ n: number }>(t.fixtureUrl, "select count(*)::int as n from database_purpose")).toEqual({ n: 0 });
    // The genuine operator INSERT of ONLY (id, purpose): the guard derives every binding.
    expect(refused(await attempt(t.migratorUrl, "insert into database_purpose (id, purpose) values (1, 'canonical_rehearsal')", [], { commit: true }))).toBe("ok");
    const row = await one<{ database_name: string; system_identifier: string; sealed_by: string }>(t.fixtureUrl, "select database_name, system_identifier, sealed_by from database_purpose");
    const real = await one<{ db: string; sysid: string }>(t.fixtureUrl, "select current_database() as db, (select c.system_identifier::text from pg_control_system() c) as sysid");
    expect([row.database_name, row.system_identifier, row.sealed_by]).toEqual([real.db, real.sysid, "teka_migrator"]);
    expect(await klass(t.appUrl)).toBe("canonical_rehearsal");
    // The seal command now reports the valid seal idempotently (the class IS the purpose).
    expect(await sealDatabasePurpose({ migratorUrl: t.migratorUrl, purpose: "canonical_rehearsal", execute: true })).toMatchObject({ status: "already_sealed", currentClass: "canonical_rehearsal" });
  });

  it("a DATA-ONLY replay of a dumped purpose row into a fresh schema WITH its triggers enabled is refused (no automatic re-binding); the database stays unsealed", async () => {
    // A copy of the row another database would carry (its own name, cluster id, curriculum, role, time),
    // replayed the way a data-only restore (COPY / INSERT of every column) would, triggers ON.
    const t = await fresh("purposedataonly");
    const crev = (await one<{ id: string }>(t.fixtureUrl, "select id from curriculum_revision where sealed order by imported_at desc limit 1")).id;
    for (const name of ["current_database()", "'teka_test_otherdb_123456'"]) {
      expect(
        refused(
          await attempt(
            t.migratorUrl,
            `insert into database_purpose (id, purpose, database_name, system_identifier, curriculum_revision_id, sealed_by, sealed_at)
             values (1, 'canonical_rehearsal', ${name}, (select c.system_identifier::text from pg_control_system() c), $1, 'teka_migrator', now() - interval '1 day')`,
            [crev],
            { commit: true },
          ),
        ),
      ).toBe("23514:database_purpose_seal_binding");
    }
    expect(await one<{ n: number }>(t.fixtureUrl, "select count(*)::int as n from database_purpose")).toEqual({ n: 0 });
    expect(await klass(t.appUrl)).toBe("fictional_fixture");
  });

  it("the dry run reports the COMPLETE current seal eligibility (test clock, editorial orphan) and the real seal refuses exactly then; nothing is reserved", async () => {
    const t = await fresh("purposedry");
    await setLearningClock(t.fixtureUrl, "2026-09-03");
    const dry = await sealDatabasePurpose({ migratorUrl: t.migratorUrl, purpose: "canonical_rehearsal", execute: false });
    expect(dry).toMatchObject({ status: "dry_run", eligibleNow: false, blockers: ["learning_test_clock"] });
    expect(refused(await attempt(t.migratorUrl, "insert into database_purpose (id, purpose) values (1, 'canonical_rehearsal')"))).toBe("23514:database_purpose_fresh");
    await setLearningClock(t.fixtureUrl, null);
    // An orphan editorial media row (LABELLED PRIVILEGED ARRANGEMENT: superuser, replica role so the
    // raster guard is skipped; the CHECKs still apply): also a blocker.
    expect(
      refused(
        await attempt(t.fixtureUrl, "insert into editorial_media (sha256, media_type, byte_size, width, height, bytes) values (encode(sha256('x'::bytea), 'hex'), 'image/png', 1, 1, 1, 'x'::bytea)", [], {
          commit: true,
          replica: true,
        }),
      ),
    ).toBe("ok");
    expect(await sealDatabasePurpose({ migratorUrl: t.migratorUrl, purpose: "canonical_rehearsal", execute: false })).toMatchObject({ eligibleNow: false, blockers: ["editorial_media"] });
    await expect(sealDatabasePurpose({ migratorUrl: t.migratorUrl, purpose: "canonical_rehearsal", execute: true })).rejects.toMatchObject({ code: "23514", constraint: "database_purpose_fresh" });
    expect(await klass(t.appUrl)).toBe("fictional_fixture");
  });

  it("the seal refuses: a second row or purpose, the wrong name pairing, a database that is not fresh (an account, a grant, audit)", async () => {
    const t = await fresh("purposerefuse");
    expect(refused(await attempt(t.migratorUrl, "insert into database_purpose (id, purpose) values (1, 'canonical_local')"))).toBe("23514:database_purpose_seal");
    expect(refused(await attempt(t.migratorUrl, "insert into database_purpose (id, purpose) values (2, 'canonical_rehearsal')"))).toBe("23514:database_purpose_seal");
    expect(refused(await attempt(t.migratorUrl, "insert into database_purpose (id, purpose) values (1, 'fictional_fixture')"))).toBe("23514:database_purpose_seal");
    await expect(sealDatabasePurpose({ migratorUrl: t.migratorUrl, purpose: "canonical_local", execute: true })).rejects.toThrow(/teka_dev/);
    // Not fresh: one (fictional) account exists.
    await one(t.migratorUrl, "insert into auth_user (name, email) values ('x', 'fresh.check@exemple.test') returning id");
    expect(refused(await attempt(t.migratorUrl, "insert into database_purpose (id, purpose) values (1, 'canonical_rehearsal')"))).toBe("23514:database_purpose_fresh");
    expect(await klass(t.appUrl)).toBe("fictional_fixture");
  });

  it("immutable for EVERY role (the fixture superuser included); the runtime roles read 4 non-secret columns and write nothing", async () => {
    const t = await fresh("purposeimmut");
    await sealDatabasePurpose({ migratorUrl: t.migratorUrl, purpose: "canonical_rehearsal", execute: true });
    for (const url of [t.fixtureUrl, t.migratorUrl]) {
      for (const s of ["update database_purpose set purpose = 'canonical_local'", "delete from database_purpose", "truncate database_purpose"]) {
        expect([s, refused(await attempt(url, s))]).toEqual([s, "42501:"]);
      }
    }
    for (const s of ["insert into database_purpose (id, purpose) values (1, 'canonical_rehearsal')", "update database_purpose set purpose = 'x'", "delete from database_purpose", "select sealed_by from database_purpose"]) {
      expect([s, (await attempt(t.appUrl, s)).ok]).toEqual([s, false]);
    }
    expect((await attempt(t.appUrl, "select id, purpose, database_name, system_identifier from database_purpose")).ok).toBe(true);
    const acl = await one<{ acl: string | null; pub: boolean }>(t.fixtureUrl, "select proacl::text as acl, has_function_privilege('public', 'pg_catalog.pg_control_system()', 'EXECUTE') as pub from pg_proc where oid = 'pg_catalog.pg_control_system()'::regprocedure");
    expect(acl).toEqual({ acl: null, pub: true });
    const ex = await one<Record<string, boolean>>(
      t.fixtureUrl,
      `select has_function_privilege('teka_app', 'public.teka_database_purpose_class()', 'EXECUTE') as app, has_function_privilege('teka_authz', 'public.teka_database_purpose_class()', 'EXECUTE') as authz,
              has_function_privilege('teka_editor', 'public.teka_database_purpose_class()', 'EXECUTE') as editor, has_function_privilege('teka_app', 'public.teka_editorial_marker(text, boolean)', 'EXECUTE') as app_marker,
              (select count(*)::int from pg_proc where pg_get_userbyid(proowner) = 'teka_editor') = 13 as definers`,
    );
    expect(ex).toEqual({ app: true, authz: true, editor: true, app_marker: false, definers: true });
  });

  it("a PRESENT but invalid or mismatched row is CLOSED, never the legacy fixture class; SQL itself then refuses every editorial entry point; the seal command refuses it (no repair, no re-seal)", async () => {
    const t = await fresh("purposeclosed");
    // Forced past the guard with the trigger OFF (labelled privileged arrangement = a restore whose
    // triggers are created after the data, pg_dump's default): a row naming another database, as a logical copy would carry.
    expect(
      refused(
        await attempt(t.fixtureUrl, "insert into database_purpose values (1, 'canonical_rehearsal', 'teka_test_otherdb_123456', (select c.system_identifier::text from pg_control_system() c), 'x', 'teka_migrator', now())", [], {
          commit: true,
          replica: true,
        }),
      ),
    ).toBe("ok");
    expect(await klass(t.appUrl)).toBe("closed");
    // Native05b (gate item 7): the seal command never reports a present-but-closed seal as success.
    await expect(sealDatabasePurpose({ migratorUrl: t.migratorUrl, purpose: "canonical_rehearsal", execute: true })).rejects.toMatchObject({ code: "sealed_but_closed" });
    await expect(sealDatabasePurpose({ migratorUrl: t.migratorUrl, purpose: "canonical_rehearsal", execute: false })).rejects.toMatchObject({ code: "sealed_but_closed" });
    expect(await klass(t.appUrl)).toBe("closed");
    const t2 = await fresh("purposesysid");
    expect(refused(await attempt(t2.fixtureUrl, "insert into database_purpose values (1, 'canonical_rehearsal', current_database(), '1', 'x', 'teka_migrator', now())", [], { commit: true, replica: true }))).toBe("ok");
    expect(await klass(t2.appUrl)).toBe("closed");
    await expect(sealDatabasePurpose({ migratorUrl: t2.migratorUrl, purpose: "canonical_rehearsal", execute: true })).rejects.toMatchObject({ code: "sealed_but_closed" });
    // SQL itself: a real editorial adult (labelled fixture grant, real MFA session) is refused by
    // the actor helper AFTER its lock waits (editorial_scope_closed), before any write; without a
    // context the refusal stays « unauthenticated » (checked first).
    const h = createHarness(t2);
    const ped = await makeStaff(h, t2, "closed.ped", ["pedagogical_admin"]);
    expect(refused(await attempt(t2.appUrl, "select public.teka_editorial_create_package('2026-09', array['PS','GS'])"))).toBe("TKE01:editorial_unauthenticated");
    expect(refused(await attempt(t2.appUrl, "select public.teka_editorial_create_package('2026-09', array['PS','GS'])", [], { who: ped }))).toBe("TKE01:editorial_scope_closed");
    expect(refused(await attempt(t2.appUrl, "select public.teka_editorial_authorize('editorial.package.create', null)", [], { who: ped }))).toBe("TKE01:editorial_scope_closed");
    expect(await one<{ n: number }>(t2.fixtureUrl, "select count(*)::int as n from monthly_package")).toEqual({ n: 0 });
  });

  it("the application's class (purposeClass, as teka_app): a PARTIAL new schema is CLOSED (missing helper, missing table, both missing with 0022 columns left); only a genuine 22-migration prefix keeps the Phase 3D rule", async () => {
    const t = await fresh("purposeschema");
    // LABELLED PRIVILEGED ARRANGEMENTS (superuser, inside ONE transaction that is rolled back), then the
    // application helper runs as the runtime role in that same transaction.
    const classWith = async (url: string, arrange: string[]): Promise<string> => {
      const c = new pg.Client({ connectionString: url });
      await c.connect();
      try {
        await c.query("begin");
        for (const s of arrange) await c.query(s);
        await c.query("set local role teka_app");
        return await purposeClass(drizzle(c) as unknown as ContextTx);
      } finally {
        await c.query("rollback").catch(() => undefined);
        await c.end();
      }
    };
    expect(await classWith(t.fixtureUrl, [])).toBe("fictional_fixture");
    expect(await classWith(t.fixtureUrl, ["drop function public.teka_database_purpose_class()"])).toBe("closed");
    expect(await classWith(t.fixtureUrl, ["drop table public.database_purpose cascade"])).toBe("closed");
    expect(await classWith(t.fixtureUrl, ["drop function public.teka_database_purpose_class()", "drop table public.database_purpose cascade"])).toBe("closed");
    // A present purpose row with the helper missing: closed, never the disposable-name fallback.
    expect(await classWith(t.fixtureUrl, ["insert into database_purpose (id, purpose) values (1, 'canonical_rehearsal')", "drop function public.teka_database_purpose_class()"])).toBe("closed");
    expect(await klass(t.appUrl)).toBe("fictional_fixture"); // everything above was rolled back
    // A GENUINE pre-0022 schema: exactly the 22 frozen migrations (the A upgrade prefix), no 0022 object at all.
    const old = await createTestDb("purposeprefix22", { migrate: false, curriculum: false });
    dbs.push(old);
    expect(await runMigrations(old.migratorUrl, prefixFolder(22))).toEqual({ applied: 22, total: 22 });
    expect(await classWith(old.fixtureUrl, [])).toBe("fictional_fixture");
  });

  it("canonical_local can never be sealed on a disposable database (its genuine path is not exercised by any test)", async () => {
    const t = await fresh("purposelocal");
    expect(refused(await attempt(t.migratorUrl, "insert into database_purpose (id, purpose) values (1, 'canonical_local')"))).toBe("23514:database_purpose_seal");
    expect(await klass(t.appUrl)).toBe("fictional_fixture");
    // The marker helper the canonical_local guards use (genuine content only): the ordinary word stays allowed.
    expect(await one<Record<string, boolean>>(t.fixtureUrl, "select public.teka_editorial_marker('Un personnage fictif', false) as word, public.teka_editorial_marker('[ ESSAI synthétique ] x', false) as rehearsal, public.teka_editorial_doc_marker('{\"a\":[{\"b\":\"[fictif]\"}]}'::jsonb, true) as nested")).toEqual({
      word: false,
      rehearsal: true,
      nested: true,
    });
  });
});

/* ------------------------------------------------------------- the rehearsal workflow */
let w: EdWorld;
describe("canonical-shaped synthetic rehearsal: September, real routes, simulated decision, publication", () => {
  rehearsalWorld("rhflow", (world) => {
    w = world;
    return Promise.resolve(true);
  });
  let sept: Revision;

  it("the editorial API states its scope; parents and the Superadmin hold no capability", async () => {
    const me = await json<{ mode: string; executionScope: string; contentOrigin: string; roles: string[] }>(await ed.get(w.ped, "/me"));
    expect([me.mode, me.executionScope, me.contentOrigin]).toEqual(["canonical_rehearsal", "canonical_rehearsal", "canonical"]);
    for (const who of [w.parentA, w.superadmin]) expect((await code(await ed.get(who, "/packages")))[0]).toBe(403);
  });

  it("a [FICTIF]-labelled or unlabelled rehearsal import is refused (422) and writes nothing; the labelled synthetic month is imported with its executionScope", async () => {
    expect((await ed.post(w.ped, "/packages", { month: "2026-09", levels: ["PS", "GS"] })).status).toBe(201);
    const lessons = await rehearsalMonthLessons(w.t, "2026-09");
    await unchangedEditorial(w.t, async () => {
      const fictif = lessons.map((l, i) => (i === 3 ? { ...l, childSentence: "[FICTIF] marqueur interdit" } : l));
      expect((await code(await ed.post(w.ped, "/packages/TK-PKG-2026-09-ESSAI/revisions", { expectedLatestRevisionNo: 0, lessons: fictif, assets: [] })))[0]).toBe(422);
      const unlabelled = lessons.map((l, i) => (i === 0 ? { ...l, title: "Guide sans mention" } : l));
      expect((await code(await ed.post(w.ped, "/packages/TK-PKG-2026-09-ESSAI/revisions", { expectedLatestRevisionNo: 0, lessons: unlabelled, assets: [] })))[0]).toBe(422);
    });
    sept = await importRehearsalMonth(w, "2026-09", { create: false, illustrate: true });
    const m = await one<{ s: string; o: string; r: string }>(w.t.fixtureUrl, "select manifest->>'executionScope' as s, manifest->>'contentOrigin' as o, manifest->>'lessonRules' as r from package_revision where id = $1", [sept.revisionId]);
    expect(m).toEqual({ s: "canonical_rehearsal", o: "canonical", r: "teka-lesson-rules/2" });
    const rep = await one<{ r: Record<string, unknown> }>(w.t.fixtureUrl, "select report as r from editorial_qa_gate where package_revision_id = $1 and gate = 'technical'", [sept.revisionId]);
    expect([rep.r.executionScope, rep.r.executionScopeSource, rep.r.pass]).toEqual(["canonical_rehearsal", "manifest", true]);
  });

  it("a declaration body citing a digest, or naming a declarer / scope, is refused (strict body of this scope) and writes nothing", async () => {
    expect((await ed.post(w.ped, `/revisions/${sept.revisionId}/transitions`, { manifestSha256: sept.sha, action: "submit_for_review" })).status).toBe(200);
    await unchangedEditorial(w.t, async () => {
      for (const extra of [{ evidenceSha256: "0".repeat(63) + "2" }, { declarer: w.ped.userId }, { executionScope: "canonical_local" }, { evidenceDocument: {} }]) {
        expect([Object.keys(extra)[0], (await code(await ed.post(w.ped, `/revisions/${sept.revisionId}/gates`, { manifestSha256: sept.sha, ...R_GATE("pedagogical"), ...extra })))[0]]).toEqual([
          Object.keys(extra)[0],
          422,
        ]);
      }
      // The legacy fixture body (digest + reference, no work) is not this scope's body either.
      const legacy = { manifestSha256: sept.sha, gate: "media", outcome: "pass", evidenceSha256: "0".repeat(63) + "2", evidenceReference: "Rapport", declaration: rehearsalDeclaration("media") };
      expect((await code(await ed.post(w.ped, `/revisions/${sept.revisionId}/gates`, legacy)))[0]).toBe(422);
      // A direct runtime call of the definer with a caller digest is refused by SQL itself.
      expect(
        refused(
          await attempt(w.t.appUrl, "select public.teka_editorial_declare_gate($1::uuid, $2, 'media', 'pass', $3, null, $4, null, $5)", [sept.revisionId, sept.sha, "0".repeat(63) + "2", rehearsalDeclaration("media"), REHEARSAL_WORK], {
            who: w.ped,
          }),
        ),
      ).toBe("TKE01:editorial_invalid_request");
    });
  });

  it("structured QA: every declaration is a synthetic simulation even when « human » is requested, with a STORED review document built and hashed by SQL (forced attribution, declarer, revision, findings); the presentation states scope and attribution (no hash to type)", async () => {
    // A minor finding first, so the documents snapshot it (structured, readable).
    expect((await ed.post(w.ped, `/revisions/${sept.revisionId}/findings`, { manifestSha256: sept.sha, severity: "minor", category: "language", level: "PS", date: "2026-09-03", body: "Répétition : coquille simulée." })).status).toBe(201);
    for (const g of ["pedagogical", "linguistic", "media"]) {
      const r = await ed.post(w.ped, `/revisions/${sept.revisionId}/gates`, { manifestSha256: sept.sha, ...R_GATE(g, "human_self_attested") });
      expect(r.status).toBe(201);
      expect(await json<{ attribution: string; storedEvidence: boolean }>(r)).toMatchObject({ attribution: "synthetic_simulation", storedEvidence: true });
    }
    expect((await ed.post(w.ped, `/revisions/${sept.revisionId}/transitions`, { manifestSha256: sept.sha, action: "mark_ready_for_owner" })).status).toBe(200);
    const att = await fx<{ gate: string; a: string }>(w.t, "select gate, attribution as a from editorial_qa_gate where package_revision_id = $1 order by id", [sept.revisionId]);
    expect(att.map((x) => x.a)).toEqual(["computed_system", "synthetic_simulation", "synthetic_simulation", "synthetic_simulation"]);
    const docs = await fx<{ doc: Record<string, unknown>; sha: string; digest: string; ref: string; actor: string }>(
      w.t,
      "select evidence_document as doc, evidence_sha256 as sha, public.teka_jsonb_sha256(evidence_document) as digest, evidence_reference as ref, actor_user_id::text as actor from editorial_qa_gate where package_revision_id = $1 and method = 'declared' order by id",
      [sept.revisionId],
    );
    expect(docs).toHaveLength(3);
    for (const d of docs) {
      expect([d.sha, d.ref, d.actor]).toEqual([d.digest, "stored:teka-declared-review/1", w.ped.userId]);
      expect(d.doc).toMatchObject({
        schema: "teka-declared-review/1",
        packageRevisionId: sept.revisionId,
        manifestSha256: sept.sha,
        executionScope: "canonical_rehearsal",
        attribution: "synthetic_simulation", // forced BEFORE hashing, although « human » was asked
        declarer: { userId: w.ped.userId, role: "pedagogical_admin" },
        work: REHEARSAL_WORK,
        externalReference: REHEARSAL_EVIDENCE_REFERENCE,
        externalReferenceVerified: false,
        technicalGate: { outcome: "pass" },
      });
      expect((d.doc.findings as { body: string; open: boolean }[]).map((f) => [f.body, f.open])).toEqual([["Répétition : coquille simulée.", true]]);
    }
    // Immutable for every role: the stored document cannot be rewritten or removed.
    for (const s of ["update editorial_qa_gate set evidence_document = '{}'::jsonb", "delete from editorial_qa_gate where method = 'declared'"]) {
      expect([s, refused(await attempt(w.t.fixtureUrl, s))]).toEqual([s, "42501:"]);
    }
    const r = await ed.post(w.owner, `/revisions/${sept.revisionId}/presentations`, { manifestSha256: sept.sha });
    expect(r.status).toBe(201);
    const s = await json<{ schema: string; executionScope: string; rehearsal: boolean; fixture: boolean; gates: { method: string; storedEvidence: boolean }[] }>(r);
    expect([s.schema, s.executionScope, s.rehearsal, s.fixture]).toEqual(["teka-presentation/2", "canonical_rehearsal", true, false]);
    expect(s.gates.map((g) => [g.method, g.storedEvidence])).toEqual([
      ["declared", true],
      ["declared", true],
      ["declared", true],
      ["computed", false],
    ]);
  });

  it("a copied « human » document is refused by the guard (labelled privileged insert): the stored attribution is the forced one, and the document must match its row", async () => {
    const row = (await fx<{ doc: Record<string, unknown> }>(w.t, "select evidence_document as doc from editorial_qa_gate where package_revision_id = $1 and gate = 'media'", [sept.revisionId]))[0]!;
    const insert = (doc: Record<string, unknown>, attribution: string) =>
      attempt(
        w.t.fixtureUrl,
        `insert into editorial_qa_gate (package_revision_id, manifest_sha256, gate, outcome, method, evidence_sha256, evidence_reference, declaration, actor_user_id, actor_role, attribution, evidence_document)
         values ($1, $2, 'media', 'pass', 'declared', public.teka_jsonb_sha256($3::jsonb), 'stored:teka-declared-review/1', $4, $5, 'pedagogical_admin', $6, $3::jsonb)`,
        [sept.revisionId, sept.sha, JSON.stringify(doc), rehearsalDeclaration("media"), w.ped.userId, attribution],
      );
    expect(refused(await insert({ ...row.doc, attribution: "human_self_attested" }, "human_self_attested"))).toBe("23514:editorial_qa_gate_evidence_document");
    expect(refused(await insert({ ...row.doc, declarer: { userId: w.owner.userId, role: "pedagogical_admin" } }, "synthetic_simulation"))).toBe("23514:editorial_qa_gate_evidence_document");
    expect(refused(await insert({ ...row.doc, externalReferenceVerified: true }, "synthetic_simulation"))).toBe("23514:editorial_qa_gate_evidence_document");
    // Positive control of the same arrangement: the exact stored document of this row shape passes (rolled back).
    expect(refused(await insert(row.doc, "synthetic_simulation"))).toBe("ok");
  });

  it("the owner overview (views): 22 + 22 guides by date; consolidation sessions PS 2026-09-21 and GS 2026-09-02 show their ACTUAL priorities (revisited competencies), with no matrix observe tag", async () => {
    const c = new pg.Client({ connectionString: w.t.appUrl });
    await c.connect();
    try {
      await c.query("begin");
      await setContext(c, w.owner);
      const tx = drizzle(c) as unknown as ContextTx;
      const view = await revisionView(tx, sept.revisionId, { userId: w.owner.userId, sessionId: w.owner.sessionId });
      const o = await reviewOverview(tx, sept.revisionId, view!);
      expect([o.PS.length, o.GS.length]).toEqual([22, 22]);
      for (const [lv, date] of [
        ["PS", "2026-09-21"],
        ["GS", "2026-09-02"],
      ] as const) {
        const g = o[lv].find((x) => x.date === date)!;
        expect([g.consolidation, g.observe.length, g.priorities.length >= 1, g.priorities.every((p) => p.slotTag === "review" && p.objectiveFr !== null && p.watchFor !== "")]).toEqual([true, 0, true, true]);
      }
      const focusOnly = [...o.PS, ...o.GS].find((g) => g.focus.length > 0 && g.observe.length === 0 && !g.consolidation)!;
      expect(focusOnly.priorities.every((p) => p.slotTag === "focus")).toBe(true);
      // The declared gates carry their readable stored documents.
      expect(view!.gates.filter((g) => g.method === "declared").every((g) => g.evidenceDocument?.work === REHEARSAL_WORK)).toBe(true);
    } finally {
      await c.query("rollback").catch(() => undefined);
      await c.end();
    }
  });

  it("a decision without the rehearsal label is refused; the SIMULATED authorisation is attested, words verbatim, published; NO owner acceptance exists", async () => {
    const pid = await present(w, sept);
    await stepUp(w, w.owner);
    await unchangedEditorial(w.t, async () => {
      expect(
        await code(await ed.post(w.owner, `/presentations/${pid}/decision`, { manifestSha256: sept.sha, decision: "accepted", acceptedScope: null, visibility: "family_app", ownerWords: "D’accord (sans mention)" })),
      ).toEqual([422, "rehearsal_label_required"]);
    });
    const d = await decideRehearsal(w, sept);
    expect(d.status).toBe(201);
    const b = await json<{ decisionKind: string; executionScope: string; publishedLessons: number }>(d);
    expect([b.decisionKind, b.executionScope, b.publishedLessons]).toEqual(["rehearsal_authorization", "canonical_rehearsal", 44]);
    const row = await one<{ kind: string; label: string; words: string; att: number }>(
      w.t.fixtureUrl,
      "select d.decision_kind as kind, d.recorded_by_label as label, d.owner_words as words, (select count(*)::int from owner_decision_attestation a where a.owner_decision_id = d.id) as att from owner_decision d where d.package_revision_id = $1",
      [sept.revisionId],
    );
    expect(row).toEqual({ kind: "rehearsal_authorization", label: "rehearsal:editorial_owner", words: REHEARSAL_OWNER_WORDS, att: 1 });
    expect(await one<{ n: number }>(w.t.fixtureUrl, "select count(*)::int as n from owner_decision where decision_kind = 'owner_acceptance'")).toEqual({ n: 0 });
    expect(await one<{ n: number }>(w.t.fixtureUrl, "select count(*)::int as n from published_lesson where public.teka_lesson_revision_is_publishable(lesson_revision_id)")).toEqual({ n: 44 });
  });

  it("families start the synthetic lesson; a NEW revision withdraws availability while the started session keeps its pinned revision; the next month opens only after the rehearsal authorisation", async () => {
    const s = await api.start(w.parentA, w.psA, { plannedLesson: { level: "PS", date: "2026-09-03" }, actualDate: "2026-09-03" });
    expect(s.status).toBe(201);
    const sid = ((await s.json()) as { sessionId: string }).sessionId;
    const pinned = await one<{ rev: string }>(w.t.fixtureUrl, "select planned_lesson_revision_id::text as rev from learning_session where id = $1", [sid]);
    const r2 = await importRehearsalMonth(w, "2026-09", { create: false, expected: 1, variant: "r2" });
    expect(await one<{ n: number }>(w.t.fixtureUrl, "select count(*)::int as n from published_lesson where public.teka_lesson_revision_is_publishable(lesson_revision_id)")).toEqual({ n: 0 });
    expect(await one<{ rev: string }>(w.t.fixtureUrl, "select planned_lesson_revision_id::text as rev from learning_session where id = $1", [sid])).toEqual(pinned);
    // The month gate reads the LATEST revision of September: October waits for r2's decision.
    expect(await code(await ed.post(w.ped, "/packages", { month: "2026-10", levels: ["PS", "GS"] }))).toEqual([409, "month_not_started"]);
    await makeReadyRehearsal(w, r2);
    expect((await decideRehearsal(w, r2, { decision: "accepted_subset", scope: [{ level: "PS", date: "2026-09-03" }, { level: "GS", date: "2026-09-03" }], visibility: "family_app" })).status).toBe(201);
    expect(await one<{ n: number }>(w.t.fixtureUrl, "select count(*)::int as n from published_lesson where public.teka_lesson_revision_is_publishable(lesson_revision_id)")).toEqual({ n: 2 });
    expect((await ed.post(w.ped, "/packages", { month: "2026-10", levels: ["PS", "GS"] })).status).toBe(201);
  });

  it("safety withdrawal and owner restore, with the scope rule on the reason", async () => {
    const rev = (await fx<{ id: string; sha: string }>(w.t, "select id::text, manifest_sha256 as sha from package_revision where package_id = 'TK-PKG-2026-09-ESSAI' and revision_no = 2"))[0]!;
    await stepUp(w, w.owner);
    expect(await code(await ed.post(w.owner, `/revisions/${rev.id}/withdrawals`, { manifestSha256: rev.sha, lessons: null, reason: "[FICTIF] raison" }))).toEqual([422, "rehearsal_label_required"]);
    const wd = await ed.post(w.owner, `/revisions/${rev.id}/withdrawals`, { manifestSha256: rev.sha, lessons: null, reason: "Répétition : retrait simulé." });
    expect(wd.status).toBe(200);
    expect(await one<{ n: number }>(w.t.fixtureUrl, "select count(*)::int as n from published_lesson where public.teka_lesson_revision_is_publishable(lesson_revision_id)")).toEqual({ n: 0 });
    await stepUp(w, w.owner);
    expect((await ed.post(w.owner, `/revisions/${rev.id}/restorations`, { manifestSha256: rev.sha, lessons: null })).status).toBe(200);
    expect(await one<{ n: number }>(w.t.fixtureUrl, "select count(*)::int as n from published_lesson where public.teka_lesson_revision_is_publishable(lesson_revision_id)")).toEqual({ n: 2 });
  });
});

/* -------------------------------------------------------------------- boundaries + races */
describe("rehearsal boundaries: no owner acceptance, no fixture content, closed on mismatch; races keep one winner", () => {
  rehearsalWorld("rhbound", (world) => {
    w = world;
    return Promise.resolve(true);
  });

  it("an owner_acceptance is refused in this disposable database by the 0012 guard (42501, first), and a fixture_authorization of canonical content by the 0011 / 0022 checks", async () => {
    const rev = await importRehearsalMonth(w, "2026-09");
    const insert = (kind: string, words: string, label: string) =>
      attempt(
        w.t.fixtureUrl,
        `insert into owner_decision (package_revision_id, package_id, content_origin, curriculum_revision_id, academic_year_id, decision_kind, decision, owner_words, bound_manifest_sha256, visibility_scope, recorded_by_label, decided_on)
         select r.id, r.package_id, r.content_origin, r.curriculum_revision_id, r.academic_year_id, $2, 'accepted', $3, r.manifest_sha256, 'family_app', $4, '2026-09-01' from package_revision r where r.id = $1`,
        [rev.revisionId, kind, words, label],
      );
    expect(refused(await insert("owner_acceptance", "Acceptation", "editorial_owner"))).toBe("42501:");
    expect(refused(await insert("fixture_authorization", "[FICTIF] x", "fixture:editorial_owner"))).toMatch(/^23514:/);
    // A rehearsal authorisation written WITHOUT the decision function has no attestation: refused at commit.
    const raw = await attempt(
      w.t.fixtureUrl,
      `insert into owner_decision (package_revision_id, package_id, content_origin, curriculum_revision_id, academic_year_id, decision_kind, decision, owner_words, bound_manifest_sha256, visibility_scope, recorded_by_label, decided_on)
       select r.id, r.package_id, r.content_origin, r.curriculum_revision_id, r.academic_year_id, 'rehearsal_authorization', 'accepted', $2, r.manifest_sha256, 'hidden', 'rehearsal:editorial_owner', '2026-09-01' from package_revision r where r.id = $1`,
      [rev.revisionId, REHEARSAL_OWNER_WORDS],
      { commit: true },
    );
    expect(refused(raw)).toBe("23514:owner_decision_attested");
    expect(await one<{ n: number }>(w.t.fixtureUrl, "select count(*)::int as n from owner_decision")).toEqual({ n: 0 });
  });

  it("fixture content cannot enter a sealed rehearsal database (labelled privileged inserts, rolled back), nor a canonical manifest without its scope", async () => {
    const crev = (await one<{ id: string }>(w.t.fixtureUrl, "select id from curriculum_revision where sealed order by imported_at desc limit 1")).id;
    const manifest = (origin: string, pkg: string, extra: Record<string, unknown>) =>
      JSON.stringify({ packageId: pkg, revisionNo: 1, contentOrigin: origin, curriculumRevisionId: crev, month: "2026-11", levels: ["PS", "GS"], lessons: [{ level: "PS", date: "2026-11-02", contentSha256: "a".repeat(64) }], ...extra });
    const tryRevision = async (origin: string, pkg: string, extra: Record<string, unknown>) => {
      const c = new pg.Client({ connectionString: w.t.fixtureUrl });
      await c.connect();
      try {
        await c.query("begin");
        await c.query("insert into monthly_package (id, academic_year_id, curriculum_revision_id, month, levels, content_origin) values ($1, '2026-2027', $2, '2026-11', array['PS','GS'], $3)", [pkg, crev, origin]);
        await c.query(
          "insert into package_revision (package_id, content_origin, curriculum_revision_id, academic_year_id, revision_no, manifest, manifest_sha256) values ($1, $2, $3, '2026-2027', 1, $4::jsonb, public.teka_jsonb_sha256($4::jsonb))",
          [pkg, origin, crev, manifest(origin, pkg, extra)],
        );
        return "inserted";
      } catch (e) {
        const x = e as { code?: string; constraint?: string };
        return `${x.code ?? "error"}:${x.constraint ?? ""}`;
      } finally {
        await c.query("rollback").catch(() => undefined);
        await c.end();
      }
    };
    expect(await tryRevision("fictional_fixture", "TK-PKG-2026-11-FICTIF", {})).toBe("23514:package_revision_execution_scope");
    expect(await tryRevision("canonical", "TK-PKG-2026-11", { lessonRules: "teka-lesson-rules/2" })).toBe("23514:package_revision_execution_scope");
    expect(await tryRevision("canonical", "TK-PKG-2026-11", { lessonRules: "teka-lesson-rules/2", executionScope: "canonical_local" })).toBe("23514:package_revision_execution_scope");
    expect(await one<{ s: string | null }>(w.t.fixtureUrl, "select public.teka_manifest_execution_scope('{\"contentOrigin\":\"canonical\"}'::jsonb) as s")).toEqual({ s: null });
    expect(await one<{ n: number }>(w.t.fixtureUrl, "select count(*)::int as n from monthly_package where id like 'TK-PKG-2026-11%'")).toEqual({ n: 0 });
  });

  it("the route is CLOSED when the mode does not match the SQL class (fixture mode on this sealed database)", async () => {
    configureApp(w.t, "fixture");
    try {
      // The reserved staff-area answer of an MFA staff session (Phase 3B), exactly as when the feature is off.
      expect(await code(await ed.get(w.ped, "/packages"))).toEqual([403, "staff_functions_unavailable"]);
    } finally {
      configureApp(w.t, "canonical_rehearsal");
    }
    expect((await ed.get(w.ped, "/packages")).status).toBe(200);
  });

  it("two owners decide the same presentation-ready revision concurrently: exactly one rehearsal authorisation; the other is refused, nothing duplicated", async () => {
    const rev = (await fx<{ id: string; sha: string; no: number }>(w.t, "select id::text, manifest_sha256 as sha, revision_no as no from package_revision where package_id = 'TK-PKG-2026-09-ESSAI' order by revision_no desc limit 1"))[0]!;
    const r: Revision = { packageId: "TK-PKG-2026-09-ESSAI", revisionId: rev.id, sha: rev.sha, revisionNo: rev.no };
    await makeReadyRehearsal(w, r);
    const second: Staff = w.both;
    const p1 = await present(w, r, w.owner);
    const p2 = await present(w, r, second);
    await stepUp(w, w.owner);
    await stepUp(w, second);
    const lock = await holdTracked(w.t, "select pg_advisory_xact_lock(hashtextextended($1, 0))", [`teka.editorial.v1:package:${r.packageId}`]);
    const body = { manifestSha256: r.sha, decision: "accepted", acceptedScope: null, visibility: "hidden", ownerWords: REHEARSAL_OWNER_WORDS };
    const a = ed.post(w.owner, `/presentations/${p1}/decision`, body);
    await waitForLockWaiters(w.t, 1);
    const b = ed.post(second, `/presentations/${p2}/decision`, body);
    await waitForLockWaiters(w.t, 2);
    await lock.release();
    const statuses = [(await a).status, (await b).status].sort();
    expect(statuses).toEqual([201, 409]);
    expect(await one<{ n: number }>(w.t.fixtureUrl, "select count(*)::int as n from owner_decision where package_revision_id = $1", [r.revisionId])).toEqual({ n: 1 });
  });

  it("a grant revoked while a rehearsal finding waits for the package key: the request linearises first, the revocation then ends the session (401 afterwards)", async () => {
    const rev = (await fx<{ id: string; sha: string }>(w.t, "select id::text, manifest_sha256 as sha from package_revision where package_id = 'TK-PKG-2026-09-ESSAI' order by revision_no desc limit 1"))[0]!;
    const lock = await holdTracked(w.t, "select pg_advisory_xact_lock(hashtextextended($1, 0))", ["teka.editorial.v1:package:TK-PKG-2026-09-ESSAI"]);
    const f = ed.post(w.ped, `/revisions/${rev.id}/findings`, { manifestSha256: rev.sha, severity: "minor", category: "other", body: "Remarque de répétition." }, randomUUID());
    await waitForLockWaiters(w.t, 1);
    const revoke = attempt(w.t.migratorUrl, "update staff_role_grant set revoked_at = now(), revoked_by_operator = 'local-test-operator', revoke_reason = 'race' where user_id = $1 and revoked_at is null", [w.ped.userId], {
      commit: true,
    });
    await waitForLockWaiters(w.t, 2);
    await lock.release();
    const fr = await f;
    expect(refused(await revoke)).toBe("ok");
    // The request held the adult's session row first: it commits BEFORE the revocation (no 40P01).
    expect(fr.status).toBe(201);
    expect((await ed.get(w.ped, "/packages")).status).toBe(401);
  });
});

/* ---------------------------------------------- Native05b item 3: the bracketed marker policy */
describe("the reserved BRACKETED marker policy on the effective rules/2 path: ordinary « FICTIF » words import; markers are refused; rules/1 history unchanged", () => {
  rehearsalWorld("rhmarker", (world) => {
    w = world;
    return Promise.resolve(true);
  });

  it("SQL helpers on the stored projection: rules/2 accepts an ordinary uppercase word in a canonical title, refuses the bracketed marker (any case); the frozen rules/1 helper still refuses the word", async () => {
    const crev = (await one<{ id: string }>(w.t.fixtureUrl, "select id from curriculum_revision where sealed order by imported_at desc limit 1")).id;
    const [base] = await rehearsalMonthLessons(w.t, "2026-09", { levels: ["PS"] });
    const issues = async (title: string, rules: "v1" | "v2") => {
      const doc = JSON.stringify({ ...base!, title });
      const q =
        rules === "v2"
          ? "select public.teka_editorial_lesson_issues($1::jsonb, $2, $3, $4::date, 'teka-lesson-rules/2') as i"
          : "select public.teka_editorial_lesson_issues($1::jsonb, $2, $3, $4::date) as i";
      return (await one<{ i: string[] }>(w.t.fixtureUrl, q, [doc, crev, base!.level, base!.date])).i;
    };
    expect(await issues(`${REHEARSAL_PREFIX}LE LOUP FICTIF`, "v2")).toEqual([]);
    expect(await issues(`${REHEARSAL_PREFIX}Le loup fictif`, "v2")).toEqual([]);
    for (const t of [`${REHEARSAL_PREFIX}[FICTIF] x`, `${REHEARSAL_PREFIX}x [ fictif ]`]) expect([t, await issues(t, "v2")]).toEqual([t, ["canonical_fixture_label"]]);
    expect(await issues(`${REHEARSAL_PREFIX}LE LOUP FICTIF`, "v1")).toContain("canonical_fixture_label");
  });

  it("a complete rehearsal month whose titles, texts and asset description use the ordinary word in capitals imports (201, technical gate passed); a nested bracketed marker is refused and writes nothing", async () => {
    expect((await ed.post(w.ped, "/packages", { month: "2026-09", levels: ["PS", "GS"] })).status).toBe(201);
    const lessons = (await rehearsalMonthLessons(w.t, "2026-09", { illustrate: R_ASSET.mediaSha256 })).map((l) => ({
      ...l,
      title: `${l.title} — le loup FICTIF`,
      childSentence: "Le loup FICTIF dort ; le chat fictif joue.",
    }));
    const asset = { ...rehearsalAssetBody(), altFr: `${REHEARSAL_PREFIX}Un loup FICTIF dessiné à côté d’un enfant.` };
    await unchangedEditorial(w.t, async () => {
      const nested = lessons.map((l, i) => (i === 2 ? { ...l, activities: l.activities.map((a, k) => (k === 0 ? { ...a, steps: ["Étape [ Fictif ] interdite."] } : a)) } : l));
      expect(await code(await ed.post(w.ped, "/packages/TK-PKG-2026-09-ESSAI/revisions", { expectedLatestRevisionNo: 0, lessons: nested, assets: [asset] }))).toEqual([422, "import_invalid"]);
      const badAsset = { ...asset, licence: null, provenanceReference: `${asset.provenanceReference} [FICTIF]` };
      expect((await code(await ed.post(w.ped, "/packages/TK-PKG-2026-09-ESSAI/revisions", { expectedLatestRevisionNo: 0, lessons, assets: [badAsset] })))[0]).toBe(422);
    });
    const r = await ed.post(w.ped, "/packages/TK-PKG-2026-09-ESSAI/revisions", { expectedLatestRevisionNo: 0, lessons, assets: [asset] });
    expect(r.status).toBe(201);
    expect((await json<{ technicalGate: boolean; lessonCount: number }>(r))).toMatchObject({ technicalGate: true, lessonCount: 44 });
    expect(await one<{ n: number }>(w.t.fixtureUrl, "select count(*)::int as n from editorial_asset_descriptor where alt_fr like '%loup FICTIF%'")).toEqual({ n: 1 });
  });
});

/* ------------------------------------- Native05b item 8: stale presentations and fresh proofs */
describe("rehearsal staleness: an old presentation is refused after a new finding, a new resolution or a new revision; fresh proofs expire (also during a wait) and are single-use", () => {
  rehearsalWorld("rhstale", (world) => {
    w = world;
    return Promise.resolve(true);
  });
  let r1: Revision;
  const body = (rev: Revision, visibility: "hidden" | "family_app" = "hidden") => ({ manifestSha256: rev.sha, decision: "accepted", acceptedScope: null, visibility, ownerWords: REHEARSAL_OWNER_WORDS });
  const decisions = async (rev: Revision) => (await one<{ n: number }>(w.t.fixtureUrl, "select count(*)::int as n from owner_decision where package_revision_id = $1", [rev.revisionId])).n;
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  it("a NEW finding after the presentation: the old presentation is stale (409), nothing is decided and the proof is not consumed", async () => {
    r1 = await importRehearsalMonth(w, "2026-09");
    await makeReadyRehearsal(w, r1);
    const pid = await present(w, r1);
    expect((await ed.post(w.owner, `/revisions/${r1.revisionId}/findings`, { manifestSha256: r1.sha, severity: "minor", category: "other", body: "Répétition : nouvelle remarque après la présentation." })).status).toBe(201);
    await stepUp(w, w.owner);
    expect(await code(await ed.post(w.owner, `/presentations/${pid}/decision`, body(r1)))).toEqual([409, "presentation_stale"]);
    expect(await decisions(r1)).toBe(0);
    expect(await one<{ n: number }>(w.t.fixtureUrl, "select count(*)::int as n from auth_step_up where session_id = $1 and consumed_at is null and method = 'password_totp'", [w.owner.sessionId])).toEqual({ n: 1 });
  });

  it("a NEW resolution (QA evidence) after the presentation: that presentation is stale too, nothing is decided", async () => {
    const pid = await present(w, r1);
    const f = (await fx<{ id: string }>(w.t, "select id::text from editorial_finding where package_revision_id = $1", [r1.revisionId]))[0]!;
    expect((await ed.post(w.ped, `/findings/${f.id}/resolution`, { resolution: "wont_fix", note: "Répétition : sans suite simulée.", resolvedInPackageRevisionId: null })).status).toBe(200);
    expect(await code(await ed.post(w.owner, `/presentations/${pid}/decision`, body(r1)))).toEqual([409, "presentation_stale"]);
    expect(await decisions(r1)).toBe(0);
  });

  it("a NEW revision after the presentation: the old presentation cannot decide (409 revision_not_latest), and nothing is decided on either revision", async () => {
    const pid = await present(w, r1);
    const r2 = await importRehearsalMonth(w, "2026-09", { create: false, expected: 1, variant: "r2" });
    expect(await code(await ed.post(w.owner, `/presentations/${pid}/decision`, body(r1)))).toEqual([409, "revision_not_latest"]);
    expect([await decisions(r1), await decisions(r2)]).toEqual([0, 0]);
    r1 = r2;
  });

  it("an expired proof (older than 600 s) is refused; a fresh one decides; it is then CONSUMED (a second protected action needs a new one)", async () => {
    await makeReadyRehearsal(w, r1);
    const pid = await present(w, r1);
    expect(await age(w.t, "update auth_step_up set verified_at = verified_at - interval '601 seconds' where session_id = $1 and consumed_at is null", [w.owner.sessionId])).toBeGreaterThan(0);
    expect(await code(await ed.post(w.owner, `/presentations/${pid}/decision`, body(r1, "family_app")))).toEqual([403, "step_up_required"]);
    await stepUp(w, w.owner);
    const d = await ed.post(w.owner, `/presentations/${pid}/decision`, body(r1, "family_app"));
    expect(d.status).toBe(201);
    expect((await json<{ decisionKind: string }>(d)).decisionKind).toBe("rehearsal_authorization");
    // One-time use: the proof was consumed by the decision.
    expect(await code(await ed.post(w.owner, `/revisions/${r1.revisionId}/withdrawals`, { manifestSha256: r1.sha, lessons: null, reason: "Répétition : retrait simulé." }))).toEqual([403, "step_up_required"]);
  });

  it("FRESH CLOCK after a wait: a proof valid when the withdrawal starts but expired once the package lock is granted is refused (and kept); positive control just inside the window", async () => {
    await stepUp(w, w.owner);
    expect(
      await age(
        w.t,
        "update auth_step_up set verified_at = clock_timestamp() - interval '596 seconds' where session_id = $1 and consumed_at is null and method = 'password_totp' and verified_at > now() - interval '60 seconds'",
        [w.owner.sessionId],
      ),
    ).toBe(1);
    const lock = await holdTracked(w.t, "select pg_advisory_xact_lock(hashtextextended($1, 0))", [`teka.editorial.v1:package:${r1.packageId}`]);
    const pending = ed.post(w.owner, `/revisions/${r1.revisionId}/withdrawals`, { manifestSha256: r1.sha, lessons: null, reason: "Répétition : retrait simulé." });
    await waitForLockWaiters(w.t, 1);
    await sleep(6_000);
    await lock.release();
    expect(await code(await pending)).toEqual([403, "step_up_required"]);
    expect(await one<{ n: number }>(w.t.fixtureUrl, "select count(*)::int as n from editorial_publication_event where package_revision_id = $1 and kind = 'withdrawn'", [r1.revisionId])).toEqual({ n: 0 });
    await stepUp(w, w.owner);
    expect(
      await age(
        w.t,
        "update auth_step_up set verified_at = clock_timestamp() - interval '590 seconds' where session_id = $1 and consumed_at is null and method = 'password_totp' and verified_at > now() - interval '60 seconds'",
        [w.owner.sessionId],
      ),
    ).toBe(1);
    const lock2 = await holdTracked(w.t, "select pg_advisory_xact_lock(hashtextextended($1, 0))", [`teka.editorial.v1:package:${r1.packageId}`]);
    const ok = ed.post(w.owner, `/revisions/${r1.revisionId}/withdrawals`, { manifestSha256: r1.sha, lessons: null, reason: "Répétition : retrait simulé." });
    await waitForLockWaiters(w.t, 1);
    await sleep(1_000);
    await lock2.release();
    expect((await ok).status).toBe(200);
  });
});
