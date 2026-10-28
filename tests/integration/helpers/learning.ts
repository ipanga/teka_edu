/**
 * Phase 3C.2 learning suites: the REAL /api/v1 route handlers (exported Next route
 * functions with WHATWG Requests: real session validation, origin guard, strict contracts,
 * request-context transaction, services, RLS) on a disposable PostgreSQL 17 database, as
 * the restricted runtime role teka_app.
 *
 * Labelled privileged fixtures (local superuser of THIS disposable database only, never an
 * authorisation assertion): caregiver memberships/grants (helpers/scenario.ts), the fictional
 * lesson fixtures, the fixed learning date and the historical enrollment arrangement
 * (tests/fixtures/learning/seed.ts), and ground-truth reads (row fingerprints).
 *
 * Privacy (R10): every response goes through registeredApi (private learning ids and names
 * are registered as PRIVATE values before any assertion); ids and names a test creates
 * itself are registered explicitly with registerPrivate.
 */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { expect } from "vitest";
import * as calendarRoute from "@/app/api/v1/children/[childId]/calendar/route";
import * as archiveRoute from "@/app/api/v1/children/[childId]/archive/route";
import * as competenciesRoute from "@/app/api/v1/children/[childId]/competencies/route";
import * as statsRoute from "@/app/api/v1/children/[childId]/stats/route";
import * as enrollRoute from "@/app/api/v1/children/[childId]/enrollments/route";
import * as observationsRoute from "@/app/api/v1/children/[childId]/observations/route";
import * as restoreRoute from "@/app/api/v1/children/[childId]/restore/route";
import * as sessionsRoute from "@/app/api/v1/children/[childId]/sessions/route";
import * as todayRoute from "@/app/api/v1/children/[childId]/today/route";
import * as hhChildrenRoute from "@/app/api/v1/households/[householdId]/children/route";
import * as householdsRoute from "@/app/api/v1/households/route";
import * as lessonRoute from "@/app/api/v1/lessons/[level]/[date]/route";
import * as completeRoute from "@/app/api/v1/sessions/[sessionId]/complete/route";
import * as eventsRoute from "@/app/api/v1/sessions/[sessionId]/events/route";
import * as resumeRoute from "@/app/api/v1/sessions/[sessionId]/resume/route";
import * as sessionRoute from "@/app/api/v1/sessions/[sessionId]/route";
import type { Actor } from "@/server/actor/actor";
import { resetEnvCacheForTests } from "@/server/config/env";
import { backdateOpenEnrollment, seedFictionalLessons, setLearningClock, type SeedResult } from "../../fixtures/learning/seed";
import { createHarness, ORIGIN, uniqueEmail, type Harness } from "./auth-harness";
import { resetRateLimits, verifiedAdult } from "./flows";
import { fixtureCaregiver, fixtureGrant } from "./scenario";
import { registeredApi, registerPrivate } from "./secrets";
import { createTestDb, type TestDb } from "./test-db";

export type Adult = { cookie: string; actor: Actor };

export const P = <T>(v: T) => ({ params: Promise.resolve(v) });

export function req(method: string, path: string, opts: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {}): Request {
  const headers = new Headers(opts.headers ?? {});
  if (method !== "GET" && !headers.has("origin")) headers.set("origin", ORIGIN);
  if (opts.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (opts.cookie) headers.set("cookie", opts.cookie);
  return new Request(ORIGIN + path, { method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
}

export const body = async <T = Record<string, unknown>>(r: Response) => (await r.json()) as T;

const idem = (key: string | null): Record<string, string> => (key ? { "idempotency-key": key } : {});

/** Every learning route (and the 3B routes a learning suite needs), responses registered first. */
export const api = registeredApi({
  today: (a: Adult, cid: string) => todayRoute.GET(req("GET", `/api/v1/children/${cid}/today`, { cookie: a.cookie }), P({ childId: cid })),
  calendar: (a: Adult, cid: string, month: string) => calendarRoute.GET(req("GET", `/api/v1/children/${cid}/calendar?month=${month}`, { cookie: a.cookie }), P({ childId: cid })),
  lesson: (a: Adult, level: string, date: string) => lessonRoute.GET(req("GET", `/api/v1/lessons/${level}/${date}`, { cookie: a.cookie }), P({ level, date })),
  sessions: (a: Adult, cid: string, q = "") => sessionsRoute.GET(req("GET", `/api/v1/children/${cid}/sessions${q}`, { cookie: a.cookie }), P({ childId: cid })),
  start: (a: Adult, cid: string, b: unknown, key: string | null = randomUUID()) =>
    sessionsRoute.POST(req("POST", `/api/v1/children/${cid}/sessions`, { cookie: a.cookie, body: b, headers: idem(key) }), P({ childId: cid })),
  session: (a: Adult, sid: string) => sessionRoute.GET(req("GET", `/api/v1/sessions/${sid}`, { cookie: a.cookie }), P({ sessionId: sid })),
  event: (a: Adult, sid: string, b: unknown, key: string | null = randomUUID()) =>
    eventsRoute.POST(req("POST", `/api/v1/sessions/${sid}/events`, { cookie: a.cookie, body: b, headers: idem(key) }), P({ sessionId: sid })),
  resume: (a: Adult, sid: string, b: unknown, key: string | null = randomUUID()) =>
    resumeRoute.POST(req("POST", `/api/v1/sessions/${sid}/resume`, { cookie: a.cookie, body: b, headers: idem(key) }), P({ sessionId: sid })),
  complete: (a: Adult, sid: string, b: unknown, key: string | null = randomUUID()) =>
    completeRoute.POST(req("POST", `/api/v1/sessions/${sid}/complete`, { cookie: a.cookie, body: b, headers: idem(key) }), P({ sessionId: sid })),
  createChild: (a: Adult, hid: string, b: unknown) =>
    hhChildrenRoute.POST(req("POST", `/api/v1/households/${hid}/children`, { cookie: a.cookie, body: b, headers: idem(randomUUID()) }), P({ householdId: hid })),
  archive: (a: Adult, cid: string, v: number) => archiveRoute.POST(req("POST", `/api/v1/children/${cid}/archive`, { cookie: a.cookie, body: { expectedVersion: v } }), P({ childId: cid })),
  restore: (a: Adult, cid: string, v: number) => restoreRoute.POST(req("POST", `/api/v1/children/${cid}/restore`, { cookie: a.cookie, body: { expectedVersion: v } }), P({ childId: cid })),
  enroll: (a: Adult, cid: string, b: unknown) => enrollRoute.POST(req("POST", `/api/v1/children/${cid}/enrollments`, { cookie: a.cookie, body: b }), P({ childId: cid })),
  // Phase 3C.3: observations (responses registered first: observationId, links, note, cursor).
  observe: (a: Adult, cid: string, b: unknown, key: string | null = randomUUID()) =>
    observationsRoute.POST(req("POST", `/api/v1/children/${cid}/observations`, { cookie: a.cookie, body: b, headers: idem(key) }), P({ childId: cid })),
  observations: (a: Adult, cid: string, q = "") => observationsRoute.GET(req("GET", `/api/v1/children/${cid}/observations${q}`, { cookie: a.cookie }), P({ childId: cid })),
  // Phase 3C.4: statistics C1-C14 and the observation competency list.
  stats: (a: Adult, cid: string, q = "") => statsRoute.GET(req("GET", `/api/v1/children/${cid}/stats${q}`, { cookie: a.cookie }), P({ childId: cid })),
  competencies: (a: Adult, cid: string) => competenciesRoute.GET(req("GET", `/api/v1/children/${cid}/competencies`, { cookie: a.cookie }), P({ childId: cid })),
});

export type World = {
  t: TestDb;
  h: Harness;
  seed: SeedResult;
  /** Owner of household A: PS siblings (a and b, same level), one GS child, and a reader / recorder / no-grant caregiver. */
  ownerA: Adult;
  hidA: string;
  psA: string;
  psB: string;
  gsA: string;
  careRead: Adult;
  careRecord: Adult;
  careNone: Adult;
  membership: { careRead: string; careRecord: string; careNone: string };
  grant: { psARead: string; psARecord: string; gsARecord: string };
  /** Owner of household B with one PS child (same level, other household). */
  ownerB: Adult;
  hidB: string;
  psOther: string;
};

export const TODAY = "2026-10-23";
/** Opened in the past by the privileged historical arrangement (fixed clock). */
export const OPENED = "2026-10-12T08:00:00+01:00";

const savedEnv = { DATABASE_URL: process.env.DATABASE_URL, APP_ORIGIN: process.env.APP_ORIGIN, MAIL_FROM: process.env.MAIL_FROM };

export async function adult(h: Harness, label: string): Promise<Adult> {
  await resetRateLimits(h);
  return verifiedAdult(h, uniqueEmail(label));
}

export async function household(h: Harness, a: Adult, name: string): Promise<string> {
  const r = await householdsRoute.POST(req("POST", "/api/v1/households", { cookie: a.cookie, body: { displayName: name }, headers: idem(randomUUID()) }));
  expect(r.status).toBe(201);
  return ((await r.json()) as { id: string }).id;
}

/** A fictional child (names >= 6 characters, registered private) created by the real route, enrollment backdated. */
export async function child(w: Pick<World, "t">, owner: Adult, hid: string, name: string, level: "PS" | "GS", openedAt: string = OPENED): Promise<string> {
  registerPrivate(name);
  const r = await api.createChild(owner, hid, { preferredName: name, level, academicYear: "2026-2027", startDate: null });
  expect(r.status).toBe(201);
  const cid = ((await r.json()) as { child: { id: string } }).child.id;
  registerPrivate(cid);
  await backdateOpenEnrollment(w.t.fixtureUrl, cid, openedAt);
  return cid;
}

export async function buildWorld(label: string, opts: { seed?: boolean } = {}): Promise<World> {
  const t = await createTestDb(label);
  const h = createHarness(t);
  process.env.DATABASE_URL = t.appUrl;
  process.env.APP_ORIGIN = ORIGIN;
  process.env.MAIL_FROM ||= "Teka Edu (test) <ne-pas-repondre@teka-local.test>";
  resetEnvCacheForTests();
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.db")];
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.auth")];
  const seed = opts.seed === false ? { packageRevisionId: "", revisionNo: 0, lessonRevisionIds: {} } : await seedFictionalLessons(t.fixtureUrl);
  await setLearningClock(t.fixtureUrl, TODAY);
  const ownerA = await adult(h, "learn.owner.a");
  const hidA = await household(h, ownerA, "Foyer fictif A");
  const ownerB = await adult(h, "learn.owner.b");
  const hidB = await household(h, ownerB, "Foyer fictif B");
  const w0 = { t };
  const psA = await child(w0, ownerA, hidA, "Amandine", "PS");
  const psB = await child(w0, ownerA, hidA, "Bérénice", "PS");
  const gsA = await child(w0, ownerA, hidA, "Clémentine", "GS");
  const psOther = await child(w0, ownerB, hidB, "Dieudonné", "PS");
  const careRead = await adult(h, "learn.care.read");
  const careRecord = await adult(h, "learn.care.record");
  const careNone = await adult(h, "learn.care.none");
  const membership = {
    careRead: await fixtureCaregiver(t, hidA, careRead.actor.userId),
    careRecord: await fixtureCaregiver(t, hidA, careRecord.actor.userId),
    careNone: await fixtureCaregiver(t, hidA, careNone.actor.userId),
  };
  const grant = {
    psARead: await fixtureGrant(t, hidA, membership.careRead, psA, "read", ownerA.actor.userId),
    psARecord: await fixtureGrant(t, hidA, membership.careRecord, psA, "record", ownerA.actor.userId),
    gsARecord: await fixtureGrant(t, hidA, membership.careRecord, gsA, "record", ownerA.actor.userId),
  };
  return { t, h, seed, ownerA, hidA, psA, psB, gsA, careRead, careRecord, careNone, membership, grant, ownerB, hidB, psOther };
}

export async function dropWorld(w: World | undefined): Promise<void> {
  // The route handlers' process-wide pool points at this database: close it before the drop.
  const g = (globalThis as Record<symbol, { pool?: { end: () => Promise<void> } } | undefined>)[Symbol.for("teka.db")];
  await g?.pool?.end().catch(() => undefined);
  process.env.DATABASE_URL = savedEnv.DATABASE_URL;
  process.env.APP_ORIGIN = savedEnv.APP_ORIGIN;
  if (savedEnv.MAIL_FROM === undefined) delete process.env.MAIL_FROM;
  else process.env.MAIL_FROM = savedEnv.MAIL_FROM;
  resetEnvCacheForTests();
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.db")];
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.auth")];
  await w?.t.drop();
}

/** Ground truth through the labelled fixture connection (bypasses RLS; never an authorisation assertion). */
export async function fx<T extends pg.QueryResultRow = Record<string, unknown>>(t: TestDb, statement: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: t.fixtureUrl });
  await c.connect();
  try {
    return (await c.query<T>(statement, params)).rows;
  } finally {
    await c.end();
  }
}

/**
 * Row-level fingerprint of every table a learning write may touch: each row's full text, so
 * a version, a status, a timestamp or a single extra row changes it. Authentication session
 * telemetry (auth_session last activity) is deliberately NOT included: a genuine request
 * may advance it (evaluateSession), which is inherited 3B behaviour, not a learning write.
 */
export const LEARNING_ZONE = [
  "learning_session",
  "session_day_binding",
  "activity_event",
  "observation",
  "idempotency_record",
  "audit_event",
  "child_profile",
  "child_enrollment",
  "child_grant",
  "household_membership",
] as const;

export async function fingerprint(t: TestDb): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const table of LEARNING_ZONE) {
    const r = await fx<{ n: number; h: string | null }>(t, `select count(*)::int as n, md5(coalesce(string_agg(x::text, E'\\n' order by x::text), '')) as h from ${table} x`);
    out[table] = `${r[0]!.n}:${r[0]!.h}`;
  }
  return out;
}

/** Asserts that `fn` changed no row of the learning zone (refusals, replays). */
export async function unchanged<T>(t: TestDb, fn: () => Promise<T>): Promise<T> {
  const before = await fingerprint(t);
  const out = await fn();
  expect(await fingerprint(t)).toEqual(before);
  return out;
}

export async function problemCode(r: Response): Promise<{ status: number; code: string; existingSessionId?: string; existingEventId?: string; currentVersion?: number }> {
  const b = (await r.clone().json()) as { code: string; existingSessionId?: string; existingEventId?: string; currentVersion?: number };
  return { status: r.status, code: b.code, ...(b.existingSessionId ? { existingSessionId: b.existingSessionId } : {}), ...(b.existingEventId ? { existingEventId: b.existingEventId } : {}), ...(b.currentVersion !== undefined ? { currentVersion: b.currentVersion } : {}) };
}

export const lessonRef = (level: "PS" | "GS", date: string) => ({ level, date });
