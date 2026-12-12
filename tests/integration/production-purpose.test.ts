/**
 * OVH production readiness S3 (migration 0023) on REAL PostgreSQL 17: the canonical_production purpose, its seal and
 * first-role procedure, the production editorial workflow at the SQL boundary, family availability, and the restore /
 * rename closure.
 *
 * LAB-ONLY. The production class exists only for a database named EXACTLY teka_production, which no local guard lets
 * the ordinary harness create. This file therefore runs ONLY when BOTH hold:
 *   - TEKA_PRODUCTION_PURPOSE_LAB=1, and
 *   - the admin connection's cluster is the dedicated disposable lab cluster (cluster_name = 'teka_s3_lab', started
 *     for this purpose) holding NO teka_dev database.
 * Otherwise every case is skipped (the ordinary CI / local clusters never get a teka_production database). It never
 * targets the canonical local database, the canonical app, Mailpit or any remote host.
 *
 * Accounts are LAB accounts on the reserved `.invalid` TLD (RFC 6761; the production procedure refuses `.test`), mail
 * goes to the harness's recording mailer, and lesson texts are mechanically generated LAB content (no reserved marker;
 * titles say « laboratoire »). Nothing here is genuine content or a genuine owner decision.
 *
 * Editorial actions are exercised as the runtime role teka_app with the real request context (setContext) of REAL
 * staff sessions (registration, verification, production first-role procedure, TOTP enrolment, password_totp sign-in,
 * step-up through the real routes): the app's editorial routes need TEKA_ENV=production with the pinned endpoint,
 * which a lab cannot provide; the SQL definers are the authority the routes call.
 */
import { randomBytes } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { importCurriculumOnClient } from "../../scripts/curriculum/import-lib";
import { runMigrationsOnClient } from "../../scripts/db/migrate-lib";
import { ProductionDbError } from "../../scripts/db/production/production-db";
import { productionProvisionRole, productionSeal } from "../../scripts/db/production/purpose-lib";
import { APP_ROLE, ensureRoles, MIGRATOR_ROLE, readRolePasswords } from "../../scripts/db/roles";
import { PARTICIPATION_STATEMENT } from "../../scripts/operator/provision-editorial-lib";
import { rehearsalLesson } from "../fixtures/editorial/rehearsal";
import { createDbHandle } from "@/server/db/client";
import { EXPECTED_SCHEMA_RELEASE, PRODUCTION_PROBE, productionReady } from "@/server/health";
import type { SlotTag } from "@/shared/contracts/lesson";
import { createHarness, GOOD_PASSWORD, type Harness } from "./helpers/auth-harness";
import { advanceTotp } from "./helpers/editorial";
import { SIGN_UP_CONSENT, resetRateLimits, resolutionFor, verifiedAdult } from "./helpers/flows";
import { codeAt, enrol, mfaSignIn } from "./helpers/mfa";
import { setContext } from "./helpers/rls";
import { requireEnv, type TestDb } from "./helpers/test-db";

const LAB = process.env.TEKA_PRODUCTION_PURPOSE_LAB === "1";
const PROD = "teka_production";

type Outcome = { ok: true; r: Record<string, unknown> } | { ok: false; code: string; constraint?: string };
const refused = (o: Outcome) => (o.ok ? "ok" : `${o.code}:${o.constraint ?? ""}`);
type Staff = { email: string; userId: string; sessionId: string; cookie: string; secret: string };

const urlFor = (adminUrl: string, role: string | null, password: string | null, db: string) => {
  const u = new URL(adminUrl);
  if (role) u.username = role;
  if (password !== null) u.password = password;
  u.pathname = `/${db}`;
  return u.toString();
};

async function withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

/** One statement in its own transaction, as `url`'s role, optionally with a staff context; outcome or SQLSTATE:constraint. */
async function attempt(url: string, statement: string, params: unknown[] = [], who?: { userId: string; sessionId: string }, commit = true): Promise<Outcome> {
  return withClient(url, async (c) => {
    try {
      await c.query("begin");
      if (who) await setContext(c, who);
      const r = await c.query<{ r: Record<string, unknown> }>(statement, params);
      await c.query(commit ? "commit" : "rollback");
      return { ok: true, r: r.rows[0]?.r ?? r.rows[0] ?? {} };
    } catch (e) {
      await c.query("rollback").catch(() => undefined);
      const x = e as { code?: string; constraint?: string };
      return { ok: false, code: x.code ?? "error", constraint: x.constraint };
    }
  });
}

const labEmail = (label: string) => `${label}.${randomBytes(3).toString("hex")}@prodlab.invalid`;

describe.skipIf(!LAB)("migration 0023 in the dedicated disposable lab cluster: canonical_production end to end", () => {
  let adminUrl = "";
  let adminProd = "";
  let appProd = "";
  let migProd = "";
  let sysid = "";
  let handle: ReturnType<typeof createDbHandle> | null = null;
  let h: Harness;
  const staff: Record<"ped" | "owner" | "sa", Staff> = {} as never;
  let parent: { email: string; userId: string; sessionId: string } | null = null;
  const extraDbs: string[] = [];

  const admin = <T extends pg.QueryResultRow>(statement: string, params: unknown[] = [], db = PROD) =>
    withClient(urlFor(adminUrl, null, null, db), (c) => c.query<T>(statement, params)).then((r) => r.rows);
  const klass = async (db = PROD) =>
    withClient(urlFor(adminUrl, MIGRATOR_ROLE, readRolePasswords().migrator, db), (c) => c.query<{ c: string }>("select public.teka_database_purpose_class() as c")).then((r) => r.rows[0]!.c);

  /** The lab-cluster guard: never create or drop teka_production anywhere else. */
  async function assertLabCluster(): Promise<void> {
    const rows = await withClient(adminUrl, (c) =>
      c.query<{ name: string; dev: boolean }>("select current_setting('cluster_name') as name, exists (select 1 from pg_database where datname = 'teka_dev') as dev"),
    );
    if (rows.rows[0]?.name !== "teka_s3_lab" || rows.rows[0]?.dev !== false) throw new Error("not the dedicated disposable lab cluster: refusing");
  }

  async function freshProductionDb(): Promise<void> {
    await assertLabCluster();
    await withClient(adminUrl, async (c) => {
      await c.query(`DROP DATABASE IF EXISTS ${PROD} WITH (FORCE)`);
      await c.query(`CREATE DATABASE ${PROD} OWNER ${MIGRATOR_ROLE} ENCODING 'UTF8' TEMPLATE template0`);
      await c.query(`REVOKE ALL ON DATABASE ${PROD} FROM PUBLIC`);
      await c.query(`GRANT CONNECT, TEMPORARY ON DATABASE ${PROD} TO ${MIGRATOR_ROLE}`);
      await c.query(`GRANT CONNECT ON DATABASE ${PROD} TO ${APP_ROLE}`);
    });
    await withClient(migProd, async (c) => {
      await runMigrationsOnClient(c);
      await importCurriculumOnClient(c);
    });
  }

  beforeAll(async () => {
    adminUrl = requireEnv("DATABASE_ADMIN_URL");
    await assertLabCluster();
    const pw = readRolePasswords();
    await ensureRoles(adminUrl, pw);
    adminProd = urlFor(adminUrl, null, null, PROD);
    appProd = urlFor(adminUrl, APP_ROLE, pw.app, PROD);
    migProd = urlFor(adminUrl, MIGRATOR_ROLE, pw.migrator, PROD);
    await freshProductionDb();
    sysid = (await admin<{ id: string }>("select system_identifier::text as id from pg_catalog.pg_control_system()"))[0]!.id;
  }, 300_000);

  afterAll(async () => {
    vi.useRealTimers();
    await handle?.pool.end().catch(() => undefined);
    if (!LAB) return;
    await assertLabCluster();
    await withClient(adminUrl, async (c) => {
      for (const d of extraDbs) await c.query(`DROP DATABASE IF EXISTS ${d} WITH (FORCE)`);
      await c.query(`DROP DATABASE IF EXISTS ${PROD} WITH (FORCE)`);
    });
  });

  /* ------------------------------------------------------------------------------------------- the seal */
  describe("the seal", () => {
    it("a fresh teka_production reads closed before the seal; the migrations end at the expected schema release", async () => {
      expect(await klass()).toBe("closed");
      const r = await attempt(appProd, "select public.teka_schema_release() as r");
      expect(r.ok && r.r).toBe(EXPECTED_SCHEMA_RELEASE);
      // 25 since V2 Phase 02 (the additive 0024, separate V2 schema), 26 since V2 Phase 03 (the additive 0025_v2_pilot,
      // separate schema teka_v2_pilot); the legacy marker above is still 0023, so the readiness case below proves a
      // database at 0025 is READY for the 0023-level production code. 31 since 07-C (0028 history, 0029 security, 0030 local
      // Superadmin console), 32 since 07-D.1 (0031 not-assessed side table), 33 since 09-A (0032 pilot programme), 34 since 10-A (0033 school-year window); this lab-only test is skipped by default.
      expect((await admin<{ n: number }>("select count(*)::int as n from drizzle.__drizzle_migrations"))[0]!.n).toBe(34);
      expect(EXPECTED_SCHEMA_RELEASE).toBe("0023_production_purpose");
    });

    it("N1 a superuser cannot seal production (only the session and current role teka_migrator)", async () => {
      expect(refused(await attempt(adminProd, "insert into public.database_purpose (id, purpose) values (1, 'canonical_production')"))).toBe("23514:database_purpose_seal");
    });

    it("N2 the seal refuses a supplied binding (name / identifier), never re-binds", async () => {
      expect(refused(await attempt(migProd, "insert into public.database_purpose (id, purpose, database_name) values (1, 'canonical_production', 'teka_production')"))).toBe(
        "23514:database_purpose_seal_binding",
      );
      expect(refused(await attempt(migProd, "insert into public.database_purpose (id, purpose, system_identifier) values (1, 'canonical_production', $1)", [sysid]))).toBe(
        "23514:database_purpose_seal_binding",
      );
    });

    it("N3 the local purposes cannot be sealed on teka_production", async () => {
      expect(refused(await attempt(migProd, "insert into public.database_purpose (id, purpose) values (1, 'canonical_local')"))).toBe("23514:database_purpose_seal");
      expect(refused(await attempt(migProd, "insert into public.database_purpose (id, purpose) values (1, 'canonical_rehearsal')"))).toBe("23514:database_purpose_seal");
    });

    it("N4 --execute needs the owner-recorded identifier; a WRONG one keeps nothing (same transaction)", async () => {
      await withClient(migProd, async (c) => {
        await expect(productionSeal(c, { execute: true, expectedSystemIdentifier: null })).rejects.toMatchObject({ code: "system_identifier_required" });
        await expect(productionSeal(c, { execute: true, expectedSystemIdentifier: "1" })).rejects.toBeInstanceOf(ProductionDbError);
      });
      expect((await admin<{ n: number }>("select count(*)::int as n from public.database_purpose"))[0]!.n).toBe(0);
      expect(await klass()).toBe("closed");
    });

    it("P1 dry run: eligible now, nothing kept; P2 the owner's seal; P3 replay is already_sealed", async () => {
      await withClient(migProd, async (c) => {
        const dry = await productionSeal(c, { execute: false, expectedSystemIdentifier: sysid });
        expect(dry).toMatchObject({ status: "dry_run", currentClass: "closed", eligibleNow: true, blockers: [], systemIdentifierRecorded: true });
        expect(await productionSeal(c, { execute: true, expectedSystemIdentifier: sysid })).toEqual({ status: "sealed", currentClass: "canonical_production" });
        expect(await productionSeal(c, { execute: false, expectedSystemIdentifier: sysid })).toEqual({ status: "already_sealed", currentClass: "canonical_production" });
      });
      expect(await klass()).toBe("canonical_production");
      const row = (await admin<{ database_name: string; system_identifier: string; sealed_by: string }>("select database_name, system_identifier, sealed_by from public.database_purpose"))[0]!;
      expect(row).toEqual({ database_name: PROD, system_identifier: sysid, sealed_by: MIGRATOR_ROLE });
    });

    it("N5 the seal is immutable for every role (update, delete, truncate)", async () => {
      for (const url of [migProd, adminProd]) {
        expect((await attempt(url, "update public.database_purpose set purpose = 'canonical_local'")).ok).toBe(false);
        expect((await attempt(url, "delete from public.database_purpose")).ok).toBe(false);
        expect((await attempt(url, "truncate public.database_purpose")).ok).toBe(false);
      }
      expect(refused(await attempt(appProd, "insert into public.database_purpose (id, purpose) values (2, 'canonical_production')"))).toBe("42501:");
    });

    it("readiness: the production probe as teka_app is READY; as the migrator it is not", async () => {
      const probe = async (url: string) =>
        withClient(url, async (c) => {
          const x = (await c.query<{ database: string; cur_user: string; ses_user: string; privileged: boolean; purpose_class: string; schema_release: string; v2_objects: number }>(PRODUCTION_PROBE)).rows[0]!;
          return productionReady({ database: x.database, currentUser: x.cur_user, sessionUser: x.ses_user, privileged: x.privileged, purposeClass: x.purpose_class, schemaRelease: x.schema_release, v2Objects: x.v2_objects });
        });
      expect(await probe(appProd)).toBe(true);
      expect(await probe(migProd)).toBe(false);
    });
  });

  /* --------------------------------------------------------------------------- the first-role procedure */
  describe("the production first-role procedure and the staff sessions", () => {
    beforeAll(() => {
      handle = createDbHandle(appProd, 6);
      h = createHarness({ handle } as unknown as TestDb);
    }, 120_000);

    const provision = (email: string, role: string, execute: boolean, extra: { confirm?: string; participation?: string } = {}) =>
      withClient(migProd, (c) =>
        productionProvisionRole(c, { email, role, reason: "Laboratoire S3 (compte de laboratoire)", operator: "lab-operator", execute, confirm: extra.confirm, participation: extra.participation }),
      );

    async function staffMember(label: string, role: "pedagogical_admin" | "editorial_owner" | "superadmin"): Promise<Staff> {
      await resetRateLimits(h);
      const email = labEmail(label);
      const { actor } = await verifiedAdult(h, email);
      expect(await provision(email, role, false)).toMatchObject({ status: "dry_run", role, purpose: "canonical_production" });
      const g = await provision(email, role, true, { confirm: email, participation: PARTICIPATION_STATEMENT });
      expect(g).toMatchObject({ status: "granted", role, purpose: "canonical_production" });
      expect(await provision(email, role, true, { confirm: email, participation: PARTICIPATION_STATEMENT })).toMatchObject({ status: "already_granted" });
      const { secret } = await enrol(h, { email, userId: actor.userId });
      advanceTotp(1);
      const s = await mfaSignIn(h, email, secret, 1);
      expect(s.res.status).toBe(200);
      const r = await resolutionFor(h, s.cookie);
      if (r.kind !== "actor") throw new Error("staff sign-in did not yield a session");
      return { email, userId: actor.userId, sessionId: r.actor.sessionId, cookie: s.cookie, secret };
    }

    it("P4 grants editorial_owner, pedagogical_admin and a bounded superadmin to verified lab accounts; audit names no address", async () => {
      staff.ped = await staffMember("ped", "pedagogical_admin");
      staff.owner = await staffMember("owner", "editorial_owner");
      staff.sa = await staffMember("sa", "superadmin");
      const audit = await admin<{ action: string; metadata: Record<string, unknown>; reason: string; actor_label: string; target_id: string }>(
        "select action, metadata, reason, actor_label, target_id::text from audit_event where action in ('staff.editorial_role.provisioned', 'staff.role.provisioned') order by id",
      );
      expect(audit.map((a) => [a.action, a.metadata.role, a.metadata.purpose, a.metadata.participation, a.metadata.procedure])).toEqual([
        ["staff.editorial_role.provisioned", "pedagogical_admin", "canonical_production", "attested_by_operator", "production_first_role"],
        ["staff.editorial_role.provisioned", "editorial_owner", "canonical_production", "attested_by_operator", "production_first_role"],
        ["staff.role.provisioned", "superadmin", "canonical_production", "attested_by_operator", "production_first_role"],
      ]);
      expect(JSON.stringify(audit)).not.toMatch(/@prodlab\.invalid/);
    });

    it("N6 refusals: .test address, unknown role, missing participation, unverified account", async () => {
      await expect(provision("x@exemple.test", "editorial_owner", false)).rejects.toMatchObject({ code: "fictional_in_canonical" });
      await expect(provision(labEmail("r"), "household_owner", false)).rejects.toMatchObject({ code: "role_not_provisionable" });
      const e = labEmail("np");
      await expect(provision(e, "editorial_owner", true, { confirm: e })).rejects.toMatchObject({ code: "participation_not_attested" });
      await resetRateLimits(h);
      const u = labEmail("unverified");
      expect((await h.call("POST", "/api/v1/auth/sign-up/email", { body: { email: u, password: GOOD_PASSWORD, consent: SIGN_UP_CONSENT } })).status).toBe(200);
      await expect(provision(u, "editorial_owner", false)).rejects.toMatchObject({ code: "adult_not_verified" });
    });

    it("a parent account of the families' side (no staff role)", async () => {
      await resetRateLimits(h);
      const email = labEmail("parent");
      const { actor } = await verifiedAdult(h, email);
      parent = { email, userId: actor.userId, sessionId: actor.sessionId };
    });
  });

  /* ------------------------------------------------------------------------- the production workflow */
  describe("the production editorial workflow at the SQL boundary (teka_app with real staff contexts)", () => {
    const who = (s: Staff) => ({ userId: s.userId, sessionId: s.sessionId });
    const call = (s: Staff | null, expr: string, params: unknown[] = []) => attempt(appProd, `select ${expr} as r`, params, s ? who(s) : undefined);
    const revs: Record<string, { id: string; sha: string }> = {};

    async function labLessons(month: string, mutate?: (l: Record<string, unknown>) => void): Promise<Record<string, unknown>[]> {
      const slots = await admin<{ level: "PS" | "GS"; date: string }>(
        "select s.level, s.date::text as date from lesson_slot s join curriculum_revision r on r.id = s.curriculum_revision_id and r.sealed where s.month = $1 order by 1, 2",
        [month],
      );
      const out: Record<string, unknown>[] = [];
      for (const s of slots) {
        const tags = await admin<{ kind: SlotTag["kind"]; competency_id: string; readiness_check: boolean }>(
          "select t.kind, t.competency_id, t.readiness_check from lesson_slot_tag t join curriculum_revision r on r.id = t.curriculum_revision_id and r.sealed where t.level = $1 and t.date = $2::date",
          [s.level, s.date],
        );
        const l = rehearsalLesson(s.level, s.date, tags.map((x) => ({ kind: x.kind, competencyId: x.competency_id, readinessCheck: x.readiness_check }))) as unknown as Record<string, unknown>;
        l.title = `Guide de laboratoire de production ${s.level} ${s.date}`;
        mutate?.(l);
        out.push(l);
      }
      return out;
    }

    async function stepUp(s: Staff): Promise<void> {
      advanceTotp(1);
      const r = await h.call("POST", "/api/v1/account/step-up", { cookie: s.cookie, body: { password: GOOD_PASSWORD, totpCode: await codeAt(s.secret, 1) } });
      expect(r.status).toBe(200);
    }

    async function acceptMonth(month: string): Promise<{ id: string; sha: string; decision: Record<string, unknown> }> {
      const pkg = `TK-PKG-${month}`;
      const c = await call(staff.ped, "public.teka_editorial_create_package($1, array['PS','GS'])", [month]);
      expect(c.ok && c.r).toMatchObject({ packageId: pkg, contentOrigin: "canonical", executionScope: "canonical_production" });
      const imp = await call(staff.ped, "public.teka_editorial_import_revision($1, 0, $2::jsonb, '[]'::jsonb)", [pkg, JSON.stringify(await labLessons(month))]);
      if (!imp.ok) throw new Error(`import refused ${refused(imp)}`);
      expect(imp.r).toMatchObject({ executionScope: "canonical_production", technicalGate: true });
      const rev = { id: String(imp.r.packageRevisionId), sha: String(imp.r.manifestSha256) };
      expect((await call(staff.ped, "public.teka_editorial_transition($1::uuid, $2, 'submit_for_review', null)", [rev.id, rev.sha])).ok).toBe(true);
      for (const g of ["pedagogical", "linguistic", "media"]) {
        const d = await call(staff.ped, "public.teka_editorial_declare_gate($1::uuid, $2, $3, 'pass', null, 'Référence de laboratoire', $4, 'human_self_attested', 'Relecture de laboratoire')", [
          rev.id,
          rev.sha,
          g,
          `Contrôle ${g} de laboratoire`,
        ]);
        expect(d.ok && d.r).toMatchObject({ attribution: "human_self_attested", storedEvidence: true });
      }
      expect((await call(staff.ped, "public.teka_editorial_transition($1::uuid, $2, 'mark_ready_for_owner', null)", [rev.id, rev.sha])).ok).toBe(true);
      const p = await call(staff.owner, "public.teka_editorial_present($1::uuid, $2)", [rev.id, rev.sha]);
      if (!p.ok) throw new Error(`present refused ${refused(p)}`);
      await stepUp(staff.owner);
      const d = await call(staff.owner, "public.teka_editorial_decide($1::uuid, $2, 'accepted', null, 'family_app', $3)", [p.r.presentationId, rev.sha, `J’accepte ce mois de laboratoire ${month}.`]);
      if (!d.ok) throw new Error(`decision refused ${refused(d)}`);
      return { ...rev, decision: d.r };
    }

    it("N7 no month before September: October first is refused (no earliest-package exception)", async () => {
      expect(refused(await call(staff.ped, "public.teka_editorial_create_package('2026-10', array['PS','GS'])"))).toBe("TKE01:editorial_month_not_started");
    });

    it("N8 roles: the owner alone, the bounded Superadmin and a parent cannot author; no context is unauthenticated", async () => {
      expect(refused(await call(staff.owner, "public.teka_editorial_create_package('2026-09', array['PS','GS'])"))).toBe("TKE01:editorial_forbidden");
      expect(refused(await call(staff.sa, "public.teka_editorial_create_package('2026-09', array['PS','GS'])"))).toBe("TKE01:editorial_forbidden");
      expect(refused(await attempt(appProd, "select public.teka_editorial_create_package('2026-09', array['PS','GS']) as r", [], { userId: parent!.userId, sessionId: parent!.sessionId }))).toMatch(
        /^TKE01:editorial_(forbidden|mfa_required|staff_session_required|not_staff)/,
      );
      expect(refused(await call(null, "public.teka_editorial_create_package('2026-09', array['PS','GS'])"))).toBe("TKE01:editorial_unauthenticated");
    });

    it("N9 genuine-content rules in production: reserved markers refused in lessons, declarations and words; attribution required", async () => {
      const c = await call(staff.ped, "public.teka_editorial_create_package('2026-09', array['PS','GS'])");
      expect(c.ok).toBe(true);
      const marked = await labLessons("2026-09", (l) => (l.title = `[ESSAI SYNTHÉTIQUE] ${String(l.title)}`));
      expect(refused(await call(staff.ped, "public.teka_editorial_import_revision('TK-PKG-2026-09', 0, $1::jsonb, '[]'::jsonb)", [JSON.stringify(marked)]))).toBe("TKE01:editorial_reserved_marker");
      // A [FICTIF]-labelled canonical lesson is refused EARLIER by the unchanged rules/2 lesson validator (0021), before
      // the scope-marker check: refused either way, never imported.
      const fictif = await labLessons("2026-09", (l) => (l.title = `[FICTIF] ${String(l.title)}`));
      expect(refused(await call(staff.ped, "public.teka_editorial_import_revision('TK-PKG-2026-09', 0, $1::jsonb, '[]'::jsonb)", [JSON.stringify(fictif)]))).toBe("TKE01:editorial_import_invalid");
      // A reserved marker outside the title (a goal text): the 0023 genuine-content rule of canonical_production.
      const goal = await labLessons("2026-09", (l) => (l.goals = [{ fr: "[ESSAI SYNTHÉTIQUE] objectif" }]));
      expect(refused(await call(staff.ped, "public.teka_editorial_import_revision('TK-PKG-2026-09', 0, $1::jsonb, '[]'::jsonb)", [JSON.stringify(goal)]))).toMatch(
        /^TKE01:editorial_(reserved_marker|import_invalid)$/,
      );
      const imp = await call(staff.ped, "public.teka_editorial_import_revision('TK-PKG-2026-09', 0, $1::jsonb, '[]'::jsonb)", [JSON.stringify(await labLessons("2026-09"))]);
      if (!imp.ok) throw new Error(`import refused ${refused(imp)}`);
      const sep1 = { id: String(imp.r.packageRevisionId), sha: String(imp.r.manifestSha256) };
      revs.sep1 = sep1;
      const manifest = (await admin<{ m: Record<string, unknown> }>("select manifest as m from package_revision where id = $1", [sep1.id]))[0]!.m;
      expect([manifest.contentOrigin, manifest.executionScope]).toEqual(["canonical", "canonical_production"]);
      expect((await call(staff.ped, "public.teka_editorial_transition($1::uuid, $2, 'submit_for_review', null)", [sep1.id, sep1.sha])).ok).toBe(true);
      const gate = (decl: string, attribution: string | null) =>
        call(staff.ped, "public.teka_editorial_declare_gate($1::uuid, $2, 'pedagogical', 'pass', null, 'Référence', $3, $4, 'Relecture de laboratoire')", [sep1.id, sep1.sha, decl, attribution]);
      expect(refused(await gate("Contrôle pédagogique", null))).toBe("TKE01:editorial_attribution_required");
      expect(refused(await gate("[ESSAI SYNTHÉTIQUE] Contrôle", "human_self_attested"))).toBe("TKE01:editorial_reserved_marker");
      expect(refused(await call(staff.ped, "public.teka_editorial_record_finding($1::uuid, $2, 'minor', 'other', null, null, null, 'Remarque', null)", [sep1.id, sep1.sha]))).toBe(
        "TKE01:editorial_attribution_required",
      );
    });

    it("N10 the decision: step-up required, owner only, no reserved marker in the words; P5 a production owner_acceptance publishes", async () => {
      const rev = revs.sep1!;
      for (const g of ["pedagogical", "linguistic", "media"]) {
        expect(
          (await call(staff.ped, "public.teka_editorial_declare_gate($1::uuid, $2, $3, 'pass', null, 'Référence', $4, 'ai_supervisory', 'Relecture assistée de laboratoire')", [rev.id, rev.sha, g, `Contrôle ${g}`])).ok,
        ).toBe(true);
      }
      expect((await call(staff.ped, "public.teka_editorial_transition($1::uuid, $2, 'mark_ready_for_owner', null)", [rev.id, rev.sha])).ok).toBe(true);
      expect(refused(await call(staff.ped, "public.teka_editorial_present($1::uuid, $2)", [rev.id, rev.sha]))).toBe("TKE01:editorial_forbidden");
      const p = await call(staff.owner, "public.teka_editorial_present($1::uuid, $2)", [rev.id, rev.sha]);
      if (!p.ok) throw new Error(`present refused ${refused(p)}`);
      const decide = (s: Staff, words: string) => call(s, "public.teka_editorial_decide($1::uuid, $2, 'accepted', null, 'family_app', $3)", [p.r.presentationId, rev.sha, words]);
      expect(refused(await decide(staff.owner, "J’accepte."))).toBe("TKE01:editorial_step_up_required");
      await stepUp(staff.ped);
      expect(refused(await decide(staff.ped, "J’accepte."))).toBe("TKE01:editorial_forbidden");
      await stepUp(staff.owner);
      expect(refused(await decide(staff.owner, "[ESSAI SYNTHÉTIQUE] J’accepte."))).toBe("TKE01:editorial_reserved_marker");
      await stepUp(staff.owner);
      const d = await decide(staff.owner, "J’accepte ce mois de laboratoire, relu.");
      if (!d.ok) throw new Error(`decision refused ${refused(d)}`);
      expect(d.r).toMatchObject({ decision: "accepted", decisionKind: "owner_acceptance", executionScope: "canonical_production", visibility: "family_app" });
      expect(Number(d.r.publishedLessons)).toBeGreaterThan(0);
      const att = (await admin<{ actor_role: string; step_up: boolean; label: string }>(
        "select a.actor_role, a.step_up_id is not null and a.step_up_verified_at is not null as step_up, d.recorded_by_label as label from owner_decision_attestation a join owner_decision d on d.id = a.owner_decision_id where d.package_revision_id = $1",
        [rev.id],
      ))[0]!;
      expect(att).toEqual({ actor_role: "editorial_owner", step_up: true, label: "editorial_owner" });
      await stepUp(staff.owner);
      expect(refused(await decide(staff.owner, "Encore."))).toBe("TKE01:editorial_state_conflict");
    });

    it("family availability: the production acceptance makes the lessons publishable; a withdrawal closes one", async () => {
      const rows = await admin<{ id: string }>("select id::text from lesson_revision where package_revision_id = $1 order by level, lesson_date", [revs.sep1!.id]);
      const pub = async (id: string) => (await attempt(appProd, "select public.teka_lesson_revision_is_publishable($1::uuid) as r", [id])).ok;
      expect(rows.length).toBeGreaterThan(10);
      const avail = await withClient(appProd, (c) => c.query<{ r: boolean }>("select public.teka_lesson_revision_is_publishable($1::uuid) as r", [rows[0]!.id]));
      expect(avail.rows[0]!.r).toBe(true);
      expect(await pub(rows[0]!.id)).toBe(true);
      const lesson = (await admin<{ level: string; date: string }>("select level, lesson_date::text as date from lesson_revision where id = $1", [rows[0]!.id]))[0]!;
      await stepUp(staff.owner);
      const w = await call(staff.owner, "public.teka_editorial_withdraw($1::uuid, $2, $3::jsonb, $4)", [revs.sep1!.id, revs.sep1!.sha, JSON.stringify([lesson]), "Retrait de sécurité de laboratoire"]);
      expect(w.ok).toBe(true);
      const after = await withClient(appProd, (c) => c.query<{ r: boolean }>("select public.teka_lesson_revision_is_publishable($1::uuid) as r", [rows[0]!.id]));
      expect(after.rows[0]!.r).toBe(false);
      const other = await withClient(appProd, (c) => c.query<{ r: boolean }>("select public.teka_lesson_revision_is_publishable($1::uuid) as r", [rows[1]!.id]));
      expect(other.rows[0]!.r).toBe(true);
    });

    it("month order: October after the production September; November refused until October is accepted, then allowed", async () => {
      expect(refused(await call(staff.ped, "public.teka_editorial_create_package('2026-11', array['PS','GS'])"))).toBe("TKE01:editorial_month_not_started");
      const oct = await acceptMonth("2026-10");
      expect(oct.decision).toMatchObject({ decisionKind: "owner_acceptance", executionScope: "canonical_production" });
      const nov = await call(staff.ped, "public.teka_editorial_create_package('2026-11', array['PS','GS'])");
      expect(nov.ok && nov.r).toMatchObject({ packageId: "TK-PKG-2026-11", executionScope: "canonical_production" });
    });

    it("N11 a local, rehearsal or fixture-scoped record can never be written or counted here (even by a superuser arrangement)", async () => {
      const crev = (await admin<{ id: string; year: string }>("select id, academic_year_id as year from curriculum_revision where sealed order by imported_at desc limit 1"))[0]!;
      const manifest = (scope: string) => JSON.stringify({ packageId: "TK-PKG-2026-12", revisionNo: 1, contentOrigin: "canonical", executionScope: scope, curriculumRevisionId: crev.id, month: "2026-12", levels: ["PS", "GS"], lessonRules: "teka-lesson-rules/2", lessons: [], assets: [] });
      for (const scope of ["canonical_local", "canonical_rehearsal"]) {
        const o = await attempt(
          adminProd,
          `with p as (insert into monthly_package (id, academic_year_id, curriculum_revision_id, month, levels, content_origin) values ('TK-PKG-2026-12', $1, $2, '2026-12', array['PS','GS'], 'canonical') returning id)
           insert into package_revision (package_id, content_origin, curriculum_revision_id, academic_year_id, revision_no, manifest, manifest_sha256)
           select p.id, 'canonical', $2, $1, 1, $3::jsonb, public.teka_jsonb_sha256($3::jsonb) from p returning id`,
          [crev.year, crev.id, manifest(scope)],
          undefined,
          false,
        );
        expect([scope, o.ok]).toEqual([scope, false]);
      }
      // A rehearsal / fixture decision kind on the production September revision: refused by the scope guard.
      for (const kind of ["rehearsal_authorization", "fixture_authorization"]) {
        const o = await attempt(
          adminProd,
          `insert into owner_decision (package_revision_id, package_id, content_origin, curriculum_revision_id, academic_year_id, decision_kind, decision, owner_words, bound_manifest_sha256, visibility_scope, recorded_by_label, decided_on)
           select r.id, r.package_id, r.content_origin, r.curriculum_revision_id, r.academic_year_id, $2, 'accepted', 'x', r.manifest_sha256, 'hidden', 'editorial_owner', current_date from package_revision r where r.id = $1`,
          [revs.sep1!.id, kind],
          undefined,
          false,
        );
        expect([kind, o.ok]).toEqual([kind, false]);
      }
      // The attestation guard: a production attestation by a non-owner role is refused.
      const o = await attempt(
        adminProd,
        `insert into owner_decision_attestation (owner_decision_id, package_revision_id, presentation_id, actor_user_id, actor_role, session_id, security_epoch, step_up_id, step_up_verified_at, decided_at, bound_manifest_sha256)
         select a.owner_decision_id, a.package_revision_id, a.presentation_id, a.actor_user_id, 'pedagogical_admin', a.session_id, a.security_epoch, a.step_up_id, a.step_up_verified_at, a.decided_at, a.bound_manifest_sha256
           from owner_decision_attestation a where a.package_revision_id = $1`,
        [revs.sep1!.id],
        undefined,
        false,
      );
      expect(o.ok).toBe(false);
    });

    it("N12 teka_app writes no content, decision or purpose directly; teka_authz cannot run the readiness constant", async () => {
      for (const t of ["monthly_package", "package_revision", "owner_decision", "owner_decision_attestation", "published_lesson", "database_purpose"]) {
        expect([t, refused(await attempt(appProd, `delete from public.${t}`))]).toEqual([t, "42501:"]);
      }
      const acl = (await admin<{ app: boolean; authz: boolean; editor: boolean }>(
        "select has_function_privilege('teka_app', 'public.teka_schema_release()', 'EXECUTE') as app, has_function_privilege('teka_authz', 'public.teka_schema_release()', 'EXECUTE') as authz, has_function_privilege('teka_editor', 'public.teka_schema_release()', 'EXECUTE') as editor",
      ))[0]!;
      expect(acl).toEqual({ app: true, authz: false, editor: false });
      expect((await admin<{ v: string | null }>("select public.teka_manifest_execution_scope('{\"contentOrigin\":\"canonical\",\"executionScope\":\"canonical_prod\"}'::jsonb) as v"))[0]!.v).toBeNull();
    });
  });

  /* ------------------------------------------------------------------------ restore / rename closure */
  describe("a renamed, copied or restored database reads closed; the seal is never repaired or re-bound", () => {
    let sepLesson = "";
    beforeAll(async () => {
      sepLesson = (await admin<{ id: string }>("select l.id::text from lesson_revision l join published_lesson p on p.lesson_revision_id = l.id order by l.level desc, l.lesson_date desc limit 1"))[0]!.id;
      await handle?.pool.end();
      handle = null;
    });

    it("N13 a renamed production database is closed: no editorial work, no family availability, not ready, never re-sealed", async () => {
      const renamed = `teka_test_prodlab_${randomBytes(4).toString("hex")}`;
      extraDbs.push(renamed);
      await assertLabCluster();
      await withClient(adminUrl, (c) => c.query(`ALTER DATABASE ${PROD} RENAME TO ${renamed}`));
      try {
        expect(await klass(renamed)).toBe("closed");
        const app = urlFor(adminUrl, APP_ROLE, readRolePasswords().app, renamed);
        const mig = urlFor(adminUrl, MIGRATOR_ROLE, readRolePasswords().migrator, renamed);
        expect((await withClient(app, (c) => c.query<{ r: boolean }>("select public.teka_lesson_revision_is_publishable($1::uuid) as r", [sepLesson]))).rows[0]!.r).toBe(false);
        expect(refused(await attempt(app, "select public.teka_editorial_create_package('2026-12', array['PS','GS']) as r", [], { userId: staff.ped.userId, sessionId: staff.ped.sessionId }))).toBe(
          "TKE01:editorial_scope_closed",
        );
        await withClient(mig, async (c) => {
          await expect(productionSeal(c, { execute: true, expectedSystemIdentifier: sysid })).rejects.toMatchObject({ code: "sealed_but_closed" });
        });
        expect((await attempt(mig, "insert into public.database_purpose (id, purpose) values (1, 'canonical_production')")).ok).toBe(false);
        const ready = await withClient(app, async (c) => {
          const x = (await c.query<{ database: string; cur_user: string; ses_user: string; privileged: boolean; purpose_class: string; schema_release: string; v2_objects: number }>(PRODUCTION_PROBE)).rows[0]!;
          return productionReady({ database: x.database, currentUser: x.cur_user, sessionUser: x.ses_user, privileged: x.privileged, purposeClass: x.purpose_class, schemaRelease: x.schema_release, v2Objects: x.v2_objects });
        });
        expect(ready).toBe(false);
      } finally {
        await withClient(adminUrl, (c) => c.query(`ALTER DATABASE ${renamed} RENAME TO ${PROD}`));
      }
      expect(await klass()).toBe("canonical_production");
    });

    it("N14 a copy restored under another name is closed and its seal row cannot be replaced", async () => {
      const copy = `teka_test_prodcopy_${randomBytes(4).toString("hex")}`;
      extraDbs.push(copy);
      await assertLabCluster();
      // As a restore would be: the same owner (teka_migrator) and the same database-level grants as the original.
      await withClient(adminUrl, async (c) => {
        await c.query(`CREATE DATABASE ${copy} OWNER ${MIGRATOR_ROLE} TEMPLATE ${PROD}`);
        await c.query(`REVOKE ALL ON DATABASE ${copy} FROM PUBLIC`);
        await c.query(`GRANT CONNECT, TEMPORARY ON DATABASE ${copy} TO ${MIGRATOR_ROLE}`);
        await c.query(`GRANT CONNECT ON DATABASE ${copy} TO ${APP_ROLE}`);
      });
      expect(await klass(copy)).toBe("closed");
      expect(await klass()).toBe("canonical_production");
      const copyMig = urlFor(adminUrl, MIGRATOR_ROLE, readRolePasswords().migrator, copy);
      expect((await attempt(copyMig, "delete from public.database_purpose")).ok).toBe(false);
      await withClient(copyMig, async (c) => {
        await expect(productionSeal(c, { execute: false, expectedSystemIdentifier: sysid })).rejects.toMatchObject({ code: "sealed_but_closed" });
      });
    });
  });
});
