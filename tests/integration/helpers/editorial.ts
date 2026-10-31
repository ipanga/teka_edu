/**
 * Phase 3D.2 editorial integration helpers (PREPARED for Root's SQL gate; real PostgreSQL 17, the
 * REAL route handler of /api/v1/editorial/[[...path]] and the authoritative SQL functions as the
 * restricted runtime role teka_app).
 *
 * - Staff adults are fictional (.test), hold ONE labelled migrator FIXTURE grant of a disposable
 *   database (helpers/mfa.ts: no real staff provisioning), enrol a real TOTP factor and sign in
 *   through the real MFA routes (password_totp staff session); step-up proofs come from the real
 *   /api/v1/account/step-up route. Nothing forges a session, a role or a proof.
 * - Editorial content is the synthetic FICTIONAL month of tests/fixtures/editorial/package.ts,
 *   decided with 'fixture_authorization' only. No test records an owner_acceptance (SQL refuses
 *   one in a disposable database; the negative control only checks that refusal).
 * - The editorial feature runs in its explicit fixture mode: TEKA_EDITORIAL_FEATURE=fixture with
 *   TEKA_ENV test and the disposable database of THIS suite (config.ts).
 * - Phase 3E (PREPARED for Root's SQL gate): a SEPARATE rehearsal world (buildRehearsalWorld /
 *   rehearsalWorld): a fresh disposable database SEALED canonical_rehearsal before any account, the
 *   app in its canonical_rehearsal mode, roles through the reviewed Phase 3E provisioner, and the
 *   canonical-shaped SYNTHETIC month of tests/fixtures/editorial/rehearsal.ts decided by SIMULATED
 *   'rehearsal_authorization's only. The fixture world above is unchanged.
 * - Test lifecycle (corrections after Root's 08 run, no product or MFA semantics changed):
 *   a MONOTONIC TOTP test clock (advanceTotp), one fresh disposable world per describe block
 *   (isolatedWorld), and every lock-holding / open-transaction client tracked and closed before
 *   the next test and before any drop (trackedClient, closeTrackedClients).
 */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, expect, vi } from "vitest";
import * as editorialRoute from "@/app/api/v1/editorial/[[...path]]/route";
import * as illustrationRoute from "@/app/api/v1/children/[childId]/illustrations/[mediaSha256]/route";
import { resetEnvCacheForTests } from "@/server/config/env";
import { resetEditorialModeForTests } from "@/server/editorial/config";
import type { LessonContent, SlotTag } from "@/shared/contracts/lesson";
import { importCurriculum } from "../../../scripts/curriculum/import-lib";
import { runMigrations } from "../../../scripts/db/migrate-lib";
import { PARTICIPATION_STATEMENT, provisionEditorialRole } from "../../../scripts/operator/provision-editorial-lib";
import { provisionStaff } from "../../../scripts/operator/provision-lib";
import { sealDatabasePurpose } from "../../../scripts/operator/seal-purpose-lib";
import { fixtureAsset, syntheticLesson } from "../../fixtures/editorial/package";
import { REHEARSAL_EVIDENCE_REFERENCE, REHEARSAL_OWNER_WORDS, REHEARSAL_WORK, rehearsalAsset, rehearsalDeclaration, rehearsalLesson } from "../../fixtures/editorial/rehearsal";
import { setLearningClock } from "../../fixtures/learning/seed";
import { createHarness, GOOD_PASSWORD, ORIGIN, uniqueEmail, type Harness } from "./auth-harness";
import { resetRateLimits, resolutionFor, verifiedAdult } from "./flows";
import { adult, child, household, P, req, type Adult } from "./learning";
import { codeAt, enrol, mfaSignIn, staffAdult, type StaffRoleName } from "./mfa";
import { createTestDb, type TestDb } from "./test-db";

/**
 * MONOTONIC controlled TOTP clock of the editorial suites. Root's 08 diagnosis: helpers/mfa.ts
 * advanceSlots() moves the faked JS Date forward from Date.now(), and an afterEach
 * vi.useRealTimers() puts it back to the wall clock, while each adult's last accepted TOTP
 * counter stays in the database (src/server/mfa/service.ts: strictly increasing). The next
 * step-up of an adult that had already advanced then re-used a counter and was - correctly -
 * refused (401), cascading. This clock never goes back within a test file: each call moves it
 * to max(last controlled time, now) + n whole 30 s periods. The counter-reuse refusal itself is
 * unchanged product behaviour (and stays covered by the accepted 3B MFA suites); the shared
 * helpers/mfa.ts is not modified.
 */
let totpClockMs = 0;
export function advanceTotp(n: number): void {
  if (!Number.isInteger(n) || n < 1) throw new Error("advanceTotp: a whole number of periods >= 1");
  totpClockMs = Math.max(totpClockMs, Date.now()) + n * 30_000;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(totpClockMs));
}

/**
 * Clients that hold a lock or an open transaction (barriers, open imports, revokers). Root's 08
 * diagnosis: a failed open import left its client in a transaction; the FORCE drop of the
 * database then terminated it (57P01 + "Connection terminated unexpectedly", unhandled). Every
 * such client is registered here and rolled back / closed by closeTrackedClients(), which the
 * suites call after each test and dropEditorialWorld() calls before the drop.
 */
const tracked = new Set<pg.Client>();
export async function trackedClient(url: string): Promise<pg.Client> {
  const c = new pg.Client({ connectionString: url });
  tracked.add(c);
  await c.connect();
  return c;
}
/** Ends one tracked client (after `final`, e.g. "commit"; a rollback on error), exactly once. */
export async function endTracked(c: pg.Client, final?: "commit" | "rollback"): Promise<void> {
  if (!tracked.delete(c)) return;
  try {
    if (final) await c.query(final);
  } finally {
    await c.end();
  }
}
/** Rolls back and closes every client a test left open (none after a passing test); returns how many. */
export async function closeTrackedClients(): Promise<number> {
  const open = [...tracked];
  tracked.clear();
  for (const c of open) {
    await c.query("rollback").catch(() => undefined);
    await c.end().catch(() => undefined);
  }
  return open.length;
}

/** Holds `statement` (a lock) in an open transaction of the fixture connection until release (tracked). */
export async function holdTracked(t: TestDb, statement: string, params: unknown[]): Promise<{ release: () => Promise<void> }> {
  const c = await trackedClient(t.fixtureUrl);
  try {
    await c.query("begin");
    await c.query(statement, params);
  } catch (e) {
    await endTracked(c, "rollback").catch(() => undefined);
    throw e;
  }
  return { release: () => endTracked(c, "commit") };
}

/**
 * LABELLED PRIVILEGED ARRANGEMENT (disposable database only; AGE tests only): ages a proof or a
 * session whose 0008 guard keeps it immutable / forward-only, with session_replication_role =
 * replica for this one statement (the same technique as the 3C enrollment back-dating and
 * staff-session ageing fixtures). Never used to make a refused flow pass.
 */
export async function age(t: TestDb, statement: string, params: unknown[]): Promise<number> {
  const c = new pg.Client({ connectionString: t.fixtureUrl });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    const r = await c.query(statement, params);
    await c.query("commit");
    return r.rowCount ?? 0;
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    await c.end();
  }
}

export type Staff = { email: string; userId: string; secret: string; cookie: string; sessionId: string };

export type EdWorld = {
  t: TestDb;
  h: Harness;
  ped: Staff;
  owner: Staff;
  /** Holds BOTH editorial roles (same-actor lock-order tests). */
  both: Staff;
  superadmin: Staff;
  parentA: Adult;
  hidA: string;
  psA: string;
  parentB: Adult;
  hidB: string;
  psB: string;
};

const saved = { ...process.env };
const ENV_KEYS = ["DATABASE_URL", "APP_ORIGIN", "MAIL_FROM", "TEKA_EDITORIAL_FEATURE", "TEKA_ENV"] as const;

/** App pools replaced by a reconfiguration; ended (awaited) before any database is dropped. */
const retiringPools: Promise<void>[] = [];

function resetCaches(): void {
  const g = (globalThis as Record<symbol, { pool?: { end: () => Promise<void> } } | undefined>)[Symbol.for("teka.db")];
  if (g?.pool) retiringPools.push(g.pool.end().catch(() => undefined));
  resetEnvCacheForTests();
  resetEditorialModeForTests();
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.db")];
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.auth")];
}

/**
 * Switches the process-wide app configuration to this disposable database (fixture mode, disabled,
 * or since Phase 3E the canonical_rehearsal mode, which also needs the database SEALED for it).
 */
export function configureApp(t: TestDb, mode: "fixture" | "disabled" | "canonical_rehearsal"): void {
  process.env.DATABASE_URL = t.appUrl;
  process.env.APP_ORIGIN = ORIGIN;
  process.env.MAIL_FROM ||= "Teka Edu (test) <ne-pas-repondre@teka-local.test>";
  process.env.TEKA_ENV = "test";
  if (mode === "disabled") delete process.env.TEKA_EDITORIAL_FEATURE;
  else process.env.TEKA_EDITORIAL_FEATURE = mode;
  resetCaches();
}

export async function makeStaff(h: Harness, t: TestDb, label: string, roles: StaffRoleName[]): Promise<Staff> {
  const [first = "editorial_owner"] = roles;
  const a = await staffAdult(h, t, label, first);
  // Any further fixture grant BEFORE the factor and the sign-in (a grant bumps the epoch).
  for (const r of roles.slice(1)) {
    await t.migratorHandle().pool.query("insert into staff_role_grant (user_id, role, granted_by_operator, reason) values ($1, $2, 'local-test-operator', 'Phase 3D.2 editorial test (fixture)')", [a.userId, r]);
  }
  const { secret } = await enrol(h, a);
  const s = await mfaSignIn(h, a.email, secret, 1);
  expect(s.res.status).toBe(200);
  const r = await resolutionFor(h, s.cookie);
  if (r.kind !== "actor") throw new Error("staff sign-in did not yield a session");
  return { email: a.email, userId: a.userId, secret, cookie: s.cookie, sessionId: r.actor.sessionId };
}

/**
 * `migrationsFolder` (migration-upgrade tests only): a temporary copy of a reviewed journal
 * PREFIX (e.g. up to 0018), applied by the reviewed runner, then the curriculum import.
 */
export async function buildEditorialWorld(label: string, opts: { migrationsFolder?: string } = {}): Promise<EdWorld> {
  let t: TestDb;
  if (opts.migrationsFolder) {
    t = await createTestDb(label, { migrate: false });
    await runMigrations(t.migratorUrl, opts.migrationsFolder);
    await importCurriculum(t.migratorUrl);
  } else {
    t = await createTestDb(label);
  }
  const h = createHarness(t);
  configureApp(t, "fixture");
  const ped = await makeStaff(h, t, `${label}.ped`, ["pedagogical_admin"]);
  const owner = await makeStaff(h, t, `${label}.owner`, ["editorial_owner"]);
  const both = await makeStaff(h, t, `${label}.both`, ["pedagogical_admin", "editorial_owner"]);
  const superadmin = await makeStaff(h, t, `${label}.sa`, ["superadmin"]);
  const parentA = await adult(h, `${label}.parent.a`);
  const hidA = await household(h, parentA, "Foyer fictif A");
  const psA = await child({ t }, parentA, hidA, "Amandine", "PS", "2026-08-25T08:00:00+01:00");
  const parentB = await adult(h, `${label}.parent.b`);
  const hidB = await household(h, parentB, "Foyer fictif B");
  const psB = await child({ t }, parentB, hidB, "Dieudonné", "PS", "2026-08-25T08:00:00+01:00");
  await setLearningClock(t.fixtureUrl, "2026-09-03");
  return { t, h, ped, owner, both, superadmin, parentA, hidA, psA, parentB, hidB, psB };
}

export async function dropEditorialWorld(w: EdWorld | undefined): Promise<void> {
  // Nothing may stay connected (or in a transaction) when the database is force-dropped.
  await closeTrackedClients();
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  resetCaches(); // retires the current app pool too
  await Promise.all(retiringPools.splice(0));
  await w?.t.drop();
}

/**
 * ONE fresh disposable world for the current describe block (Root's 08 diagnosis: month /
 * revision state shared by the whole file cascaded from one case into the next). `arrange`
 * builds the block's explicit starting state; the world is dropped after the block.
 */
export function isolatedWorld<T>(label: string, arrange: (w: EdWorld) => Promise<T>): { readonly w: EdWorld; readonly s: T } {
  const box: { w?: EdWorld; s?: T } = {};
  beforeAll(async () => {
    box.w = await buildEditorialWorld(label);
    box.s = await arrange(box.w);
  }, 600_000);
  afterAll(async () => dropEditorialWorld(box.w));
  return {
    get w() {
      if (!box.w) throw new Error("world not built");
      return box.w;
    },
    get s() {
      if (box.s === undefined) throw new Error("world not arranged");
      return box.s;
    },
  };
}

/** A fresh password_totp step-up proof of this staff session (real route; a new TOTP slot). */
export async function stepUp(w: Pick<EdWorld, "h">, s: Staff): Promise<void> {
  advanceTotp(1);
  const r = await w.h.call("POST", "/api/v1/account/step-up", { cookie: s.cookie, body: { password: GOOD_PASSWORD, totpCode: await codeAt(s.secret, 1) } });
  expect(r.status).toBe(200);
}

type Who = { cookie: string } | null;
const cookieOf = (who: Who) => (who ? { cookie: who.cookie } : {});

/** The editorial API through the REAL route handler (`headers`: extra request headers, Phase 3D.3). */
export const ed = {
  get: (who: Who, p: string) => editorialRoute.GET(req("GET", `/api/v1/editorial${p}`, cookieOf(who))),
  post: (who: Who, p: string, body: unknown, key: string | null = randomUUID(), headers: Record<string, string> = {}) =>
    editorialRoute.POST(req("POST", `/api/v1/editorial${p}`, { ...cookieOf(who), body, headers: { ...headers, ...(key ? { "idempotency-key": key } : {}) } })),
  illustration: (who: Adult, cid: string, sha: string) =>
    illustrationRoute.GET(req("GET", `/api/v1/children/${cid}/illustrations/${sha}`, { cookie: who.cookie }), P({ childId: cid, mediaSha256: sha })),
};

export async function json<T = Record<string, unknown>>(r: Response): Promise<T> {
  return (await r.clone().json()) as T;
}

export async function code(r: Response): Promise<[number, string]> {
  return [r.status, ((await r.clone().json()) as { code?: string }).code ?? ""];
}

/** Ground truth through the labelled fixture connection (never an authorisation assertion). */
export async function fx<T extends pg.QueryResultRow = Record<string, unknown>>(t: TestDb, statement: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: t.fixtureUrl });
  await c.connect();
  try {
    return (await c.query<T>(statement, params)).rows;
  } finally {
    await c.end();
  }
}

/** The synthetic FICTIONAL month (all eligible slots of the sealed projection), optionally varied. */
export async function monthLessons(t: TestDb, month: string, opts: { variant?: string; illustrate?: string; levels?: ("PS" | "GS")[] } = {}): Promise<LessonContent[]> {
  const slots = await fx<{ level: "PS" | "GS"; date: string }>(
    t,
    "select s.level, s.date::text as date from lesson_slot s join curriculum_revision r on r.id = s.curriculum_revision_id and r.sealed where s.month = $1 order by 1, 2",
    [month],
  );
  const out: LessonContent[] = [];
  for (const s of slots.filter((x) => !opts.levels || opts.levels.includes(x.level))) {
    const tags = await fx<{ kind: SlotTag["kind"]; competency_id: string; readiness_check: boolean }>(
      t,
      "select t.kind, t.competency_id, t.readiness_check from lesson_slot_tag t join curriculum_revision r on r.id = t.curriculum_revision_id and r.sealed where t.level = $1 and t.date = $2::date",
      [s.level, s.date],
    );
    out.push(
      syntheticLesson(
        s.level,
        s.date,
        tags.map((x) => ({ kind: x.kind, competencyId: x.competency_id, readinessCheck: x.readiness_check })),
        { variant: opts.variant, illustrations: opts.illustrate ? [{ mediaSha256: opts.illustrate, activityIndex: null }] : undefined },
      ),
    );
  }
  return out;
}

export const ASSET = fixtureAsset();
export const assetBody = () => {
  const { bytes: _bytes, ...a } = ASSET;
  void _bytes;
  return a;
};

const GATE = (gate: string) => ({
  gate,
  outcome: "pass",
  evidenceSha256: "0".repeat(63) + "1",
  evidenceReference: "[FICTIF] Rapport de revue de test (aucune revue réelle)",
  declaration: `[FICTIF] Déclaration de test du contrôle ${gate} ; aucune validation pédagogique réelle.`,
});

export type Revision = { packageId: string; revisionId: string; sha: string; revisionNo: number };

/** Create the month (if needed), import one revision of it. */
export async function importMonth(w: EdWorld, month: string, opts: { variant?: string; illustrate?: boolean; expected?: number; create?: boolean } = {}): Promise<Revision> {
  const packageId = `TK-PKG-${month}-FICTIF`;
  if (opts.create !== false) {
    const c = await ed.post(w.ped, "/packages", { month, levels: ["PS", "GS"] });
    expect(c.status).toBe(201);
  }
  const lessons = await monthLessons(w.t, month, { variant: opts.variant, illustrate: opts.illustrate ? ASSET.mediaSha256 : undefined });
  const r = await ed.post(w.ped, `/packages/${packageId}/revisions`, { expectedLatestRevisionNo: opts.expected ?? 0, lessons, assets: opts.illustrate ? [assetBody()] : [] });
  expect(r.status).toBe(201);
  const b = await json<{ packageRevisionId: string; manifestSha256: string; revisionNo: number }>(r);
  return { packageId, revisionId: b.packageRevisionId, sha: b.manifestSha256, revisionNo: b.revisionNo };
}

/** draft -> in_review -> three declared gates (FICTIF) -> ready_for_owner. */
export async function makeReady(w: EdWorld, rev: Revision): Promise<void> {
  expect((await ed.post(w.ped, `/revisions/${rev.revisionId}/transitions`, { manifestSha256: rev.sha, action: "submit_for_review" })).status).toBe(200);
  for (const g of ["pedagogical", "linguistic", "media"]) expect((await ed.post(w.ped, `/revisions/${rev.revisionId}/gates`, { manifestSha256: rev.sha, ...GATE(g) })).status).toBe(201);
  expect((await ed.post(w.ped, `/revisions/${rev.revisionId}/transitions`, { manifestSha256: rev.sha, action: "mark_ready_for_owner" })).status).toBe(200);
}

export async function present(w: EdWorld, rev: Revision, who: Staff = w.owner): Promise<string> {
  const r = await ed.post(who, `/revisions/${rev.revisionId}/presentations`, { manifestSha256: rev.sha });
  expect(r.status).toBe(201);
  return (await json<{ presentationId: string }>(r)).presentationId;
}

export const OWNER_WORDS = "[FICTIF] Autorisation de fixture de test : ce n’est pas une décision de la propriétaire du contenu.";

/** A complete fixture authorisation (never an owner acceptance) with a fresh proof. */
export async function decide(w: EdWorld, rev: Revision, opts: { visibility?: "family_app" | "hidden"; decision?: string; scope?: { level: string; date: string }[] | null } = {}): Promise<Response> {
  const pid = await present(w, rev);
  await stepUp(w, w.owner);
  return ed.post(w.owner, `/presentations/${pid}/decision`, {
    manifestSha256: rev.sha,
    decision: opts.decision ?? "accepted",
    acceptedScope: opts.scope ?? null,
    visibility: opts.visibility ?? "family_app",
    ownerWords: OWNER_WORDS,
  });
}

/** The whole fixture lifecycle of one month, accepted and published (or hidden). */
export async function acceptedMonth(w: EdWorld, month: string, opts: { visibility?: "family_app" | "hidden"; illustrate?: boolean } = {}): Promise<Revision> {
  const rev = await importMonth(w, month, { illustrate: opts.illustrate });
  await makeReady(w, rev);
  const r = await decide(w, rev, { visibility: opts.visibility });
  expect(r.status).toBe(201);
  return rev;
}

/** Row fingerprint of every table an editorial write may touch (refusals and replays change nothing). */
export const EDITORIAL_ZONE = [
  "monthly_package",
  "package_revision",
  "lesson_revision",
  "lesson_activity",
  "lesson_activity_competency",
  "owner_decision",
  "published_lesson",
  "editorial_media",
  "editorial_asset_descriptor",
  "editorial_revision_asset",
  "editorial_workflow_event",
  "editorial_finding",
  "editorial_finding_resolution",
  "editorial_qa_gate",
  "editorial_presentation",
  "owner_decision_attestation",
  "owner_visibility_change",
  "editorial_publication_event",
  "idempotency_record",
  "audit_event",
  "auth_step_up",
] as const;

export async function editorialFingerprint(t: TestDb): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const table of EDITORIAL_ZONE) {
    const r = await fx<{ n: number; h: string | null }>(t, `select count(*)::int as n, md5(coalesce(string_agg(x::text, E'\\n' order by x::text), '')) as h from ${table} x`);
    out[table] = `${r[0]!.n}:${r[0]!.h}`;
  }
  return out;
}

export async function unchangedEditorial<T>(t: TestDb, fn: () => Promise<T>): Promise<T> {
  const before = await editorialFingerprint(t);
  const out = await fn();
  expect(await editorialFingerprint(t)).toEqual(before);
  return out;
}

/* ---------------------------------------------------------- Phase 3E: canonical rehearsal */
/**
 * A fictional editorial adult of a SEALED rehearsal database: real registration and verification,
 * each role through the REVIEWED Phase 3E provisioner (provision-editorial-lib: existing verified
 * .test account, re-typed address, participation statement, adult-first; NOT the labelled
 * migrator fixture insert of makeStaff), then the real TOTP enrolment and password_totp sign-in.
 */
export async function makeProvisionedStaff(h: Harness, t: TestDb, label: string, roles: ("pedagogical_admin" | "editorial_owner")[]): Promise<Staff> {
  await resetRateLimits(h);
  const email = uniqueEmail(label);
  const { actor } = await verifiedAdult(h, email);
  for (const role of roles) {
    const r = await provisionEditorialRole({
      migratorUrl: t.migratorUrl,
      email,
      role,
      reason: "Phase 3E rehearsal test (fictional account)",
      operator: "local-test-operator",
      execute: true,
      confirm: email,
      participation: PARTICIPATION_STATEMENT,
    });
    expect([r.status, r.purpose]).toEqual(["granted", "canonical_rehearsal"]);
  }
  const { secret } = await enrol(h, { email, userId: actor.userId });
  const s = await mfaSignIn(h, email, secret, 1);
  expect(s.res.status).toBe(200);
  const r = await resolutionFor(h, s.cookie);
  if (r.kind !== "actor") throw new Error("staff sign-in did not yield a session");
  return { email, userId: actor.userId, secret, cookie: s.cookie, sessionId: r.actor.sessionId };
}

/**
 * ONE fresh disposable database SEALED canonical_rehearsal right after the migrations and the
 * curriculum import (before any account), the app in the canonical_rehearsal mode, the same cast
 * as buildEditorialWorld (pedagogical admin, owner, both roles, a Superadmin, two families).
 */
export async function buildRehearsalWorld(label: string): Promise<EdWorld> {
  const t = await createTestDb(label);
  const sealed = await sealDatabasePurpose({ migratorUrl: t.migratorUrl, purpose: "canonical_rehearsal", execute: true });
  expect(sealed.status).toBe("sealed");
  const h = createHarness(t);
  configureApp(t, "canonical_rehearsal");
  const ped = await makeProvisionedStaff(h, t, `${label}.ped`, ["pedagogical_admin"]);
  const owner = await makeProvisionedStaff(h, t, `${label}.owner`, ["editorial_owner"]);
  const both = await makeProvisionedStaff(h, t, `${label}.both`, ["pedagogical_admin", "editorial_owner"]);
  // A Superadmin through the reviewed legacy command (its scope is unchanged: .test, Superadmin only).
  await resetRateLimits(h);
  const saEmail = uniqueEmail(`${label}.sa`);
  const sa = await verifiedAdult(h, saEmail);
  await provisionStaff({ migratorUrl: t.migratorUrl, email: saEmail, role: "superadmin", reason: "Phase 3E rehearsal test", operator: "local-test-operator", execute: true, confirm: saEmail });
  const { secret } = await enrol(h, { email: saEmail, userId: sa.actor.userId });
  const s = await mfaSignIn(h, saEmail, secret, 1);
  const rs = await resolutionFor(h, s.cookie);
  if (rs.kind !== "actor") throw new Error("superadmin sign-in did not yield a session");
  const superadmin: Staff = { email: saEmail, userId: sa.actor.userId, secret, cookie: s.cookie, sessionId: rs.actor.sessionId };
  const parentA = await adult(h, `${label}.parent.a`);
  const hidA = await household(h, parentA, "Foyer fictif A");
  const psA = await child({ t }, parentA, hidA, "Amandine", "PS", "2026-08-25T08:00:00+01:00");
  const parentB = await adult(h, `${label}.parent.b`);
  const hidB = await household(h, parentB, "Foyer fictif B");
  const psB = await child({ t }, parentB, hidB, "Dieudonné", "PS", "2026-08-25T08:00:00+01:00");
  await setLearningClock(t.fixtureUrl, "2026-09-03");
  return { t, h, ped, owner, both, superadmin, parentA, hidA, psA, parentB, hidB, psB };
}

/** The rehearsal counterpart of isolatedWorld (one fresh sealed world per describe block). */
export function rehearsalWorld<T>(label: string, arrange: (w: EdWorld) => Promise<T>): { readonly w: EdWorld; readonly s: T } {
  const box: { w?: EdWorld; s?: T } = {};
  beforeAll(async () => {
    box.w = await buildRehearsalWorld(label);
    box.s = await arrange(box.w);
  }, 600_000);
  afterAll(async () => dropEditorialWorld(box.w));
  return {
    get w() {
      if (!box.w) throw new Error("world not built");
      return box.w;
    },
    get s() {
      if (box.s === undefined) throw new Error("world not arranged");
      return box.s;
    },
  };
}

export const R_ASSET = rehearsalAsset();
export const rehearsalAssetBody = () => {
  const { bytes: _bytes, ...a } = R_ASSET;
  void _bytes;
  return a;
};
export { REHEARSAL_OWNER_WORDS };

/** The canonical-shaped SYNTHETIC month (all eligible slots of the sealed projection), optionally varied. */
export async function rehearsalMonthLessons(t: TestDb, month: string, opts: { variant?: string; illustrate?: string; levels?: ("PS" | "GS")[] } = {}): Promise<LessonContent[]> {
  const slots = await fx<{ level: "PS" | "GS"; date: string }>(
    t,
    "select s.level, s.date::text as date from lesson_slot s join curriculum_revision r on r.id = s.curriculum_revision_id and r.sealed where s.month = $1 order by 1, 2",
    [month],
  );
  const out: LessonContent[] = [];
  for (const s of slots.filter((x) => !opts.levels || opts.levels.includes(x.level))) {
    const tags = await fx<{ kind: SlotTag["kind"]; competency_id: string; readiness_check: boolean }>(
      t,
      "select t.kind, t.competency_id, t.readiness_check from lesson_slot_tag t join curriculum_revision r on r.id = t.curriculum_revision_id and r.sealed where t.level = $1 and t.date = $2::date",
      [s.level, s.date],
    );
    out.push(
      rehearsalLesson(
        s.level,
        s.date,
        tags.map((x) => ({ kind: x.kind, competencyId: x.competency_id, readinessCheck: x.readiness_check })),
        { variant: opts.variant, illustrations: opts.illustrate ? [{ mediaSha256: opts.illustrate, activityIndex: null }] : undefined },
      ),
    );
  }
  return out;
}

/** Create the rehearsal month (if needed), import one revision of it (TK-PKG-<month>-ESSAI). */
export async function importRehearsalMonth(w: EdWorld, month: string, opts: { variant?: string; illustrate?: boolean; expected?: number; create?: boolean } = {}): Promise<Revision> {
  const packageId = `TK-PKG-${month}-ESSAI`;
  if (opts.create !== false) {
    const c = await ed.post(w.ped, "/packages", { month, levels: ["PS", "GS"] });
    expect(c.status).toBe(201);
    expect((await json<{ packageId: string; executionScope: string }>(c)).executionScope).toBe("canonical_rehearsal");
  }
  const lessons = await rehearsalMonthLessons(w.t, month, { variant: opts.variant, illustrate: opts.illustrate ? R_ASSET.mediaSha256 : undefined });
  const r = await ed.post(w.ped, `/packages/${packageId}/revisions`, { expectedLatestRevisionNo: opts.expected ?? 0, lessons, assets: opts.illustrate ? [rehearsalAssetBody()] : [] });
  expect(r.status).toBe(201);
  const b = await json<{ packageRevisionId: string; manifestSha256: string; revisionNo: number }>(r);
  return { packageId, revisionId: b.packageRevisionId, sha: b.manifestSha256, revisionNo: b.revisionNo };
}

/**
 * A rehearsal declaration (Native05b): NO digest field. The server stores the review document it
 * builds (teka-declared-review/1) and hashes it; the reference is kept as unverified text.
 */
export const R_GATE = (gate: string, attribution?: string) => ({
  gate,
  outcome: "pass",
  declaration: rehearsalDeclaration(gate),
  work: REHEARSAL_WORK,
  externalReference: REHEARSAL_EVIDENCE_REFERENCE,
  ...(attribution ? { attribution } : {}),
});

/** draft -> in_review -> three rehearsal declarations -> ready_for_owner. `askHuman`: request human_self_attested (always forced synthetic). */
export async function makeReadyRehearsal(w: EdWorld, rev: Revision, opts: { askHuman?: boolean } = {}): Promise<void> {
  expect((await ed.post(w.ped, `/revisions/${rev.revisionId}/transitions`, { manifestSha256: rev.sha, action: "submit_for_review" })).status).toBe(200);
  for (const g of ["pedagogical", "linguistic", "media"]) {
    const r = await ed.post(w.ped, `/revisions/${rev.revisionId}/gates`, { manifestSha256: rev.sha, ...R_GATE(g, opts.askHuman ? "human_self_attested" : undefined) });
    expect(r.status).toBe(201);
    expect((await json<{ attribution: string }>(r)).attribution).toBe("synthetic_simulation");
  }
  expect((await ed.post(w.ped, `/revisions/${rev.revisionId}/transitions`, { manifestSha256: rev.sha, action: "mark_ready_for_owner" })).status).toBe(200);
}

/** A complete SIMULATED rehearsal authorisation (never an owner acceptance) with a fresh proof. */
export async function decideRehearsal(
  w: EdWorld,
  rev: Revision,
  opts: { visibility?: "family_app" | "hidden"; decision?: string; scope?: { level: string; date: string }[] | null; words?: string } = {},
): Promise<Response> {
  const pid = await present(w, rev);
  await stepUp(w, w.owner);
  return ed.post(w.owner, `/presentations/${pid}/decision`, {
    manifestSha256: rev.sha,
    decision: opts.decision ?? "accepted",
    acceptedScope: opts.scope ?? null,
    visibility: opts.visibility ?? "family_app",
    ownerWords: opts.words ?? REHEARSAL_OWNER_WORDS,
  });
}

/** The whole rehearsal lifecycle of one month, authorised (simulated) and published (or hidden). */
export async function authorisedRehearsalMonth(w: EdWorld, month: string, opts: { visibility?: "family_app" | "hidden"; illustrate?: boolean } = {}): Promise<Revision> {
  const rev = await importRehearsalMonth(w, month, { illustrate: opts.illustrate });
  await makeReadyRehearsal(w, rev);
  const r = await decideRehearsal(w, rev, { visibility: opts.visibility });
  expect(r.status).toBe(201);
  expect((await json<{ decisionKind: string }>(r)).decisionKind).toBe("rehearsal_authorization");
  return rev;
}
