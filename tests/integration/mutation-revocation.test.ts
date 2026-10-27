/**
 * Correction B1-MUTATION-REVOCATION-01: a protected write whose authorisation context
 * changes WHILE the request runs must never report success, and must keep nothing.
 *
 * Reproduction (as found by Codex over real HTTP): the request waits for a row lock; a
 * separate transaction revokes the request's session (or changes the household) and
 * commits; the lock is released. Under READ COMMITTED the request's NEXT statement has a
 * new snapshot, so row-level security (migration 0004, restricted runtime role teka_app)
 * refuses its write: an UPDATE matches 0 rows, an INSERT fails its WITH CHECK. Before
 * the correction the service ignored the 0 rows, audited a success and answered 200 with
 * an invented version.
 *
 * Determinism: no sleep-based race. The lock holder is a privileged fixture connection
 * (superuser, THIS disposable database only, never used for an authorisation assertion);
 * the test waits until pg_stat_activity shows the request's teka_app backend blocked on
 * that lock, then revokes, then releases. Two lock points are used:
 * - the child row (FOR UPDATE): the request is blocked in lockChild, before any write;
 * - the academic_year row (FOR UPDATE): the request is blocked inside the INSERT of an
 *   enrollment (its foreign-key check needs FOR KEY SHARE on that row), i.e. AFTER its
 *   first writes (closed enrollment / new profile) already succeeded. Everything written
 *   before the refused statement must be rolled back with it.
 * Every case has a positive control on the SAME route with the same lock and no
 * revocation. Requests go through the real exported route handlers (session validation,
 * origin guard, contracts, request-context transaction, services, RLS).
 */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as archiveRoute from "@/app/api/v1/children/[childId]/archive/route";
import * as enrollRoute from "@/app/api/v1/children/[childId]/enrollments/route";
import * as restoreRoute from "@/app/api/v1/children/[childId]/restore/route";
import * as childRoute from "@/app/api/v1/children/[childId]/route";
import * as hhChildrenRoute from "@/app/api/v1/households/[householdId]/children/route";
import * as householdsRoute from "@/app/api/v1/households/route";
import type { Actor } from "@/server/actor/actor";
import { resetEnvCacheForTests } from "@/server/config/env";
import { auditEvent, childEnrollment, childProfile, idempotencyRecord } from "@/server/db/schema";
import { createHarness, ORIGIN, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { registeredApi } from "./helpers/secrets";
import { resetRateLimits, verifiedAdult } from "./helpers/flows";
import { fixtureExec } from "./helpers/scenario";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;

type Owner = { cookie: string; actor: Actor; hid: string };

const P = <T>(v: T) => ({ params: Promise.resolve(v) });

function req(method: string, path: string, cookie: string, payload?: unknown, headers: Record<string, string> = {}): Request {
  const hd = new Headers(headers);
  if (method !== "GET") hd.set("origin", ORIGIN);
  if (payload !== undefined) hd.set("content-type", "application/json");
  hd.set("cookie", cookie);
  return new Request(ORIGIN + path, { method, headers: hd, body: payload !== undefined ? JSON.stringify(payload) : undefined });
}
const json = async <T = Record<string, unknown>>(r: Response) => (await r.json()) as T;

const api = registeredApi({
  create: (o: Owner, name: string, key = randomUUID()) =>
    hhChildrenRoute.POST(req("POST", `/api/v1/households/${o.hid}/children`, o.cookie, { preferredName: name, level: "PS", academicYear: "2026-2027" }, { "idempotency-key": key }), P({ householdId: o.hid })),
  get: (o: Owner, cid: string) => childRoute.GET(req("GET", `/api/v1/children/${cid}`, o.cookie), P({ childId: cid })),
  patch: (o: Owner, cid: string, b: unknown) => childRoute.PATCH(req("PATCH", `/api/v1/children/${cid}`, o.cookie, b), P({ childId: cid })),
  enroll: (o: Owner, cid: string, b: unknown) => enrollRoute.POST(req("POST", `/api/v1/children/${cid}/enrollments`, o.cookie, b), P({ childId: cid })),
  archive: (o: Owner, cid: string, v: number) => archiveRoute.POST(req("POST", `/api/v1/children/${cid}/archive`, o.cookie, { expectedVersion: v }), P({ childId: cid })),
  restore: (o: Owner, cid: string, v: number) => restoreRoute.POST(req("POST", `/api/v1/children/${cid}/restore`, o.cookie, { expectedVersion: v }), P({ childId: cid })),
});

/** A fresh verified owner with a household and one PS child, all through the real routes. */
async function ownerWithChild(label: string): Promise<Owner & { cid: string }> {
  await resetRateLimits(h);
  const a = await verifiedAdult(h, uniqueEmail(label));
  const r = await householdsRoute.POST(req("POST", "/api/v1/households", a.cookie, { displayName: "Foyer de course" }, { "idempotency-key": randomUUID() }));
  expect(r.status).toBe(201);
  const o: Owner = { ...a, hid: (await json<{ id: string }>(r)).id };
  const c = await api.create(o, "Profil initial");
  expect(c.status).toBe(201);
  return { ...o, cid: (await json<{ child: { id: string } }>(c)).child.id };
}

/* -------------------------------------------------------------- privileged fixture */
/** Holds a row lock in an open transaction of the privileged fixture connection. */
async function holdLock(statement: string, params: unknown[]): Promise<{ release: () => Promise<void> }> {
  const c = new pg.Client({ connectionString: t.fixtureUrl });
  await c.connect();
  await c.query("begin");
  const r = await c.query(statement, params);
  expect(r.rowCount).toBe(1);
  return {
    release: async () => {
      await c.query("commit");
      await c.end();
    },
  };
}

/** Waits (condition, not a fixed delay) until a teka_app backend is blocked on a lock in `like`. */
async function blockedOn(like: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const r = await fixtureExec(
      t,
      "select count(*)::int as n from pg_stat_activity where datname = current_database() and usename = 'teka_app' and wait_event_type = 'Lock' and query ilike $1",
      [like],
    );
    if ((r.rows[0] as { n: number }).n > 0) return;
    if (Date.now() > deadline) throw new Error(`the request never waited for the lock (${like})`);
    await new Promise((res) => setTimeout(res, 20));
  }
}

const CHILD_LOCK = "select id from child_profile where id = $1 for update";
const YEAR_LOCK = "select id from academic_year where id = $1 for update";
const LOCK_CHILD_QUERY = "%child_profile%for update%";
const ENROLLMENT_INSERT_QUERY = '%insert into "child_enrollment"%';

/** Runs `send` while `lock` is held; `meanwhile` (revocation, or nothing) commits while the request is blocked. */
async function race(lock: [string, unknown[]], blockedQuery: string, send: () => Promise<Response>, meanwhile: () => Promise<void>): Promise<Response> {
  const held = await holdLock(...lock);
  const pending = send();
  try {
    await blockedOn(blockedQuery);
    await meanwhile();
  } finally {
    await held.release();
  }
  return pending;
}

const revokeSession = (o: Owner) => async () => {
  const r = await fixtureExec(t, "delete from auth_session where id = $1 and user_id = $2", [o.actor.sessionId, o.actor.userId]);
  expect(r.rowCount).toBe(1);
};
const scheduleHouseholdDeletion = (o: Owner) => async () => {
  const r = await fixtureExec(
    t,
    "update household set status = 'deletion_scheduled', deletion_scheduled_at = now(), deletion_effective_after = now() + interval '30 days' where id = $1",
    [o.hid],
  );
  expect(r.rowCount).toBe(1);
};
const nothing = () => Promise.resolve();

/* ------------------------------------------------------------------ ground truth */
async function truth(cid: string) {
  const fx = t.fixtureHandle().db;
  const [row] = await fx.select().from(childProfile).where(eq(childProfile.id, cid));
  const enrollments = await fx.select().from(childEnrollment).where(eq(childEnrollment.childId, cid));
  const audit = await fx.select().from(auditEvent).where(eq(auditEvent.targetId, cid));
  return { row: row!, enrollments, audit: audit.map((e) => `${e.action}:${e.outcome}`).sort() };
}

const savedEnv = { DATABASE_URL: process.env.DATABASE_URL, APP_ORIGIN: process.env.APP_ORIGIN, MAIL_FROM: process.env.MAIL_FROM };

beforeAll(async () => {
  t = await createTestDb("revoke");
  h = createHarness(t);
  // Same singleton wiring as children.test.ts (restored in afterAll).
  process.env.DATABASE_URL = t.appUrl;
  process.env.APP_ORIGIN = ORIGIN;
  process.env.MAIL_FROM ||= "Teka Edu (test) <ne-pas-repondre@teka-local.test>";
  resetEnvCacheForTests();
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.db")];
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.auth")];
});
afterAll(async () => {
  const g = globalThis as Record<symbol, { pool?: { end: () => Promise<void> } } | undefined>;
  await g[Symbol.for("teka.db")]?.pool?.end();
  delete g[Symbol.for("teka.db")];
  delete g[Symbol.for("teka.auth")];
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetEnvCacheForTests();
  await t?.drop();
});
beforeEach(async () => resetRateLimits(h));

describe("session revoked while the request waits in lockChild (before any write)", () => {
  type Op = { name: string; send: (o: Owner, cid: string) => Promise<Response>; okStatus: number; auditAction: string };
  const ops: Op[] = [
    { name: "PATCH /children/{cid}", send: (o, cid) => api.patch(o, cid, { preferredName: "Profil modifié", expectedVersion: 1 }), okStatus: 200, auditAction: "child.updated" },
    {
      name: "PATCH /children/{cid} with startDate (two writes)",
      send: (o, cid) => api.patch(o, cid, { preferredName: "Profil modifié", startDate: "2026-10-05", expectedVersion: 1 }),
      okStatus: 200,
      auditAction: "child.updated",
    },
    { name: "POST /children/{cid}/archive", send: (o, cid) => api.archive(o, cid, 1), okStatus: 200, auditAction: "child.archived" },
    { name: "POST /children/{cid}/enrollments", send: (o, cid) => api.enroll(o, cid, { level: "GS", academicYear: "2026-2027", expectedVersion: 1 }), okStatus: 201, auditAction: "child.enrollment_changed" },
  ];

  it.each(ops)("positive control, $name: same lock, no revocation -> success with the version PostgreSQL wrote", async (op) => {
    const o = await ownerWithChild("race.ctl");
    const res = await race([CHILD_LOCK, [o.cid]], LOCK_CHILD_QUERY, () => op.send(o, o.cid), nothing);
    expect(res.status).toBe(op.okStatus);
    const b = await json<{ version: number; archivedAt?: string }>(res);
    const after = await truth(o.cid);
    expect(after.row.version).toBe(2);
    expect(b.version).toBe(after.row.version);
    if (b.archivedAt !== undefined) expect(new Date(b.archivedAt).getTime()).toBe(after.row.archivedAt!.getTime());
    expect(after.audit).toContain(`${op.auditAction}:success`);
  });

  it.each(ops)("$name: 401, nothing written, no success audit, old cookie then refused", async (op) => {
    const o = await ownerWithChild("race.revoke");
    const before = await truth(o.cid);
    const res = await race([CHILD_LOCK, [o.cid]], LOCK_CHILD_QUERY, () => op.send(o, o.cid), revokeSession(o));
    expect(res.status).toBe(401);
    const b = await json(res);
    expect(b.code).toBe("unauthenticated");
    expect(b).not.toHaveProperty("version");
    const after = await truth(o.cid);
    expect(after.row).toEqual(before.row); // same version, name, archive state, updated_at
    expect(after.enrollments).toEqual(before.enrollments); // no closed history, no new enrollment, same start date
    expect(after.audit).toEqual(before.audit);
    expect(after.audit).not.toContain(`${op.auditAction}:success`);
    expect(await t.fixtureHandle().db.select().from(auditEvent).where(eq(auditEvent.requestId, String(b.requestId)))).toEqual([]);
    expect((await api.get(o, o.cid)).status).toBe(401);
  });

  it("POST /children/{cid}/restore: 401, still archived, same version", async () => {
    const o = await ownerWithChild("race.restore");
    expect((await api.archive(o, o.cid, 1)).status).toBe(200);
    const before = await truth(o.cid);
    const res = await race([CHILD_LOCK, [o.cid]], LOCK_CHILD_QUERY, () => api.restore(o, o.cid, 2), revokeSession(o));
    expect([res.status, (await json(res)).code]).toEqual([401, "unauthenticated"]);
    const after = await truth(o.cid);
    expect(after.row).toEqual(before.row);
    expect(after.row.archivedAt).not.toBeNull();
    expect(after.audit).toEqual(before.audit);
  });
});

describe("household no longer active while the request waits (membership/status change, session still valid)", () => {
  it("PATCH: the same bare 404 as an unknown child id, nothing written", async () => {
    const o = await ownerWithChild("race.household");
    const unknown = await api.patch(o, randomUUID(), { preferredName: "Profil modifié", expectedVersion: 1 });
    expect(unknown.status).toBe(404);
    const unknownBody = await json(unknown);
    const before = await truth(o.cid);
    const res = await race([CHILD_LOCK, [o.cid]], LOCK_CHILD_QUERY, () => api.patch(o, o.cid, { preferredName: "Profil modifié", expectedVersion: 1 }), scheduleHouseholdDeletion(o));
    expect(res.status).toBe(404);
    const b = await json(res);
    const withoutRequestId = (v: Record<string, unknown>) => Object.fromEntries(Object.entries(v).filter(([k]) => k !== "requestId"));
    expect(withoutRequestId(b)).toEqual(withoutRequestId(unknownBody)); // nothing tells this child from an unknown id
    const after = await truth(o.cid);
    expect(after.row).toEqual(before.row);
    expect(after.audit).toEqual(before.audit);
  });
});

describe("revocation AFTER the first writes succeeded (request blocked inside the enrollment INSERT)", () => {
  const enrollBody = { level: "GS", academicYear: "2026-2027", expectedVersion: 1 };

  it("positive control: enrollment change with the same lock and no revocation -> 201, history closed, new level open", async () => {
    const o = await ownerWithChild("race.enr.ctl");
    const res = await race([YEAR_LOCK, ["2026-2027"]], ENROLLMENT_INSERT_QUERY, () => api.enroll(o, o.cid, enrollBody), nothing);
    expect(res.status).toBe(201);
    const b = await json<{ version: number; enrollment: { id: string } }>(res);
    const after = await truth(o.cid);
    expect(b.version).toBe(after.row.version);
    expect(after.enrollments).toHaveLength(2);
    expect(after.enrollments.filter((e) => e.closedAt === null)).toEqual([expect.objectContaining({ id: b.enrollment.id, level: "GS" })]);
  });

  it("enrollment change: 401 and ALL of it rolled back (closed enrollment re-opened, no new enrollment, same version, no audit)", async () => {
    const o = await ownerWithChild("race.enr");
    const before = await truth(o.cid);
    expect(before.enrollments).toEqual([expect.objectContaining({ level: "PS", closedAt: null })]);
    const res = await race([YEAR_LOCK, ["2026-2027"]], ENROLLMENT_INSERT_QUERY, () => api.enroll(o, o.cid, enrollBody), revokeSession(o));
    expect([res.status, (await json(res)).code]).toEqual([401, "unauthenticated"]);
    const after = await truth(o.cid);
    expect(after.enrollments).toEqual(before.enrollments);
    expect(after.row).toEqual(before.row);
    expect(after.audit).toEqual(before.audit);
  });

  it("positive control: creation with the same lock and no revocation -> 201 with its idempotency record", async () => {
    const o = await ownerWithChild("race.create.ctl");
    const key = randomUUID();
    const res = await race([YEAR_LOCK, ["2026-2027"]], ENROLLMENT_INSERT_QUERY, () => api.create(o, "Profil témoin", key), nothing);
    expect(res.status).toBe(201);
    expect(await t.fixtureHandle().db.select().from(idempotencyRecord).where(eq(idempotencyRecord.idempotencyKey, key))).toHaveLength(1);
  });

  it("creation: 401 and nothing kept (no profile, no enrollment, no audit, no idempotency record)", async () => {
    const o = await ownerWithChild("race.create");
    const key = randomUUID();
    const res = await race([YEAR_LOCK, ["2026-2027"]], ENROLLMENT_INSERT_QUERY, () => api.create(o, "Profil de course", key), revokeSession(o));
    const b = await json(res);
    expect([res.status, b.code]).toEqual([401, "unauthenticated"]);
    expect(b).not.toHaveProperty("child");
    const fx = t.fixtureHandle().db;
    const profiles = await fx.select().from(childProfile).where(and(eq(childProfile.householdId, o.hid), eq(childProfile.preferredName, "Profil de course")));
    expect(profiles).toEqual([]);
    expect((await fx.select().from(childEnrollment).where(eq(childEnrollment.householdId, o.hid))).length).toBe(1); // the initial child only
    expect(await fx.select().from(idempotencyRecord).where(eq(idempotencyRecord.idempotencyKey, key))).toEqual([]);
    expect(await fx.select().from(auditEvent).where(eq(auditEvent.requestId, String(b.requestId)))).toEqual([]);
    const created = await fx.select().from(auditEvent).where(and(eq(auditEvent.actorUserId, o.actor.userId), eq(auditEvent.action, "child.created")));
    expect(created).toHaveLength(1); // the initial child only
  });
});
