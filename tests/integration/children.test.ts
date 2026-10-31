/**
 * Child profiles and enrollments through the REAL /api/v1 route handlers (the exported
 * Next.js route functions, called with WHATWG Requests: real session validation, origin
 * guard, strict contracts, request-context transaction, services, RLS) on a disposable
 * PostgreSQL 17 database. Real HTTP is covered by tests/e2e/children.spec.ts.
 *
 * Every refusal is paired with a positive control on the SAME implemented route (an
 * unknown /api/v1 path would also answer 404, which proves nothing).
 *
 * Fixtures: adults sign up, verify and sign in through the real auth wrapper (recording
 * mailer, labelled in auth-harness.ts). Caregiver memberships/grants are the labelled
 * privileged fixture (helpers/scenario.ts) because invitations arrive in Phase 3B.2.
 */
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as archiveRoute from "@/app/api/v1/children/[childId]/archive/route";
import * as enrollRoute from "@/app/api/v1/children/[childId]/enrollments/route";
import * as restoreRoute from "@/app/api/v1/children/[childId]/restore/route";
import * as childRoute from "@/app/api/v1/children/[childId]/route";
import * as displayRoute from "@/app/api/v1/display-household/route";
import * as hhChildRoute from "@/app/api/v1/households/[householdId]/children/[childId]/route";
import * as hhChildrenRoute from "@/app/api/v1/households/[householdId]/children/route";
import * as householdsRoute from "@/app/api/v1/households/route";
import type { Actor } from "@/server/actor/actor";
import { DISPLAY_HOUSEHOLD_COOKIE } from "@/server/config/cookies";
import { resetEnvCacheForTests } from "@/server/config/env";
import { auditEvent, childEnrollment, childProfile, idempotencyRecord } from "@/server/db/schema";
import { createChild } from "@/server/services/children";
import type { ChildDetail } from "@/shared/contracts/children";
import { createHarness, ORIGIN, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { registeredApi } from "./helpers/secrets";
import { actorFor, inCtx, resetRateLimits, verifiedAdult } from "./helpers/flows";
import { fixtureCaregiver, fixtureExec, fixtureGrant } from "./helpers/scenario";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;

type Adult = { cookie: string; actor: Actor };
let ownerA: Adult;
let ownerB: Adult;
let careRead: Adult;
let careNone: Adult;
let hidA: string;
let hidB: string;
let mila: string;
let noe: string;
let sami: string;
let readMembership: string;

const P = <T>(v: T) => ({ params: Promise.resolve(v) });

function req(method: string, path: string, opts: { cookie?: string; body?: unknown; headers?: Record<string, string>; raw?: string } = {}): Request {
  const headers = new Headers(opts.headers ?? {});
  if (method !== "GET" && !headers.has("origin")) headers.set("origin", ORIGIN);
  if ((opts.body !== undefined || opts.raw !== undefined) && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (opts.cookie) headers.set("cookie", opts.cookie);
  return new Request(ORIGIN + path, { method, headers, body: opts.raw ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined) });
}
const body = async <T = Record<string, unknown>>(r: Response) => (await r.json()) as T;

const api = registeredApi({
  list: (a: Adult, hid: string, q = "") => hhChildrenRoute.GET(req("GET", `/api/v1/households/${hid}/children${q}`, { cookie: a.cookie }), P({ householdId: hid })),
  create: (a: Adult, hid: string, b: unknown, key: string | null = randomUUID(), headers: Record<string, string> = {}) =>
    hhChildrenRoute.POST(req("POST", `/api/v1/households/${hid}/children`, { cookie: a.cookie, body: b, headers: key ? { "idempotency-key": key, ...headers } : headers }), P({ householdId: hid })),
  get: (a: Adult, cid: string) => childRoute.GET(req("GET", `/api/v1/children/${cid}`, { cookie: a.cookie }), P({ childId: cid })),
  getUnder: (a: Adult, hid: string, cid: string) => hhChildRoute.GET(req("GET", `/api/v1/households/${hid}/children/${cid}`, { cookie: a.cookie }), P({ householdId: hid, childId: cid })),
  patch: (a: Adult, cid: string, b: unknown) => childRoute.PATCH(req("PATCH", `/api/v1/children/${cid}`, { cookie: a.cookie, body: b }), P({ childId: cid })),
  enroll: (a: Adult, cid: string, b: unknown) => enrollRoute.POST(req("POST", `/api/v1/children/${cid}/enrollments`, { cookie: a.cookie, body: b }), P({ childId: cid })),
  archive: (a: Adult, cid: string, v: number) => archiveRoute.POST(req("POST", `/api/v1/children/${cid}/archive`, { cookie: a.cookie, body: { expectedVersion: v } }), P({ childId: cid })),
  restore: (a: Adult, cid: string, v: number) => restoreRoute.POST(req("POST", `/api/v1/children/${cid}/restore`, { cookie: a.cookie, body: { expectedVersion: v } }), P({ childId: cid })),
  display: (a: Adult, b: unknown, headers: Record<string, string> = {}) => displayRoute.POST(req("POST", "/api/v1/display-household", { cookie: a.cookie, body: b, headers })),
});

const child = (name: string, level = "PS", startDate: string | null = null) => ({ preferredName: name, level, academicYear: "2026-2027", startDate });

async function adult(label: string): Promise<Adult> {
  await resetRateLimits(h);
  return verifiedAdult(h, uniqueEmail(label));
}

async function withHousehold(label: string, name: string): Promise<{ a: Adult; hid: string }> {
  const a = await adult(label);
  const r = await householdsRoute.POST(req("POST", "/api/v1/households", { cookie: a.cookie, body: { displayName: name }, headers: { "idempotency-key": randomUUID() } }));
  expect(r.status).toBe(201);
  return { a, hid: (await body<{ id: string }>(r)).id };
}

async function created(r: Response): Promise<string> {
  expect(r.status).toBe(201);
  return (await body<{ child: { id: string } }>(r)).child.id;
}

const savedEnv = { DATABASE_URL: process.env.DATABASE_URL, APP_ORIGIN: process.env.APP_ORIGIN, MAIL_FROM: process.env.MAIL_FROM };

beforeAll(async () => {
  t = await createTestDb("children");
  h = createHarness(t);
  // The route handlers use the process-wide singletons: point them at this disposable
  // database and the harness origin (same secret as the harness, so its cookies verify).
  // Restored in afterAll. MAIL_FROM: a fictional local sender when the runner has none.
  process.env.DATABASE_URL = t.appUrl;
  process.env.APP_ORIGIN = ORIGIN;
  process.env.MAIL_FROM ||= "Teka Edu (test) <ne-pas-repondre@teka-local.test>";
  resetEnvCacheForTests();
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.db")];
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.auth")];

  const a = await withHousehold("api.owner.a", "Foyer A");
  const b = await withHousehold("api.owner.b", "Foyer B");
  ownerA = a.a;
  hidA = a.hid;
  ownerB = b.a;
  hidB = b.hid;
  mila = await created(await api.create(ownerA, hidA, child("Mila", "PS", "2026-10-19")));
  noe = await created(await api.create(ownerA, hidA, child("Noé", "PS", "2026-10-21")));
  sami = await created(await api.create(ownerB, hidB, child("Sami", "PS")));
  careRead = await adult("api.care.read");
  careNone = await adult("api.care.none");
  readMembership = await fixtureCaregiver(t, hidA, careRead.actor.userId); // PRIVILEGED FIXTURE (pre-3B.2)
  await fixtureCaregiver(t, hidA, careNone.actor.userId); // PRIVILEGED FIXTURE
  await fixtureGrant(t, hidA, readMembership, mila, "read", ownerA.actor.userId); // PRIVILEGED FIXTURE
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

describe("create (POST /api/v1/households/{hid}/children)", () => {
  it("creates the child and its open enrollment atomically (201, Location, ids from the server), with audit and idempotency record", async () => {
    const key = randomUUID();
    const r = await api.create(ownerA, hidA, child("Imani", "GS"), key);
    expect(r.status).toBe(201);
    expect(r.headers.get("cache-control")).toContain("no-store");
    const b = await body<{ child: { id: string; version: number }; enrollment: { id: string; level: string } }>(r);
    expect(r.headers.get("location")).toBe(`/api/v1/children/${b.child.id}`);
    expect(b).toMatchObject({ child: { version: 1 }, enrollment: { level: "GS" } });
    const fx = t.fixtureHandle(); // ground truth
    expect(await fx.db.select().from(childProfile).where(eq(childProfile.id, b.child.id))).toEqual([expect.objectContaining({ householdId: hidA, preferredName: "Imani", version: 1 })]);
    expect(await fx.db.select().from(childEnrollment).where(eq(childEnrollment.childId, b.child.id))).toEqual([
      expect.objectContaining({ id: b.enrollment.id, level: "GS", academicYearId: "2026-2027", yearStart: "2026-09-01", yearEnd: "2027-07-02", startDate: null, closedAt: null }),
    ]);
    const audit = await fx.db.select().from(auditEvent).where(and(eq(auditEvent.action, "child.created"), eq(auditEvent.targetId, b.child.id)));
    expect(audit).toEqual([expect.objectContaining({ outcome: "success", actorUserId: ownerA.actor.userId, targetType: "child" })]);
    expect(JSON.stringify(audit)).not.toContain("Imani");
    expect(await fx.db.select().from(idempotencyRecord).where(eq(idempotencyRecord.idempotencyKey, key))).toHaveLength(1);
  });

  it("idempotency: same key + same body replays the same response; same key + other body is 409; no key is 400", async () => {
    const key = randomUUID();
    const first = await body(await api.create(ownerA, hidA, child("Kito"), key));
    const replay = await api.create(ownerA, hidA, child("Kito"), key);
    expect(replay.status).toBe(201);
    expect(replay.headers.get("idempotent-replay")).toBe("true");
    expect(await body(replay)).toEqual(first);
    const changed = await api.create(ownerA, hidA, child("Kito", "GS"), key);
    expect([changed.status, (await body(changed)).code]).toEqual([409, "idempotency_key_reused"]);
    const noKey = await api.create(ownerA, hidA, child("Kito"), null);
    expect([noKey.status, (await body(noKey)).code]).toEqual([400, "idempotency_key_required"]);
    const fx = t.fixtureHandle();
    expect((await fx.db.select().from(childProfile).where(and(eq(childProfile.householdId, hidA), eq(childProfile.preferredName, "Kito")))).length).toBe(1);
  });

  it("concurrency: 5 simultaneous retries with the SAME key create one child; 4 with DIFFERENT keys create 4 distinct same-name siblings", async () => {
    const key = randomUUID();
    const same = await Promise.all(Array.from({ length: 5 }, () => api.create(ownerA, hidA, child("Lou"), key)));
    expect(same.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
    const bodies = await Promise.all(same.map((r) => body(r)));
    expect(new Set(bodies.map((b) => JSON.stringify(b))).size).toBe(1);
    expect(same.filter((r) => r.headers.get("idempotent-replay") === "true")).toHaveLength(4);
    const distinct = await Promise.all(Array.from({ length: 4 }, () => api.create(ownerA, hidA, child("Ama"), randomUUID())));
    const ids = await Promise.all(distinct.map((r) => created(r)));
    expect(new Set(ids).size).toBe(4);
    const fx = t.fixtureHandle();
    expect((await fx.db.select().from(childProfile).where(and(eq(childProfile.householdId, hidA), eq(childProfile.preferredName, "Lou")))).length).toBe(1);
    expect((await fx.db.select().from(childProfile).where(and(eq(childProfile.householdId, hidA), eq(childProfile.preferredName, "Ama")))).length).toBe(4);
  });

  it("a failing write rolls everything back (no child, no enrollment, no idempotency record, no audit)", async () => {
    const key = randomUUID();
    // Bypasses the request contract on purpose: the database CHECK refuses this name.
    await expect(inCtx(h, ownerA.actor, (tx) => createChild(tx, ownerA.actor, hidA, { preferredName: "Zoé 2026", level: "PS", academicYear: "2026-2027", startDate: null }, key, "req_rb"))).rejects.toThrow();
    const fx = t.fixtureHandle();
    expect(await fx.db.select().from(childProfile).where(eq(childProfile.preferredName, "Zoé 2026"))).toEqual([]);
    expect(await fx.db.select().from(idempotencyRecord).where(eq(idempotencyRecord.idempotencyKey, key))).toEqual([]);
    expect(await fx.db.select().from(auditEvent).where(eq(auditEvent.requestId, "req_rb"))).toEqual([]);
  });

  it.each([
    ["a household id in the body", { ...child("X"), householdId: "11111111-1111-4111-8111-111111111111" }, "unknown_field"],
    ["a client child id", { ...child("X"), id: "11111111-1111-4111-8111-111111111111" }, "unknown_field"],
    ["an owner id", { ...child("X"), ownerId: "11111111-1111-4111-8111-111111111111" }, "unknown_field"],
    ["a birthdate", { ...child("X"), birthdate: "2022-01-01" }, "unknown_field"],
    ["a name with a year", child("Mila 2026"), "invalid_name"],
    ["a name with an e-mail address", child("mila@exemple.test"), "invalid_name"],
    ["a name without any letter", child("--"), "invalid_name"],
    ["an empty name", child("   "), "validation_failed"],
    ["a 41-character name", child("a".repeat(41)), "validation_failed"],
    ["a start date outside the year", child("X", "PS", "2027-07-03"), "date_outside_year"],
    ["an impossible date", child("X", "PS", "2027-02-30"), "validation_failed"],
    ["an unverified academic year", { ...child("X"), academicYear: "2027-2028" }, "validation_failed"],
    ["level MS", child("X", "MS"), "validation_failed"],
  ])("refuses %s (422) - and the same route accepts a valid body", async (_l, b, code) => {
    const r = await api.create(ownerA, hidA, b);
    expect([r.status, (await body(r)).code]).toEqual([422, code]);
  });

  it("positive control for the table above: a valid name with accents, spaces and one digit is accepted", async () => {
    expect((await api.create(ownerA, hidA, child("  Marie-Ève   2 ", "GS", "2026-09-01"))).status).toBe(201);
  });

  it("manipulated household ids: another household, an unknown or malformed id -> 404; a caregiver -> 403; nothing created", async () => {
    for (const hid of [hidB, randomUUID(), "not-a-uuid"]) {
      const r = await api.create(ownerA, hid, child("Intrus"));
      expect([hid, r.status, (await body(r)).code]).toEqual([hid, 404, "not_found"]);
    }
    const care = await api.create(careRead, hidA, child("Intrus"));
    expect([care.status, (await body(care)).code]).toEqual([403, "forbidden"]);
    const fx = t.fixtureHandle();
    expect(await fx.db.select().from(childProfile).where(eq(childProfile.preferredName, "Intrus"))).toEqual([]);
  });

  it("same-origin JSON guard on the child routes (positive control: the same request with the right headers succeeds)", async () => {
    const evil = await api.create(ownerA, hidA, child("Garde"), randomUUID(), { origin: "https://evil.example" });
    expect(evil.status).toBe(403);
    const form = await hhChildrenRoute.POST(
      req("POST", `/api/v1/households/${hidA}/children`, { cookie: ownerA.cookie, raw: "preferredName=x", headers: { "content-type": "application/x-www-form-urlencoded", "idempotency-key": randomUUID() } }),
      P({ householdId: hidA }),
    );
    expect(form.status).toBe(415);
    const anon = await hhChildrenRoute.POST(req("POST", `/api/v1/households/${hidA}/children`, { body: child("Garde"), headers: { "idempotency-key": randomUUID() } }), P({ householdId: hidA }));
    expect(anon.status).toBe(401);
    expect((await api.create(ownerA, hidA, child("Garde"))).status).toBe(201);
  });
});

describe("read (GET list / child) — negatives 1, 2, 4, 6", () => {
  it("owner list: every child of the household; unrelated owner: 404; caregiver: only the granted child; caregiver without grant: empty", async () => {
    const own = await api.list(ownerA, hidA);
    expect(own.status).toBe(200);
    const items = (await body<{ items: { id: string; preferredName: string; access: string }[] }>(own)).items;
    expect(items.map((c) => c.id)).toEqual(expect.arrayContaining([mila, noe]));
    expect(items.every((c) => c.access === "owner")).toBe(true);
    const cross = await api.list(ownerB, hidA);
    expect([cross.status, (await body(cross)).code]).toEqual([404, "not_found"]);
    expect((await body<{ items: { id: string }[] }>(await api.list(ownerB, hidB))).items.map((c) => c.id)).toEqual([sami]);
    const read = await body<{ items: { id: string; access: string }[]; myRole: string }>(await api.list(careRead, hidA));
    expect(read).toEqual({ items: [expect.objectContaining({ id: mila, access: "read" })], myRole: "caregiver" });
    expect(await body(await api.list(careNone, hidA))).toEqual({ items: [], myRole: "caregiver" });
    const bad = await api.list(ownerA, hidA, "?archived=peut-etre");
    expect(bad.status).toBe(422);
  });

  it("one child: owner 200; granted caregiver 200 read-only; other household / not granted / unknown / malformed: the same 404", async () => {
    const ok = await api.get(ownerA, mila);
    expect(ok.status).toBe(200);
    const d = await body<ChildDetail>(ok);
    expect(d).toMatchObject({ id: mila, householdId: hidA, preferredName: "Mila", access: "owner", version: 1, activeEnrollment: { level: "PS", startDate: "2026-10-19" }, previousEnrollments: [] });
    expect(await body<ChildDetail>(await api.get(careRead, mila))).toMatchObject({ id: mila, access: "read" });
    const refusals = [await api.get(careRead, noe), await api.get(careNone, mila), await api.get(ownerB, mila), await api.get(ownerA, sami), await api.get(ownerA, randomUUID()), await api.get(ownerA, "not-a-uuid")];
    const shapes = new Set<string>();
    for (const r of refusals) {
      const b = await body(r);
      expect([r.status, b.code]).toEqual([404, "not_found"]);
      shapes.add(Object.keys(b).filter((k) => k !== "requestId").sort().join(","));
      expect(JSON.stringify(b)).not.toMatch(/Mila|Noé|Sami/);
    }
    expect(shapes.size).toBe(1);
  });

  it("a path naming both a household and a child must match (mismatch = the same 404); positive control on the same route", async () => {
    expect((await api.getUnder(ownerA, hidA, mila)).status).toBe(200);
    for (const [hid, cid] of [
      [hidB, mila],
      [hidA, sami],
      [randomUUID(), mila],
    ] as const) {
      const r = await api.getUnder(ownerA, hid, cid);
      expect([r.status, (await body(r)).code]).toEqual([404, "not_found"]);
    }
  });

  it("same-level siblings are independent: editing Mila never changes Noé", async () => {
    const noeBefore = await body<ChildDetail>(await api.get(ownerA, noe));
    const v = (await body<ChildDetail>(await api.get(ownerA, mila))).version;
    expect((await api.patch(ownerA, mila, { preferredName: "Mila-Rose", expectedVersion: v })).status).toBe(200);
    expect(await body<ChildDetail>(await api.get(ownerA, noe))).toEqual(noeBefore);
    expect((await api.patch(ownerA, mila, { preferredName: "Mila", expectedVersion: v + 1 })).status).toBe(200);
  });
});

describe("update (PATCH /api/v1/children/{cid}) — negatives 1, 3, 5", () => {
  it("owner edits permitted fields with optimistic concurrency; a stale version is 409 with the current version and changes nothing", async () => {
    const id = await created(await api.create(ownerA, hidA, child("Nia", "PS", "2026-11-02")));
    const ok = await api.patch(ownerA, id, { preferredName: "Nia-Lou", englishSupportStep: "S2", startDate: "2026-11-09", expectedVersion: 1 });
    expect([ok.status, await body(ok)]).toEqual([200, { version: 2 }]);
    const stale = await api.patch(ownerA, id, { preferredName: "Écrasé", expectedVersion: 1 });
    expect(stale.status).toBe(409);
    expect(await body(stale)).toMatchObject({ code: "version_conflict", currentVersion: 2 });
    expect(await body<ChildDetail>(await api.get(ownerA, id))).toMatchObject({ preferredName: "Nia-Lou", englishSupportStep: "S2", version: 2, activeEnrollment: { startDate: "2026-11-09" } });
    // Clearing the start date and the step is allowed (both optional).
    expect((await api.patch(ownerA, id, { startDate: null, englishSupportStep: null, expectedVersion: 2 })).status).toBe(200);
    expect(await body<ChildDetail>(await api.get(ownerA, id))).toMatchObject({ englishSupportStep: null, activeEnrollment: { startDate: null } });
  });

  it("refuses unknown fields, a household id, an empty change and an out-of-year date (422)", async () => {
    const v = (await body<ChildDetail>(await api.get(ownerA, noe))).version;
    for (const [b, code] of [
      [{ householdId: hidB, expectedVersion: v }, "unknown_field"],
      [{ level: "GS", expectedVersion: v }, "unknown_field"],
      [{ expectedVersion: v }, "validation_failed"],
      [{ preferredName: "Noé 12", expectedVersion: v }, "invalid_name"],
      [{ startDate: "2027-07-03", expectedVersion: v }, "date_outside_year"],
    ] as const) {
      const r = await api.patch(ownerA, noe, b);
      expect([JSON.stringify(b), r.status, (await body(r)).code]).toEqual([JSON.stringify(b), 422, code]);
    }
  });

  it("read-only caregiver: 403 on the readable child (audited, nothing changed); 404 on a child not granted", async () => {
    const before = await body<ChildDetail>(await api.get(ownerA, mila));
    const r = await api.patch(careRead, mila, { preferredName: "Changé", expectedVersion: before.version });
    expect([r.status, (await body(r)).code]).toEqual([403, "forbidden"]);
    const other = await api.patch(careRead, noe, { preferredName: "Changé", expectedVersion: 1 });
    expect([other.status, (await body(other)).code]).toEqual([404, "not_found"]);
    expect(await body<ChildDetail>(await api.get(ownerA, mila))).toEqual(before);
    const fx = t.fixtureHandle();
    const denied = await fx.db.select().from(auditEvent).where(and(eq(auditEvent.action, "child.updated"), eq(auditEvent.outcome, "denied"), eq(auditEvent.actorUserId, careRead.actor.userId)));
    expect(denied.length).toBeGreaterThanOrEqual(1);
    expect(denied[0]).toMatchObject({ targetId: mila, reason: "forbidden" });
  });

  it("another household's owner: 404 on every write route, positive control by the real owner", async () => {
    const v = (await body<ChildDetail>(await api.get(ownerB, sami))).version;
    for (const r of [
      await api.patch(ownerA, sami, { preferredName: "Pirate", expectedVersion: v }),
      await api.enroll(ownerA, sami, { level: "GS", academicYear: "2026-2027", expectedVersion: v }),
      await api.archive(ownerA, sami, v),
      await api.restore(ownerA, sami, v),
    ]) {
      expect([r.status, (await body(r)).code]).toEqual([404, "not_found"]);
    }
    expect(await body<ChildDetail>(await api.get(ownerB, sami))).toMatchObject({ preferredName: "Sami", version: v });
    expect((await api.patch(ownerB, sami, { englishSupportStep: "S1", expectedVersion: v })).status).toBe(200);
  });
});

describe("enrollment transitions (POST /api/v1/children/{cid}/enrollments)", () => {
  it("PS -> GS closes the open enrollment (history kept, immutable) and opens the new one; same level is 422", async () => {
    const id = await created(await api.create(ownerA, hidA, child("Eli", "PS", "2026-10-05")));
    const before = await body<ChildDetail>(await api.get(ownerA, id));
    const r = await api.enroll(ownerA, id, { level: "GS", academicYear: "2026-2027", startDate: "2027-01-04", expectedVersion: 1 });
    expect(r.status).toBe(201);
    expect(await body(r)).toMatchObject({ version: 2, enrollment: { level: "GS" }, closedEnrollmentId: before.activeEnrollment!.id });
    const after = await body<ChildDetail>(await api.get(ownerA, id));
    expect(after.activeEnrollment).toMatchObject({ level: "GS", startDate: "2027-01-04", closedAt: null });
    expect(after.previousEnrollments).toEqual([expect.objectContaining({ id: before.activeEnrollment!.id, level: "PS", startDate: "2026-10-05", closeReason: "level_change" })]);
    const same = await api.enroll(ownerA, id, { level: "GS", academicYear: "2026-2027", expectedVersion: 2 });
    expect([same.status, (await body(same)).code]).toEqual([422, "same_level"]);
    const stale = await api.enroll(ownerA, id, { level: "PS", academicYear: "2026-2027", expectedVersion: 1 });
    expect([stale.status, (await body(stale)).code]).toEqual([409, "version_conflict"]);
    // Editing the start date only ever touches the OPEN enrollment.
    expect((await api.patch(ownerA, id, { startDate: "2027-02-01", expectedVersion: 2 })).status).toBe(200);
    const again = await body<ChildDetail>(await api.get(ownerA, id));
    expect(again.previousEnrollments[0]).toMatchObject({ startDate: "2026-10-05" });
    expect(again.activeEnrollment).toMatchObject({ startDate: "2027-02-01" });
  });

  it("two concurrent level changes with the same version: exactly one succeeds, the other is 409; one open enrollment remains", async () => {
    const id = await created(await api.create(ownerA, hidA, child("Rio")));
    const [x, y] = await Promise.all([
      api.enroll(ownerA, id, { level: "GS", academicYear: "2026-2027", expectedVersion: 1 }),
      api.enroll(ownerA, id, { level: "GS", academicYear: "2026-2027", expectedVersion: 1 }),
    ]);
    expect([x.status, y.status].sort()).toEqual([201, 409]);
    const fx = t.fixtureHandle();
    const open = await fx.db.execute<{ n: number }>(sql`select count(*)::int as n from child_enrollment where child_id = ${id} and closed_at is null`);
    expect(open.rows[0]).toEqual({ n: 1 });
    expect((await fx.db.execute<{ n: number }>(sql`select count(*)::int as n from child_enrollment where child_id = ${id}`)).rows[0]).toEqual({ n: 2 });
  });

  it("a read-only caregiver cannot change the level (403), positive control by the owner", async () => {
    const v = (await body<ChildDetail>(await api.get(ownerA, mila))).version;
    const r = await api.enroll(careRead, mila, { level: "GS", academicYear: "2026-2027", expectedVersion: v });
    expect([r.status, (await body(r)).code]).toEqual([403, "forbidden"]);
    expect((await body<ChildDetail>(await api.get(ownerA, mila))).activeEnrollment).toMatchObject({ level: "PS" });
  });
});

describe("archive and restore", () => {
  it("archive is reversible; an archived profile is read-only (409) until restored; wrong-state transitions are 409", async () => {
    const id = await created(await api.create(ownerA, hidA, child("Kia")));
    const sibling = await created(await api.create(ownerA, hidA, child("Kia")));
    const a = await api.archive(ownerA, id, 1);
    expect(a.status).toBe(200);
    const archivedBody = await body<{ version: number; archivedAt: string | null }>(a);
    expect([archivedBody.version, typeof archivedBody.archivedAt]).toEqual([2, "string"]);
    for (const r of [await api.patch(ownerA, id, { preferredName: "X", expectedVersion: 2 }), await api.enroll(ownerA, id, { level: "GS", academicYear: "2026-2027", expectedVersion: 2 }), await api.archive(ownerA, id, 2)]) {
      expect([r.status, (await body(r)).code]).toEqual([409, "child_archived"]);
    }
    // The archived child is still readable (history) and listed with ?archived=true only.
    const readBack = await body<ChildDetail>(await api.get(ownerA, id));
    expect([typeof readBack.archivedAt, readBack.version]).toEqual(["string", 2]);
    const active = (await body<{ items: { id: string }[] }>(await api.list(ownerA, hidA))).items.map((c) => c.id);
    const archived = (await body<{ items: { id: string }[] }>(await api.list(ownerA, hidA, "?archived=true"))).items.map((c) => c.id);
    expect(active).not.toContain(id);
    expect(active).toContain(sibling);
    expect(archived).toContain(id);
    // The same-name sibling is untouched.
    expect(await body<ChildDetail>(await api.get(ownerA, sibling))).toMatchObject({ archivedAt: null, version: 1 });
    const r = await api.restore(ownerA, id, 2);
    expect([r.status, await body(r)]).toEqual([200, { version: 3, archivedAt: null }]);
    const again = await api.restore(ownerA, id, 3);
    expect([again.status, (await body(again)).code]).toEqual([409, "child_not_archived"]);
    expect((await api.patch(ownerA, id, { preferredName: "Kia-Lou", expectedVersion: 3 })).status).toBe(200);
    const fx = t.fixtureHandle();
    const events = (await fx.db.select().from(auditEvent).where(eq(auditEvent.targetId, id))).map((e) => `${e.action}:${e.outcome}`);
    expect(events).toEqual(expect.arrayContaining(["child.created:success", "child.archived:success", "child.restored:success", "child.updated:success"]));
  });

  it("a read-only caregiver cannot archive (403); the owner can", async () => {
    const v = (await body<ChildDetail>(await api.get(ownerA, mila))).version;
    const r = await api.archive(careRead, mila, v);
    expect([r.status, (await body(r)).code]).toEqual([403, "forbidden"]);
    expect((await body<ChildDetail>(await api.get(ownerA, mila))).archivedAt).toBeNull();
  });
});

describe("authorisation changes take effect on the next request (negative 7), session revocation", () => {
  it("revoking the caregiver's grant: 200 -> 404 with the same session; re-granted: 200 again", async () => {
    expect((await api.get(careRead, mila)).status).toBe(200);
    await fixtureExec(t, "update child_grant set revoked_at = now(), revoked_by_user_id = $2 where membership_id = $1 and child_id = $3 and revoked_at is null", [readMembership, ownerA.actor.userId, mila]);
    expect((await api.get(careRead, mila)).status).toBe(404);
    expect((await body<{ items: unknown[] }>(await api.list(careRead, hidA))).items).toEqual([]);
    await fixtureGrant(t, hidA, readMembership, mila, "read", ownerA.actor.userId);
    expect((await api.get(careRead, mila)).status).toBe(200);
  });

  it("a deleted session is refused at once (401) on the same route that worked a moment ago", async () => {
    const x = await withHousehold("api.revoked", "Foyer R");
    expect((await api.list(x.a, x.hid)).status).toBe(200);
    await h.db.execute(sql`delete from auth_session where id = ${x.a.actor.sessionId}`);
    const r = await api.list(x.a, x.hid);
    expect([r.status, (await body(r)).code]).toEqual([401, "unauthenticated"]);
    expect(await actorFor(h, x.a.cookie)).toBeNull();
  });
});

describe("display household (POST /api/v1/display-household): non-authoritative, validated", () => {
  it("sets the teka3e display cookie for one of MY households; refuses others (404), malformed (422) and cross-origin (403)", async () => {
    const ok = await api.display(ownerA, { householdId: hidA });
    expect(ok.status).toBe(200);
    const cookie = ok.headers.getSetCookie().find((c) => c.startsWith(`${DISPLAY_HOUSEHOLD_COOKIE}=`));
    expect(DISPLAY_HOUSEHOLD_COOKIE).toBe("teka3e.display_household");
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toMatch(/Domain=/i);
    const other = await api.display(ownerA, { householdId: hidB });
    expect([other.status, (await body(other)).code]).toEqual([404, "not_found"]);
    expect(other.headers.getSetCookie().some((c) => c.startsWith(DISPLAY_HOUSEHOLD_COOKIE))).toBe(false);
    expect((await api.display(ownerA, { householdId: "x" })).status).toBe(422);
    expect((await api.display(ownerA, { householdId: hidA }, { origin: "https://evil.example" })).status).toBe(403);
  });

  it("a display cookie naming another household grants nothing on any child route", async () => {
    const forged = { ...ownerA, cookie: `${ownerA.cookie}; ${DISPLAY_HOUSEHOLD_COOKIE}=${hidB}` };
    expect((await api.get(forged, sami)).status).toBe(404);
    expect((await api.list(forged, hidB)).status).toBe(404);
    expect((await api.get(forged, mila)).status).toBe(200);
  });
});
